import { error } from '@sveltejs/kit';
import { CONTENT_VERSION } from '#lib/content/versioned.ts';
import { defaultFamiliesAt } from '#lib/data/families.ts';
import { fromCp, toCp } from '#lib/money.ts';
import { renderFamily, renderText, tokenizeFamily, tokenizeText } from '#lib/render.ts';
import type { CustomRumour, Family, FamilyRole, MustHave, RumourMode, Truth } from '#lib/types.ts';
import { noteArrival } from './calendar.ts';
import type { Db, DbOrTx } from './db.ts';
import type { Campaign, MemberRole } from './prisma/client.ts';
import { TRUTH_FROM_DB, TRUTH_TO_DB } from './rows.ts';
import { FAMILY_ROLES, TRUTHS, bool, int, list, num, oneOf, record, text } from './validate.ts';

/*
 * Campaigns and what belongs to them directly: who can use them, their
 * settings, families, rumour bank, must-haves and parties. Towns are in
 * towns.ts.
 *
 * Every function here assumes the caller has already checked access with
 * `requireCampaign` (routes do it in their layout).
 */

/** People who run the campaign: they see and change everything. */
const DMS: MemberRole[] = ['owner', 'dm'];

// ── Access ─────────────────────────────────────────────────────────────────

/**
 * The campaign, if this person is one of its DMs (or has one of `roles`).
 * Anyone else gets a 404, so campaign ids don't leak.
 */
export async function requireCampaign(
	db: DbOrTx,
	userId: string,
	campaignId: string,
	roles: MemberRole[] = DMS
): Promise<Campaign> {
	const member = await db.campaignMember.findUnique({
		where: { campaignId_userId: { campaignId, userId } },
		include: { campaign: true }
	});
	if (!member || !roles.includes(member.role)) error(404, 'No such campaign.');
	return member.campaign;
}

// ── Campaigns ──────────────────────────────────────────────────────────────

export interface CampaignSummary {
	id: string;
	name: string;
	role: MemberRole;
	towns: number;
	parties: number;
	createdAt: Date;
}

export async function listCampaigns(db: DbOrTx, userId: string): Promise<CampaignSummary[]> {
	const rows = await db.campaign.findMany({
		where: { members: { some: { userId } } },
		orderBy: { createdAt: 'asc' },
		include: {
			members: { where: { userId }, select: { role: true } },
			_count: { select: { towns: true, parties: true } }
		}
	});
	return rows.map((c) => ({
		id: c.id,
		name: c.name,
		role: c.members[0].role,
		towns: c._count.towns,
		parties: c._count.parties,
		createdAt: c.createdAt
	}));
}

/**
 * A new campaign with its first party, run by `userId`. Pass another of their
 * campaigns to copy its families.
 */
export async function createCampaign(
	db: Db,
	userId: string,
	name: string,
	copyFamiliesFrom?: string
): Promise<Campaign> {
	const title = text(name, 'campaign name', { max: 120 }) || 'New campaign';
	if (copyFamiliesFrom) await requireCampaign(db, userId, copyFamiliesFrom);
	return db.$transaction(async (tx) => {
		const campaign = await tx.campaign.create({
			data: {
				name: title,
				members: { create: { userId, role: 'owner' } },
				parties: { create: { name: 'The party' } }
			}
		});
		if (copyFamiliesFrom) {
			const families = await tx.familyOverride.findMany({
				where: { campaignId: copyFamiliesFrom }
			});
			await tx.familyOverride.createMany({
				data: families.map((f) => ({ campaignId: campaign.id, role: f.role, data: f.data ?? {} }))
			});
		}
		return campaign;
	});
}

/** Their first campaign, made for them if they don't have one yet. */
export async function ensureCampaign(db: Db, userId: string): Promise<Campaign> {
	const first = await db.campaign.findFirst({
		where: { members: { some: { userId } } },
		orderBy: { createdAt: 'asc' }
	});
	return first ?? createCampaign(db, userId, 'My campaign');
}

