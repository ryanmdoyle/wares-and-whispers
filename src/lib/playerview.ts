import type { CalendarId } from '#lib/calendar.ts';
import type { Relation, RegionId, ShopType, StockItem, TierId } from '#lib/types.ts';

/*
 * What a party's player link shows: only what the players know. The server
 * builds it (src/lib/server/player.ts); nothing the DM keeps to themselves
 * (whether a rumour is true, quirks, bargaining, notes, shops the party
 * hasn't been to, towns it hasn't heard of) is ever sent.
 */

export interface PlayerView {
	campaign: string;
	party: string;
	/** The Realtime channel that says when to fetch this again (carries no data). */
	topic: string;
	/** When the link closes (ISO time): open pages stop then, until the DM reopens it. */
	closesAt: string;
	/** The town the party is in now, if the DM has said. */
	hereId: string | null;
	towns: PlayerTown[];
	/** Rumours the party has heard, newest towns first. Not whether they're true. */
	heard: { text: string; keeper: string; shop: string; town: string; townId: string }[];
	/** Special orders the party is waiting on. `readyDay` is set when the campaign keeps a date. */
	orders: {
		item: string;
		price: number;
		wait: string;
		at: string;
		shop: string;
		town: string;
		readyDay?: number;
	}[];
	/** Everything the party has bought, by shop. */
	bought: { shop: string; town: string; items: { name: string; count: number }[] }[];
	/** The in-world date, when the campaign keeps one. */
	clock: PlayerClock | null;
}

export interface PlayerClock {
	calendar: CalendarId;
	today: number;
	/** What's coming up: festivals, and the events the DM shows players, in towns they know. */
	upcoming: { day: number; title: string; town?: string; festival?: true }[];
	/** "Our adventure so far": the journal lines the DM shows players, oldest first. */
	journal: { day: number; town: string | null; text: string }[];
}

export interface PlayerTown {
	id: string;
	name: string;
	tier: TierId;
	region: RegionId;
	population: number;
	description?: string;
	/** Shops the party has been to. */
	shops: PlayerShop[];
	/** How many of each kind of shop the town has, visited or not. */
	shopTotals: Partial<Record<ShopType, number>>;
}

export interface PlayerShop {
	id: string;
	type: ShopType;
	name: string;
	keeper: string;
	family: { name: string; emblem: string; color: string };
	greeting: string;
	/** How things stand with the keeper. */
	standing: Relation;
	/** What it sells, at the party's prices. */
	stock: (Pick<StockItem, 'name' | 'category' | 'note' | 'rarity'> & {
		price: number;
		/** How many are left; -1 when it's sold by the serving. */
		left: number;
	})[];
	/** What it can order in, at the party's prices. */
	orderable: { name: string; price: number; wait: string }[];
}

/** The lists that change with almost anything the party does. */
export type PlayerLists = Pick<
	PlayerView,
	'closesAt' | 'hereId' | 'heard' | 'orders' | 'bought' | 'clock'
>;

/**
 * A refresh of one town after a change there: the town as the party sees it
 * (null if the party doesn't know it) and the lists, which may have changed too.
 */
export type PlayerUpdate = { town: null } | ({ town: PlayerTown } & PlayerLists);
