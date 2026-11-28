import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_FAMILIES } from '#lib/data/families.ts';
import { renameShop } from '#lib/edit.ts';
import { generateSettlement } from '#lib/generator.ts';
import { renderSettlement, tokenFamilies } from '#lib/render.ts';
import {
	sell,
	setNote,
	setOrder,
	setRelation,
	setRumourTold,
	setVisited,
	townProgress
} from '#lib/tracking.ts';
import type { TownOp } from '#lib/townops.ts';
import type { Settlement } from '#lib/types.ts';
import {
	campaignFamilies,
	createCampaign,
	createParty,
	listParties,
	saveFamily,
	setMustHaves,
	setPartyTown,
	shownFamilies
} from './campaigns.ts';
import type { Db } from './db.ts';
import type { Campaign } from './prisma/client.ts';
import { dropUser, TEST_DATABASE_URL, testDb, testUser } from './testing.ts';
import {
	applyTownOp,
	deleteTown,
	getTownPage,
	listTowns,
	loadTownsForParty,
	partyPurchases,
	previewSeedTown,
	rumourPlacements,
	saveBookTown,
	saveSeedTown,
	stockMustHavesEverywhere,
	townsLackingMustHaves
} from './towns.ts';
import { addBankRumours, updateCampaign } from './campaigns.ts';

const SEED = { seed: 'db-towns', tier: 'large-town' as const, region: 'coastal' as const };

