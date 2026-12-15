import { error } from '@sveltejs/kit';
import {
	CALENDAR_IDS,
	formatDay,
	formatSpan,
	getCalendar,
	type CalendarId,
	type DateParts,
	type Repeat
} from '#lib/calendar.ts';
import { renderText } from '#lib/render.ts';
import type { Family, Relation } from '#lib/types.ts';
import { campaignFamilies } from './campaigns.ts';
import type { Db, DbOrTx } from './db.ts';
import type { Campaign } from './prisma/client.ts';
import { restockDueShops } from './towns.ts';
import { bool, int, oneOf, record, text } from './validate.ts';

/*
 * The campaign's in-world date. Everything on the calendar is a day number
 * (see src/lib/calendar.ts): the campaign's today, when shops were last
 * restocked, when orders were placed and are due, and when the party met
 * keepers, heard rumours and bought things. This file sets the date, moves
 * it on (restocking shops that are due), and keeps the calendar's events and
 * the journal.
 *
 * Every function here assumes the caller has checked access (see guard.ts).
 */

export interface CalendarState {
	calendar: CalendarId;
	today: number;
	/** Shops are due a restock this many days after their last one. Null: only by hand. */
	restockEvery: number | null;
}

/** The campaign's calendar, or null if it doesn't keep a date. */
export function calendarState(
	campaign: Pick<Campaign, 'calendar' | 'today' | 'restockEvery'>
): CalendarState | null {
	if (!campaign.calendar || campaign.today === null) return null;
	return {
		calendar: getCalendar(campaign.calendar).id,
		today: campaign.today,
		restockEvery: campaign.restockEvery
	};
}

/** A date from a form: a year and month and day, or a festival, checked against the calendar. */
export function dateInput(calendarId: CalendarId, value: Record<string, unknown>): number {
	const cal = getCalendar(calendarId);
	const num = (v: unknown) => (v === undefined || v === '' ? undefined : Number(v));
	const which = String(value.month ?? '');
	const parts: DateParts = {
		year: num(value.year) ?? 0,
		...(which.startsWith('festival:')
			? { festival: which.slice('festival:'.length) }
			: { month: num(which), day: num(value.day) })
	};
	if (cal.id === 'days') parts.day = num(value.day);
	if (Math.abs(parts.year) > 100_000) error(400, "That year isn't one the calendar can show.");
	const day = cal.toDay(parts);
	if (day === null) error(400, "That date isn't in the calendar.");
	return day;
}

const restockInput = (value: unknown) => {
	if (value === undefined || value === null || value === '' || value === 'off') return null;
	return int(Number(value), 'restock interval', 1, 3650);
};

/**
 * Starts keeping a date, or changes the calendar or the date. Shops with no
 * restock day yet count as restocked today, so none are due straight away.
 */
export async function setUpCalendar(
	db: Db,
	campaignId: string,
	input: { calendar: unknown; date: Record<string, unknown>; restockEvery: unknown }
) {
	const calendar = oneOf(input.calendar, CALENDAR_IDS, 'calendar');
	const today = dateInput(calendar, input.date);
	const restockEvery = restockInput(input.restockEvery);
	await db.$transaction(async (tx) => {
		const before = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId } });
		await tx.campaign.update({
			where: { id: campaignId },
			data: { calendar, today, restockEvery }
		});
		// A new calendar (or a date set from scratch) starts every shop's clock again.
		if (before.calendar !== calendar) {
			await tx.$executeRaw`
				UPDATE "Shop" s SET "restockedDay" = ${today}
				FROM "Town" t WHERE s."townId" = t.id AND t."campaignId" = ${campaignId}::uuid`;
		} else {
			await stampUnknownRestocks(tx, campaignId, today);
		}
	});
}

/** Shops saved before the campaign kept a date count as restocked on `day`. */
async function stampUnknownRestocks(db: DbOrTx, campaignId: string, day: number) {
	await db.$executeRaw`
		UPDATE "Shop" s SET "restockedDay" = ${day}
		FROM "Town" t
		WHERE s."townId" = t.id AND t."campaignId" = ${campaignId}::uuid AND s."restockedDay" IS NULL`;
}

/** How often shops restock on their own (null: only by hand). */
export async function setRestockEvery(db: DbOrTx, campaignId: string, value: unknown) {
	await db.campaign.update({
		where: { id: campaignId },
		data: { restockEvery: restockInput(value) }
	});
}

