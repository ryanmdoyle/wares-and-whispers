import { redirect } from '@sveltejs/kit';
import { setPartyTown } from '#lib/server/campaigns.ts';
import { dmAccess } from '#lib/server/guard.ts';
import { deleteTown, getTownPage, townNames } from '#lib/server/towns.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { campaign, party, db } = await dmAccess(event);
	return {
		page: await getTownPage(db, campaign, party.id, event.params.townId),
		/** For linking rumours to towns already saved. */
		towns: await townNames(db, campaign.id)
	};
};

export const actions = {
	/** Marks this as the town the party is in (or not). */
	here: async (event) => {
		const { campaign, party, db } = await dmAccess(event);
		const here = (await event.request.formData()).get('here') === 'true';
		await setPartyTown(db, campaign.id, party.id, here ? event.params.townId : null);
	},

	forget: async (event) => {
		const { campaign, db } = await dmAccess(event);
		await deleteTown(db, campaign.id, event.params.townId);
		redirect(303, `/c/${campaign.id}/towns`);
	}
} satisfies Actions;
