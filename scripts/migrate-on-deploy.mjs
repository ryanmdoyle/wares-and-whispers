/**
 * Runs first in `npm run build`. On Vercel production builds it applies new
 * database migrations before the code that needs them goes live: otherwise a
 * new column the code reads wouldn't exist yet, and every page reading it
 * would fail until someone ran `npm run db:migrate`.
 *
 * If it can't (DIRECT_URL missing, or a migration fails), the build fails and
 * Vercel keeps serving the previous deployment: a failed deploy instead of a
 * broken site.
 *
 * Preview builds share the production database, so they don't migrate; a
 * preview of a branch with a new migration errors until it's deployed for
 * real. Builds anywhere else (your machine, Cloudflare) do nothing here.
 */
import { spawnSync } from 'node:child_process';

const env = process.env.VERCEL_ENV;
if (!env && process.env.VERCEL) {
	// On Vercel but can't tell production from preview: stop rather than guess.
	console.error(
		"VERCEL_ENV isn't set, so this build can't tell whether to apply migrations. Turn on " +
			'"Automatically expose System Environment Variables" in the project settings.'
	);
	process.exit(1);
}
if (!env) process.exit(0);
if (env !== 'production') {
	console.log(`Not applying database migrations: this is a ${env} build.`);
	process.exit(0);
}
if (!process.env.DIRECT_URL) {
	console.error(
		"DIRECT_URL isn't set. Production builds apply database migrations before going live, " +
			"so add DIRECT_URL (Supabase's session pooler string, port 5432) to this Vercel " +
			"project's environment variables for Production, then redeploy. The previous " +
			'deployment is still live.'
	);
	process.exit(1);
}
const result = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
