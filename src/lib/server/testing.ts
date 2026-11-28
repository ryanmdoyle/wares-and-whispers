import { PrismaPg } from '@prisma/adapter-pg';
import type { Db } from './db.ts';
import { uuid7 } from './ids.ts';
import { PrismaClient } from './prisma-node/client.ts';

/*
 * For the database tests (*.db.spec.ts): a Prisma client for Node against
 * TEST_DATABASE_URL, typed as the app's client so services accept it.
 */

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

export function testDb(): Db {
	const client = new PrismaClient({
		adapter: new PrismaPg({ connectionString: TEST_DATABASE_URL })
	});
	return client as unknown as Db;
}

/** A profile for a test to use as its signed-in DM. Delete it afterwards with `dropUser`. */
export async function testUser(db: Db, name = 'Test DM') {
	const id = uuid7();
	await db.profile.create({ data: { id, displayName: name } });
	return id;
}

/** Deletes a test user and every campaign they own. */
export async function dropUser(db: Db, userId: string) {
	await db.campaign.deleteMany({ where: { members: { some: { userId, role: 'owner' } } } });
	await db.profile.delete({ where: { id: userId } });
}
