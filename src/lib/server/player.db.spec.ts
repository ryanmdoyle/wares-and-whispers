import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCampaign, listParties } from './campaigns.ts';
import type { Db } from './db.ts';
import {
	closePlayerLink,
	LINK_HOURS,
	newPlayerLink,
	playerUpdate,
	playerView,
	reopenPlayerLink,
	shared
} from './player.ts';
import { dropUser, TEST_DATABASE_URL, testDb, testUser } from './testing.ts';
import { applyTownOp, getTownPage, saveSeedTown } from './towns.ts';

describe.skipIf(!TEST_DATABASE_URL)('player links', () => {
	let db: Db;
	let dm: string;

	beforeAll(async () => {
		db = testDb();
		dm = await testUser(db);
	});

	afterAll(async () => {
		await dropUser(db, dm);
		await db.$disconnect();
	});

	it('shows players only what their party knows', async () => {
		const campaign = await createCampaign(db, dm, 'Secrets');
		const [party] = await listParties(db, campaign.id);
		const townId = await saveSeedTown(db, campaign, { seed: 'player-1', tier: 'small-town' });
		const otherTown = await saveSeedTown(db, campaign, { seed: 'player-2', tier: 'village' });
		const op = (id: string, change: Parameters<typeof applyTownOp>[4]) =>
			applyTownOp(db, campaign, party.id, id, change);

		const { town } = await getTownPage(db, campaign, party.id, townId);
		const [a, b, c] = town.shops;
		await op(townId, { op: 'visited', shopId: a.id, value: true });
		await op(townId, { op: 'relation', shopId: a.id, value: 'positive' });
		await op(townId, { op: 'note', shopId: a.id, value: 'SECRET keeper note' });
		await op(townId, { op: 'told', shopId: b.id, value: true });
		await op(townId, { op: 'editRumour', shopId: b.id, patch: { truth: 'partly true' } });
		await op(townId, { op: 'notes', notes: 'SECRET town notes' });
		const item = a.stock.find((i) => i.qty > 1)!;
		await op(townId, { op: 'sell', shopId: a.id, item: item.name, delta: 1 });
		const { town: played } = await getTownPage(db, campaign, party.id, townId);

		const token = await newPlayerLink(db, campaign.id, party.id);
		const view = await playerView(db, token);
		const sent = JSON.stringify(view);

		// Only the town they know, and only the shops they've been to.
		expect(view.towns.map((t) => t.id)).toEqual([townId]);
		expect(sent).not.toContain(otherTown);
		expect(view.towns[0].shops.map((s) => s.id)).toEqual([a.id, b.id]);
		expect(sent).not.toContain(c.name);

		// What only the DM sees never leaves the server.
		for (const shop of played.shops) {
			for (const quirk of shop.keeper.quirks) expect(sent).not.toContain(quirk);
			expect(sent).not.toContain(shop.keeper.bargaining.label);
		}
		expect(sent).not.toContain('SECRET');
		expect(sent).not.toMatch(/"truth"|partly true|"note":"SECRET/);
		expect(sent).not.toContain(a.keeper.rumour!.text); // never told
		expect(view.heard.map((h) => h.text)).toEqual([b.keeper.rumour!.text]);

		// Prices are what this party pays: 10% off for positive standing.
		const shop = view.towns[0].shops[0];
		const sold = shop.stock.find((i) => i.name === item.name)!;
		expect(sold.left).toBe(item.qty - 1);
		expect(sold.price).toBeLessThan(item.price);
		expect(view.bought).toEqual([
			{ shop: a.name, town: town.name, items: [{ name: item.name, count: 1 }] }
		]);
	});

	it('stops working when replaced or turned off', async () => {
		const campaign = await createCampaign(db, dm, 'Links');
		const [party] = await listParties(db, campaign.id);
		const first = await newPlayerLink(db, campaign.id, party.id);
		expect(first).toMatch(/^[\w-]{32}$/);
		const second = await newPlayerLink(db, campaign.id, party.id);
		await expect(playerView(db, first)).rejects.toMatchObject({ status: 404 });
		expect((await playerView(db, second)).party).toBe(party.name);
		await closePlayerLink(db, campaign.id, party.id);
		await expect(playerView(db, second)).rejects.toMatchObject({ status: 404 });
		await expect(playerView(db, '')).rejects.toMatchObject({ status: 404 });
	});
	it('closes 12 hours after it’s opened, and reopens as the same link', async () => {
		const campaign = await createCampaign(db, dm, 'Closing');
		const [party] = await listParties(db, campaign.id);
		const before = Date.now();
		const token = await newPlayerLink(db, campaign.id, party.id);
		const view = await playerView(db, token);
		const closes = Date.parse(view.closesAt);
		expect(closes - before).toBeGreaterThanOrEqual(LINK_HOURS * 3600_000 - 1000);
		expect(closes - Date.now()).toBeLessThanOrEqual(LINK_HOURS * 3600_000);

		// Its time runs out: closed (410, not "no such link"), for every kind of request.
		await db.party.update({
			where: { id: party.id },
			data: { playerLinkExpiresAt: new Date(Date.now() - 1000) }
		});
		await expect(playerView(db, token)).rejects.toMatchObject({ status: 410 });
		const town = await saveSeedTown(db, campaign, { seed: 'closing' });
		await expect(playerUpdate(db, token, town)).rejects.toMatchObject({ status: 410 });

		// Reopened: the same link works again, for another 12 hours.
		expect(await reopenPlayerLink(db, campaign.id, party.id)).toBe(token);
		expect(Date.parse((await playerView(db, token)).closesAt)).toBeGreaterThan(Date.now());

		// Turned off, it's gone for good: reopening makes a new one.
		await closePlayerLink(db, campaign.id, party.id);
		await expect(playerView(db, token)).rejects.toMatchObject({ status: 404 });
		const fresh = await reopenPlayerLink(db, campaign.id, party.id);
		expect(fresh).not.toBe(token);
		await playerView(db, fresh);
	});

	it('refreshes one town, and says nothing about towns the party doesn’t know', async () => {
		const campaign = await createCampaign(db, dm, 'One town');
		const [party] = await listParties(db, campaign.id);
		const known = await saveSeedTown(db, campaign, { seed: 'update-1', tier: 'village' });
		const unknown = await saveSeedTown(db, campaign, { seed: 'update-2', tier: 'village' });
		const { town } = await getTownPage(db, campaign, party.id, known);
		const shop = town.shops[0];
		await applyTownOp(db, campaign, party.id, known, {
			op: 'visited',
			shopId: shop.id,
			value: true
		});
		const token = await newPlayerLink(db, campaign.id, party.id);

		expect(await playerUpdate(db, token, unknown)).toEqual({ town: null });
		const item = shop.stock.find((i) => i.qty > 1)!;
		await applyTownOp(db, campaign, party.id, known, {
			op: 'sell',
			shopId: shop.id,
			item: item.name,
			delta: 1
		});
		const update = await playerUpdate(db, token, known);
		const full = await playerView(db, token);
		// The same as that town in a full refresh, with the same lists.
		expect(update).toEqual({
			town: full.towns.find((t) => t.id === known),
			closesAt: full.closesAt,
			hereId: full.hereId,
			heard: full.heard,
			orders: full.orders,
			clock: full.clock,
			bought: full.bought
		});
		expect(full.bought).toEqual([
			{ shop: shop.name, town: town.name, items: [{ name: item.name, count: 1 }] }
		]);
		await expect(playerUpdate(db, 'nope', known)).rejects.toMatchObject({ status: 404 });
	});

	it('shares one answer between players reacting to the same change', async () => {
		let reads = 0;
		const work = async () => ++reads;
		const answers = await Promise.all([1, 2, 3, 4, 5].map(() => shared('token|town|42', work)));
		expect(answers).toEqual([1, 1, 1, 1, 1]);
		expect(await shared('token|town|43', work)).toBe(2);
		// A failed read isn't kept.
		await expect(
			shared('token|town|44', async () => Promise.reject(new Error('down')))
		).rejects.toThrow();
		expect(await shared('token|town|44', work)).toBe(3);
	});
});
