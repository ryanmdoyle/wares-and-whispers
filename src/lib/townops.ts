import type { CalendarId } from '#lib/calendar.ts';
import type { NamePatch } from '#lib/edit.ts';
import type { Kin, OrderAction } from '#lib/tracking.ts';
import type {
	Family,
	MustHave,
	Relation,
	Rumour,
	Settlement,
	ShopType,
	StockItem
} from '#lib/types.ts';

/**
 * Everything the DM can do to a saved town, as the browser asks the server
 * for it. The server runs the same pure functions the browser-only app does
 * (generator.ts, tracking.ts, edit.ts) and saves what changed. Shop ids are
 * the app's ("weapons-2").
 */
export type TownOp =
	// The town and its shops
	| { op: 'rerollShop'; shopId: string }
	| { op: 'rerollRumour'; shopId: string }
	| { op: 'restock'; shopId?: string }
	| { op: 'stockMustHaves' }
	| { op: 'detailAnother'; type: ShopType }
	| { op: 'addShop'; type: ShopType; name?: string }
	| { op: 'removeShop'; shopId: string }
	| { op: 'rename'; shopId: string; patch: NamePatch }
	| { op: 'editRumour'; shopId: string; patch: Partial<Pick<Rumour, 'text' | 'truth'>> }
	| { op: 'addItem'; shopId: string; item: StockItem }
	| { op: 'removeItem'; shopId: string; name: string }
	| { op: 'notes'; notes: string }
	| { op: 'holdRestocks'; value: boolean }
	// What the party did
	| { op: 'visited'; shopId: string; value: boolean }
	| { op: 'told'; shopId: string; value: boolean }
	| { op: 'relation'; shopId: string; value: Relation }
	| { op: 'note'; shopId: string; value: string }
	| { op: 'sell'; shopId: string; item: string; delta: number }
	| { op: 'order'; shopId: string; name: string; action: OrderAction };

export type TownOpName = TownOp['op'];

/** What a saved town's page knows about its campaign (instead of the browser stores). */
export interface TownContext {
	/** The campaign's families, names filled in. */
	families: Family[];
	/** Relatives of each shop's keeper the party has met, by shop id. */
	kin: Record<string, Kin[]>;
	/** Whether standing changes prices in this campaign. */
	standingPrices: boolean;
	mustHaves: MustHave[];
	/** Where the DM changes the town minimums. */
	minimumsHref: string;
	/** The campaign's in-world date, when it keeps one. */
	clock?: TownClock;
}

/** The in-world date as a town page needs it (see calendar.ts). */
export interface TownClock {
	calendar: CalendarId;
	today: number;
	/** Shops are due a restock this many days after their last one. Null: only by hand. */
	restockEvery: number | null;
}

/** Links for towns that rumours name (see RumourText.svelte), set with Svelte context. */
export interface TownLinks {
	/** The saved town with this name, if there is one. */
	saved(name: string): { href: string } | undefined;
}

export const TOWN_LINKS = Symbol('town links');

/** A saved (or previewed) town as a page shows it. */
export interface TownPage {
	/** As the party sees it, names filled in. Its id is the database id once saved. */
	town: Settlement;
	/** Relatives of each shop's keeper the party has met, by shop id. */
	kin: Record<string, Kin[]>;
	/** Set once the town is saved in the campaign. */
	savedId: string | null;
}
