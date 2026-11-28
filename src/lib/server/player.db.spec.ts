import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCampaign, listParties } from './campaigns.ts';
import type { Db } from './db.ts';
import { closePlayerLink, newPlayerLink, playerView } from './player.ts';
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
});
