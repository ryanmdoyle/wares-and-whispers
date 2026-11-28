import { error } from '@sveltejs/kit';
import { CUSTOM_RUMOUR_PREFIX } from '#lib/content/keys.ts';
import { CONTENT_VERSION, normalizeVersion } from '#lib/content/versioned.ts';
import { defaultFamiliesAt } from '#lib/data/families.ts';
import { hashString } from '#lib/hash.ts';
import { tokenizeFamily, tokenizeSettlement, tokenizeText } from '#lib/render.ts';
import type { CustomRumour, Family, FamilyRole, MustHave, Settlement } from '#lib/types.ts';
import { createCampaign, setMustHaves, updateCampaign } from './campaigns.ts';
import type { Db } from './db.ts';
import { uuid7 } from './ids.ts';
import { partyRows, TRUTH_TO_DB, townToRows } from './rows.ts';
import { FAMILY_ROLES, REGION_IDS, SHOP_TYPES, TIER_IDS, TRUTHS } from './validate.ts';

/*
 * Bringing a backup from the browser-only app (Saved towns → Export) into an
 * account. Each campaign in the file becomes a new campaign with one party
 * holding everything the party did; nothing already in the account changes.
 * Surnames are turned into placeholders on the way in (render.ts).
 */

export interface ImportResult {
	campaigns: { id: string; name: string; towns: number }[];
	/** Towns that couldn't be read, and why. */
	skipped: { name: string; reason: string }[];
}