export interface CampaignSettings {
	name: string;
	avoidRepeats: boolean;
	rumourMode: RumourMode;
	standingPrices: boolean;
}

export async function updateCampaign(
	db: DbOrTx,
	campaignId: string,
	patch: Partial<Record<keyof CampaignSettings, unknown>>
): Promise<Campaign> {
	const data: Partial<CampaignSettings> = {};
	if (patch.name !== undefined) {
		data.name = text(patch.name, 'campaign name', { max: 120 }) || 'Unnamed campaign';
	}
	if (patch.avoidRepeats !== undefined) data.avoidRepeats = bool(patch.avoidRepeats, 'setting');
	if (patch.standingPrices !== undefined) {
		data.standingPrices = bool(patch.standingPrices, 'setting');
	}
	if (patch.rumourMode !== undefined) {
		data.rumourMode = oneOf(patch.rumourMode, ['first', 'mix', 'only'] as const, 'rumour mode');
	}
	return db.campaign.update({ where: { id: campaignId }, data });
}

/** Deletes the campaign and everything in it. Only its owner can. */
export async function deleteCampaign(db: Db, userId: string, campaignId: string) {
	await requireCampaign(db, userId, campaignId, ['owner']);
	await db.campaign.delete({ where: { id: campaignId } });
}

// ── Families ───────────────────────────────────────────────────────────────

/**
 * The campaign's families as stored: the built-ins at `version` with the
 * campaign's changes on top. Surnames are real; descriptions and templates
 * may hold `{surname}` and other families' placeholders (see render.ts).
 */
export async function campaignFamilies(
	db: DbOrTx,
	campaignId: string,
	version = CONTENT_VERSION
): Promise<Family[]> {
	const overrides = await db.familyOverride.findMany({ where: { campaignId } });
	const byRole = new Map(overrides.map((o) => [o.role, o.data as unknown as Family]));
	return defaultFamiliesAt(version).map((def) => {
		const own = byRole.get(def.id);
		return own ? { ...own, id: def.id } : def;
	});
}

/** The families as the DM sees them, every name filled in. */
export function shownFamilies(families: Family[]): Family[] {
	return families.map((f) => renderFamily(f, families));
}

/** Which families the campaign has changed. */
export async function customFamilyRoles(db: DbOrTx, campaignId: string): Promise<FamilyRole[]> {
	const rows = await db.familyOverride.findMany({ where: { campaignId }, select: { role: true } });
	return rows.map((r) => r.role as FamilyRole);
}

const STRING_FIELDS = [
	'surname',
	'groupName',
	'race',
	'emblem',
	'color',
	'signature',
	'personality',
	'voice'
] as const;
const LIST_FIELDS = ['greetings', 'quirks', 'firstNames', 'shopNames', 'adjectives'] as const;

/** A family from the families page, checked field by field. */
function familyInput(value: unknown, role: FamilyRole): Family {
	const input = record(value, 'family');
	const family = { id: role } as Family;
	for (const key of STRING_FIELDS) {
		family[key] = text(input[key], `family ${key}`, { max: key === 'color' ? 64 : 2000 });
	}
	for (const key of LIST_FIELDS) {
		family[key] = list(input[key], `family ${key}`, 2000)
			.map((line) => text(line, `family ${key}`, { max: 1000 }))
			.filter(Boolean);
	}
	if (!family.surname) error(400, 'A family needs a surname.');
	if (!family.firstNames.length) error(400, 'A family needs at least one first name.');
	return family;
}

/**
 * Saves the DM's changes to one family. Surnames in its text become
 * placeholders, so the family (and every saved town) follows a rename. A
 * family that ends up the same as the built-in one goes back to being the
 * built-in one, so it picks up new content again.
 */
