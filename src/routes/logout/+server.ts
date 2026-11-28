import { redirect } from '@sveltejs/kit';
import { dev } from '$app/env';
import { DEV_COOKIE } from '#lib/server/devauth.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async ({ locals, cookies }) => {
	await locals.supabase?.auth.signOut();
	if (dev) cookies.delete(DEV_COOKIE, { path: '/' });
	redirect(303, '/');
};
