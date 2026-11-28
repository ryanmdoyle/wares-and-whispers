import type { Prisma, PrismaClient } from './prisma/client.ts';

/**
 * The app's database client. Each host makes it its own way (see
 * `src/lib/server/platform/`); this is the type everything else uses.
 */
export type Db = PrismaClient;

/** The client inside `db.$transaction(async (tx) => …)`. */
export type Tx = Prisma.TransactionClient;

/** Either the client or a transaction: for helpers that don't open their own transaction. */
export type DbOrTx = Db | Tx;
