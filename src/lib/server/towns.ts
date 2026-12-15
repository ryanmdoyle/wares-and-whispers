import { error } from '@sveltejs/kit';
import { getCalendar } from '#lib/calendar.ts';
import { CUSTOM_RUMOUR_PREFIX, usedKeys } from '#lib/content/keys.ts';
import { CONTENT_VERSION, normalizeVersion } from '#lib/content/versioned.ts';
import { addStockItem, removeShop, removeStockItem, renameShop } from '#lib/edit.ts';
import {
	addBookShop,
	detailAnotherShop,
	familyForShop,
	generateBookTown,
	generateSettlement,
	rerollRumour,
	rerollShop,
	restock,
	stockMustHaves,
	type CampaignInput
} from '#lib/generator.ts';
import { toCp } from '#lib/money.ts';
import { renderSettlement, renderText, tokenFamilies, tokenizeText } from '#lib/render.ts';
import {
	editRumour,
	partyPrices,
	sell,
	setNote,
	setOrder,
	setRelation,
	setRumourTold,
	setVisited,
	townProgress,
	type Clock,
	type Kin
} from '#lib/tracking.ts';
import type { TownOp, TownPage } from '#lib/townops.ts';
import type {
	Family,
	RegionId,
	Rumour as RumourView,
	Settlement,
	Shop as ShopView,
	Shopkeeper,
	ShopType,
	StockItem,
	TierId
} from '#lib/types.ts';
import { bankForGenerator, campaignFamilies, listMustHaves } from './campaigns.ts';
import type { Db, DbOrTx, Tx } from './db.ts';
import type { Campaign, Prisma } from './prisma/client.ts';
import {
	keeperRow,
	offersJson,
	rowsToSettlement,
	rumourRow,
	shopToRows,
	stockRows,
	townInclude,
	townToRows,
	TRUTH_TO_DB,
	type PartyView,
	type TownRows,
	type TownWithShops
} from './rows.ts';
import {
	REGION_IDS,
	RELATIONS,
	SHOP_TYPES,
	TIER_IDS,
	TRUTHS,
	bool,
	int,
	num,
	oneOf,
	record,
	text
} from './validate.ts';

/*
 * Saved towns. Pages get a town as one party sees it, rendered with the
 * campaign's family names (`TownPage`). Changes come in as `TownOp`s: the
 * server loads the town, runs the same pure function the browser-only app
 * ran, and writes only what changed (`persistTown`).
 */

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const json = (value: unknown) => value as Prisma.InputJsonValue;

/** The campaign's in-world date, if it keeps one (see calendar.ts). `seed` is the town's id. */
export function clockOf(
	campaign: Pick<Campaign, 'calendar' | 'today'>,
	seed: string
): Clock | undefined {
	if (!campaign.calendar || campaign.today === null) return undefined;
	return { calendar: getCalendar(campaign.calendar), today: campaign.today, seed };
}

/** Marks every shop in a new town as stocked today, when the campaign keeps a date. */
function stockedToday(town: Settlement, today: number | null): Settlement {
	if (today === null) return town;
	return { ...town, shops: town.shops.map((shop) => ({ ...shop, restockedDay: today })) };
}

// ── What the generator needs from a campaign ───────────────────────────────

export interface CampaignContext {
	/** For the generator: surnames as placeholders. */
	input: CampaignInput;
	/** The campaign's families, for filling names in. */
	families: Family[];
	/** Ids of the campaign's rumour bank, to link placed rumours to it. */
	bankRumourIds: Set<string>;
}

/**
 * Everything the generator needs from a campaign: its families, what its towns
 * already use (leave out `exceptTownId` when rebuilding inside that town), its
 * rumour bank and must-haves.
 */
export async function campaignContext(
	db: DbOrTx,
	campaign: Campaign,
	{
		version = CONTENT_VERSION,
		exceptTownId,
		history = true
	}: {
		version?: number;
		exceptTownId?: string;
		/**
		 * Read what the campaign's towns already use, for picking fresh names. Only
		 * changes that make something new need it, and it grows with the campaign.
		 */
		history?: boolean;
	} = {}
): Promise<CampaignContext> {
	const families = await campaignFamilies(db, campaign.id, version);
	const customRumours = await bankForGenerator(db, campaign.id);
	const mustHaves = await listMustHaves(db, campaign.id);
	const towns = history
		? await db.town.findMany({
				where: { campaignId: campaign.id, ...(exceptTownId && { id: { not: exceptTownId } }) },
				select: { contentKeys: true }
			})
		: [];
	const used = towns.flatMap((t) => t.contentKeys);
	// The DM's own rumours are always spread around rather than repeated.
	const avoid = campaign.avoidRepeats
		? used
		: used.filter((key) => key.startsWith(CUSTOM_RUMOUR_PREFIX));
	return {
		families,
		bankRumourIds: new Set(customRumours.map((r) => r.id)),
		input: {
			families: tokenFamilies(families),
			avoid,
			customRumours,
			rumourMode: campaign.rumourMode,
			mustHaves
		}
	};
}

// ── Loading ────────────────────────────────────────────────────────────────

/** Database ids behind one of the app's shops. */
interface ShopRef {
	shopId: string;
	keeperId: string;
	rumourId?: string;
}

interface LoadedTown {
	row: TownWithShops;
	/** As the party sees it, surnames as placeholders. */
	view: Settlement;
	/** By the app's shop id. */
	refs: Map<string, ShopRef>;
}