/** What the browser-only app saved for a campaign. */
interface OldCampaign {
	id: string;
	name: string;
	families?: Partial<Record<FamilyRole, Family>>;
	avoidRepeats?: boolean;
	rumours?: CustomRumour[];
	rumourMode?: 'first' | 'mix' | 'only';
	standingPrices?: boolean;
	partyTownId?: string;
	mustHaves?: MustHave[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Why a saved town can't be imported, or nothing if it can. */
export function townProblem(value: unknown): string | undefined {
	if (!isObject(value)) return 'not a town';
	const t = value;
	if (!isString(t.seed) || !isString(t.name) || !isString(t.createdAt))
		return 'missing its seed or name';
	if (!TIER_IDS.includes(t.tier as never)) return 'unknown size';
	if (t.region !== undefined && !REGION_IDS.includes(t.region as never)) return 'unknown region';
	if (!isNumber(t.population) || !Array.isArray(t.shops) || !isObject(t.shopTotals)) {
		return 'missing its shops';
	}
	if (!Array.isArray(t.trades)) return 'missing its trades';
	const ids = new Set<string>();
	for (const s of t.shops) {
		if (!isObject(s) || !isString(s.id) || !/^[a-z]+-\d+$/.test(s.id) || ids.has(s.id)) {
			return 'a shop without a usable id';
		}
		ids.add(s.id);
		if (!SHOP_TYPES.includes(s.type as never) || !isString(s.name))
			return 'an unknown kind of shop';
		const k = s.keeper;
		if (
			!isObject(k) ||
			!FAMILY_ROLES.includes(k.familyId as never) ||
			!isString(k.firstName) ||
			!isString(k.age) ||
			!isString(k.greeting) ||
			!Array.isArray(k.quirks) ||
			!k.quirks.every(isString) ||
			!isObject(k.bargaining) ||
			!isString(k.bargaining.label) ||
			!isNumber(k.bargaining.modifier)
		) {
			return `a shopkeeper the app can't read (${s.name})`;
		}
		if (k.rumour !== undefined) {
			const r = k.rumour;
			if (!isObject(r) || !isString(r.text) || !TRUTHS.includes(r.truth as never)) {
				return `a rumour the app can't read (${s.name})`;
			}
		}
		const stockOk =
			Array.isArray(s.stock) &&
			s.stock.every(
				(i) =>
					isObject(i) &&
					isString(i.name) &&
					isString(i.category) &&
					isNumber(i.price) &&
					isNumber(i.qty)
			);
		const ordersOk =
			Array.isArray(s.specialOrders) &&
			s.specialOrders.every(
				(o) => isObject(o) && isString(o.name) && isNumber(o.price) && isString(o.wait)
			);
		if (!stockOk || !ordersOk) return `stock the app can't read (${s.name})`;
	}
	return undefined;
}

/**
 * The key a rebuilt seed link looks a town up by in its new campaign. Typed-in
 * names aren't recorded in old saves, so this assumes there wasn't one.
 */
function lookupKey(campaignId: string, town: Settlement): string {
	const parts = town.fromBook
		? [campaignId, 'book', town.name, town.seed]
		: [campaignId, town.seed, town.contentVersion ?? 1, town.tier, town.region ?? 'heartland', ''];
	return hashString(parts.join('|')).toString(36);
}

/** The backup's campaigns, or one made up for a backup from before campaigns existed. */
function campaignsIn(
	data: Record<string, unknown>,
	towns: Record<string, unknown>[]
): OldCampaign[] {
	if (Array.isArray(data.campaigns)) {
		return data.campaigns.filter(
			(c): c is OldCampaign => isObject(c) && isString(c.id) && isString(c.name)
		);
	}
	// Before campaigns, families were saved as a list next to the towns.
	const families: OldCampaign['families'] = {};
	if (Array.isArray(data.families)) {
		for (const f of data.families) {
			if (isObject(f) && FAMILY_ROLES.includes(f.id as never)) {
				families[f.id as FamilyRole] = f as unknown as Family;
			}
		}
	}
	const id = 'imported';
	for (const t of towns) t.campaignId = id;
	return [{ id, name: 'Imported campaign', families }];
}

/** Imports a backup file's contents for `userId`. */
export async function importBackup(db: Db, userId: string, data: unknown): Promise<ImportResult> {
	if (!isObject(data) || !Array.isArray(data.towns)) {
		error(400, "That doesn't look like a Wares & Whispers backup.");
	}
	const towns = data.towns.filter(isObject);
	const result: ImportResult = { campaigns: [], skipped: [] };

	for (const old of campaignsIn(data, towns)) {
		const campaign = await createCampaign(db, userId, old.name);
		await updateCampaign(db, campaign.id, {
			avoidRepeats: old.avoidRepeats ?? true,
			rumourMode: old.rumourMode ?? 'first',
			standingPrices: old.standingPrices ?? true
		});
		const settings = { ...campaign, standingPrices: old.standingPrices ?? true };

		// Families, with their surnames in their own text turned into placeholders.
		const builtIns = defaultFamiliesAt(CONTENT_VERSION);
		const families = builtIns.map((def) => ({
			...def,
			...(old.families?.[def.id] ?? {}),
			id: def.id
		}));
		const custom = families.filter((f) => old.families?.[f.id]);
		if (custom.length) {
			await db.familyOverride.createMany({
				data: custom.map((f) => ({
					campaignId: campaign.id,
					role: f.id,
					data: tokenizeFamily(f, families) as unknown as object
				}))
			});
		}

		// The rumour bank gets new ids; placed rumours follow them.
		const bankIds = new Map<string, string>();
		const bank = (old.rumours ?? []).filter(
			(r) => isObject(r) && isString(r.id) && isString(r.text) && TRUTHS.includes(r.truth)
		);
		if (bank.length) {
			await db.bankRumour.createMany({
				data: bank.map((r, position) => {
					const id = uuid7();
					bankIds.set(r.id, id);
					return {
						id,
						campaignId: campaign.id,
						text: tokenizeText(r.text, families),
						truth: TRUTH_TO_DB[r.truth],
						roles: (r.roles ?? []).filter((role) => FAMILY_ROLES.includes(role)),
						position
					};
				})
			});
		}

		if (old.mustHaves?.length) {
			await setMustHaves(
				db,
				campaign.id,
				old.mustHaves.filter((m) => isObject(m) && isString(m.name) && m.name.trim())
			);
		}

		const party = await db.party.findFirstOrThrow({ where: { campaignId: campaign.id } });
		let count = 0;
		for (const value of towns.filter((t) => t.campaignId === old.id)) {
			const problem = townProblem(value);
			if (problem) {
				result.skipped.push({
					name: isString(value.name) ? value.name : 'A town',
					reason: problem
				});
				continue;
			}
			const town = withBankIds(
				tokenizeSettlement(
					{
						...(value as unknown as Settlement),
						contentVersion: normalizeVersion(
							(value as { contentVersion?: number }).contentVersion ?? 1
						)
					},
					families
				),
				bankIds
			);
			const here = value.id === old.partyTownId;
			const rows = townToRows(
				{ ...town, id: lookupKey(campaign.id, town) },
				{ campaignId: campaign.id, bankRumourIds: new Set(bankIds.values()) }
			);
			const record = partyRows(town, rows, {
				partyId: party.id,
				standingPrices: settings.standingPrices,
				here
			});
			await db.$transaction(async (tx) => {
				await tx.town.create({ data: rows.town });
				await tx.shop.createMany({ data: rows.shops });
				await tx.keeper.createMany({ data: rows.keepers });
				await tx.rumour.createMany({ data: rows.rumours });
				await tx.stockItem.createMany({ data: rows.stock });
				if (record.town) await tx.partyTown.create({ data: record.town });
				await tx.partyKeeper.createMany({ data: record.keepers });
				await tx.partyRumour.createMany({ data: record.rumours });
				await tx.purchase.createMany({ data: record.purchases });
				await tx.specialOrder.createMany({ data: record.orders });
				if (here) {
					await tx.party.update({ where: { id: party.id }, data: { currentTownId: rows.town.id } });
				}
			});
			count++;
		}
		result.campaigns.push({ id: campaign.id, name: campaign.name, towns: count });
	}
	return result;
}

/** Points rumours from the old rumour bank at the new bank's ids. */
function withBankIds(town: Settlement, bankIds: Map<string, string>): Settlement {
	return {
		...town,
		shops: town.shops.map((shop) => {
			const key = shop.keeper.rumour?.key;
			if (!key?.startsWith(CUSTOM_RUMOUR_PREFIX)) return shop;
			const id = bankIds.get(key.slice(CUSTOM_RUMOUR_PREFIX.length));
			if (!id) return shop;
			return {
				...shop,
				keeper: {
					...shop.keeper,
					rumour: { ...shop.keeper.rumour!, key: `${CUSTOM_RUMOUR_PREFIX}${id}` }
				}
			};
		})
	};
}
