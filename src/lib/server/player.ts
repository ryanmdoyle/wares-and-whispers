import { error } from '@sveltejs/kit';
import { keeperName } from '#lib/edit.ts';
import { familyForShop } from '#lib/generator.ts';
import { roundPrice } from '#lib/money.ts';
import { heardRumours, pendingOrders } from '#lib/party.ts';
import type { PlayerShop, PlayerTown, PlayerView } from '#lib/playerview.ts';
import { partyPrices, relationOf, remaining } from '#lib/tracking.ts';
import type { Family, Settlement, Shop } from '#lib/types.ts';
import { campaignFamilies, requireParty } from './campaigns.ts';
import type { Db, DbOrTx } from './db.ts';
import { campaignTopic } from './realtime.ts';
import { loadTownsForParty, partyPurchases } from './towns.ts';

/*
 * The player link: one per party, a long random token in the URL. Anyone with
 * it sees what that party knows, and nothing else. Everything here is built
 * from scratch for players rather than trimmed from the DM's data, so a field
 * added to towns later can't leak by accident.
 */

/** A new unguessable token: 24 random bytes, URL-safe. */
function newToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(24));
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}

/** Makes (or replaces, cutting off the old one) a party's player link. Returns its token. */
export async function newPlayerLink(db: DbOrTx, campaignId: string, partyId: string) {
	await requireParty(db, campaignId, partyId);
	const token = newToken();
	await db.party.update({ where: { id: partyId }, data: { playerToken: token } });
	return token;
}

/** Turns a party's player link off. */
export async function closePlayerLink(db: DbOrTx, campaignId: string, partyId: string) {
	await requireParty(db, campaignId, partyId);
	await db.party.update({ where: { id: partyId }, data: { playerToken: null } });
}

const price = (gp: number) => roundPrice(gp);

function playerShop(shop: Shop, family: Family, standingPrices: boolean): PlayerShop {
	const { factor } = partyPrices(shop, standingPrices);
	return {
		id: shop.id,
		type: shop.type,
		name: shop.name,
		keeper: keeperName(shop.keeper, family),
		family: { name: family.groupName, emblem: family.emblem, color: family.color },
		greeting: shop.keeper.greeting,
		standing: relationOf(shop) ?? 'neutral',
		stock: shop.stock
			.filter((item) => remaining(item) !== 0)
			.map((item) => ({
				name: item.name,
				category: item.category,
				price: price(item.price * factor),
				left: remaining(item),
				...(item.note && { note: item.note }),
				...(item.rarity && { rarity: item.rarity })
			})),
		orderable: shop.specialOrders.map((o) => ({
			name: o.name,
			price: price(o.price * factor),
			wait: o.wait
		}))
	};
}

function playerTown(town: Settlement, families: Family[], standingPrices: boolean): PlayerTown {
	const family = (shop: Shop) => families.find((f) => f.id === familyForShop(shop.type))!;
	return {
		id: town.id,
		name: town.name,
		tier: town.tier,
		region: town.region ?? 'heartland',
		population: town.population,
		...(town.description && { description: town.description }),
		shops: town.shops
			.filter((shop) => shop.visited)
			.map((shop) => playerShop(shop, family(shop), standingPrices)),
		shopTotals: town.shopTotals
	};
}

/** What the party with this player link knows. A wrong or turned-off link is a 404. */
export async function playerView(db: Db, token: string): Promise<PlayerView> {
	const party = token
		? await db.party.findUnique({ where: { playerToken: token }, include: { campaign: true } })
		: null;
	if (!party) error(404, 'This player link is not in use.');

	const known = await db.partyTown.findMany({
		where: { partyId: party.id },
		select: { townId: true }
	});
	const townIds = new Set(known.map((k) => k.townId));
	if (party.currentTownId) townIds.add(party.currentTownId);
	const families = await campaignFamilies(db, party.campaignId);
	const towns = await loadTownsForParty(db, party.campaignId, party.id, families, [...townIds], {
		stock: 'visited'
	});
	const standingPrices = party.campaign.standingPrices;
	const shopName = new Map(
		towns.flatMap((t) => t.shops.map((s): [string, string] => [`${t.id}|${s.id}`, s.name]))
	);

	return {
		campaign: party.campaign.name,
		party: party.name,
		topic: campaignTopic(party.campaignId),
		hereId: party.currentTownId,
		towns: towns.map((t) => playerTown(t, families, standingPrices)),
		heard: heardRumours(towns).map((h) => ({
			text: h.rumour.text,
			keeper: h.keeper,
			shop: h.shop,
			town: h.town,
			townId: h.townId
		})),
		orders: pendingOrders(towns, standingPrices).map((o) => ({
			item: o.name,
			price: price(o.price),
			wait: o.wait,
			at: o.at,
			shop: o.shop,
			town: o.town
		})),
		bought: Object.entries(await partyPurchases(db, party.id)).flatMap(([key, items]) => {
			const [townId] = key.split('|');
			const town = towns.find((t) => t.id === townId);
			const shop = shopName.get(key);
			return town && shop ? [{ shop, town: town.name, items }] : [];
		})
	};
}
