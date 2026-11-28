import { describe, expect, it, vi } from 'vitest';
import { announce, campaignTopic, changedCampaign } from './realtime.ts';

const ID = '01a2229a-deb9-76fc-8c43-f1487958eeb4';
const TOWN = '/c/[campaignId=uuid]/towns/[townId=uuid]/ops';

describe('which requests tell players something changed', () => {
	it('is a successful change under a campaign', () => {
		expect(changedCampaign('POST', TOWN, 200, { campaignId: ID })).toBe(ID);
		expect(changedCampaign('POST', '/c/[campaignId=uuid]/settings', 303, { campaignId: ID })).toBe(
			ID
		);
	});

	it('is never a read, a failure, or something outside a campaign', () => {
		expect(changedCampaign('GET', TOWN, 200, { campaignId: ID })).toBeNull();
		expect(changedCampaign('POST', TOWN, 400, { campaignId: ID })).toBeNull();
		expect(changedCampaign('POST', TOWN, 500, { campaignId: ID })).toBeNull();
		expect(changedCampaign('POST', '/c', 200, {})).toBeNull();
		expect(changedCampaign('POST', '/login', 303, {})).toBeNull();
		expect(changedCampaign('POST', null, 200, {})).toBeNull();
	});
});

describe('announcing a change', () => {
	it('sends an empty broadcast the way supabase-js httpSend does', async () => {
		const send = vi.fn(async () => new Response(null, { status: 202 }));
		await announce({
			url: 'https://abc.supabase.co',
			key: 'sb_publishable_x',
			topic: campaignTopic(ID),
			fetch: send as unknown as typeof fetch
		});
		const [url, init] = send.mock.calls[0] as unknown as [URL, RequestInit];
		expect(String(url)).toBe(
			`https://abc.supabase.co/realtime/v1/api/broadcast/campaign%3A${ID}/events/changed`
		);
		expect(init).toMatchObject({
			method: 'POST',
			headers: { apikey: 'sb_publishable_x', 'content-type': 'application/json' },
			body: '{}'
		});
	});

	it('throws when Realtime refuses, so the server can log it', async () => {
		const send = vi.fn(async () => new Response('{"message":"nope"}', { status: 401 }));
		await expect(
			announce({ url: 'https://abc.supabase.co', key: 'k', topic: 't', fetch: send as never })
		).rejects.toThrow('401');
	});
});