/** One party's record for the keepers, rumours and orders in these towns, in three queries. */
async function partyRecord(db: DbOrTx, partyId: string, rows: TownWithShops[]): Promise<PartyView> {
	const keepers = rows.flatMap((row) => row.shops.flatMap((s) => s.keepers));
	const keeperIds = keepers.map((k) => k.id);
	const rumourIds = keepers.flatMap((k) => k.rumours.map((r) => r.id));
	const met = await db.partyKeeper.findMany({
		where: { partyId, keeperId: { in: keeperIds } }
	});
	const heard = await db.partyRumour.findMany({
		where: { partyId, rumourId: { in: rumourIds } },
		select: { rumourId: true }
	});
	const orders = await db.specialOrder.findMany({
		where: { partyId, keeperId: { in: keeperIds } }
	});
	return { keepers: met, heard: heard.map((h) => h.rumourId), orders };
}

async function loadTown(
	db: DbOrTx,
	campaignId: string,
	townId: string,
	partyId: string
): Promise<LoadedTown> {
	const row = await db.town.findFirst({ where: { id: townId, campaignId }, include: townInclude });
	if (!row) error(404, 'No such town.');
	const view = rowsToSettlement(row, await partyRecord(db, partyId, [row]));
	const refs = new Map<string, ShopRef>();
	row.shops.forEach((shop, i) => {
		const keeper = shop.keepers[0];
		refs.set(view.shops[i].id, {
			shopId: shop.id,
			keeperId: keeper.id,
			rumourId: keeper.rumours[0]?.id
		});
	});
	return { row, view, refs };
}

// ── What pages get ─────────────────────────────────────────────────────────

/**
 * For each shop, other members of its family the party has met anywhere in
 * the campaign (including keepers since replaced), same town first.
 */
async function kinFor(
	db: DbOrTx,
	partyId: string,
	loaded: LoadedTown,
	families: Family[]
): Promise<Record<string, Kin[]>> {
	const met = await db.partyKeeper.findMany({
		where: { partyId, metAt: { not: null } },
		select: {
			standing: true,
			keeper: {
				select: {
					id: true,
					familyRole: true,
					firstName: true,
					shop: { select: { name: true, town: { select: { id: true, name: true } } } }
				}
			}
		}
	});
	const kin: Record<string, Kin[]> = {};
	for (const shop of loaded.view.shops) {
		const family = familyForShop(shop.type);
		const self = loaded.refs.get(shop.id)?.keeperId;
		kin[shop.id] = met
			.filter((m) => m.keeper.familyRole === family && m.keeper.id !== self)
			.map((m) => ({
				firstName: m.keeper.firstName,
				town: m.keeper.shop.town.name,
				townId: m.keeper.shop.town.id,
				shop: renderText(m.keeper.shop.name, families),
				relation: m.standing ?? 'neutral',
				here: m.keeper.shop.town.id === loaded.row.id
			}))
			.sort((a, b) => Number(b.here) - Number(a.here));
	}
	return kin;
}

async function townPage(
	db: DbOrTx,
	partyId: string,
	loaded: LoadedTown,
	families: Family[]
): Promise<TownPage> {
	return {
		town: renderSettlement(loaded.view, families),
		kin: await kinFor(db, partyId, loaded, families),
		savedId: loaded.row.id
	};
}

/** A saved town as the party sees it. */
export async function getTownPage(
	db: Db,
	campaign: Campaign,
	partyId: string,
	townId: string
): Promise<TownPage> {
	const families = await campaignFamilies(db, campaign.id);
	const loaded = await loadTown(db, campaign.id, townId, partyId);
	return townPage(db, partyId, loaded, families);
}

export interface TownSummary {
	id: string;
	name: string;
	tier: TierId;
	region: RegionId;
	population: number;
	fromBook: boolean;
	createdAt: Date;
	/** Its detailed shops' types, in order (for the families' emblems). */
	shopTypes: ShopType[];
	/** How much of it the party has seen. */
	progress: ReturnType<typeof townProgress>;
	/** The party is here now. */
	here: boolean;
}

/** The campaign's towns, the party's current one first, then newest first. */
export async function listTowns(
	db: DbOrTx,
	campaignId: string,
	party: { id: string; currentTownId: string | null }
): Promise<TownSummary[]> {
	// Postgres counts the shops, visits and rumours itself, so only a few numbers
	// per town come back rather than every keeper and rumour in the campaign.
	const rows = await db.$queryRaw<
		{
			id: string;
			name: string;
			tier: string;
			region: string;
			population: number;
			origin: string;
			createdAt: Date;
			shopTypes: string[] | null;
			visited: number;
			rumours: number;
			told: number;
		}[]
	>`
		SELECT t.id, t.name, t.tier, t.region, t.population, t.origin::text AS origin, t."createdAt",
			(SELECT array_agg(s.type ORDER BY s.position) FROM "Shop" s WHERE s."townId" = t.id) AS "shopTypes",
			(SELECT count(*)::int FROM "Shop" s
				JOIN "Keeper" k ON k."shopId" = s.id AND k."replacedAt" IS NULL
				JOIN "PartyKeeper" pk ON pk."keeperId" = k.id AND pk."partyId" = ${party.id}::uuid
					AND pk."metAt" IS NOT NULL
				WHERE s."townId" = t.id) AS visited,
			(SELECT count(*)::int FROM "Shop" s
				JOIN "Keeper" k ON k."shopId" = s.id AND k."replacedAt" IS NULL
				JOIN "Rumour" r ON r."keeperId" = k.id AND r."replacedAt" IS NULL
				WHERE s."townId" = t.id) AS rumours,
			(SELECT count(*)::int FROM "Shop" s
				JOIN "Keeper" k ON k."shopId" = s.id AND k."replacedAt" IS NULL
				JOIN "Rumour" r ON r."keeperId" = k.id AND r."replacedAt" IS NULL
				JOIN "PartyRumour" pr ON pr."rumourId" = r.id AND pr."partyId" = ${party.id}::uuid
				WHERE s."townId" = t.id) AS told
		FROM "Town" t
		WHERE t."campaignId" = ${campaignId}::uuid
		ORDER BY t."createdAt" DESC`;
	return rows
		.map((t) => {
			const shopTypes = (t.shopTypes ?? []) as ShopType[];
			return {
				id: t.id,
				name: t.name,
				tier: t.tier as TierId,
				region: t.region as RegionId,
				population: t.population,
				fromBook: t.origin === 'book',
				createdAt: t.createdAt,
				shopTypes,
				progress: {
					shops: shopTypes.length,
					visited: t.visited,
					rumours: t.rumours,
					told: t.told
				},
				here: t.id === party.currentTownId
			};
		})
		.sort((a, b) => Number(b.here) - Number(a.here));
}