/** Stops keeping a date. What's been dated stays, for if the DM turns it back on. */
export async function stopCalendar(db: DbOrTx, campaignId: string) {
	await db.campaign.update({ where: { id: campaignId }, data: { calendar: null } });
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function requireClock(campaign: Campaign): CalendarState {
	const state = calendarState(campaign);
	if (!state) error(400, "This campaign doesn't keep a date yet.");
	return state;
}

export interface TimePassed {
	from: number;
	to: number;
	/** Towns restocked, and how many of their shops. */
	restocked: { town: string; shops: number }[];
	/** Towns that were due but are held. */
	held: string[];
	/** Orders whose day came. */
	ready: { item: string; shop: string; town: string }[];
}

/**
 * Moves the date on by `days`. Shops that are due by the new date restock
 * (unless their town is held, or `restock` is false), and the journal notes
 * what happened.
 */
export async function passTime(
	db: Db,
	campaign: Campaign,
	daysInput: unknown,
	{ restock = true }: { restock?: boolean } = {}
): Promise<TimePassed> {
	const state = requireClock(campaign);
	const days = int(daysInput, 'number of days', 1, 3650);
	const from = state.today;
	const to = from + days;
	await stampUnknownRestocks(db, campaign.id, from);
	await db.campaign.update({ where: { id: campaign.id }, data: { today: to } });
	const moved = { ...campaign, today: to };

	const restocked: TimePassed['restocked'] = [];
	const held: string[] = [];
	if (restock && state.restockEvery) {
		for (const town of await dueTowns(db, campaign.id, to, state.restockEvery)) {
			if (town.held) {
				held.push(town.name);
				continue;
			}
			const shops = await restockDueShops(db, moved, town.id, to - state.restockEvery);
			if (shops) restocked.push({ town: town.name, shops });
		}
	}

	const families = await campaignFamilies(db, campaign.id);
	const orders = await db.specialOrder.findMany({
		where: {
			collectedAt: null,
			readyDay: { gt: from, lte: to },
			shop: { town: { campaignId: campaign.id } }
		},
		orderBy: { readyDay: 'asc' },
		select: { itemName: true, shop: { select: { name: true, town: { select: { name: true } } } } }
	});
	const ready = orders.map((o) => ({
		item: o.itemName,
		shop: renderText(o.shop.name, families),
		town: o.shop.town.name
	}));

	const cal = getCalendar(state.calendar);
	const lines = [
		`${capitalize(formatSpan(cal, days))} passed, to ${formatDay(cal, to)}.`,
		restocked.length &&
			`Restocked: ${restocked.map((r) => `${r.town} (${r.shops} shop${r.shops === 1 ? '' : 's'})`).join(', ')}.`,
		held.length && `Held, not restocked: ${held.join(', ')}.`,
		ready.length &&
			`Orders ready: ${ready.map((r) => `${r.item} at ${r.shop}, ${r.town}`).join('; ')}.`
	].filter(Boolean);
	await db.journalEntry.create({
		data: { campaignId: campaign.id, day: to, kind: 'time', text: lines.join(' '), players: false }
	});
	return { from, to, restocked, held, ready };
}

/** Jumps to a date (forward or back) without restocking anything. */
export async function setDate(db: Db, campaign: Campaign, date: Record<string, unknown>) {
	const state = requireClock(campaign);
	const today = dateInput(state.calendar, date);
	await stampUnknownRestocks(db, campaign.id, state.today);
	await db.campaign.update({ where: { id: campaign.id }, data: { today } });
}

export interface DueTown {
	id: string;
	name: string;
	held: boolean;
	/** How many of its shops are due. */
	shops: number;
	/** The longest any of them has gone without. */
	since: number;
}

/** Towns with at least one shop due a restock on `today`: last restocked `every` or more days before. */
export async function dueTowns(
	db: DbOrTx,
	campaignId: string,
	today: number,
	every: number
): Promise<DueTown[]> {
	const rows = await db.$queryRaw<
		{ id: string; name: string; held: boolean; shops: number; oldest: number }[]
	>`
		SELECT t.id, t.name, t."restockHeld" AS held, count(*)::int AS shops,
			min(s."restockedDay")::int AS oldest
		FROM "Town" t JOIN "Shop" s ON s."townId" = t.id
		WHERE t."campaignId" = ${campaignId}::uuid AND s."restockedDay" <= ${today - every}
		GROUP BY t.id
		ORDER BY t.name`;
	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		held: r.held,
		shops: r.shops,
		since: r.oldest
	}));
}

