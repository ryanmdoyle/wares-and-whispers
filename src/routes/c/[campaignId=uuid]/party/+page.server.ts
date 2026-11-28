import { campaignFamilies, setPartyTown } from '#lib/server/campaigns.ts';
import { dmAccess } from '#lib/server/guard.ts';
import { loadTownsForParty, partyPurchases } from '#lib/server/towns.ts';
import type { Actions, PageServerLoad } from './$types';

/** Every town as the party sees it; the page works out the rest (party.ts). */
export const load: PageServerLoad = async (event) => {
	const { campaign, party, db } = await dmAccess(event);
	const families = await campaignFamilies(db, campaign.id);
	return {
		towns: await loadTownsForParty(db, campaign.id, party.id, families),
		/** This party's purchases (the towns' sold counts are every party's, since the last restock). */
		bought: await partyPurchases(db, party.id)
	};
};

export const actions = {
	/** Where the party is now (or nowhere in particular). */
	here: async (event) => {
		const { campaign, party, db } = await dmAccess(event);
		const townId = String((await event.request.formData()).get('townId') ?? '');
		await setPartyTown(db, campaign.id, party.id, townId || null);
	}
} satisfies Actions;
