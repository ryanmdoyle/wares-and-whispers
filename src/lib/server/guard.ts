import { error, redirect, type Cookies } from '@sveltejs/kit';
import { listParties, requireCampaign } from './campaigns.ts';
import { chosenParty, rememberCampaign } from './session.ts';

interface CampaignEvent {
	locals: App.Locals;
	params: { campaignId?: string };
	cookies: Cookies;
	url: URL;
}

/**
 * For pages and endpoints under /c/[campaignId]: the signed-in DM, their
 * campaign and the party they're looking at. Pages send someone signed out
 * to sign in; endpoints (`api`) answer 401.
 */
export async function dmAccess(event: CampaignEvent, { api = false } = {}) {
	const { locals, params, cookies, url } = event;
	const user = locals.user;
	if (!user) {
		if (api) error(401, 'Sign in first.');
		redirect(303, `/login?next=${encodeURIComponent(url.pathname + url.search)}`);
	}
	const campaign = await requireCampaign(locals.db, user.id, params.campaignId ?? '');
	if (!api) rememberCampaign(cookies, campaign.id);
	const parties = await listParties(locals.db, campaign.id);
	const party = parties.find((p) => p.id === chosenParty(cookies, campaign.id)) ?? parties[0];
	return { user, campaign, parties, party, db: locals.db };
}