export async function saveFamily(db: DbOrTx, campaignId: string, role: unknown, value: unknown) {
	const id = oneOf(role, FAMILY_ROLES, 'family');
	const current = await campaignFamilies(db, campaignId);
	const stored = tokenizeFamily(familyInput(value, id), current);
	const builtIns = defaultFamiliesAt(CONTENT_VERSION);
	const builtIn = tokenizeFamily(
		builtIns.find((f) => f.id === id)!,
		builtIns
	);
	if (JSON.stringify(stored) === JSON.stringify(builtIn)) {
		await db.familyOverride.deleteMany({ where: { campaignId, role: id } });
		return;
	}
	const data = stored as unknown as object;
	await db.familyOverride.upsert({
		where: { campaignId_role: { campaignId, role: id } },
		create: { campaignId, role: id, data },
		update: { data }
	});
}

/** Puts one family (or all of them) back to the built-in version. */
export async function resetFamilies(db: DbOrTx, campaignId: string, role?: unknown) {
	const where =
		role === undefined ? { campaignId } : { campaignId, role: oneOf(role, FAMILY_ROLES, 'family') };
	await db.familyOverride.deleteMany({ where });
}

// ── Rumour bank ────────────────────────────────────────────────────────────

/** The campaign's own rumours, with family names filled in, in the order they were added. */
export async function listBank(
	db: DbOrTx,
	campaignId: string,
	families: Family[]
): Promise<CustomRumour[]> {
	const rows = await db.bankRumour.findMany({
		where: { campaignId },
		orderBy: [{ position: 'asc' }, { createdAt: 'asc' }]
	});
	return rows.map((r) => ({
		id: r.id,
		text: renderText(r.text, families),
		truth: TRUTH_FROM_DB[r.truth],
		roles: r.roles as FamilyRole[]
	}));
}

/** The bank as the generator uses it: placeholders left in. */
export async function bankForGenerator(db: DbOrTx, campaignId: string): Promise<CustomRumour[]> {
	const rows = await db.bankRumour.findMany({
		where: { campaignId },
		orderBy: [{ position: 'asc' }, { createdAt: 'asc' }]
	});
	return rows.map((r) => ({
		id: r.id,
		text: r.text,
		truth: TRUTH_FROM_DB[r.truth],
		roles: r.roles as FamilyRole[]
	}));
}

function roles(value: unknown): FamilyRole[] {
	return list(value ?? [], 'families', FAMILY_ROLES.length).map((r) =>
		oneOf(r, FAMILY_ROLES, 'family')
	);
}

/** Adds one rumour per non-empty line. Returns how many were added. */
export async function addBankRumours(
	db: Db,
	campaignId: string,
	input: { lines: unknown; truth: unknown; roles?: unknown }
): Promise<number> {
	const lines = list(input.lines, 'rumours', 500)
		.map((line) => text(line, 'rumour', { max: 1000 }))
		.filter(Boolean);
	const truth = TRUTH_TO_DB[oneOf(input.truth, TRUTHS, 'truth')];
	const who = roles(input.roles);
	if (!lines.length) return 0;
	const families = await campaignFamilies(db, campaignId);
	const last = await db.bankRumour.aggregate({ where: { campaignId }, _max: { position: true } });
	const start = (last._max.position ?? -1) + 1;
	await db.bankRumour.createMany({
		data: lines.map((line, i) => ({
			campaignId,
			text: tokenizeText(line, families),
			truth,
			roles: who,
			position: start + i
		}))
	});
	return lines.length;
}

export async function updateBankRumour(
	db: DbOrTx,
	campaignId: string,
	id: string,
	patch: { text?: unknown; truth?: unknown; roles?: unknown }
) {
	const data: { text?: string; truth?: (typeof TRUTH_TO_DB)[Truth]; roles?: FamilyRole[] } = {};
	if (patch.text !== undefined) {
		const line = text(patch.text, 'rumour', { max: 1000, required: true });
		data.text = tokenizeText(line, await campaignFamilies(db, campaignId));
	}
	if (patch.truth !== undefined) data.truth = TRUTH_TO_DB[oneOf(patch.truth, TRUTHS, 'truth')];
	if (patch.roles !== undefined) data.roles = roles(patch.roles);
	const { count } = await db.bankRumour.updateMany({ where: { id, campaignId }, data });
	if (!count) error(404, 'No such rumour.');
}

