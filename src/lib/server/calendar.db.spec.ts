import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDay, getCalendar } from '#lib/calendar.ts';
import {
	addEvent,
	addNote,
	dueTowns,
	listJournal,
	partyActivity,
	passTime,
	setDate,
	setUpCalendar
} from './calendar.ts';
import { campaignFamilies, createCampaign, listParties, setPartyTown } from './campaigns.ts';
import type { Db } from './db.ts';
import { newPlayerLink, playerView } from './player.ts';
import { dropUser, TEST_DATABASE_URL, testDb, testUser } from './testing.ts';
import { applyTownOp, getTownPage, saveSeedTown } from './towns.ts';

const harptos = getCalendar('harptos');
const tarsakh = (day: number) => harptos.toDay({ year: 1491, month: 4, day })!;
const show = (n: number) => formatDay(harptos, n, { year: false });

describe.skipIf(!TEST_DATABASE_URL)('the calendar', () => {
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

	/** A campaign on 1 Tarsakh 1491 DR that restocks every tenday, with one town. */
	async function setUp(name: string) {
		const created = await createCampaign(db, dm, name);
		await setUpCalendar(db, created.id, {
			calendar: 'harptos',
			date: { year: '1491', month: '4', day: '1' },
			restockEvery: '10'
		});
		const campaign = await db.campaign.findUniqueOrThrow({ where: { id: created.id } });
		const [party] = await listParties(db, campaign.id);
		const townId = await saveSeedTown(db, campaign, { seed: `cal-${name}`, tier: 'small-town' });
		const reload = () => db.campaign.findUniqueOrThrow({ where: { id: campaign.id } });
		return { campaign, party, townId, reload };
	}

	it('dates what the party does, and orders arrive within their wait', async () => {
		const { campaign, party, townId } = await setUp('dated');
		const { town } = await getTownPage(db, campaign, party.id, townId);
		const shop = town.shops.find((s) => s.specialOrders.length)!;
		const offer = shop.specialOrders[0];
		const item = shop.stock.find((i) => i.qty > 1)!;
		const op = (change: Parameters<typeof applyTownOp>[4]) =>
			applyTownOp(db, campaign, party.id, townId, change);

		await op({ op: 'sell', shopId: shop.id, item: item.name, delta: 2 });
		const after = await op({ op: 'order', shopId: shop.id, name: offer.name, action: 'order' });
		const order = after.town.shops.find((s) => s.id === shop.id)!.specialOrders[0].order!;
		expect(order.placedDay).toBe(tarsakh(1));
		const wait = order.readyDay! - order.placedDay!;
		expect(wait).toBeGreaterThanOrEqual(10);
		expect(wait).toBeLessThanOrEqual(60);

		// Held up a tenday, then here after all.
		const delayed = await op({ op: 'order', shopId: shop.id, name: offer.name, action: 'delay' });
		const late = delayed.town.shops.find((s) => s.id === shop.id)!.specialOrders[0].order!;
		expect(late.readyDay).toBe(order.readyDay! + 10);
		const early = await op({ op: 'order', shopId: shop.id, name: offer.name, action: 'ready' });
		expect(early.town.shops.find((s) => s.id === shop.id)!.specialOrders[0].order!.readyDay).toBe(
			tarsakh(1)
		);

		const families = await campaignFamilies(db, campaign.id);
		const activity = await partyActivity(db, party.id, families);
		expect(activity.map((a) => [a.day, a.kind])).toEqual(
			expect.arrayContaining([
				[tarsakh(1), 'met'],
				[tarsakh(1), 'bought'],
				[tarsakh(1), 'ordered']
			])
		);
		expect(activity.find((a) => a.kind === 'bought')!.text).toContain(`2 × ${item.name}`);
	});

	it('restocks shops as time passes, but not in a held town', async () => {
		const { campaign, party, townId, reload } = await setUp('restock');
		expect(await dueTowns(db, campaign.id, tarsakh(5), 10)).toEqual([]);

		const { town } = await getTownPage(db, campaign, party.id, townId);
		const shop = town.shops.find((s) => s.stock.some((i) => i.qty > 1))!;
		const item = shop.stock.find((i) => i.qty > 1)!;
		await applyTownOp(db, campaign, party.id, townId, {
			op: 'sell',
			shopId: shop.id,
			item: item.name,
			delta: 1
		});

		// Five days: nothing is due yet.
		const first = await passTime(db, await reload(), 5);
		expect(first.restocked).toEqual([]);
		expect(show(first.to)).toBe('6 Tarsakh');

		// Another five: every shop is a tenday old and restocks; the sale is forgotten.
		const second = await passTime(db, await reload(), 5);
		expect(second.restocked).toEqual([{ town: expect.any(String), shops: town.shops.length }]);
		const restocked = await getTownPage(db, await reload(), party.id, townId);
		const again = restocked.town.shops.find((s) => s.id === shop.id)!;
		expect(again.restockedDay).toBe(tarsakh(11));
		expect(again.stock.every((i) => !i.sold)).toBe(true);

		// Held (raided): another tenday goes by and nothing comes in.
		await applyTownOp(db, await reload(), party.id, townId, { op: 'holdRestocks', value: true });
		const third = await passTime(db, await reload(), 10);
		expect(third.restocked).toEqual([]);
		expect(third.held).toHaveLength(1);
		const journal = await listJournal(db, campaign.id, party.id);
		expect(journal[0].kind).toBe('time');
		expect(journal[0].text).toMatch(/^A tenday passed, to 21 Tarsakh 1491 DR\. Held/);
	});

	it('tells players the date, what is coming, and what they were shown of the journal', async () => {
		const { campaign, party, townId, reload } = await setUp('players');
		await setPartyTown(db, campaign.id, party.id, townId);
		await addEvent(db, await reload(), {
			title: 'Market day',
			year: '1491',
			month: '4',
			day: '10',
			repeat: 'week',
			townId,
			players: 'on'
		});
		await addEvent(db, await reload(), {
			title: 'SECRET cult raid',
			year: '1491',
			month: '4',
			day: '15'
		});
		await addNote(db, await reload(), party, { text: 'Packed for the road.', players: 'on' });
		await addNote(db, await reload(), party, { text: 'SECRET: the innkeeper is a cultist.' });
		await setDate(db, await reload(), { year: '1491', month: '4', day: '25' });

		const token = await newPlayerLink(db, campaign.id, party.id);
		const view = await playerView(db, token);
		const sent = JSON.stringify(view);
		expect(view.clock!.today).toBe(tarsakh(25));
		expect(view.clock!.upcoming.map((u) => [show(u.day), u.title])).toEqual([
			['30 Tarsakh', 'Market day'],
			['Greengrass', 'Greengrass'],
			['10 Mirtul', 'Market day'],
			['20 Mirtul', 'Market day'],
			['30 Mirtul', 'Market day']
		]);
		expect(view.clock!.journal.map((j) => j.text)).toEqual([
			expect.stringMatching(/^Arrived in /),
			'Packed for the road.'
		]);
		expect(sent).not.toContain('SECRET');
	});
});
