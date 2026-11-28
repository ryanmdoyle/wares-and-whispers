import { json } from '@sveltejs/kit';
import { dmAccess } from '#lib/server/guard.ts';
import { saveBookTown } from '#lib/server/towns.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/** Saves a town from a published adventure. */
export const POST: RequestHandler = async (event) => {
	const { campaign, db } = await dmAccess(event, { api: true });
	return json({ id: await saveBookTown(db, campaign, await event.request.json()) });
};
