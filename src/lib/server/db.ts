import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from './prisma/client.ts';

export type Db = PrismaClient;

/**
 * A Prisma client for one request. A Worker can't reuse a database connection
 * across requests, so each request opens its own through Hyperdrive, which
 * keeps the real connections to Postgres warm and pooled.
 */
export function createDb(connectionString: string): Db {
	return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/** The client inside `db.$transaction(async (tx) => …)`. */
export type Tx = Prisma.TransactionClient;

/** Either the client or a transaction: for helpers that don't open their own transaction. */
export type DbOrTx = Db | Tx;
