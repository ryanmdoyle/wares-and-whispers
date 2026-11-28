import { describe, expect, it } from 'vitest';
import { offeredProviders, safeNext } from './auth.ts';

describe('which sign-in services the login page offers', () => {
	it('offers none unless the server names them', () => {
		expect(offeredProviders(undefined)).toEqual([]);
		expect(offeredProviders('')).toEqual([]);
	});

	it('offers the ones named, in the usual order, ignoring case, spaces and unknowns', () => {
		expect(offeredProviders(' Google, discord ,github').map((p) => p.id)).toEqual([
			'discord',
			'google'
		]);
		expect(offeredProviders('discord').map((p) => p.id)).toEqual(['discord']);
	});
});

describe('where to go after signing in', () => {
	it('is only ever a page on this site', () => {
		expect(safeNext('/c/abc')).toBe('/c/abc');
		expect(safeNext('//evil.example')).toBe('/');
		expect(safeNext('https://evil.example')).toBe('/');
		expect(safeNext(null)).toBe('/');
	});
});
