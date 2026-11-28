import { error, redirect } from '@sveltejs/kit';
import { dev } from '$app/env';
import { DEV_COOKIE, DEV_USER } from '#lib/server/devauth.ts';
import { ensureProfile } from '#lib/server/profiles.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

/** Development only: signs in as the local test DM. */
export const POST: RequestHandler = async ({ cookies, locals }) => {
	if (!dev) error(404, 'Not found');
	await ensureProfile(locals.db, { ...DEV_USER, user_metadata: { full_name: 'Test DM' } });
	cookies.set(DEV_COOKIE, '1', { path: '/', httpOnly: true, sameSite: 'lax', secure: false });
	redirect(303, '/c');
};
