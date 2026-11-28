import type { Cookies } from '@sveltejs/kit';

/** The campaign the DM last worked in, so the generator saves there. */
export const CAMPAIGN_COOKIE = 'ww_campaign';

/** Which party the DM is looking at in a campaign. */
const partyCookie = (campaignId: string) => `ww_party_${campaignId}`;

const YEAR = 60 * 60 * 24 * 365;

export function rememberCampaign(cookies: Cookies, campaignId: string) {
	cookies.set(CAMPAIGN_COOKIE, campaignId, { path: '/', maxAge: YEAR, sameSite: 'lax' });
}

export function chosenParty(cookies: Cookies, campaignId: string): string | undefined {
	return cookies.get(partyCookie(campaignId));
}

export function rememberParty(cookies: Cookies, campaignId: string, partyId: string) {
	cookies.set(partyCookie(campaignId), partyId, { path: '/', maxAge: YEAR, sameSite: 'lax' });
}
