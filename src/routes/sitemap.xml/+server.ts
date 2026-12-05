import { listedPaths, SITE_URL } from '#lib/seo.ts';

/** The pages search engines should list, built into the site as a file. */
export const prerender = true;

export function GET() {
	const urls = listedPaths()
		.map((path) => `\t<url><loc>${SITE_URL}${path}</loc></url>`)
		.join('\n');
	const xml =
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
		`${urls}\n</urlset>\n`;
	return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8' } });
}
