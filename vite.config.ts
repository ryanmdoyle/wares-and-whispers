import { defineConfig } from 'vitest/config';
import cloudflare from '@sveltejs/adapter-cloudflare';
import vercel from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';

// Set BASE_PATH when the site lives in a sub-folder. Leave it unset on
// Vercel and Cloudflare, which serve the app from the root.
const base = (process.env.BASE_PATH ?? '') as '' | `/${string}`;

/**
 * Where the app runs (see docs/COSTS.md): Vercel by default, whose free plan
 * fits it, or Cloudflare Workers with DEPLOY_TARGET=cloudflare (the $5/month
 * plan: the free plan's 10 ms of CPU per request is too little). Unit tests
 * use neither.
 */
function adapter() {
	if (process.env.VITEST) return undefined;
	if (process.env.DEPLOY_TARGET === 'cloudflare') return cloudflare();
	// One region, next to the database: set it to match your Supabase project's.
	return vercel({ regions: [process.env.VERCEL_REGION ?? 'iad1'] });
}

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			paths: { base }
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
