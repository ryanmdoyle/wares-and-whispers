import type { NamePatch } from '#lib/edit.ts';
import type { OrderAction } from '#lib/tracking.ts';
import type { Relation, Rumour, ShopType, StockItem } from '#lib/types.ts';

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
	// What the party did
	| { op: 'visited'; shopId: string; value: boolean }
	| { op: 'told'; shopId: string; value: boolean }
	| { op: 'relation'; shopId: string; value: Relation }
	| { op: 'note'; shopId: string; value: string }
	| { op: 'sell'; shopId: string; item: string; delta: number }
	| { op: 'order'; shopId: string; name: string; action: OrderAction };

export type TownOpName = TownOp['op'];
