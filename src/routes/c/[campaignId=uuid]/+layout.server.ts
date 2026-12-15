import {
	campaignFamilies,
	customFamilyRoles,
	listMustHaves,
	shownFamilies
} from '#lib/server/campaigns.ts';
import { calendarState } from '#lib/server/calendar.ts';
import { dmAccess } from '#lib/server/guard.ts';
import type { LayoutServerLoad } from './$types';

export const prerender = false;

/** The campaign every page under /c/[campaignId] works in, and the party being looked at. */
export const load: LayoutServerLoad = async (event) => {
	const { campaign, parties, party, db } = await dmAccess(event);
	const stored = await campaignFamilies(db, campaign.id);
	return {
		campaign: {
			id: campaign.id,
			name: campaign.name,
			avoidRepeats: campaign.avoidRepeats,
			rumourMode: campaign.rumourMode,
			standingPrices: campaign.standingPrices,
			/** The in-world date, when the campaign keeps one. */
			clock: calendarState(campaign)
		},
		parties: parties.map((p) => ({
			id: p.id,
			name: p.name,
			currentTownId: p.currentTownId,
			/** Its player link's token, if it has one (DMs only see this). */
			playerToken: p.playerToken,
			/** When that link closes until it's reopened (ISO time). */
			playerLinkClosesAt: p.playerLinkExpiresAt?.toISOString() ?? null
		})),
		party: { id: party.id, name: party.name, currentTownId: party.currentTownId },
		families: shownFamilies(stored),
		customFamilies: await customFamilyRoles(db, campaign.id),
		mustHaves: await listMustHaves(db, campaign.id)
	};
};
