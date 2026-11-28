/*
 * Signing in without Supabase while developing (`npm run dev`), so the
 * signed-in pages can be tried against a local database. Everything that uses
 * this checks `dev` from `$app/env`, which is false in production builds, so
 * none of it exists in the deployed app.
 */

export const DEV_COOKIE = 'ww_dev_user';

/** The one local test account. */
export const DEV_USER: SignedInUser = {
	id: '00000000-0000-7000-8000-00000000d0e0',
	email: 'dm@localhost'
};
