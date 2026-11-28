import { PrismaPg } from '@prisma/adapter-pg';
import { attachDatabasePool, waitUntil } from '@vercel/functions';
import pg from 'pg';
import { DATABASE_URL } from '$app/env/private';
import type { Db } from '../db.ts';
import { PrismaClient } from '../prisma-node/client.ts';

/*
 * Node: Vercel, `npm run dev`, or any Node server. Postgres from DATABASE_URL
 * (on Vercel, Supabase's transaction pooler), with one small connection pool
 * shared by every request the process handles.
 *
 * The default for `#platform` in package.json; Cloudflare uses cloudflare.ts.
 */

let shared: Db | null | undefined;

/** The process's database client, or null when DATABASE_URL isn't set. */
export function openDb(): Db | null {
	if (shared !== undefined) return shared;
	if (!DATABASE_URL) return (shared = null);
	const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 3 });
	// On Vercel, closes idle connections before a paused function would strand them.
	attachDatabasePool(pool);
	shared = new PrismaClient({ adapter: new PrismaPg(pool) }) as unknown as Db;
	return shared;
}

/** Nothing to do: the client stays open for the next request. */
export function closeDb(_db: Db): void {}

/** Keeps `work` running after the response is sent (on Vercel; elsewhere Node keeps running anyway). */
export function afterResponse(work: Promise<unknown>): void {
	waitUntil(work);
}
