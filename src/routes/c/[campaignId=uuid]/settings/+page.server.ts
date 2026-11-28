import { fail, redirect } from '@sveltejs/kit';
import {
	createParty,
	deleteCampaign,
	deleteParty,
	listMustHaves,
	renameParty,
	requireParty,
	setMustHaves,
	updateCampaign
} from '#lib/server/campaigns.ts';
import { dmAccess } from '#lib/server/guard.ts';
import { closePlayerLink, newPlayerLink, reopenPlayerLink } from '#lib/server/player.ts';
import { rememberParty } from '#lib/server/session.ts';
import { stockMustHavesEverywhere, townsLackingMustHaves } from '#lib/server/towns.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { campaign, db } = await dmAccess(event);
	const mustHaves = await listMustHaves(db, campaign.id);
	return { lacking: await townsLackingMustHaves(db, campaign.id, mustHaves) };
};

const form = async (request: Request) => Object.fromEntries(await request.formData());

export const actions = {
	settings: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const data = await form(event.request);
		await updateCampaign(db, campaign.id, {
			name: data.name,
			avoidRepeats: data.avoidRepeats === 'on',
			standingPrices: data.standingPrices === 'on'
		});
		return { saved: 'settings' };
	},

	mustHaves: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { list } = await form(event.request);
		let value: unknown;
		try {
			value = JSON.parse(String(list));
		} catch {
			return fail(400, { message: 'That list of town minimums could not be read.' });
		}
		await setMustHaves(db, campaign.id, value);
	},

	stockMustHaves: async (event) => {
		const { campaign, db } = await dmAccess(event);
		return { stocked: await stockMustHavesEverywhere(db, campaign) };
	},

	chooseParty: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { partyId } = await form(event.request);
		const party = await requireParty(db, campaign.id, String(partyId));
		rememberParty(event.cookies, campaign.id, party.id);
		// Only changes which party the DM's pages show.
		event.locals.announce = false;
	},

	createParty: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { name } = await form(event.request);
		const party = await createParty(db, campaign.id, name);
		rememberParty(event.cookies, campaign.id, party.id);
	},

	renameParty: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { partyId, name } = await form(event.request);
		await renameParty(db, campaign.id, String(partyId), name);
	},

	deleteParty: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { partyId } = await form(event.request);
		await deleteParty(db, campaign.id, String(partyId));
	},

	newPlayerLink: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { partyId } = await form(event.request);
		await newPlayerLink(db, campaign.id, String(partyId));
	},

	reopenPlayerLink: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { partyId } = await form(event.request);
		await reopenPlayerLink(db, campaign.id, String(partyId));
	},

	closePlayerLink: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const { partyId } = await form(event.request);
		await closePlayerLink(db, campaign.id, String(partyId));
	},

	deleteCampaign: async (event) => {
		const { campaign, user, db } = await dmAccess(event);
		await deleteCampaign(db, user.id, campaign.id);
		redirect(303, '/c');
	}
} satisfies Actions;
