import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';

export const prerender = false;

const PAGE = '/account/password';

/**
 * Choosing a new password: after following a reset email's link (which signs
 * them in), or any time while signed in.
 */
export const load: PageServerLoad = ({ locals }) => {
	if (!locals.user) redirect(303, `/login?next=${encodeURIComponent(PAGE)}`);
	return { email: locals.user.email ?? '' };
};

export const actions = {
	default: async ({ request, locals }) => {
		if (!locals.supabase || !locals.user) redirect(303, `/login?next=${encodeURIComponent(PAGE)}`);
		const password = String((await request.formData()).get('password') ?? '');
		if (password.length < 6) return fail(400, { message: 'Use at least 6 characters.' });

		const { error } = await locals.supabase.auth.updateUser({ password });
		if (error) return fail(400, { message: error.message });
		return { saved: true };
	}
} satisfies Actions;