/**
 * Every town in the campaign as the party sees it, names filled in: for the
 * Party and Rumors pages, which reuse the browser-only app's pure functions.
 */
export async function loadTownsForParty(
	db: DbOrTx,
	campaignId: string,
	partyId: string,
	families: Family[],
	/** Only these towns (the player view's: the ones the party knows). */
	townIds?: string[],
	/** "visited": stock only for shops the party has been to (all the player view shows). */
	{ stock = 'all' }: { stock?: 'all' | 'visited' } = {}
): Promise<Settlement[]> {
	const rows = (await db.town.findMany({
		where: { campaignId, ...(townIds && { id: { in: townIds } }) },
		orderBy: { createdAt: 'desc' },
		include: stock === 'visited' ? visitedStockInclude(partyId) : townInclude
	})) as TownWithShops[];
	const record = await partyRecord(db, partyId, rows);
	return rows.map((row) => renderSettlement(rowsToSettlement(row, record), families));
}

/** Like `townInclude`, but only the stock of shops whose current keeper the party has met. */
function visitedStockInclude(partyId: string) {
	return {
		shops: {
			orderBy: { position: 'asc' },
			include: {
				stock: {
					where: {
						shop: {
							keepers: {
								some: { replacedAt: null, parties: { some: { partyId, metAt: { not: null } } } }
							}
						}
					},
					orderBy: { position: 'asc' }
				},
				keepers: {
					where: { replacedAt: null },
					include: { rumours: { where: { replacedAt: null } } }
				}
			}
		}
	} satisfies Prisma.TownInclude;
}

export interface Placement {
	town: string;
	townId: string;
	keeper: string;
	shop: string;
	/** The party being looked at has heard it. */
	told: boolean;
}

/** Where each of the campaign's own rumours is being told now, by bank rumour id. */
export async function rumourPlacements(
	db: DbOrTx,
	campaignId: string,
	partyId: string,
	families: Family[]
): Promise<Record<string, Placement[]>> {
	const rows = await db.rumour.findMany({
		where: {
			campaignId,
			bankRumourId: { not: null },
			replacedAt: null,
			keeper: { replacedAt: null }
		},
		select: {
			bankRumourId: true,
			heardBy: { where: { partyId }, select: { partyId: true } },
			keeper: {
				select: {
					firstName: true,
					shop: { select: { name: true, town: { select: { id: true, name: true } } } }
				}
			}
		}
	});
	const out: Record<string, Placement[]> = {};
	for (const r of rows) {
		(out[r.bankRumourId!] ??= []).push({
			town: r.keeper.shop.town.name,
			townId: r.keeper.shop.town.id,
			keeper: r.keeper.firstName,
			shop: renderText(r.keeper.shop.name, families),
			told: r.heardBy.length > 0
		});
	}
	return out;
}

/** Saved towns with somewhere to keep the must-haves that lack at least one. */
export async function townsLackingMustHaves(
	db: DbOrTx,
	campaignId: string,
	mustHaves: { name: string }[]
): Promise<{ id: string; name: string }[]> {
	const wanted = mustHaves.map((m) => m.name.trim().toLowerCase()).filter(Boolean);
	if (!wanted.length) return [];
	const towns = await db.town.findMany({
		where: { campaignId, shops: { some: {} } },
		select: {
			id: true,
			name: true,
			shops: { select: { stock: { select: { name: true } } } }
		}
	});
	return towns
		.filter((t) => {
			const have = new Set(t.shops.flatMap((s) => s.stock.map((i) => i.name.toLowerCase())));
			return wanted.some((name) => !have.has(name));
		})
		.map(({ id, name }) => ({ id, name }));
}

/**
 * Everything a party has bought from each current keeper, by
 * `${townId}|${shopId}` (the app's shop id). Unlike the shop's sold count,
 * this is only this party's, and a restock doesn't clear it.
 */
export async function partyPurchases(
	db: DbOrTx,
	partyId: string
): Promise<Record<string, { name: string; count: number }[]>> {
	const rows = await db.purchase.findMany({
		where: { partyId, keeper: { replacedAt: null } },
		orderBy: { createdAt: 'asc' },
		select: {
			itemName: true,
			qty: true,
			shop: { select: { townId: true, type: true, slot: true } }
		}
	});
	const out: Record<string, { name: string; count: number }[]> = {};
	for (const row of rows) {
		const key = `${row.shop.townId}|${row.shop.type}-${row.shop.slot}`;
		const list = (out[key] ??= []);
		const item = list.find((i) => i.name === row.itemName);
		if (item) item.count += row.qty;
		else list.push({ name: row.itemName, count: row.qty });
	}
	return out;
}

/** Names of the campaign's towns, for linking rumours to towns already saved. */
export async function townNames(db: DbOrTx, campaignId: string) {
	return db.town.findMany({ where: { campaignId }, select: { id: true, name: true } });
}

// ── Building and saving ────────────────────────────────────────────────────