export async function removeBankRumour(db: DbOrTx, campaignId: string, id: string) {
	await db.bankRumour.deleteMany({ where: { id, campaignId } });
}

// ── Must-haves ─────────────────────────────────────────────────────────────

export async function listMustHaves(db: DbOrTx, campaignId: string): Promise<MustHave[]> {
	const rows = await db.mustHave.findMany({ where: { campaignId }, orderBy: { position: 'asc' } });
	return rows.map((m) => ({
		name: m.name,
		qty: m.qty,
		...(m.priceCp !== null && { price: fromCp(m.priceCp) })
	}));
}

/** Replaces the campaign's must-have list. */
export async function setMustHaves(db: Db, campaignId: string, value: unknown) {
	const items = list(value, 'town minimums', 200).map((v) => {
		const item = record(v, 'town minimum');
		return {
			name: text(item.name, 'item name', { max: 200, required: true }),
			qty: int(item.qty, 'quantity', 1, 999),
			price: item.price === undefined || item.price === null ? undefined : num(item.price, 'price')
		};
	});
	await db.$transaction([
		db.mustHave.deleteMany({ where: { campaignId } }),
		db.mustHave.createMany({
			data: items.map((m, position) => ({
				campaignId,
				name: m.name,
				qty: m.qty,
				priceCp: m.price === undefined ? null : toCp(m.price),
				position
			}))
		})
	]);
}

// ── Parties ────────────────────────────────────────────────────────────────

export async function listParties(db: DbOrTx, campaignId: string) {
	return db.party.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
}

/** The party, if it's in this campaign. */
export async function requireParty(db: DbOrTx, campaignId: string, partyId: string) {
	const party = await db.party.findFirst({ where: { id: partyId, campaignId } });
	if (!party) error(404, 'No such party.');
	return party;
}

export async function createParty(db: DbOrTx, campaignId: string, name: unknown) {
	const title = text(name, 'party name', { max: 120 }) || 'New party';
	return db.party.create({ data: { campaignId, name: title } });
}

export async function renameParty(db: DbOrTx, campaignId: string, partyId: string, name: unknown) {
	await requireParty(db, campaignId, partyId);
	const title = text(name, 'party name', { max: 120, required: true });
	return db.party.update({ where: { id: partyId }, data: { name: title } });
}

/** Deletes a party and its record. A campaign keeps at least one. */
export async function deleteParty(db: DbOrTx, campaignId: string, partyId: string) {
	await requireParty(db, campaignId, partyId);
	const count = await db.party.count({ where: { campaignId } });
	if (count <= 1) error(400, 'A campaign needs at least one party.');
	await db.party.delete({ where: { id: partyId } });
}

/** Where the party is now: one of the campaign's towns, or nowhere in particular. */
export async function setPartyTown(
	db: Db,
	campaignId: string,
	partyId: string,
	townId: string | null
) {
	const party = await requireParty(db, campaignId, partyId);
	if (townId) {
		const town = await db.town.findFirst({
			where: { id: townId, campaignId },
			select: { id: true, name: true }
		});
		if (!town) error(404, 'No such town.');
		await db.$transaction([
			db.party.update({ where: { id: partyId }, data: { currentTownId: townId } }),
			// Being there means they know the town.
			db.partyTown.upsert({
				where: { partyId_townId: { partyId, townId } },
				create: { partyId, townId },
				update: {}
			})
		]);
		if (party.currentTownId !== townId) {
			const campaign = await db.campaign.findUniqueOrThrow({
				where: { id: campaignId },
				select: { id: true, calendar: true, today: true }
			});
			await noteArrival(db, campaign, partyId, town);
		}
	} else {
		await db.party.update({ where: { id: partyId }, data: { currentTownId: null } });
	}
}
