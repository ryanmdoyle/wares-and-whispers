/**
 * Headers for a player-link answer. Asked for with `?seq=` (the change that
 * prompted it), the answer never changes, so Vercel's CDN may hand the same
 * one to every player for half a minute. Without it, nothing is cached.
 */
export function playerHeaders(seq: string | null): Record<string, string> {
	const headers: Record<string, string> = { 'x-robots-tag': 'noindex' };
	headers['cache-control'] =
		seq && /^\d{1,20}$/.test(seq) ? 'public, max-age=0, s-maxage=30' : 'no-store';
	return headers;
}

/** The `seq` a request names, if it's a usable one. */
export function seqOf(url: URL): string | null {
	const seq = url.searchParams.get('seq');
	return seq && /^\d{1,20}$/.test(seq) ? seq : null;
}
