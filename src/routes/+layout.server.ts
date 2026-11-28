import { dev } from '$app/env';
import { ensureCampaign, listCampaigns } from '#lib/server/campaigns.ts';
import { CAMPAIGN_COOKIE } from '#lib/server/session.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, params, cookies }) => {
	const base = {
		user: locals.user,
		/** Whether signing in is set up on this server (always, while developing). */
		accounts: Boolean(locals.supabase) || dev,
		/** The signed-in DM's campaigns. */
		campaigns: [] as { id: string; name: string }[],
		/** The campaign they're working in. */
		campaignId: null as string | null
	};
	if (!locals.user) return base;

	let campaigns = await listCampaigns(locals.db, locals.user.id);
	if (!campaigns.length) {
		await ensureCampaign(locals.db, locals.user.id);
		campaigns = await listCampaigns(locals.db, locals.user.id);
	}
	const wanted =
		(params as Record<string, string | undefined>).campaignId ?? cookies.get(CAMPAIGN_COOKIE);
	const current = campaigns.find((c) => c.id === wanted) ?? campaigns[0];
	return {
		...base,
		campaigns: campaigns.map(({ id, name }) => ({ id, name })),
		campaignId: current.id
	};
};
