import { json } from '@sveltejs/kit';
import { playerUpdate, shared } from '#lib/server/player.ts';
import { playerHeaders, seqOf } from '#lib/server/playercache.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/** One town again after a change there, with the party's lists. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const seq = seqOf(url);
	const work = () => playerUpdate(locals.db, params.token, params.townId);
	const update = seq
		? await shared(`town|${params.token}|${params.townId}|${seq}`, work)
		: await work();
	return json(update, { headers: playerHeaders(seq) });
};