// ── Events ─────────────────────────────────────────────────────────────────

export interface EventView {
	id: string;
	title: string;
	day: number;
	repeat: Repeat;
	players: boolean;
	townId: string | null;
	town: string | null;
}

const REPEAT_VALUES: readonly Repeat[] = ['none', 'week', 'month', 'year'];

export async function listEvents(
	db: DbOrTx,
	campaignId: string,
	{ playersOnly = false } = {}
): Promise<EventView[]> {
	const rows = await db.calendarEvent.findMany({
		where: { campaignId, ...(playersOnly && { players: true }) },
		orderBy: [{ day: 'asc' }, { createdAt: 'asc' }],
		include: { town: { select: { name: true } } }
	});
	return rows.map((e) => ({
		id: e.id,
		title: e.title,
		day: e.day,
		repeat: e.repeat as Repeat,
		players: e.players,
		townId: e.townId,
		town: e.town?.name ?? null
	}));
}

export async function addEvent(db: DbOrTx, campaign: Campaign, value: Record<string, unknown>) {
	const state = requireClock(campaign);
	const title = text(value.title, 'event', { max: 300, required: true });
	const day = dateInput(state.calendar, value);
	const repeat = oneOf(value.repeat || 'none', REPEAT_VALUES, 'repeat');
	const townId = text(value.townId, 'town', { max: 64 }) || null;
	if (townId) {
		const town = await db.town.findFirst({ where: { id: townId, campaignId: campaign.id } });
		if (!town) error(404, 'No such town.');
	}
	await db.calendarEvent.create({
		data: { campaignId: campaign.id, title, day, repeat, townId, players: value.players === 'on' }
	});
}

export async function removeEvent(db: DbOrTx, campaignId: string, id: string) {
	await db.calendarEvent.deleteMany({ where: { id, campaignId } });
}

// ── The journal ────────────────────────────────────────────────────────────

export interface JournalLine {
	id: string;
	day: number;
	kind: 'note' | 'arrived' | 'time';
	text: string;
	town: string | null;
	players: boolean;
}

/** The journal for a party: its own entries and the world's (time passing), newest first. */
export async function listJournal(
	db: DbOrTx,
	campaignId: string,
	partyId: string,
	{ playersOnly = false } = {}
): Promise<JournalLine[]> {
	const rows = await db.journalEntry.findMany({
		where: {
			campaignId,
			OR: [{ partyId }, { partyId: null }],
			...(playersOnly && { players: true })
		},
		orderBy: [{ day: 'desc' }, { createdAt: 'desc' }],
		include: { town: { select: { name: true } } },
		take: 500
	});
	return rows.map((e) => ({
		id: e.id,
		day: e.day,
		kind: e.kind,
		text: e.text,
		town: e.town?.name ?? null,
		players: e.players
	}));
}

/** The DM's own entry for a day (today, unless they pick another). */
export async function addNote(
	db: DbOrTx,
	campaign: Campaign,
	party: { id: string; currentTownId: string | null },
	value: Record<string, unknown>
) {
	const state = requireClock(campaign);
	const note = text(value.text, 'journal entry', { max: 5000, required: true });
	const day =
		value.year !== undefined || value.day ? dateInput(state.calendar, value) : state.today;
	await db.journalEntry.create({
		data: {
			campaignId: campaign.id,
			partyId: party.id,
			townId: party.currentTownId,
			day,
			kind: 'note',
			text: note,
			players: value.players === 'on'
		}
	});
}

export async function setEntryShown(db: DbOrTx, campaignId: string, id: string, shown: unknown) {
	await db.journalEntry.updateMany({
		where: { id, campaignId },
		data: { players: bool(shown, 'setting') }
	});
}

export async function removeEntry(db: DbOrTx, campaignId: string, id: string) {
	await db.journalEntry.deleteMany({ where: { id, campaignId } });
}

/** The party arrived somewhere: a line in the journal, which players see. */
export async function noteArrival(
	db: DbOrTx,
	campaign: Pick<Campaign, 'id' | 'calendar' | 'today'>,
	partyId: string,
	town: { id: string; name: string }
) {
	if (!campaign.calendar || campaign.today === null) return;
	await db.journalEntry.create({
		data: {
			campaignId: campaign.id,
			partyId,
			townId: town.id,
			day: campaign.today,
			kind: 'arrived',
			text: `Arrived in ${town.name}.`,
			players: true
		}
	});
}

