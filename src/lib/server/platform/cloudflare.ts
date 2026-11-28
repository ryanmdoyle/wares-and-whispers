import { PrismaPg } from '@prisma/adapter-pg';
import { env, waitUntil } from 'cloudflare:workers';
import type { Db } from '../db.ts';
import { PrismaClient } from '../prisma/client.ts';

/*
 * Cloudflare Workers (`DEPLOY_TARGET=cloudflare`). Postgres through the
 * Hyperdrive binding in wrangler.jsonc. A Worker can't share a database
 * connection between requests, so each request opens its own and Hyperdrive
 * keeps the real connections pooled.
 *
 * Chosen by the "workerd" condition on `#platform` in package.json; the other
 * hosts use node.ts. Both export the same three functions.
 */

/** A database client for this request, or null when there's no database binding. */
export function openDb(): Db | null {
	const connectionString = env.HYPERDRIVE?.connectionString;
	return connectionString
		? new PrismaClient({ adapter: new PrismaPg({ connectionString }) })
		: null;
}

/** The request is done with its client. */
export function closeDb(db: Db): void {
	waitUntil(db.$disconnect());
}

/** Keeps `work` running after the response is sent. */
export function afterResponse(work: Promise<unknown>): void {
	waitUntil(work);
}
