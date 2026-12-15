import { error } from '@sveltejs/kit';
import { getCalendar, upcoming } from '#lib/calendar.ts';
import { keeperName } from '#lib/edit.ts';
import { familyForShop } from '#lib/generator.ts';
import { fromCp, roundPrice } from '#lib/money.ts';
import type {
	PlayerClock,
	PlayerLists,
	PlayerShop,
	PlayerTown,
	PlayerUpdate,
	PlayerView
} from '#lib/playerview.ts';
import { renderText } from '#lib/render.ts';
import { partyPrices } from '#lib/tracking.ts';
import type { Family, FamilyRole, Relation, Shop, ShopType, TierId, RegionId } from '#lib/types.ts';
import { listEvents, listJournal } from './calendar.ts';
import { campaignFamilies, requireParty } from './campaigns.ts';
import type { Db, DbOrTx } from './db.ts';
import { campaignTopic } from './realtime.ts';
import { shopKey } from './rows.ts';

/*
 * The player link: one per party, a long random token in the URL. Anyone with
 * it sees what that party knows, and nothing else.
 *
 * Everything here is read with its own narrow queries and built from scratch
 * for players, rather than trimmed from the DM's data: a field added to towns
 * later can't leak by accident, and a refresh reads only what players see
 * (shops the party has been to, not every shop in every town).
 */

/** A new unguessable token: 24 random bytes, URL-safe. */
function newToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(24));
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}

/**
 * How long a player link stays open once it's made or reopened: a long
 * session. Closed, the same link works again when the DM reopens it, so
 * players keep their bookmark; it just can't be watched between sessions,
 * and pages left open stop listening.
 */
export const LINK_HOURS = 12;
const closesAt = () => new Date(Date.now() + LINK_HOURS * 60 * 60 * 1000);

/** Makes (or replaces, cutting off the old one) a party's player link, open for LINK_HOURS. */
export async function newPlayerLink(db: DbOrTx, campaignId: string, partyId: string) {
	await requireParty(db, campaignId, partyId);
	const token = newToken();
	await db.party.update({
		where: { id: partyId },
		data: { playerToken: token, playerLinkExpiresAt: closesAt() }
	});
	return token;
}

/** Opens a party's player link for another LINK_HOURS from now: the same link, or a new one if it had none. */
export async function reopenPlayerLink(db: DbOrTx, campaignId: string, partyId: string) {
	const party = await requireParty(db, campaignId, partyId);
	if (!party.playerToken) return newPlayerLink(db, campaignId, partyId);
	await db.party.update({ where: { id: partyId }, data: { playerLinkExpiresAt: closesAt() } });
	return party.playerToken;
}

/** Turns a party's player link off for good: reopening makes a new one. */
export async function closePlayerLink(db: DbOrTx, campaignId: string, partyId: string) {
	await requireParty(db, campaignId, partyId);
	await db.party.update({
		where: { id: partyId },
		data: { playerToken: null, playerLinkExpiresAt: null }
	});
}

type LinkedParty = Awaited<ReturnType<typeof partyByToken>>;

/**
 * The party a player link belongs to. A wrong or turned-off link is a 404; one
 * that's closed until the DM reopens it is a 410, which open pages take as
 * their cue to stop.
 */
async function partyByToken(db: Db, token: string) {
	const party = token
		? await db.party.findUnique({
				where: { playerToken: token },
				select: {
					id: true,
					name: true,
					campaignId: true,
					currentTownId: true,
					playerLinkExpiresAt: true,
					campaign: { select: { name: true, standingPrices: true, calendar: true, today: true } }
				}
			})
		: null;
	if (!party) error(404, "This player link isn't in use. Ask your DM for the current one.");
	const closes = party.playerLinkExpiresAt;
	if (!closes || closes.getTime() <= Date.now()) error(410, CLOSED);
	return { ...party, closesAt: closes };
}

/** What players see when their link is closed. */
export const CLOSED =
	'This link is closed for now. Ask your DM to reopen it, then reload this page.';

/** Towns the party knows: ones it has been told about or done anything in, and where it is. */
async function knownTownIds(db: Db, party: LinkedParty): Promise<Set<string>> {
	const known = await db.partyTown.findMany({
		where: { partyId: party.id },
		select: { townId: true }
	});
	const ids = new Set(known.map((k) => k.townId));
	if (party.currentTownId) ids.add(party.currentTownId);
	return ids;
}

/** What a keeper the party has met charges it, compared with the list price. */
function priceFactor(standing: Relation | null, bargaining: string, standingPrices: boolean) {
	const shop = {
		visited: true,
		keeper: { relation: standing ?? undefined, bargaining: { label: bargaining, modifier: 0 } }
	} as unknown as Shop;
	return partyPrices(shop, standingPrices).factor;
}