export interface Activity {
	day: number;
	town: string;
	text: string;
	kind: 'met' | 'heard' | 'bought' | 'ordered' | 'collected';
	relation?: Relation;
}

/**
 * What the party did, by in-world day, from the record it already keeps:
 * keepers met, rumours heard, purchases, orders placed and collected.
 */
export async function partyActivity(
	db: DbOrTx,
	partyId: string,
	families: Family[]
): Promise<Activity[]> {
	const shopSelect = { select: { name: true, town: { select: { name: true } } } } as const;
	const [met, heard, bought, orders] = await Promise.all([
		db.partyKeeper.findMany({
			where: { partyId, metDay: { not: null } },
			select: {
				metDay: true,
				standing: true,
				keeper: { select: { firstName: true, shop: shopSelect } }
			}
		}),
		db.partyRumour.findMany({
			where: { partyId, heardDay: { not: null } },
			select: {
				heardDay: true,
				rumour: { select: { keeper: { select: { firstName: true, shop: shopSelect } } } }
			}
		}),
		db.purchase.findMany({
			where: { partyId, day: { not: null } },
			select: { day: true, itemName: true, qty: true, shop: shopSelect }
		}),
		db.specialOrder.findMany({
			where: { partyId, OR: [{ placedDay: { not: null } }, { collectedDay: { not: null } }] },
			select: { placedDay: true, collectedDay: true, itemName: true, shop: shopSelect }
		})
	]);
	const shop = (s: { name: string }) => renderText(s.name, families);
	const out: Activity[] = [];
	for (const m of met) {
		out.push({
			day: m.metDay!,
			town: m.keeper.shop.town.name,
			kind: 'met',
			text: `Met ${m.keeper.firstName} at ${shop(m.keeper.shop)}`,
			...(m.standing && { relation: m.standing })
		});
	}
	for (const h of heard) {
		const k = h.rumour.keeper;
		out.push({
			day: h.heardDay!,
			town: k.shop.town.name,
			kind: 'heard',
			text: `Heard a rumour from ${k.firstName} at ${shop(k.shop)}`
		});
	}
	// Several buys of one thing in one shop on one day read as one line.
	const buys = new Map<string, Activity & { qty: number; item: string; shopName: string }>();
	for (const b of bought) {
		const key = `${b.day}|${b.shop.town.name}|${b.shop.name}|${b.itemName}`;
		const entry = buys.get(key);
		if (entry) entry.qty += b.qty;
		else
			buys.set(key, {
				day: b.day!,
				town: b.shop.town.name,
				kind: 'bought',
				text: '',
				qty: b.qty,
				item: b.itemName,
				shopName: shop(b.shop)
			});
	}
	for (const { qty, item, shopName, ...entry } of buys.values()) {
		out.push({ ...entry, text: `Bought ${qty > 1 ? `${qty} × ` : ''}${item} at ${shopName}` });
	}
	for (const o of orders) {
		if (o.placedDay !== null) {
			out.push({
				day: o.placedDay,
				town: o.shop.town.name,
				kind: 'ordered',
				text: `Ordered ${o.itemName} from ${shop(o.shop)}`
			});
		}
		if (o.collectedDay !== null) {
			out.push({
				day: o.collectedDay,
				town: o.shop.town.name,
				kind: 'collected',
				text: `Collected ${o.itemName} from ${shop(o.shop)}`
			});
		}
	}
	return out.sort((a, b) => b.day - a.day);
}

/** Orders a party is waiting on that are dated, for "what's coming" lists. */
export async function datedOrders(db: DbOrTx, partyId: string, families: Family[]) {
	const rows = await db.specialOrder.findMany({
		where: { partyId, collectedAt: null, readyDay: { not: null } },
		orderBy: { readyDay: 'asc' },
		select: {
			itemName: true,
			readyDay: true,
			shop: { select: { name: true, town: { select: { id: true, name: true } } } }
		}
	});
	return rows.map((o) => ({
		item: o.itemName,
		readyDay: o.readyDay!,
		shop: renderText(o.shop.name, families),
		town: o.shop.town.name,
		townId: o.shop.town.id
	}));
}