export interface SeedParams {
	seed: string;
	tier?: TierId;
	region?: RegionId;
	/** A typed-in name. Blank lets the generator name it. */
	name?: string;
	/** Content version from a shared link. Defaults to the newest. */
	version?: number;
}

/** Seed, size, region, name and version from a request, checked. */
export function seedParams(value: Record<string, unknown>): SeedParams {
	const seed = text(value.seed, 'seed', { max: 200, required: true });
	const params: SeedParams = { seed };
	if (value.tier) params.tier = oneOf(value.tier, TIER_IDS, 'size');
	if (value.region && value.region !== 'random') {
		params.region = oneOf(value.region, REGION_IDS, 'region');
	}
	const name = text(value.name, 'name', { max: 120 });
	if (name) params.name = name;
	if (value.version !== undefined && value.version !== null && value.version !== '') {
		params.version = normalizeVersion(value.version);
	}
	return params;
}

function buildSeedTown(campaign: Campaign, context: CampaignContext, params: SeedParams) {
	return generateSettlement({
		...context.input,
		seed: params.seed,
		tier: params.tier,
		region: params.region,
		name: params.name,
		contentVersion: params.version ?? CONTENT_VERSION,
		campaignId: campaign.id
	});
}

async function insertTown(tx: Tx, rows: TownRows) {
	await tx.town.create({ data: rows.town });
	await tx.shop.createMany({ data: rows.shops });
	await tx.keeper.createMany({ data: rows.keepers });
	await tx.rumour.createMany({ data: rows.rumours });
	await tx.stockItem.createMany({ data: rows.stock });
}

/**
 * The town a seed builds in this campaign: the saved copy if there is one,
 * otherwise a fresh one (not saved; `savedId` is null).
 */
export async function previewSeedTown(
	db: Db,
	campaign: Campaign,
	partyId: string,
	params: SeedParams
): Promise<TownPage> {
	const context = await campaignContext(db, campaign, { version: params.version });
	const town = buildSeedTown(campaign, context, params);
	const saved = await db.town.findUnique({
		where: { campaignId_lookupKey: { campaignId: campaign.id, lookupKey: town.id } },
		select: { id: true }
	});
	if (saved) return getTownPage(db, campaign, partyId, saved.id);
	return { town: renderSettlement(town, context.families), kin: {}, savedId: null };
}

/** Saves the town a seed builds (or finds it saved already). Returns its id. */
export async function saveSeedTown(
	db: Db,
	campaign: Campaign,
	params: SeedParams
): Promise<string> {
	return db.$transaction(async (tx) => {
		const context = await campaignContext(tx, campaign, { version: params.version });
		const town = buildSeedTown(campaign, context, params);
		const saved = await tx.town.findUnique({
			where: { campaignId_lookupKey: { campaignId: campaign.id, lookupKey: town.id } },
			select: { id: true }
		});
		if (saved) return saved.id;
		const rows = townToRows(stockedToday(town, campaign.calendar ? campaign.today : null), {
			campaignId: campaign.id,
			bankRumourIds: context.bankRumourIds
		});
		await insertTown(tx, rows);
		return rows.town.id;
	});
}

/** A town from a published adventure, checked from a request. Returns its id. */
export async function saveBookTown(db: Db, campaign: Campaign, value: unknown): Promise<string> {
	const input = record(value, 'town');
	const shops = (Array.isArray(input.shops) ? input.shops : []).slice(0, 200).map((s) => {
		const shop = record(s, 'shop');
		return {
			type: oneOf(shop.type, SHOP_TYPES, 'shop type'),
			name: text(shop.name, 'shop name', { max: 200 }) || undefined
		};
	});
	const population =
		input.population === undefined || input.population === null || input.population === ''
			? undefined
			: int(input.population, 'population', 1, 10_000_000);
	return db.$transaction(async (tx) => {
		const context = await campaignContext(tx, campaign);
		const town = generateBookTown({
			...context.input,
			name: text(input.name, 'town name', { max: 120 }) || 'Unnamed town',
			tier: oneOf(input.tier, TIER_IDS, 'size'),
			region: oneOf(input.region, REGION_IDS, 'region'),
			population,
			description: text(input.description, 'description', { max: 5000 }) || undefined,
			shops: shops.map((s) => ({
				...s,
				name: s.name && tokenizeText(s.name, context.families)
			})),
			campaignId: campaign.id
		});
		const rows = townToRows(stockedToday(town, campaign.calendar ? campaign.today : null), {
			campaignId: campaign.id,
			bankRumourIds: context.bankRumourIds
		});
		await insertTown(tx, rows);
		return rows.town.id;
	});
}

export async function deleteTown(db: DbOrTx, campaignId: string, townId: string) {
	const { count } = await db.town.deleteMany({ where: { id: townId, campaignId } });
	if (!count) error(404, 'No such town.');
}

// ── Changes ────────────────────────────────────────────────────────────────

