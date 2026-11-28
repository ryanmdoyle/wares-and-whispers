import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CUSTOM_RUMOUR_PREFIX } from '#lib/content/keys.ts';
import { DEFAULT_FAMILIES } from '#lib/data/families.ts';
import { generateSettlement } from '#lib/generator.ts';
import { renameFamilyText } from '#lib/rename.ts';
import { sell, setNote, setOrder, setRelation, setRumourTold, setVisited } from '#lib/tracking.ts';
import type { Family, Settlement } from '#lib/types.ts';
import {
	campaignFamilies,
	listBank,
	listMustHaves,
	listParties,
	shownFamilies
} from './campaigns.ts';
import type { Db } from './db.ts';
import { importBackup } from './importer.ts';
import { dropUser, TEST_DATABASE_URL, testDb, testUser } from './testing.ts';
import { getTownPage, listTowns, previewSeedTown } from './towns.ts';

/** A backup as the browser-only app's Export makes it. */
function oldBackup() {
	const weapons = DEFAULT_FAMILIES.find((f) => f.id === 'weapons')!;
	const ironhand: Family = {
		...renameFamilyText(weapons, [{ from: 'Emberforge', to: 'Ironhand' }]),
		surname: 'Ironhand'
	};
	const families = DEFAULT_FAMILIES.map((f) => (f.id === 'weapons' ? ironhand : f));
	const rumours = [
		{ id: 'k3j2h1', text: 'The Ironhands owe the bank.', truth: 'true' as const, roles: [] }
	];

	let played: Settlement = generateSettlement({
		seed: 'old-1',
		tier: 'small-town',
		region: 'mountain',
		families,
		customRumours: rumours,
		rumourMode: 'first',
		campaignId: 'old-a'
	});
	const [a, b, c] = played.shops;
	played = setVisited(played, a.id, true);
	played = setRelation(played, a.id, 'negative');
	played = setNote(played, b.id, 'Sweet on the bard');
	played = setRumourTold(played, c.id, true);
	played = sell(played, c.id, c.stock.find((i) => i.qty > 1)!.name, 1);
	const o = played.shops.find((s) => s.specialOrders.length)!;
	played = setOrder(played, o.id, o.specialOrders[0].name, 'order', '2026-10-31');

	const quiet = generateSettlement({
		seed: 'old-2',
		tier: 'hamlet',
		families: DEFAULT_FAMILIES,
		campaignId: 'old-b'
	});
	return {
		played,
		quiet,
		backup: {
			app: 'wares-whispers',
			version: 2,
			campaigns: [
				{
					id: 'old-a',
					name: 'Lost Mine',
					createdAt: '2026-01-01T00:00:00Z',
					families: { weapons: ironhand },
					avoidRepeats: true,
					rumours,
					rumourMode: 'first',
					standingPrices: false,
					partyTownId: played.id,
					mustHaves: [{ name: 'Potion of healing', qty: 2 }]
				},
				{
					id: 'old-b',
					name: 'One-shot',
					createdAt: '2026-02-01T00:00:00Z',
					families: {},
					avoidRepeats: false
				}
			],
			towns: [
				{ ...played, notes: 'Goblins in the cellar.' },
				quiet,
				{ ...quiet, id: 'broken', name: 'Brokenville', tier: 'enormous', campaignId: 'old-b' }
			]
		}
	};
}

describe.skipIf(!TEST_DATABASE_URL)('importing a backup', () => {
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

	it('brings every campaign, town and what the party did into the account', async () => {
		const { backup, played } = oldBackup();
		const result = await importBackup(db, dm, JSON.parse(JSON.stringify(backup)));
		expect(result.campaigns.map((c) => [c.name, c.towns])).toEqual([
			['Lost Mine', 1],
			['One-shot', 1]
		]);
		expect(result.skipped).toEqual([{ name: 'Brokenville', reason: 'unknown size' }]);

		const campaign = await db.campaign.findUniqueOrThrow({ where: { id: result.campaigns[0].id } });
		expect(campaign).toMatchObject({ standingPrices: false, rumourMode: 'first' });
		const [party] = await listParties(db, campaign.id);
		const [summary] = await listTowns(db, campaign.id, party);
		expect(summary.here).toBe(true);

		const families = await campaignFamilies(db, campaign.id);
		expect(shownFamilies(families).find((f) => f.id === 'weapons')?.groupName).toBe(
			'Clan Ironhand'
		);
		const [bank] = await listBank(db, campaign.id, families);
		expect(bank.text).toBe('The Ironhands owe the bank.');
		expect(await listMustHaves(db, campaign.id)).toEqual([{ name: 'Potion of healing', qty: 2 }]);

		// The town comes back exactly as it was, party record and all.
		const page = await getTownPage(db, campaign, party.id, summary.id);
		const remap = (key?: string) =>
			key?.startsWith(CUSTOM_RUMOUR_PREFIX) ? `${CUSTOM_RUMOUR_PREFIX}${bank.id}` : key;
		const expected = {
			...played,
			id: summary.id,
			campaignId: campaign.id,
			notes: 'Goblins in the cellar.',
			shops: played.shops.map((s) =>
				s.keeper.rumour
					? {
							...s,
							keeper: {
								...s.keeper,
								rumour: { ...s.keeper.rumour, key: remap(s.keeper.rumour.key) }
							}
						}
					: s
			)
		};
		expect(page.town).toEqual(expected);
		expect(played.shops.some((s) => s.keeper.rumour?.custom)).toBe(true);
		expect(
			await db.rumour.count({ where: { campaignId: campaign.id, bankRumourId: bank.id } })
		).toBe(1);

		// Its seed link still finds it.
		const preview = await previewSeedTown(db, campaign, party.id, {
			seed: 'old-1',
			tier: 'small-town',
			region: 'mountain',
			version: 1
		});
		expect(preview.savedId).toBe(summary.id);
	});

	it('imports a backup from before campaigns into one new campaign', async () => {
		const { quiet } = oldBackup();
		const result = await importBackup(db, dm, { towns: [quiet], families: DEFAULT_FAMILIES });
		expect(result.campaigns).toMatchObject([{ name: 'Imported campaign', towns: 1 }]);
	});

	it('refuses something that is not a backup', async () => {
		await expect(importBackup(db, dm, { hello: 'world' })).rejects.toMatchObject({ status: 400 });
	});
});
