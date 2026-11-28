import { fail } from '@sveltejs/kit';
import {
	addBankRumours,
	campaignFamilies,
	listBank,
	removeBankRumour,
	updateBankRumour,
	updateCampaign
} from '#lib/server/campaigns.ts';
import { dmAccess } from '#lib/server/guard.ts';
import { rumourPlacements } from '#lib/server/towns.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { campaign, party, db } = await dmAccess(event);
	const families = await campaignFamilies(db, campaign.id);
	return {
		bank: await listBank(db, campaign.id, families),
		placements: await rumourPlacements(db, campaign.id, party.id, families)
	};
};

function parse(value: FormDataEntryValue | null): unknown {
	try {
		return JSON.parse(String(value));
	} catch {
		return undefined;
	}
}

export const actions = {
	mode: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const form = await event.request.formData();
		await updateCampaign(db, campaign.id, { rumourMode: form.get('mode') });
	},

	add: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const form = await event.request.formData();
		const count = await addBankRumours(db, campaign.id, {
			lines: parse(form.get('lines')),
			truth: form.get('truth'),
			roles: parse(form.get('roles'))
		});
		return { count };
	},

	update: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const form = await event.request.formData();
		const patch = parse(form.get('patch'));
		if (typeof patch !== 'object' || !patch)
			return fail(400, { message: 'That change could not be read.' });
		await updateBankRumour(db, campaign.id, String(form.get('id')), patch);
	},

	remove: async (event) => {
		const { campaign, db } = await dmAccess(event);
		await removeBankRumour(db, campaign.id, String((await event.request.formData()).get('id')));
	}
} satisfies Actions;