/** A `TownOp` from a request, checked. */
export function parseOp(value: unknown): TownOp {
	const input = record(value, 'change');
	const shopId = () => text(input.shopId, 'shop', { max: 64, required: true });
	switch (input.op) {
		case 'rerollShop':
		case 'rerollRumour':
		case 'removeShop':
			return { op: input.op, shopId: shopId() };
		case 'restock':
			return input.shopId ? { op: 'restock', shopId: shopId() } : { op: 'restock' };
		case 'stockMustHaves':
			return { op: 'stockMustHaves' };
		case 'detailAnother':
			return { op: 'detailAnother', type: oneOf(input.type, SHOP_TYPES, 'shop type') };
		case 'addShop':
			return {
				op: 'addShop',
				type: oneOf(input.type, SHOP_TYPES, 'shop type'),
				name: text(input.name, 'shop name', { max: 200 })
			};
		case 'rename': {
			const patch = record(input.patch, 'name change');
			return {
				op: 'rename',
				shopId: shopId(),
				patch: {
					shopName: text(patch.shopName, 'shop name', { max: 200 }),
					firstName: text(patch.firstName, 'first name', { max: 100 }),
					...(patch.surname !== undefined && {
						surname: text(patch.surname, 'surname', { max: 100 })
					})
				}
			};
		}
		case 'editRumour': {
			const patch = record(input.patch, 'rumour change');
			return {
				op: 'editRumour',
				shopId: shopId(),
				patch: {
					...(patch.text !== undefined && { text: text(patch.text, 'rumour', { max: 2000 }) }),
					...(patch.truth !== undefined && { truth: oneOf(patch.truth, TRUTHS, 'truth') })
				}
			};
		}
		case 'addItem': {
			const item = record(input.item, 'item');
			const qty = int(item.qty, 'quantity', -1, 9999);
			return {
				op: 'addItem',
				shopId: shopId(),
				item: {
					name: text(item.name, 'item name', { max: 200, required: true }),
					category: text(item.category, 'category', { max: 100 }) || 'Other',
					price: num(item.price, 'price'),
					qty: qty === 0 ? 1 : qty,
					...(item.note ? { note: text(item.note, 'note', { max: 500 }) } : {}),
					...(item.rarity
						? {
								rarity: oneOf(
									item.rarity,
									['common', 'uncommon', 'rare', 'very rare'] as const,
									'rarity'
								)
							}
						: {})
				}
			};
		}
		case 'removeItem':
			return {
				op: 'removeItem',
				shopId: shopId(),
				name: text(input.name, 'item name', { max: 200, required: true })
			};
		case 'notes':
			return { op: 'notes', notes: text(input.notes, 'notes', { max: 20_000 }) };
		case 'holdRestocks':
			return { op: 'holdRestocks', value: bool(input.value, 'value') };
		case 'visited':
		case 'told':
			return { op: input.op, shopId: shopId(), value: bool(input.value, 'value') };
		case 'relation':
			return { op: 'relation', shopId: shopId(), value: oneOf(input.value, RELATIONS, 'standing') };
		case 'note':
			return { op: 'note', shopId: shopId(), value: text(input.value, 'note', { max: 5000 }) };
		case 'sell':
			return {
				op: 'sell',
				shopId: shopId(),
				item: text(input.item, 'item', { max: 200, required: true }),
				delta: int(input.delta, 'amount', -99, 99)
			};
		case 'order':
			return {
				op: 'order',
				shopId: shopId(),
				name: text(input.name, 'item', { max: 200, required: true }),
				action: oneOf(
					input.action,
					['order', 'collect', 'cancel', 'ready', 'delay'] as const,
					'order action'
				)
			};
		default:
			error(400, "That change isn't one the server knows.");
	}
}

/** Changes that build new keepers, rumours or shops, so they need the campaign's history. */
const MAKES_SOMETHING = new Set<TownOp['op']>([
	'rerollShop',
	'rerollRumour',
	'detailAnother',
	'addShop'
]);

/**
 * Changes that edit existing shops in place (no new keepers, rumours, shops or
 * stock lists), whose result is exactly what the database then holds.
 */
const KEEPS_SHAPE = new Set<TownOp['op']>([
	'visited',
	'told',
	'relation',
	'note',
	'sell',
	'notes',
	'holdRestocks',
	'editRumour',
	'rename',
	'addItem',
	'removeItem'
]);

/** The town after a change, and what the writer should know about it. */
interface Change {
	next: Settlement;
	/** This shop has a new keeper (and stock), not the same one renamed. */
	newKeeper?: string;
	/** This shop's keeper has a new rumour, not the same one reworded. */
	newRumour?: string;
	/** Shops that were restocked just now. */
	restocked?: string[];
}

function change(op: TownOp, view: Settlement, context: CampaignContext, clock?: Clock): Change {
	const { input, families } = context;
	if ('shopId' in op && op.shopId && !view.shops.some((s) => s.id === op.shopId)) {
		error(404, 'No such shop in this town.');
	}
	switch (op.op) {
		case 'rerollShop':
			return { next: rerollShop(view, op.shopId, input), newKeeper: op.shopId };
		case 'rerollRumour':
			return { next: rerollRumour(view, op.shopId, input), newRumour: op.shopId };
		case 'restock':
			return {
				next: restock(view, input, op.shopId),
				restocked: op.shopId ? [op.shopId] : view.shops.map((s) => s.id)
			};
		case 'stockMustHaves':
			return { next: stockMustHaves(view, input.mustHaves) };
		case 'detailAnother':
			return { next: detailAnotherShop(view, op.type, input) };
		case 'addShop':
			if (!view.fromBook) error(400, 'Only towns from a book can have shops added.');
			return {
				next: addBookShop(view, op.type, input, op.name && tokenizeText(op.name, families))
			};
		case 'removeShop':
			return { next: removeShop(view, op.shopId) };
		case 'rename':
			return {
				next: renameShop(view, op.shopId, {
					...op.patch,
					shopName: op.patch.shopName && tokenizeText(op.patch.shopName, families)
				})
			};
		case 'editRumour':
			return {
				next: editRumour(view, op.shopId, {
					...op.patch,
					...(op.patch.text && { text: tokenizeText(op.patch.text, families) })
				})
			};
		case 'addItem':
			// Prices are stored in whole copper pieces, so the answer uses the same.
			return {
				next: addStockItem(view, op.shopId, { ...op.item, price: toCp(op.item.price) / 100 })
			};
		case 'removeItem':
			return { next: removeStockItem(view, op.shopId, op.name) };
		case 'notes': {
			const next = { ...view, notes: op.notes || undefined };
			if (!next.notes) delete next.notes;
			return { next };
		}
		case 'holdRestocks': {
			const next: Settlement = { ...view, restockHeld: op.value };
			if (!op.value) delete next.restockHeld;
			return { next };
		}
		case 'visited':
			return { next: setVisited(view, op.shopId, op.value) };
		case 'told':
			return { next: setRumourTold(view, op.shopId, op.value) };
		case 'relation':
			return { next: setRelation(view, op.shopId, op.value) };
		case 'note':
			return { next: setNote(view, op.shopId, op.value) };
		case 'sell':
			return { next: sell(view, op.shopId, op.item, op.delta) };
		case 'order':
			return { next: setOrder(view, op.shopId, op.name, op.action, undefined, clock) };
	}
}

