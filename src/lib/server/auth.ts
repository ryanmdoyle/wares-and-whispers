/** Sign-in services offered alongside email and password (each is switched on in Supabase). */
export const PROVIDERS = [
	{ id: 'discord', label: 'Discord' },
	{ id: 'google', label: 'Google' }
] as const;

/** The services a setting like `"discord, google"` names, in the usual order. None when unset. */
export function offeredProviders(setting: string | undefined) {
	const named = new Set((setting ?? '').split(',').map((s) => s.trim().toLowerCase()));
	return PROVIDERS.filter((p) => named.has(p.id));
}

/** Where to go after signing in: only ever a page on this site. */
export function safeNext(next: string | null | undefined): string {
	return next?.startsWith('/') && !next.startsWith('//') ? next : '/';
}
