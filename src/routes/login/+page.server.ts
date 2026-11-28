import { fail, redirect } from '@sveltejs/kit';
import { dev } from '$app/env';
import { SIGN_IN_PROVIDERS } from '$app/env/private';
import { PUBLIC_SUPABASE_URL } from '$app/env/public';
import { offeredProviders, safeNext } from '#lib/server/auth.ts';
import { ensureProfile } from '#lib/server/profiles.ts';
import type { Actions, PageServerLoad } from './$types';

export const prerender = false;

const NOT_CONFIGURED = "Signing in isn't set up on this server yet.";

/** Discord, Google: only the ones this server is set up for (`SIGN_IN_PROVIDERS`). */
const offered = offeredProviders(SIGN_IN_PROVIDERS);

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user) redirect(303, safeNext(url.searchParams.get('next')));
	return {
		configured: Boolean(locals.supabase),
		/** `npm run dev` only: sign in as a local test DM without Supabase. */
		devSignIn: dev,
		providers: offered.map((p) => ({ ...p })),
		problem: url.searchParams.get('error')
	};
};

function credentials(form: FormData) {
	const email = String(form.get('email') ?? '').trim();
	const password = String(form.get('password') ?? '');
	return { email, password, missing: !email || !password };
}

export const actions = {
	signin: async ({ request, locals, url }) => {
		if (!locals.supabase) return fail(503, { message: NOT_CONFIGURED });
		const { email, password, missing } = credentials(await request.formData());
		if (missing) return fail(400, { email, message: 'Enter your email and password.' });

		const { data, error } = await locals.supabase.auth.signInWithPassword({ email, password });
		if (error) return fail(400, { email, message: error.message });
		await ensureProfile(locals.db, data.user);
		redirect(303, safeNext(url.searchParams.get('next')));
	},

	signup: async ({ request, locals, url }) => {
		if (!locals.supabase) return fail(503, { message: NOT_CONFIGURED });
		const { email, password, missing } = credentials(await request.formData());
		if (missing) return fail(400, { email, message: 'Enter an email and a password.' });

		const { data, error } = await locals.supabase.auth.signUp({
			email,
			password,
			options: { emailRedirectTo: `${url.origin}/auth/callback` }
		});
		if (error) return fail(400, { email, message: error.message });
		// With email confirmation off, they're signed in already.
		if (data.session && data.user) {
			await ensureProfile(locals.db, data.user);
			redirect(303, safeNext(url.searchParams.get('next')));
		}
		return { email, sent: true };
	},

	/**
	 * Forgot the password: Supabase emails a link that signs them in and lands
	 * on /account/password to choose a new one. The answer is the same whether
	 * or not the address has an account, so this can't be used to find out
	 * who does.
	 */
	reset: async ({ request, locals, url }) => {
		if (!locals.supabase) return fail(503, { message: NOT_CONFIGURED });
		const email = String((await request.formData()).get('email') ?? '').trim();
		if (!email) return fail(400, { email, message: 'Enter your email.' });

		const back = new URL('/auth/callback', url.origin);
		back.searchParams.set('next', '/account/password');
		const { error } = await locals.supabase.auth.resetPasswordForEmail(email, {
			redirectTo: back.href
		});
		// Rate limits and a sender that's not set up: worth saying, and Supabase
		// doesn't report an unknown address as an error, so this gives nothing away.
		if (error) return fail(error.status === 429 ? 429 : 400, { email, message: error.message });
		return { email, resetSent: true };
	},

	oauth: async ({ request, locals, url }) => {
		if (!locals.supabase) return fail(503, { message: NOT_CONFIGURED });
		const provider = (await request.formData()).get('provider');
		const chosen = offered.find((p) => p.id === provider);
		if (!chosen) return fail(400, { message: 'Pick a way to sign in.' });

		const back = new URL('/auth/callback', url.origin);
		back.searchParams.set('next', safeNext(url.searchParams.get('next')));
		const { data, error } = await locals.supabase.auth.signInWithOAuth({
			provider: chosen.id,
			options: { redirectTo: back.href }
		});
		if (error || !data.url) return fail(400, { message: error?.message ?? 'That didn’t work.' });
		// Off to Supabase, which sends them on to Discord or Google. Only its origin is allowed.
		redirect(303, data.url, { external: [new URL(PUBLIC_SUPABASE_URL!).origin] });
	}
} satisfies Actions;