/**
 * Applies a change to a saved town as `partyId` sees it, and returns the town
 * afterwards. Runs in one transaction, so two changes at once can't mix.
 */
export async function applyTownOp(
	db: Db,
	campaign: Campaign,
	partyId: string,
	townId: string,
	op: TownOp
): Promise<TownPage> {
	return db.$transaction(async (tx) => {
		// One change to a town at a time: a second one waits here, then sees the first's result.
		await tx.$queryRaw`SELECT id FROM "Town" WHERE id = ${townId}::uuid FOR UPDATE`;
		const loaded = await loadTown(tx, campaign.id, townId, partyId);
		const context = await campaignContext(tx, campaign, {
			exceptTownId: townId,
			history: MAKES_SOMETHING.has(op.op)
		});
		const clock = clockOf(campaign, townId);
		const result = change(op, loaded.view, context, clock);
		await persistTown(tx, loaded, result, {
			partyId,
			context,
			standingPrices: campaign.standingPrices,
			today: clock?.today ?? null
		});
		// For changes that only edit what's there, the town is exactly what was just
		// written, so it isn't read back (tests check the two agree). Changes that add,
		// replace or restock shops are read back for the new rows.
		const after = KEEPS_SHAPE.has(op.op)
			? { ...loaded, view: result.next }
			: await loadTown(tx, campaign.id, townId, partyId);
		return townPage(tx, partyId, after, context.families);
	});
}

/** Applies the campaign's must-haves to every saved town. Returns how many changed. */
export async function stockMustHavesEverywhere(db: Db, campaign: Campaign): Promise<number> {
	const towns = await db.town.findMany({
		where: { campaignId: campaign.id },
		select: { id: true }
	});
	const party = await db.party.findFirstOrThrow({ where: { campaignId: campaign.id } });
	let changed = 0;
	for (const { id } of towns) {
		await db.$transaction(async (tx) => {
			const loaded = await loadTown(tx, campaign.id, id, party.id);
			const context = await campaignContext(tx, campaign, { exceptTownId: id });
			const next = stockMustHaves(loaded.view, context.input.mustHaves);
			if (next === loaded.view) return;
			changed++;
			await persistTown(
				tx,
				loaded,
				{ next },
				{
					partyId: party.id,
					context,
					standingPrices: campaign.standingPrices,
					today: campaign.calendar ? campaign.today : null
				}
			);
		});
	}
	return changed;
}

/**
 * Restocks the shops in a town last restocked on or before `dueBy`, as time
 * passes (see calendar.ts). `campaign.today` is the new date. Returns how
 * many shops it restocked.
 */
