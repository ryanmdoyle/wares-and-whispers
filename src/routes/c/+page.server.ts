import { fail, redirect } from '@sveltejs/kit';
import { createCampaign, deleteCampaign, listCampaigns } from '#lib/server/campaigns.ts';
import { importBackup } from '#lib/server/importer.ts';
import type { Actions, PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ locals, url, parent }) => {
	if (!locals.user) redirect(303, `/login?next=${encodeURIComponent(url.pathname)}`);
	// The layout makes a first campaign for someone new; list after it has.
	await parent();
	return { list: await listCampaigns(locals.db, locals.user.id) };
};

export const actions = {
	create: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const copyFrom = String(form.get('copyFrom') ?? '') || undefined;
		const campaign = await createCampaign(
			locals.db,
			locals.user.id,
			String(form.get('name') ?? ''),
			copyFrom
		);
		redirect(303, `/c/${campaign.id}/towns`);
	},

	delete: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const id = String((await request.formData()).get('id') ?? '');
		await deleteCampaign(locals.db, locals.user.id, id);
		return { deleted: true };
	},

	import: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const file = (await request.formData()).get('backup');
		if (!(file instanceof File) || !file.size)
			return fail(400, { importError: 'Pick a backup file.' });
		if (file.size > 20 * 1024 * 1024) {
			return fail(400, { importError: 'That file is too big to be a backup.' });
		}
		let data: unknown;
		try {
			data = JSON.parse(await file.text());
		} catch {
			return fail(400, { importError: "That file isn't a backup (it isn't JSON)." });
		}
		const imported = await importBackup(locals.db, locals.user.id, data);
		return { imported };
	}
} satisfies Actions;
