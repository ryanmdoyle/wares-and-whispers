import { fail } from '@sveltejs/kit';
import { resetFamilies, saveFamily } from '#lib/server/campaigns.ts';
import { dmAccess } from '#lib/server/guard.ts';
import type { Actions } from './$types';

export const actions = {
	/** Saves one family as the page has it (names as shown; stored with placeholders). */
	save: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const form = await event.request.formData();
		let family: unknown;
		try {
			family = JSON.parse(String(form.get('family')));
		} catch {
			return fail(400, { message: 'That family could not be read.' });
		}
		await saveFamily(db, campaign.id, form.get('role'), family);
	},

	/** Puts one family (or, without a role, all of them) back to the built-in version. */
	reset: async (event) => {
		const { campaign, db } = await dmAccess(event);
		const role = (await event.request.formData()).get('role');
		await resetFamilies(db, campaign.id, role ? String(role) : undefined);
	}
} satisfies Actions;