export async function restockDueShops(
	db: Db,
	campaign: Campaign,
	townId: string,
	dueBy: number
): Promise<number> {
	return db.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT id FROM "Town" WHERE id = ${townId}::uuid FOR UPDATE`;
		const party = await tx.party.findFirstOrThrow({ where: { campaignId: campaign.id } });
		const loaded = await loadTown(tx, campaign.id, townId, party.id);
		const due = loaded.view.shops
			.filter((s) => s.restockedDay !== undefined && s.restockedDay <= dueBy)
			.map((s) => s.id);
		if (!due.length) return 0;
		const context = await campaignContext(tx, campaign, { exceptTownId: townId, history: false });
		let next = loaded.view;
		for (const shopId of due) next = restock(next, context.input, shopId);
		await persistTown(
			tx,
			loaded,
			{ next, restocked: due },
			{
				partyId: party.id,
				context,
				standingPrices: campaign.standingPrices,
				today: campaign.today
			}
		);
		return due.length;
	});
}

// ── Writing what changed ───────────────────────────────────────────────────

interface PersistOptions {
	partyId: string;
	context: CampaignContext;
	standingPrices: boolean;
	/** The in-world day, when the campaign keeps a date: what the party did is dated with it. */
	today: number | null;
}

/** A shop's stock without what's been sold: what restocks and edits change. */
const shelves = (stock: StockItem[]) => stock.map(({ sold: _sold, ...item }) => item);

/**
 * Writes the difference between the town as loaded and `change.next`. Shops
 * are matched by their app id; the change says when a shop has a new keeper
 * or rumour rather than the same one edited.
 */
async function persistTown(tx: Tx, loaded: LoadedTown, result: Change, opts: PersistOptions) {
	const { row, view, refs } = loaded;
	const { next } = result;
	const now = new Date();
	const ids = { campaignId: row.campaignId, bankRumourIds: opts.context.bankRumourIds };

	const townData: Prisma.TownUpdateInput = {};
	if (!sameJson(next.shopTotals, view.shopTotals)) townData.shopTotals = json(next.shopTotals);
	if ((next.notes ?? null) !== (view.notes ?? null)) townData.dmNotes = next.notes ?? null;
	if (Boolean(next.restockHeld) !== Boolean(view.restockHeld)) {
		townData.restockHeld = Boolean(next.restockHeld);
	}
	const keys = usedKeys(next);
	if (!sameJson([...keys].sort(), [...row.contentKeys].sort())) townData.contentKeys = keys;
	if (Object.keys(townData).length) await tx.town.update({ where: { id: row.id }, data: townData });

	const kept = new Set(next.shops.map((s) => s.id));
	for (const shop of view.shops) {
		if (!kept.has(shop.id)) await tx.shop.delete({ where: { id: refs.get(shop.id)!.shopId } });
	}

	const before = new Map(view.shops.map((s) => [s.id, s]));
	for (const [position, shop] of next.shops.entries()) {
		const old = before.get(shop.id);
		if (!old) {
			const fresh = opts.today === null ? shop : { ...shop, restockedDay: opts.today };
			const rows = shopToRows(fresh, position, row.id, ids);
			await tx.shop.create({ data: rows.shop });
			await tx.keeper.create({ data: rows.keeper });
			if (rows.rumour) await tx.rumour.create({ data: rows.rumour });
			await tx.stockItem.createMany({ data: rows.stock });
			continue;
		}
		const ref = refs.get(shop.id)!;

		const shopData: Prisma.ShopUpdateInput = {};
		if (shop.name !== old.name) shopData.name = shop.name;
		if (Boolean(shop.fixedName) !== Boolean(old.fixedName)) shopData.nameFixed = !!shop.fixedName;
		if (position !== view.shops.indexOf(old)) shopData.position = position;
		if (!sameJson(shop.specialOrders.map(offer), old.specialOrders.map(offer))) {
			shopData.orderable = offersJson(shop);
		}
		if (result.restocked?.includes(shop.id)) {
			shopData.restockedAt = now;
			if (opts.today !== null) shopData.restockedDay = opts.today;
		}
		if (Object.keys(shopData).length) {
			await tx.shop.update({ where: { id: ref.shopId }, data: shopData });
		}

		if (result.newKeeper === shop.id) {
			// Someone new runs the shop. The old keeper stays on record if a party met them.
			await retireKeeper(tx, ref.keeperId, now);
			const keeper = keeperRow(shop.keeper, ref.shopId, ids);
			await tx.keeper.create({ data: keeper });
			if (shop.keeper.rumour) {
				await tx.rumour.create({ data: rumourRow(shop.keeper.rumour, keeper.id, ids) });
			}
			await replaceStock(tx, ref.shopId, shop.stock);
			continue;
		}

		await updateKeeper(tx, ref.keeperId, old.keeper, shop.keeper);
		await updateRumour(tx, ref, old.keeper.rumour, shop.keeper.rumour, {
			fresh: result.newRumour === shop.id,
			now,
			ids
		});
		const restocked = !sameJson(shelves(old.stock), shelves(shop.stock));
		if (restocked) await replaceStock(tx, ref.shopId, shop.stock);
		await writeParty(tx, ref, old, shop, { ...opts, restocked, now, townId: row.id });
	}
}

const offer = (o: ShopView['specialOrders'][number]) => ({
	name: o.name,
	price: o.price,
	wait: o.wait
});

/** A replaced keeper is kept only if a party met them or traded with them. */
async function retireKeeper(tx: Tx, keeperId: string, now: Date) {
	const known =
		(await tx.partyKeeper.count({ where: { keeperId, metAt: { not: null } } })) +
		(await tx.purchase.count({ where: { keeperId } })) +
		(await tx.specialOrder.count({ where: { keeperId } }));
	if (known) await tx.keeper.update({ where: { id: keeperId }, data: { replacedAt: now } });
	else await tx.keeper.delete({ where: { id: keeperId } });
}

/** A replaced rumour is kept only if a party heard it. */
async function retireRumour(tx: Tx, rumourId: string, now: Date) {
	const heard = await tx.partyRumour.count({ where: { rumourId } });
	if (heard) await tx.rumour.update({ where: { id: rumourId }, data: { replacedAt: now } });
	else await tx.rumour.delete({ where: { id: rumourId } });
}

async function updateKeeper(tx: Tx, keeperId: string, old: Shopkeeper, keeper: Shopkeeper) {
	const data: Prisma.KeeperUpdateInput = {};
	if (keeper.firstName !== old.firstName) data.firstName = keeper.firstName;
	if ((keeper.surname ?? null) !== (old.surname ?? null)) data.surname = keeper.surname ?? null;
	if (keeper.age !== old.age) data.age = keeper.age;
	if (keeper.greeting !== old.greeting) data.greeting = keeper.greeting;
	if (!sameJson(keeper.quirks, old.quirks)) data.quirks = keeper.quirks;
	if (!sameJson(keeper.quirkKeys ?? [], old.quirkKeys ?? []))
		data.quirkKeys = keeper.quirkKeys ?? [];
	if (!sameJson(keeper.bargaining, old.bargaining)) {
		data.bargaining = keeper.bargaining.label;
		data.bargainMod = keeper.bargaining.modifier;
	}
	if (Object.keys(data).length) await tx.keeper.update({ where: { id: keeperId }, data });
}

async function updateRumour(
	tx: Tx,
	ref: ShopRef,
	old: RumourView | undefined,
	rumour: RumourView | undefined,
	opts: { fresh: boolean; now: Date; ids: { campaignId: string; bankRumourIds: Set<string> } }
) {
	if (opts.fresh || !rumour) {
		if (ref.rumourId && (opts.fresh || old)) await retireRumour(tx, ref.rumourId, opts.now);
		if (rumour) await tx.rumour.create({ data: rumourRow(rumour, ref.keeperId, opts.ids) });
		return;
	}
	if (!old || !ref.rumourId) {
		await tx.rumour.create({ data: rumourRow(rumour, ref.keeperId, opts.ids) });
		return;
	}
	const data: Prisma.RumourUpdateInput = {};
	if (rumour.text !== old.text) data.text = rumour.text;
	if (rumour.truth !== old.truth) data.truth = TRUTH_TO_DB[rumour.truth];
	if (Boolean(rumour.edited) !== Boolean(old.edited)) data.edited = Boolean(rumour.edited);
	if (Object.keys(data).length) await tx.rumour.update({ where: { id: ref.rumourId }, data });
}

async function replaceStock(tx: Tx, shopId: string, stock: StockItem[]) {
	await tx.stockItem.deleteMany({ where: { shopId } });
	await tx.stockItem.createMany({ data: stockRows(stock, shopId) });
}

/** What the party did at one shop: met the keeper, standing, notes, rumours, purchases, orders. */
async function writeParty(
	tx: Tx,
	ref: ShopRef,
	old: ShopView,
	shop: ShopView,
	opts: PersistOptions & { restocked: boolean; now: Date; townId: string }
) {
	const { partyId, now } = opts;
	const keeperId = ref.keeperId;

	if (
		Boolean(old.visited) !== Boolean(shop.visited) ||
		old.keeper.relation !== shop.keeper.relation ||
		(old.keeper.note ?? '') !== (shop.keeper.note ?? '')
	) {
		const where = { partyId_keeperId: { partyId, keeperId } };
		const existing = await tx.partyKeeper.findUnique({ where });
		const data = {
			metAt: shop.visited ? (existing?.metAt ?? now) : null,
			metDay: shop.visited ? (existing?.metAt ? existing.metDay : opts.today) : null,
			standing: shop.keeper.relation ?? null,
			note: shop.keeper.note ?? null
		};
		await tx.partyKeeper.upsert({ where, create: { partyId, keeperId, ...data }, update: data });
	}

	const told = Boolean(shop.keeper.rumour?.told);
	if (ref.rumourId && Boolean(old.keeper.rumour?.told) !== told) {
		const where = { partyId_rumourId: { partyId, rumourId: ref.rumourId } };
		if (told) {
			await tx.partyRumour.upsert({
				where,
				create: { ...where.partyId_rumourId, heardDay: opts.today },
				update: {}
			});
		} else await tx.partyRumour.deleteMany({ where: { partyId, rumourId: ref.rumourId } });
	}

	// Purchases. A restock or stock edit resets what's sold; that's not the party un-buying.
	if (!opts.restocked) {
		const { factor } = partyPrices(shop, opts.standingPrices);
		for (const item of shop.stock) {
			const was = old.stock.find((i) => i.name === item.name)?.sold ?? 0;
			const delta = (item.sold ?? 0) - was;
			if (!delta) continue;
			await tx.stockItem.updateMany({
				where: { shopId: ref.shopId, name: item.name },
				data: { sold: item.sold ?? 0 }
			});
			if (delta > 0) {
				await tx.purchase.create({
					data: {
						partyId,
						shopId: ref.shopId,
						keeperId,
						itemName: item.name,
						qty: delta,
						unitPriceCp: toCp(item.price * factor),
						day: opts.today
					}
				});
			} else {
				await unbuy(tx, partyId, ref.shopId, item.name, -delta);
			}
		}
	}

	for (const o of shop.specialOrders) {
		const was = old.specialOrders.find((w) => w.name === o.name)?.order;
		const now_ = o.order;
		if (sameJson(was, now_)) continue;
		const waiting = { partyId, keeperId, itemName: o.name, collectedAt: null };
		if (now_ && !now_.collected && (!was || was.collected)) {
			await tx.specialOrder.create({
				data: {
					partyId,
					shopId: ref.shopId,
					keeperId,
					itemName: o.name,
					priceCp: toCp(o.price),
					wait: o.wait,
					placedDay: now_.placedDay ?? null,
					readyDay: now_.readyDay ?? null
				}
			});
		} else if (now_?.collected && was && !was.collected) {
			const order = await tx.specialOrder.findFirst({
				where: waiting,
				orderBy: { placedAt: 'desc' }
			});
			if (order) {
				await tx.specialOrder.update({
					where: { id: order.id },
					data: { collectedAt: now, collectedDay: opts.today }
				});
			}
		} else if (now_ && was && !now_.collected && now_.readyDay !== was.readyDay) {
			// Arrived early, or held up.
			await tx.specialOrder.updateMany({
				where: waiting,
				data: { readyDay: now_.readyDay ?? null }
			});
		} else if (!now_ && was && !was.collected) {
			const order = await tx.specialOrder.findFirst({
				where: waiting,
				orderBy: { placedAt: 'desc' }
			});
			if (order) await tx.specialOrder.delete({ where: { id: order.id } });
		}
	}

	// Doing anything at a shop means the party knows the town.
	if (shop.visited) {
		await tx.partyTown.upsert({
			where: { partyId_townId: { partyId, townId: opts.townId } },
			create: { partyId, townId: opts.townId },
			update: {}
		});
	}
}

/** The DM undid a sale: take it off the party's latest purchases of the item. */
async function unbuy(tx: Tx, partyId: string, shopId: string, itemName: string, qty: number) {
	const purchases = await tx.purchase.findMany({
		where: { partyId, shopId, itemName },
		orderBy: { createdAt: 'desc' }
	});
	let left = qty;
	for (const p of purchases) {
		if (left <= 0) break;
		if (p.qty <= left) {
			await tx.purchase.delete({ where: { id: p.id } });
			left -= p.qty;
		} else {
			await tx.purchase.update({ where: { id: p.id }, data: { qty: p.qty - left } });
			left = 0;
		}
	}
}