const price = (cp: number, factor: number) => roundPrice(fromCp(cp) * factor);

/** The towns, with only the shops whose current keeper the party has met. */
async function playerTowns(
	db: Db,
	party: LinkedParty,
	families: Family[],
	townIds: string[]
): Promise<PlayerTown[]> {
	if (!townIds.length) return [];
	const towns = await db.town.findMany({
		where: { id: { in: townIds }, campaignId: party.campaignId },
		orderBy: { createdAt: 'desc' },
		select: {
			id: true,
			name: true,
			tier: true,
			region: true,
			population: true,
			description: true,
			shopTotals: true
		}
	});
	const met = await db.partyKeeper.findMany({
		where: {
			partyId: party.id,
			metAt: { not: null },
			keeper: { replacedAt: null, shop: { townId: { in: townIds } } }
		},
		select: {
			standing: true,
			keeper: {
				select: {
					firstName: true,
					surname: true,
					familyRole: true,
					greeting: true,
					bargaining: true,
					shop: {
						select: {
							townId: true,
							type: true,
							slot: true,
							position: true,
							name: true,
							orderable: true,
							stock: {
								orderBy: { position: 'asc' },
								select: {
									name: true,
									category: true,
									priceCp: true,
									qty: true,
									sold: true,
									note: true,
									rarity: true
								}
							}
						}
					}
				}
			}
		}
	});

	const shops = new Map<string, (PlayerShop & { position: number })[]>();
	for (const { standing, keeper } of met) {
		const { shop } = keeper;
		const family = families.find((f) => f.id === (keeper.familyRole as FamilyRole))!;
		const factor = priceFactor(standing, keeper.bargaining, party.campaign.standingPrices);
		const offers = shop.orderable as unknown as { name: string; priceCp: number; wait: string }[];
		const list = shops.get(shop.townId) ?? [];
		list.push({
			position: shop.position,
			id: shopKey(shop.type, shop.slot),
			type: shop.type as ShopType,
			name: renderText(shop.name, families),
			keeper: keeperName(
				{ firstName: keeper.firstName, surname: keeper.surname ?? undefined },
				family
			),
			family: {
				name: renderText(family.groupName, families),
				emblem: family.emblem,
				color: family.color
			},
			greeting: renderText(keeper.greeting, families),
			standing: standing ?? 'neutral',
			stock: shop.stock
				.map((item) => ({ item, left: item.qty === null ? -1 : Math.max(0, item.qty - item.sold) }))
				.filter(({ left }) => left !== 0)
				.map(({ item, left }) => ({
					name: item.name,
					category: item.category,
					price: price(item.priceCp, factor),
					left,
					...(item.note && { note: item.note }),
					...(item.rarity && { rarity: item.rarity as PlayerShop['stock'][number]['rarity'] })
				})),
			orderable: offers.map((o) => ({
				name: o.name,
				price: price(o.priceCp, factor),
				wait: o.wait
			}))
		});
		shops.set(shop.townId, list);
	}

	return towns.map((town) => ({
		id: town.id,
		name: town.name,
		tier: town.tier as TierId,
		region: town.region as RegionId,
		population: town.population,
		...(town.description && { description: town.description }),
		shops: (shops.get(town.id) ?? [])
			.sort((a, b) => a.position - b.position)
			.map(({ position: _position, ...shop }) => shop),
		shopTotals: town.shopTotals as PlayerTown['shopTotals']
	}));
}

/** How many days ahead "Coming up" looks. */
const UPCOMING_DAYS = 45;

/** The date, what's coming up and the journal, as players see them. */
async function playerClock(
	db: Db,
	party: LinkedParty,
	known: Set<string>
): Promise<PlayerClock | null> {
	const { calendar, today } = party.campaign;
	if (!calendar || today === null) return null;
	const cal = getCalendar(calendar);
	const events = (await listEvents(db, party.campaignId, { playersOnly: true })).filter(
		(e) => !e.townId || known.has(e.townId)
	);
	const soon = upcoming(cal, events, today, UPCOMING_DAYS).flatMap((d) => [
		...(d.festival ? [{ day: d.day, title: d.festival, festival: true as const }] : []),
		...d.events.map((e) => ({ day: d.day, title: e.title, ...(e.town && { town: e.town }) }))
	]);
	const journal = await listJournal(db, party.campaignId, party.id, { playersOnly: true });
	return {
		calendar: cal.id,
		today,
		upcoming: soon,
		journal: journal.reverse().map((j) => ({ day: j.day, town: j.town, text: j.text }))
	};
}

