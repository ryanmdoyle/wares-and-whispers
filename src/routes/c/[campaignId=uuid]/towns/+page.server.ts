import { dmAccess } from '#lib/server/guard.ts';
import { listTowns } from '#lib/server/towns.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { campaign, party, db } = await dmAccess(event);
	return { towns: await listTowns(db, campaign.id, party) };
};
