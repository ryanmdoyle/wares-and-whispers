import { fail } from '@sveltejs/kit';
import {
	addEvent,
	addNote,
	calendarState,
	datedOrders,
	dueTowns,
	listEvents,
	listJournal,
	partyActivity,
	passTime,
	removeEntry,
	removeEvent,
	setDate,
	setEntryShown,
	setRestockEvery,
	setUpCalendar,
	stopCalendar
} from '#lib/server/calendar.ts';
import { campaignFamilies } from '#lib/server/campaigns.ts';
import { dmAccess } from '#lib/server/guard.ts';
import { townNames } from '#lib/server/towns.ts';
import type { Actions, PageServerLoad } from './$types';

/** How far ahead the page looks for restocks coming due. */
const LOOKAHEAD = 30;

export const load: PageServerLoad = async (event) => {
	const { campaign, party, db } = await dmAccess(event);
	const clock = calendarState(campaign);
	if (!clock) return { clock: null };
	const families = await campaignFamilies(db, campaign.id);
	const every = clock.restockEvery;
	return {
		clock,
		events: await listEvents(db, campaign.id),
		journal: await listJournal(db, campaign.id, party.id),
		activity: await partyActivity(db, party.id, families),
		orders: await datedOrders(db, party.id, families),
		/** Towns due a restock now, and those coming due in the next while. */
		due: every ? await dueTowns(db, campaign.id, clock.today, every) : [],
		soon: every ? await dueTowns(db, campaign.id, clock.today + LOOKAHEAD, every) : [],
		towns: (await townNames(db, campaign.id)).sort((a, b) => a.name.localeCompare(b.name))
	};
};

const form = async (request: Request) => Object.fromEntries(await request.formData());

export const actions = {
	setUp: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const data = await form(event.request);
		await setUpCalendar(db, campaign.id, {
			calendar: data.calendar,
			date: data,
			restockEvery: data.restockEvery
		});
		return { saved: 'setUp' };
	},

	restockEvery: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const data = await form(event.request);
		await setRestockEvery(db, campaign.id, data.restockEvery);
		return { saved: 'restockEvery' };
	},

	stop: async (event) => {
		const { campaign, db } = await dmAccess(event);
		await stopCalendar(db, campaign.id);
	},

	passTime: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const data = await form(event.request);
		const days = Number(data.days);
		if (!Number.isInteger(days) || days < 1 || days > 3650) {
			return fail(400, { message: 'Pass between 1 and 3,650 days.' });
		}
		const passed = await passTime(db, campaign, days, { restock: data.restock === 'on' });
		return { passed };
	},

	setDate: async (event) => {
		const { campaign, db } = await dmAccess(event);
		await setDate(db, campaign, await form(event.request));
	},

	addEvent: async (event) => {
		const { campaign, db } = await dmAccess(event);
		await addEvent(db, campaign, await form(event.request));
	},

	removeEvent: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { id } = await form(event.request);
		await removeEvent(db, campaign.id, String(id));
	},

	addNote: async (event) => {
		const { campaign, party, db } = await dmAccess(event);
		await addNote(db, campaign, party, await form(event.request));
	},

	showNote: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { id, players } = await form(event.request);
		await setEntryShown(db, campaign.id, String(id), players === 'true');
	},

	removeNote: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { id } = await form(event.request);
		await removeEntry(db, campaign.id, String(id));
	}
} satisfies Actions;
