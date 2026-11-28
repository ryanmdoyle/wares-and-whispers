import { describe, expect, it, vi } from 'vitest';
import { announce, campaignTopic, whatChanged } from './realtime.ts';

const ID = '01a2229a-deb9-76fc-8c43-f1487958eeb4';
const TOWN = '/c/[campaignId=uuid]/towns/[townId=uuid]/ops';

describe('which requests tell players something changed', () => {
	const params = { campaignId: ID, townId: 'town-1' };

	it('names the town for town changes', () => {
		expect(whatChanged('POST', TOWN, 200, params)).toEqual({ campaignId: ID, townId: 'town-1' });
	});

	it('refreshes everything for changes across the campaign', () => {
		for (const route of ['settings', 'families', 'party', 'towns/[townId=uuid]']) {
			expect(whatChanged('POST', `/c/[campaignId=uuid]/${route}`, 303, params)).toEqual({
				campaignId: ID
			});
		}
	});

	it('says nothing about changes players never see', () => {
		for (const route of ['save', 'towns/new', 'rumors']) {
			expect(whatChanged('POST', `/c/[campaignId=uuid]/${route}`, 200, params)).toBeNull();
		}
		expect(whatChanged('POST', TOWN, 200, params, false)).toBeNull();
	});

	it('lets a route name the town', () => {
		expect(
			whatChanged('POST', '/c/[campaignId=uuid]/settings', 200, params, { townId: 't' })
		).toEqual({ campaignId: ID, townId: 't' });
	});

	it('is never a read, a failure, or something outside a campaign', () => {
		expect(whatChanged('GET', TOWN, 200, params)).toBeNull();
		expect(whatChanged('POST', TOWN, 400, params)).toBeNull();
		expect(whatChanged('POST', TOWN, 500, params)).toBeNull();
		expect(whatChanged('POST', '/c', 200, {})).toBeNull();
		expect(whatChanged('POST', '/login', 303, {})).toBeNull();
		expect(whatChanged('POST', null, 200, {})).toBeNull();
	});
});

describe('announcing a change', () => {
	it('sends which town changed, the way supabase-js httpSend does', async () => {
		const send = vi.fn(async () => new Response(null, { status: 202 }));
		await announce({
			url: 'https://abc.supabase.co',
			key: 'sb_publishable_x',
			topic: campaignTopic(ID),
			message: { townId: 'town-1', seq: 42 },
			fetch: send as unknown as typeof fetch
		});
		const [url, init] = send.mock.calls[0] as unknown as [URL, RequestInit];
		expect(String(url)).toBe(
			`https://abc.supabase.co/realtime/v1/api/broadcast/campaign%3A${ID}/events/changed`
		);
		expect(init).toMatchObject({
			method: 'POST',
			headers: { apikey: 'sb_publishable_x', 'content-type': 'application/json' },
			body: '{"townId":"town-1","seq":42}'
		});
	});

	it('throws when Realtime refuses, so the server can log it', async () => {
		const send = vi.fn(async () => new Response('{"message":"nope"}', { status: 401 }));
		await expect(
			announce({
				url: 'https://abc.supabase.co',
				key: 'k',
				topic: 't',
				message: { seq: 1 },
				fetch: send as never
			})
		).rejects.toThrow('401');
	});
});
