import { json } from '@sveltejs/kit';
import { dmAccess } from '#lib/server/guard.ts';
import { applyTownOp, parseOp } from '#lib/server/towns.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/** One change to a saved town (a `TownOp`); answers with the town afterwards. */
export const POST: RequestHandler = async (event) => {
	const { campaign, party, db } = await dmAccess(event, { api: true });
	const op = parseOp(await event.request.json());
	// The DM's own notes change nothing players see, so open player pages aren't told.
	if (op.op === 'notes' || op.op === 'note') event.locals.announce = false;
	return json(await applyTownOp(db, campaign, party.id, event.params.townId, op));
};