/** Rumours heard (newest first), orders waiting, everything bought, and the date. */
async function playerLists(
	db: Db,
	party: LinkedParty,
	families: Family[],
	known: Set<string>
): Promise<PlayerLists> {
	const heard = await db.partyRumour.findMany({
		where: { partyId: party.id },
		orderBy: { heardAt: 'desc' },
		select: {
			rumour: {
				select: {
					text: true,
					keeper: {
						select: {
							firstName: true,
							shop: { select: { name: true, town: { select: { id: true, name: true } } } }
						}
					}
				}
			}
		}
	});
	const orders = await db.specialOrder.findMany({
		where: { partyId: party.id, collectedAt: null },
		orderBy: { placedAt: 'asc' },
		select: {
			itemName: true,
			priceCp: true,
			wait: true,
			placedAt: true,
			readyDay: true,
			keeper: {
				select: {
					bargaining: true,
					parties: { where: { partyId: party.id }, select: { standing: true } }
				}
			},
			shop: { select: { name: true, town: { select: { name: true } } } }
		}
	});
	const purchases = await db.purchase.findMany({
		where: { partyId: party.id },
		orderBy: { createdAt: 'asc' },
		select: {
			itemName: true,
			qty: true,
			shopId: true,
			shop: { select: { name: true, town: { select: { name: true } } } }
		}
	});

	const bought = new Map<string, PlayerView['bought'][number]>();
	for (const p of purchases) {
		const entry = bought.get(p.shopId) ?? {
			shop: renderText(p.shop.name, families),
			town: p.shop.town.name,
			items: []
		};
		const item = entry.items.find((i) => i.name === p.itemName);
		if (item) item.count += p.qty;
		else entry.items.push({ name: p.itemName, count: p.qty });
		bought.set(p.shopId, entry);
	}

	return {
		closesAt: party.closesAt.toISOString(),
		hereId: party.currentTownId,
		heard: heard.map(({ rumour }) => ({
			text: renderText(rumour.text, families),
			keeper: rumour.keeper.firstName,
			shop: renderText(rumour.keeper.shop.name, families),
			town: rumour.keeper.shop.town.name,
			townId: rumour.keeper.shop.town.id
		})),
		orders: orders.map((o) => ({
			item: o.itemName,
			price: price(
				o.priceCp,
				priceFactor(
					o.keeper.parties[0]?.standing ?? null,
					o.keeper.bargaining,
					party.campaign.standingPrices
				)
			),
			wait: o.wait,
			at: o.placedAt.toISOString().slice(0, 10),
			shop: renderText(o.shop.name, families),
			town: o.shop.town.name,
			...(o.readyDay !== null && { readyDay: o.readyDay })
		})),
		bought: [...bought.values()],
		clock: await playerClock(db, party, known)
	};
}

/** Everything the party with this player link knows. */
export async function playerView(db: Db, token: string): Promise<PlayerView> {
	const party = await partyByToken(db, token);
	const families = await campaignFamilies(db, party.campaignId);
	const known = await knownTownIds(db, party);
	return {
		campaign: party.campaign.name,
		party: party.name,
		topic: campaignTopic(party.campaignId),
		towns: await playerTowns(db, party, families, [...known]),
		...(await playerLists(db, party, families, known))
	};
}

/**
 * One town again after a change there, with the lists. A town the party
 * doesn't know comes back as `{ town: null }` after one small query.
 */
export async function playerUpdate(db: Db, token: string, townId: string): Promise<PlayerUpdate> {
	const party = await partyByToken(db, token);
	const known = await knownTownIds(db, party);
	if (!known.has(townId)) return { town: null };
	const families = await campaignFamilies(db, party.campaignId);
	const [town] = await playerTowns(db, party, families, [townId]);
	if (!town) return { town: null };
	return { town, ...(await playerLists(db, party, families, known)) };
}

/**
 * Remembers answers for a short while, keyed by the change that prompted
 * them: when a change pings five players at once, the first one's request
 * reads the database and the rest share its answer.
 */
const recent = new Map<string, { at: number; answer: Promise<unknown> }>();
const KEEP_MS = 30_000;

export function shared<T>(key: string, work: () => Promise<T>): Promise<T> {
	const now = Date.now();
	const hit = recent.get(key);
	if (hit && now - hit.at < KEEP_MS) return hit.answer as Promise<T>;
	if (recent.size > 500) {
		for (const [k, v] of recent) if (now - v.at >= KEEP_MS) recent.delete(k);
	}
	const answer = work();
	recent.set(key, { at: now, answer });
	// A failure isn't kept: the next request tries again.
	answer.catch(() => recent.delete(key));
	return answer;
}
