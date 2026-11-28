import { error } from '@sveltejs/kit';
import { REGIONS } from '#lib/data/regions.ts';
import { SHOP_RULES, TIERS } from '#lib/data/tiers.ts';
import type { FamilyRole, RegionId, Relation, ShopType, TierId, Truth } from '#lib/types.ts';

/*
 * Checks for what browsers send. Each returns the value with the right type,
 * or stops the request with a 400 that says what was wrong.
 */

function bad(what: string): never {
	error(400, `That ${what} isn't valid.`);
}

export function text(value: unknown, what: string, { max = 2000, required = false } = {}): string {
	if (value === undefined || value === null) {
		if (required) bad(what);
		return '';
	}
	if (typeof value !== 'string' || value.length > max) bad(what);
	const trimmed = value.trim();
	if (required && !trimmed) bad(what);
	return trimmed;
}

export function bool(value: unknown, what: string): boolean {
	if (typeof value !== 'boolean') bad(what);
	return value;
}

export function int(value: unknown, what: string, min = -1_000_000, max = 1_000_000): number {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
		bad(what);
	return value;
}

export function num(value: unknown, what: string, min = 0, max = 10_000_000): number {
	if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) bad(what);
	return value;
}

export function oneOf<T extends string>(value: unknown, options: readonly T[], what: string): T {
	if (typeof value !== 'string' || !options.includes(value as T)) bad(what);
	return value as T;
}

export function record(value: unknown, what: string): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) bad(what);
	return value as Record<string, unknown>;
}

export function list(value: unknown, what: string, max = 500): unknown[] {
	if (!Array.isArray(value) || value.length > max) bad(what);
	return value;
}

export const FAMILY_ROLES: readonly FamilyRole[] = [
	'inn',
	'general',
	'weapons',
	'armor',
	'potions',
	'magic'
];
export const SHOP_TYPES: readonly ShopType[] = SHOP_RULES.map((r) => r.type);
export const TIER_IDS: readonly TierId[] = TIERS.map((t) => t.id);
export const REGION_IDS: readonly RegionId[] = REGIONS.map((r) => r.id);
export const TRUTHS: readonly Truth[] = ['true', 'partly true', 'false'];
export const RELATIONS: readonly Relation[] = ['positive', 'neutral', 'negative'];
