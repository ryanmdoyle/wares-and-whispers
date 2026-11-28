import { json } from '@sveltejs/kit';
import { playerView, shared } from '#lib/server/player.ts';
import { playerHeaders, seqOf } from '#lib/server/playercache.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/** Everything the party knows, again (after a change across the campaign, or a reconnect). */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const seq = seqOf(url);
	const view = seq
		? await shared(`view|${params.token}|${seq}`, () => playerView(locals.db, params.token))
		: await playerView(locals.db, params.token);
	return json(view, { headers: playerHeaders(seq) });
};