describe.skipIf(!TEST_DATABASE_URL)('towns', () => {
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

	async function setup(name = 'Towns') {
		const campaign = await createCampaign(db, dm, name);
		const [party] = await listParties(db, campaign.id);
		const townId = await saveSeedTown(db, campaign, SEED);
		return { campaign, party, townId };
	}

	/** Applies `op` and checks the result is what the pure function makes of the same town. */
	async function expectLikePure(
		campaign: Campaign,
		partyId: string,
		townId: string,
		op: TownOp,
		pure: (town: Settlement) => Settlement
	) {
		const before = await getTownPage(db, campaign, partyId, townId);
		const after = await applyTownOp(db, campaign, partyId, townId, op);
		expect(after.town).toEqual(pure(before.town));
		// And it's what a fresh load sees, not just what the op returned.
		expect((await getTownPage(db, campaign, partyId, townId)).town).toEqual(after.town);
		return after;
	}

	it('saves the town a seed builds, once, and shows it like the generator does', async () => {
		const { campaign, party, townId } = await setup();
		expect(await saveSeedTown(db, campaign, SEED)).toBe(townId);
		const page = await getTownPage(db, campaign, party.id, townId);
		const fresh = generateSettlement({
			...SEED,
			families: DEFAULT_FAMILIES,
			campaignId: campaign.id
		});
		expect({ ...page.town, id: '', createdAt: '' }).toEqual({
			...fresh,
			id: '',
			createdAt: ''
		});
		const preview = await previewSeedTown(db, campaign, party.id, SEED);
		expect(preview.savedId).toBe(townId);
		const other = await previewSeedTown(db, campaign, party.id, { ...SEED, seed: 'unsaved' });
		expect(other.savedId).toBeNull();
		expect(other.town.name).not.toBe(page.town.name); // avoids the saved town's name
	});

	it('records what the party does exactly as the browser-only app did', async () => {
		const { campaign, party, townId } = await setup('Tracking');
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const [a, b, c] = town.shops;
		const p = party.id;
		await expectLikePure(campaign, p, townId, { op: 'visited', shopId: a.id, value: true }, (t) =>
			setVisited(t, a.id, true)
		);
		await expectLikePure(
			campaign,
			p,
			townId,
			{ op: 'relation', shopId: a.id, value: 'positive' },
			(t) => setRelation(t, a.id, 'positive')
		);
		await expectLikePure(
			campaign,
			p,
			townId,
			{ op: 'note', shopId: b.id, value: 'Owes 5 gp' },
			(t) => setNote(t, b.id, 'Owes 5 gp')
		);
		await expectLikePure(campaign, p, townId, { op: 'told', shopId: c.id, value: true }, (t) =>
			setRumourTold(t, c.id, true)
		);
		const item = c.stock.find((i) => i.qty > 2)!;
		await expectLikePure(
			campaign,
			p,
			townId,
			{ op: 'sell', shopId: c.id, item: item.name, delta: 1 },
			(t) => sell(t, c.id, item.name, 1)
		);
		await expectLikePure(
			campaign,
			p,
			townId,
			{ op: 'sell', shopId: c.id, item: item.name, delta: 1 },
			(t) => sell(t, c.id, item.name, 1)
		);
		await expectLikePure(
			campaign,
			p,
			townId,
			{ op: 'sell', shopId: c.id, item: item.name, delta: -1 },
			(t) => sell(t, c.id, item.name, -1)
		);
		const purchases = await db.purchase.findMany({ where: { partyId: p } });
		expect(purchases.map((x) => [x.itemName, x.qty])).toEqual([[item.name, 1]]);

		const offers = town.shops.find((s) => s.specialOrders.length)!;
		const order = offers.specialOrders[0].name;
		const today = new Date().toISOString().slice(0, 10);
		for (const action of ['order', 'collect', 'order', 'cancel'] as const) {
			if (action !== 'cancel') {
				await expectLikePure(
					campaign,
					p,
					townId,
					{ op: 'order', shopId: offers.id, name: order, action },
					(t) => setOrder(t, offers.id, order, action, today)
				);
				continue;
			}
			// Unlike the browser-only app, cancelling a second order keeps the record of the
			// first one, collected, rather than forgetting both.
			const after = await applyTownOp(db, campaign, p, townId, {
				op: 'order',
				shopId: offers.id,
				name: order,
				action
			});
			const shown = after.town.shops.find((s) => s.id === offers.id)!.specialOrders[0];
			expect(shown.order).toEqual({ at: today, collected: true });
		}
		expect(await db.specialOrder.count({ where: { partyId: p } })).toBe(1); // the collected one

		await setPartyTown(db, campaign.id, p, townId);
		const [summary] = await listTowns(db, campaign.id, { id: p, currentTownId: townId });
		expect(summary).toMatchObject({ id: townId, here: true });
		expect(summary.progress.visited).toBeGreaterThanOrEqual(2);
		expect(summary.progress.told).toBe(1);
	});

	it('keeps each party’s record apart, and shares the stock', async () => {
		const { campaign, party, townId } = await setup('Two parties');
		const other = await createParty(db, campaign.id, 'Second party');
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const shop = town.shops[1];
		const item = shop.stock.find((i) => i.qty > 1)!;
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'relation',
			shopId: shop.id,
			value: 'negative'
		});
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'sell',
			shopId: shop.id,
			item: item.name,
			delta: 1
		});
		const theirs = await getTownPage(db, campaign, other.id, townId);
		const shopForThem = theirs.town.shops[1];
		expect(shopForThem.visited).toBeUndefined();
		expect(shopForThem.keeper.relation).toBeUndefined();
		expect(shopForThem.stock.find((i) => i.name === item.name)?.sold).toBe(1);
		expect(await db.purchase.count({ where: { partyId: other.id } })).toBe(0);
	});

	it('edits the town like the browser-only app did, with surnames stored as placeholders', async () => {
		const { campaign, party, townId } = await setup('Edits');
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const shop = town.shops[2];
		const patch = {
			shopName: 'Emberforge & Daughters',
			firstName: 'Sildar',
			surname: 'Hallwinter'
		};
		await expectLikePure(
			campaign,
			party.id,
			townId,
			{ op: 'rename', shopId: shop.id, patch },
			(t) => renameShop(t, shop.id, patch)
		);
		const stored = await db.shop.findFirstOrThrow({
			where: { townId, name: { contains: 'Daughters' } }
		});
		expect(stored.name).toBe('{fam_weapons} & Daughters');

		await applyTownOp(db, campaign, party.id, townId, {
			op: 'editRumour',
			shopId: shop.id,
			patch: { text: 'The Thornhides know.', truth: 'false' }
		});
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'addItem',
			shopId: shop.id,
			item: { name: 'Sword of Kas (DM)', category: 'Weapon', price: 1234.56, qty: 1 }
		});
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'notes',
			notes: 'Mayor is a vampire.'
		});

		// Renaming families later changes every saved mention.
		const families = shownFamilies(await campaignFamilies(db, campaign.id));
		for (const [role, surname] of [
			['weapons', 'Ironhand'],
			['armor', 'Marsh']
		] as const) {
			const family = families.find((f) => f.id === role)!;
			await saveFamily(db, campaign.id, role, { ...family, surname });
		}
		const page = await getTownPage(db, campaign, party.id, townId);
		const after = page.town.shops[2];
		expect(after.name).toBe('Ironhand & Daughters');
		expect(after.keeper.surname).toBe('Hallwinter');
		expect(after.keeper.rumour).toMatchObject({
			text: 'The Marshes know.',
			truth: 'false',
			edited: true
		});
		expect(after.stock.at(-1)).toMatchObject({
			name: 'Sword of Kas (DM)',
			price: 1234.56,
			added: true
		});
		expect(page.town.notes).toBe('Mayor is a vampire.');
		expect(JSON.stringify(page.town)).not.toMatch(/\{fam_|Emberforge|Thornhide/);
	});

	it('restocks, details more shops and removes them', async () => {
		const { campaign, party, townId } = await setup('Shops');
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const shop = town.shops[1];
		const item = shop.stock.find((i) => i.qty > 1)!;
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'sell',
			shopId: shop.id,
			item: item.name,
			delta: 1
		});
		const restocked = await applyTownOp(db, campaign, party.id, townId, { op: 'restock' });
		expect(restocked.town.shops.every((s) => s.stock.every((i) => !i.sold))).toBe(true);
		expect(await db.purchase.count({ where: { partyId: party.id } })).toBe(1); // history stays

		const type = (Object.keys(town.shopTotals) as (keyof typeof town.shopTotals)[]).find(
			(t) => (town.shopTotals[t] ?? 0) > town.shops.filter((s) => s.type === t).length
		)!;
		const more = await applyTownOp(db, campaign, party.id, townId, { op: 'detailAnother', type });
		expect(more.town.shops).toHaveLength(town.shops.length + 1);
		const added = more.town.shops.find((s) => !town.shops.some((o) => o.id === s.id))!;
		// It's the same shop "Detail one" would write up in the browser-only app.
		const reloaded = await getTownPage(db, campaign, party.id, townId);
		expect(reloaded.town.shops.map((s) => s.id)).toEqual(more.town.shops.map((s) => s.id));

		const removed = await applyTownOp(db, campaign, party.id, townId, {
			op: 'removeShop',
			shopId: added.id
		});
		expect(removed.town.shops.map((s) => s.id)).toEqual(town.shops.map((s) => s.id));
	});

	it('rerolls keepers and rumours, keeping the ones a party met or heard', async () => {
		const { campaign, party, townId } = await setup('Rerolls');
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const [met, unmet] = town.shops.filter((s) => s.type === 'inn' || s.type === 'general');
		await applyTownOp(db, campaign, party.id, townId, { op: 'told', shopId: met.id, value: true });
		const before = await db.keeper.count({ where: { campaignId: campaign.id } });

		const rerolled = await applyTownOp(db, campaign, party.id, townId, {
			op: 'rerollShop',
			shopId: met.id
		});
		const shop = rerolled.town.shops.find((s) => s.id === met.id)!;
		expect(shop.keeper.firstName).not.toBe(met.keeper.firstName);
		expect(shop.visited).toBeUndefined();
		expect(await db.keeper.count({ where: { campaignId: campaign.id } })).toBe(before + 1);
		const old = await db.keeper.findFirstOrThrow({
			where: { firstName: met.keeper.firstName, campaignId: campaign.id }
		});
		expect(old.replacedAt).not.toBeNull();
		expect(await db.partyRumour.count({ where: { partyId: party.id } })).toBe(1);

		await applyTownOp(db, campaign, party.id, townId, { op: 'rerollShop', shopId: unmet.id });
		expect(await db.keeper.count({ where: { campaignId: campaign.id } })).toBe(before + 1);

		// The replaced keeper still counts as kin the party has met.
		const kin = rerolled.kin[met.id];
		expect(kin.some((k) => k.firstName === met.keeper.firstName && k.here)).toBe(true);

		await applyTownOp(db, campaign, party.id, townId, {
			op: 'told',
			shopId: unmet.id,
			value: true
		});
		const rumour = (await getTownPage(db, campaign, party.id, townId)).town.shops.find(
			(s) => s.id === unmet.id
		)!.keeper.rumour!;
		const next = await applyTownOp(db, campaign, party.id, townId, {
			op: 'rerollRumour',
			shopId: unmet.id
		});
		expect(next.town.shops.find((s) => s.id === unmet.id)?.keeper.rumour?.text).not.toBe(
			rumour.text
		);
		const kept = await db.rumour.findMany({
			where: { campaignId: campaign.id, replacedAt: { not: null } }
		});
		expect(kept.map((r) => r.text)).toContain(rumour.text);
	});

	it('avoids repeating what other towns in the campaign use', async () => {
		const { campaign, party } = await setup('Repeats');
		await saveSeedTown(db, campaign, { ...SEED, seed: 'second' });
		const towns = await loadTownsForParty(db, campaign.id, party.id, DEFAULT_FAMILIES);
		const names = towns.flatMap((t) =>
			t.shops.map((s) => `${s.keeper.familyId}:${s.keeper.firstName}`)
		);
		expect(new Set(names).size).toBe(names.length);
	});

	it('saves towns from a book and adds their shops', async () => {
		const campaign = await createCampaign(db, dm, 'Book');
		const [party] = await listParties(db, campaign.id);
		const townId = await saveBookTown(db, campaign, {
			name: 'Phandalin',
			tier: 'village',
			region: 'forest',
			description: 'A frontier town.',
			shops: [
				{ type: 'inn', name: 'Stonehill Inn' },
				{ type: 'general', name: "Barthen's Provisions" }
			]
		});
		const page = await applyTownOp(db, campaign, party.id, townId, {
			op: 'addShop',
			type: 'potions',
			name: "Pennywhistle's Remedies"
		});
		expect(page.town.shops.map((s) => s.name)).toEqual([
			'Stonehill Inn',
			"Barthen's Provisions",
			"Pennywhistle's Remedies"
		]);
		expect(page.town).toMatchObject({ fromBook: true, description: 'A frontier town.' });
		const seedTown = await saveSeedTown(db, campaign, SEED);
		await expect(
			applyTownOp(db, campaign, party.id, seedTown, { op: 'addShop', type: 'inn' })
		).rejects.toMatchObject({ status: 400 });
	});

	it('puts must-haves in every town', async () => {
		const { campaign, party, townId } = await setup('Must-haves');
		await setMustHaves(db, campaign.id, [{ name: 'Lucky rabbit foot', qty: 3, price: 2 }]);
		expect(await stockMustHavesEverywhere(db, campaign)).toBe(1);
		expect(await stockMustHavesEverywhere(db, campaign)).toBe(0);
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const foot = town.shops.flatMap((s) => s.stock).find((i) => i.name === 'Lucky rabbit foot');
		expect(foot).toMatchObject({ qty: 3, mustHave: true });
	});

	it('stays inside its campaign', async () => {
		const { campaign, party, townId } = await setup('Mine');
		const other = await createCampaign(db, dm, 'Not this one');
		const [otherParty] = await listParties(db, other.id);
		await expect(getTownPage(db, other, otherParty.id, townId)).rejects.toMatchObject({
			status: 404
		});
		await expect(
			applyTownOp(db, campaign, party.id, townId, { op: 'rerollShop', shopId: 'inn-99' })
		).rejects.toMatchObject({ status: 404 });
		await expect(deleteTown(db, other.id, townId)).rejects.toMatchObject({ status: 404 });
		await deleteTown(db, campaign.id, townId);
		expect(await db.town.count({ where: { id: townId } })).toBe(0);
	});

	it('renders the same town the browser-only app would build with these families', async () => {
		const { campaign, party, townId } = await setup('Render');
		const page = await getTownPage(db, campaign, party.id, townId);
		const stored = generateSettlement({
			...SEED,
			families: tokenFamilies(DEFAULT_FAMILIES),
			campaignId: campaign.id
		});
		expect(page.town.shops.map((s) => s.name)).toEqual(
			renderSettlement(stored, DEFAULT_FAMILIES).shops.map((s) => s.name)
		);
	});
	it('keeps a party’s purchases through restocks, apart from other parties', async () => {
		const { campaign, party, townId } = await setup('Ledger');
		const other = await createParty(db, campaign.id, 'Others');
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const shop = town.shops[1];
		const item = shop.stock.find((i) => i.qty > 2)!;
		for (let n = 0; n < 2; n++) {
			await applyTownOp(db, campaign, party.id, townId, {
				op: 'sell',
				shopId: shop.id,
				item: item.name,
				delta: 1
			});
		}
		await applyTownOp(db, campaign, other.id, townId, {
			op: 'sell',
			shopId: shop.id,
			item: item.name,
			delta: 1
		});
		await applyTownOp(db, campaign, party.id, townId, { op: 'restock' });
		expect(await partyPurchases(db, party.id)).toEqual({
			[`${townId}|${shop.id}`]: [{ name: item.name, count: 2 }]
		});
		expect(await partyPurchases(db, other.id)).toEqual({
			[`${townId}|${shop.id}`]: [{ name: item.name, count: 1 }]
		});
	});

	it('says where the campaign’s own rumours are told', async () => {
		const campaign = await createCampaign(db, dm, 'Placements');
		await addBankRumours(db, campaign.id, { lines: ['The well is cursed.'], truth: 'true' });
		const updated = await updateCampaign(db, campaign.id, { rumourMode: 'only' });
		const [party] = await listParties(db, campaign.id);
		const townId = await saveSeedTown(db, updated, SEED);
		const placements = Object.values(
			await rumourPlacements(db, campaign.id, party.id, DEFAULT_FAMILIES)
		);
		expect(placements).toHaveLength(1);
		expect(placements[0][0]).toMatchObject({ townId, told: false });
	});

	it('finds towns that lack a town minimum', async () => {
		const { campaign, townId } = await setup('Lacking');
		expect(await townsLackingMustHaves(db, campaign.id, [{ name: 'Lucky rabbit foot' }])).toEqual([
			{ id: townId, name: expect.any(String) }
		]);
		expect(await townsLackingMustHaves(db, campaign.id, [])).toEqual([]);
	});
	it('answers in-place edits exactly as a fresh load would', async () => {
		const { campaign, party, townId } = await setup('Fresh');
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const shop = town.shops[1];
		const ops: TownOp[] = [
			{
				op: 'editRumour',
				shopId: shop.id,
				patch: { text: 'The Pennywhistles lie.', truth: 'false' }
			},
			{
				op: 'addItem',
				shopId: shop.id,
				item: { name: 'Odd trinket', category: 'Other', price: 1.2345, qty: 2 }
			},
			{ op: 'removeItem', shopId: shop.id, name: shop.stock[0].name },
			{ op: 'notes', notes: 'Fog every morning.' },
			{ op: 'rename', shopId: shop.id, patch: { firstName: 'Odo' } }
		];
		for (const op of ops) {
			const answer = await applyTownOp(db, campaign, party.id, townId, op);
			expect(answer).toEqual(await getTownPage(db, campaign, party.id, townId));
		}
	});
	it('counts each town’s progress in Postgres the same as the app does', async () => {
		const { campaign, party, townId } = await setup('Counts');
		const other = await saveSeedTown(db, campaign, {
			...SEED,
			seed: 'counts-2',
			tier: 'large-city'
		});
		const { town } = await getTownPage(db, campaign, party.id, townId);
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'told',
			shopId: town.shops[0].id,
			value: true
		});
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'visited',
			shopId: town.shops[2].id,
			value: true
		});
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'rerollShop',
			shopId: town.shops[0].id
		});
		for (const summary of await listTowns(db, campaign.id, { id: party.id, currentTownId: null })) {
			const page = await getTownPage(db, campaign, party.id, summary.id);
			expect(summary.progress).toEqual(townProgress(page.town));
			expect(summary.shopTypes).toEqual(page.town.shops.map((s) => s.type));
		}
		expect((await listTowns(db, campaign.id, { id: party.id, currentTownId: other }))[0].id).toBe(
			other
		);
	});
});
