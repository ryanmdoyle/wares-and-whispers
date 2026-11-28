import { redirect } from '@sveltejs/kit';
import { safeNext } from '#lib/server/auth.ts';
import type { PageServerLoad } from './$types';

/**
 * Opening a campaign makes it the current one (the layout remembers it), then
 * goes to `?next=` (the Generate page, when switching there) or its towns.
 */
export const load: PageServerLoad = ({ params, url }) => {
	const next = url.searchParams.get('next');
	redirect(303, next ? safeNext(next) : `/c/${params.campaignId}/towns`);
};
