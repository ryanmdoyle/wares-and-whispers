import { playerView } from '#lib/server/player.ts';
import type { PageServerLoad } from './$types';

export const prerender = false;

/** What the party with this link knows. No sign-in: the link is the key. */
export const load: PageServerLoad = async ({ locals, params, setHeaders }) => {
	setHeaders({ 'x-robots-tag': 'noindex', 'cache-control': 'no-store' });
	return { view: await playerView(locals.db, params.token) };
};
