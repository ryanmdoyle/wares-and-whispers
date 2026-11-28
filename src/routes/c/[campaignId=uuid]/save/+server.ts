import { json } from '@sveltejs/kit';
import { dmAccess } from '#lib/server/guard.ts';
import { saveSeedTown, seedParams } from '#lib/server/towns.ts';
import { record } from '#lib/server/validate.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/** Saves the town a seed builds in this campaign (or finds it saved). */
export const POST: RequestHandler = async (event) => {
	const { campaign, db } = await dmAccess(event, { api: true });
	const params = seedParams(record(await event.request.json(), 'town'));
	return json({ id: await saveSeedTown(db, campaign, params) });
};
