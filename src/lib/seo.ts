/**
 * What search engines and link previews are told about each page.
 *
 * Pages render in the browser (`ssr = false`), so without this the HTML a
 * crawler or a chat app's link preview gets has no title, description or
 * text. The server adds these tags to every page it sends (hooks.server.ts).
 */

/** The address the site is found at. Canonical links and share cards point here. */
export const SITE_URL = 'https://waresandwhispers.com';

export const SITE_NAME = 'Wares & Whispers';

/** The title of the generator page, which is the one meant to be found. */
export const HOME_TITLE = 'Wares & Whispers · D&D Town, Shop & Shopkeeper Generator';

export const HOME_DESCRIPTION =
	'Free D&D 5e town generator: settlements sized like real medieval ones, shops with SRD stock ' +
	'and prices, and shopkeepers from recurring families, each with a rumor for the party.';

export type PageSeo = {
	title: string;
	description: string;
	/** Whether search engines should list it. */
	index: boolean;
	/** Its address without the query, for the canonical link. */
	path: string;
};

/**
 * Only the generator is listed. The other pages are this browser's or a
 * signed-in DM's own data (empty to a crawler), sign-in, or a party's private
 * link, and none of that belongs in search results.
 */
const LISTED = new Set(['/', '/how-it-works']);

/** Titles for pages whose own `<svelte:head>` sets nothing more specific. */
const TITLES: Record<string, string> = {
	'/': HOME_TITLE,
	'/how-it-works': `How it works: D&D towns, shops & shopkeepers · ${SITE_NAME}`,
	'/towns': `Saved towns · ${SITE_NAME}`,
	'/towns/new': `Town from a book · ${SITE_NAME}`,
	'/party': `Party · ${SITE_NAME}`,
	'/families': `Shopkeeping families · ${SITE_NAME}`,
	'/rumors': `Rumors · ${SITE_NAME}`,
	'/campaigns': `Campaigns · ${SITE_NAME}`,
	'/login': `Sign in · ${SITE_NAME}`
};

/** Descriptions for pages that have their own; the rest use the generator's. */
const DESCRIPTIONS: Record<string, string> = {
	'/how-it-works':
		'How Wares & Whispers builds D&D 5e towns: medieval population sizes, shops per head of ' +
		'population, recurring shopkeeping families, rumors, regions, SRD prices and seeds.'
};

export function titleFor(routeId: string | null): string {
	return (routeId && TITLES[routeId]) || SITE_NAME;
}

export function seoFor(routeId: string | null, pathname: string): PageSeo {
	return {
		title: titleFor(routeId),
		description: (routeId && DESCRIPTIONS[routeId]) || HOME_DESCRIPTION,
		index: routeId !== null && LISTED.has(routeId),
		path: pathname
	};
}

/** Listed pages, for sitemap.xml. */
export function listedPaths(): string[] {
	return [...LISTED];
}

const escape = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Structured data for the generator, so search engines know it's a free web app. */
function webApplication() {
	return {
		'@context': 'https://schema.org',
		'@type': 'WebApplication',
		name: SITE_NAME,
		url: `${SITE_URL}/`,
		description: HOME_DESCRIPTION,
		applicationCategory: 'GameApplication',
		applicationSubCategory: 'Tabletop RPG tools',
		operatingSystem: 'Any (runs in a web browser)',
		browserRequirements: 'Requires JavaScript',
		isAccessibleForFree: true,
		offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
		image: `${SITE_URL}/og.png`,
		inLanguage: 'en',
		keywords:
			'D&D town generator, 5e shop generator, shopkeeper generator, settlement generator, ' +
			'tabletop RPG, dungeon master tools'
	};
}

/**
 * The tags that go in `<head>` for a page. `withTitle: false` leaves out the
 * `<title>`, for pages rendered on the server, whose layout already wrote one.
 */
export function headTags(seo: PageSeo, { withTitle = true } = {}): string {
	const url = `${SITE_URL}${seo.path === '/' ? '/' : seo.path}`;
	const title = escape(seo.title);
	const description = escape(seo.description);
	const tags = [`<meta name="description" content="${description}" />`];
	if (withTitle) tags.unshift(`<title>${title}</title>`);
	// Unlisted pages still get a share card (a party's link pasted in a chat
	// shows one), but no address of their own: a party's link stays out of it.
	if (seo.index) tags.push(`<link rel="canonical" href="${url}" />`);
	else tags.push('<meta name="robots" content="noindex" />');
	tags.push(
		`<meta property="og:type" content="website" />`,
		`<meta property="og:site_name" content="${escape(SITE_NAME)}" />`,
		`<meta property="og:title" content="${title}" />`,
		`<meta property="og:description" content="${description}" />`,
		`<meta property="og:url" content="${seo.index ? url : `${SITE_URL}/`}" />`,
		`<meta property="og:image" content="${SITE_URL}/og.png" />`,
		`<meta property="og:image:width" content="1200" />`,
		`<meta property="og:image:height" content="630" />`,
		`<meta property="og:image:alt" content="Wares &amp; Whispers: towns, shops and shopkeepers for your D&amp;D campaign" />`,
		`<meta property="og:locale" content="en_US" />`,
		`<meta name="twitter:card" content="summary_large_image" />`
	);
	if (seo.index && seo.path === '/') {
		// `<` escaped so nothing in the data can close the script tag.
		const json = JSON.stringify(webApplication()).replace(/</g, '\\u003c');
		tags.push(`<script type="application/ld+json">${json}</script>`);
	}
	return tags.join('\n\t\t');
}

/**
 * What visitors (and crawlers) without JavaScript get on pages that render in
 * the browser, which is all of them but How it works.
 */
export const NO_SCRIPT =
	'<noscript><main style="max-width: 40rem; margin: 2rem auto; padding: 0 1rem; font-family: Georgia, serif">' +
	'<h1>Wares &amp; Whispers</h1>' +
	'<p>A free town, shop and shopkeeper generator for D&amp;D 5e and other tabletop RPGs. ' +
	'Settlements from thorp to metropolis are sized like real medieval ones; every shop has stock ' +
	'and prices from the SRD; and each shop of a kind is run by the same family everywhere in your ' +
	"world, each keeper with a greeting, quirks and a rumor that's true, partly true or false.</p>" +
	'<p>It runs in your browser: please turn on JavaScript to use it, or read ' +
	'<a href="/how-it-works">how it works</a>.</p></main></noscript>';
