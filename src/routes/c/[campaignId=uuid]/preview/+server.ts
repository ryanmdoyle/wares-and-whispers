import { json } from '@sveltejs/kit';
import { campaignFamilies, listMustHaves, shownFamilies } from '#lib/server/campaigns.ts';
import { dmAccess } from '#lib/server/guard.ts';
import { previewSeedTown, seedParams, townNames } from '#lib/server/towns.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/**
 * The town a seed builds in this campaign, for the Generate page: the saved
 * copy if there is one, otherwise built with the campaign's families and
 * history (not saved).
 */
export const GET: RequestHandler = async (event) => {
	const { campaign, party, db } = await dmAccess(event, { api: true });
	const query = Object.fromEntries(event.url.searchParams);
	const params = seedParams({ ...query, tier: query.size, version: query.v });
	return json({
		page: await previewSeedTown(db, campaign, party.id, params),
		towns: await townNames(db, campaign.id),
		campaign: { name: campaign.name, standingPrices: campaign.standingPrices },
		families: shownFamilies(await campaignFamilies(db, campaign.id)),
		mustHaves: await listMustHaves(db, campaign.id)
	});
};
