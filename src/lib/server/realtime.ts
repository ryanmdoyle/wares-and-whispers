/*
 * Live updates for player links, through Supabase Realtime Broadcast.
 *
 * After any change to a campaign, the server sends a "changed" message on the
 * campaign's channel. It carries no data: open player pages hear it and fetch
 * their own trimmed view again (src/lib/server/player.ts), so nothing the DM
 * keeps to themselves goes over Realtime. The channel is public, so anyone with
 * the channel name could listen or ping; the worst they can do is make player
 * pages refresh, which the page rate-limits (src/lib/live.ts).
 *
 * Cost: each message counts once for the send and once per listening player.
 */

/** The event player pages listen for. */
export const CHANGED = 'changed';

/** The channel a campaign's player pages listen on. */
export function campaignTopic(campaignId: string): string {
	return `campaign:${campaignId}`;
}

/**
 * The campaign a request changed, if it did: a successful request that isn't
 * a read, under /c/[campaignId]. Every change the DM makes goes through one
 * of these (town changes, saving, settings, families, rumours, parties).
 */
export function changedCampaign(
	method: string,
	routeId: string | null,
	status: number,
	params: Partial<Record<string, string>>
): string | null {
	if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
	if (status >= 400 || !routeId?.startsWith('/c/[campaignId=uuid]')) return null;
	return params.campaignId ?? null;
}

export interface AnnounceOptions {
	/** The Supabase project's URL. */
	url: string;
	/** Its publishable key: enough for a public channel. */
	key: string;
	topic: string;
	fetch?: typeof fetch;
}

/**
 * Sends a "changed" message on `topic` over Realtime's HTTP endpoint (the
 * same request supabase-js's `channel.httpSend()` makes), without opening a
 * connection. Throws if Realtime doesn't accept it.
 */
export async function announce({ url, key, topic, fetch: send = fetch }: AnnounceOptions) {
	const endpoint = new URL(
		`/realtime/v1/api/broadcast/${encodeURIComponent(topic)}/events/${CHANGED}`,
		url
	);
	const response = await send(endpoint, {
		method: 'POST',
		headers: { apikey: key, 'content-type': 'application/json' },
		body: '{}',
		signal: AbortSignal.timeout(3000)
	});
	if (response.status !== 202) {
		throw new Error(`Realtime didn't take the update (${response.status})`);
	}
}
