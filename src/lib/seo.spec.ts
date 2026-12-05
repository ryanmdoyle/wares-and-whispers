import { describe, expect, it } from 'vitest';
import { HOME_TITLE, headTags, listedPaths, seoFor, SITE_URL } from './seo.ts';

describe('seo', () => {
	it('lists the generator, with a canonical address that drops the seed', () => {
		const head = headTags(seoFor('/', '/'));
		expect(head).toContain(`<title>${HOME_TITLE.replace(/&/g, '&amp;')}</title>`);
		expect(head).toContain(`<link rel="canonical" href="${SITE_URL}/" />`);
		expect(head).not.toContain('noindex');
		expect(head).toContain('application/ld+json');
		expect(head).toContain('og:image');
	});

	it("keeps a party's private link and a DM's pages out of search results", () => {
		for (const [route, path] of [
			['/play/[token]', '/play/secret-token'],
			['/c/[campaignId=uuid]/towns', '/c/0c1e7f00-0000-4000-8000-000000000000/towns'],
			['/login', '/login'],
			['/towns', '/towns'],
			[null, '/no-such-page']
		] as const) {
			const head = headTags(seoFor(route, path));
			expect(head).toContain('<meta name="robots" content="noindex" />');
			expect(head).not.toContain('canonical');
			expect(head).not.toContain('secret-token');
			expect(head).not.toContain('ld+json');
		}
	});

	it('leaves the <title> to a page rendered on the server', () => {
		const head = headTags(seoFor('/how-it-works', '/how-it-works'), { withTitle: false });
		expect(head).not.toContain('<title>');
		expect(head).toContain(`<link rel="canonical" href="${SITE_URL}/how-it-works" />`);
		expect(head).toContain('medieval population sizes');
	});

	it('puts only listed pages in the sitemap', () => {
		expect(listedPaths()).toEqual(['/', '/how-it-works']);
	});
});
