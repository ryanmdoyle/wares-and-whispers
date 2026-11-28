/*
 * Live updates for player links, through Supabase Realtime Broadcast.
 *
 * After a change players might see, the server sends a "changed" message on
 * the campaign's channel saying which town changed (or none, for changes to
 * the whole campaign) and a sequence number. It carries nothing else: open
 * player pages fetch that town again from the server (src/lib/server/player.ts),
 * so nothing the DM keeps to themselves goes over Realtime. The sequence number
 * lets the players reacting to the same change share one database read.
 *
 * The channel is public, so anyone with its name could listen or ping; the
 * worst they can do is make player pages refresh, which the page rate-limits
 * (src/lib/live.ts).
 *
 * Cost: each message counts once for the send and once per listening player.
 */

/** The event player pages listen for. */
export const CHANGED = 'changed';

/** The channel a campaign's player pages listen on. */
export function campaignTopic(campaignId: string): string {
	return `campaign:${campaignId}`;
}

/** What a "changed" message says. */
export interface ChangeMessage {
	/** The town that changed. Missing: something across the campaign (refresh everything). */
	townId?: string;
	/** Different for every message, so refreshes for one change can be shared. */
	seq: number;
}

/**
 * What a route can say about its change: `false` when players can't see it
 * (the DM's own notes), or the town it changed.
 */
export type Announcement = false | { townId: string };

/** Changes players never see: new towns nobody knows yet, and the rumour bank. */
const UNSEEN = new Set([
	'/c/[campaignId=uuid]/save',
	'/c/[campaignId=uuid]/towns/new',
	'/c/[campaignId=uuid]/rumors'
]);

/**
 * What players should hear about a request, if anything: only successful
 * changes (not reads) under /c/[campaignId] that players could see. Town
 * changes name their town; anything else under the campaign (settings,
 * families, parties, where the party is) refreshes everything. A route can
 * say otherwise by setting `locals.announce`.
 */
export function whatChanged(
	method: string,
	routeId: string | null,
	status: number,
	params: Partial<Record<string, string>>,
	marked?: Announcement
): { campaignId: string; townId?: string } | null {
	if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
	if (status >= 400 || !routeId?.startsWith('/c/[campaignId=uuid]')) return null;
	const campaignId = params.campaignId;
	if (!campaignId || marked === false || UNSEEN.has(routeId)) return null;
	if (marked) return { campaignId, townId: marked.townId };
	if (routeId === '/c/[campaignId=uuid]/towns/[townId=uuid]/ops' && params.townId) {
		return { campaignId, townId: params.townId };
	}
	return { campaignId };
}

export interface AnnounceOptions {
	/** The Supabase project's URL. */
	url: string;
	/** Its publishable key: enough for a public channel. */
	key: string;
	topic: string;
	message: ChangeMessage;
	fetch?: typeof fetch;
}

/**
 * Sends a "changed" message on `topic` over Realtime's HTTP endpoint (the
 * same request supabase-js's `channel.httpSend()` makes), without opening a
 * connection. Throws if Realtime doesn't accept it.
 */
export async function announce({ url, key, topic, message, fetch: send = fetch }: AnnounceOptions) {
	const endpoint = new URL(
		`/realtime/v1/api/broadcast/${encodeURIComponent(topic)}/events/${CHANGED}`,
		url
	);
	const response = await send(endpoint, {
		method: 'POST',
		headers: { apikey: key, 'content-type': 'application/json' },
		body: JSON.stringify(message),
		signal: AbortSignal.timeout(3000)
	});
	if (response.status !== 202) {
		throw new Error(`Realtime didn't take the update (${response.status})`);
	}
}
