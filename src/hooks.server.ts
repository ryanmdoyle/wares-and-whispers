import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { error, type RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';
import { afterResponse, closeDb, openDb } from '#platform';
import type { Db } from '#lib/server/db.ts';
import { DEV_COOKIE, DEV_USER } from '#lib/server/devauth.ts';
import { announce, campaignTopic, whatChanged } from '#lib/server/realtime.ts';
import { headTags, NO_SCRIPT, seoFor } from '#lib/seo.ts';

/** Supabase for one request, keeping its sign-in cookies in step with the browser's. */
function supabaseFor(event: RequestEvent): SupabaseClient | null {
	if (!PUBLIC_SUPABASE_URL || !PUBLIC_SUPABASE_PUBLISHABLE_KEY) return null;
	return createServerClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
		cookies: {
			getAll: () => event.cookies.getAll(),
			setAll: (cookies) => {
				for (const { name, value, options } of cookies) {
					event.cookies.set(name, value, { ...options, path: '/' });
				}
			}
		}
	});
}

/** Who's signed in. The token is checked against Supabase's signing keys, not just read. */
async function signedIn(supabase: SupabaseClient | null): Promise<SignedInUser | null> {
	if (!supabase) return null;
	const { data, error: problem } = await supabase.auth.getClaims();
	if (problem || !data?.claims.sub) return null;
	return { id: data.claims.sub, email: data.claims.email };
}

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.supabase = supabaseFor(event);
	event.locals.user = await signedIn(event.locals.supabase);
	// `npm run dev` only: the local test DM (see devauth.ts).
	if (dev && !event.locals.user && event.cookies.get(DEV_COOKIE)) event.locals.user = DEV_USER;

	// Opened the first time something uses it, so pages that don't need the
	// database (the generator) never connect.
	let db: Db | undefined;
	Object.defineProperty(event.locals, 'db', {
		get(): Db {
			db ??= openDb() ?? error(503, 'The database is not configured.');
			return db;
		}
	});

	let response: Response | undefined;
	try {
		// Pages render in the browser, so the title, description and share card
		// crawlers see are put in here (app.html marks the spot).
		const seo = seoFor(event.route.id, event.url.pathname);
		response = await resolve(event, {
			// A page rendered on the server already has its <title> (from the
			// layout) and its text, so it needs neither the title nor the note
			// for visitors without JavaScript.
			transformPageChunk: ({ html }) => {
				const rendered = html.includes('<title>');
				return html
					.replace('<!--seo-->', () => headTags(seo, { withTitle: !rendered }))
					.replace('<!--noscript-->', rendered ? '' : NO_SCRIPT);
			},
			// Supabase reads these when it runs in the browser after a server load.
			filterSerializedResponseHeaders: (name) =>
				name === 'content-range' || name === 'x-supabase-api-version'
		});
		return response;
	} finally {
		if (db) closeDb(db);
		// Tell the campaign's open player pages what changed, after responding.
		const changed = whatChanged(
			event.request.method,
			event.route.id,
			response?.status ?? 500,
			event.params,
			event.locals.announce
		);
		if (changed && PUBLIC_SUPABASE_URL && PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
			afterResponse(
				announce({
					url: PUBLIC_SUPABASE_URL,
					key: PUBLIC_SUPABASE_PUBLISHABLE_KEY,
					topic: campaignTopic(changed.campaignId),
					message: {
						...(changed.townId && { townId: changed.townId }),
						seq: Date.now() * 1000 + Math.floor(Math.random() * 1000)
					}
				}).catch((err) => console.warn('Live update not sent:', err))
			);
		}
	}
};
