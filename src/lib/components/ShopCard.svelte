<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatDay as calendarDay, formatWait, getCalendar, relativeDay } from '#lib/calendar.ts';
	import RumourText from '#lib/components/RumourText.svelte';
	import { keeperName, type NamePatch } from '#lib/edit.ts';
	import { SHOP_RULES } from '#lib/data/tiers.ts';
	import { allCatalogItems } from '#lib/generator.ts';
	import { formatPrice, roundPrice } from '#lib/money.ts';
	import {
		orderState,
		partyPrices,
		purchases,
		remaining,
		type OrderAction,
		RELATIONS,
		relationOf,
		returningGreeting,
		wordOfKin,
		type Kin
	} from '#lib/tracking.ts';
	import type { TownClock } from '#lib/townops.ts';
	import type { Family, RegionId, Relation, Rumour, Shop, StockItem, Truth } from '#lib/types.ts';

	const TRUTHS: Truth[] = ['true', 'partly true', 'false'];

	/**
	 * `onVisited`, `onTold`, `onRelation` and `onNote` turn on tracking what the
	 * party has actually done here; leave them out for a read-only card.
	 * `standingPrices` says whether standing changes this keeper's prices.
	 */
	let {
		shop,
		family,
		kin = [],
		standingPrices = true,
		clock,
		region,
		onReroll,
		onRumour,
		onVisited,
		onTold,
		onRelation,
		onNote,
		onEditRumour,
		onSell,
		onOrder,
		onRestock,
		onRename,
		onRemove,
		itemFor,
		onAddItem,
		onRemoveItem
	}: {
		shop: Shop;
		family: Family;
		kin?: Kin[];
		standingPrices?: boolean;
		/** The campaign's in-world date, when it keeps one: orders and restocks go by it. */
		clock?: TownClock;
		/** The town's region, so rumour places are built in the same part of the world. */
		region?: RegionId;
		onReroll?: () => void;
		onRumour?: () => void;
		onVisited?: (visited: boolean) => void;
		onTold?: (told: boolean) => void;
		onRelation?: (relation: Relation) => void;
		onNote?: (note: string) => void;
		onEditRumour?: (patch: Partial<Pick<Rumour, 'text' | 'truth'>>) => void;
		/** Rename the shop or its keeper (see `renameShop`). */
		onRename?: (patch: NamePatch) => void;
		onRemove?: () => void;
		/** The party bought one (1) or the DM undid a sale (-1). */
		onSell?: (itemName: string, delta: number) => void;
		onOrder?: (name: string, action: OrderAction) => void;
		onRestock?: () => void;
		/** A catalog item as this shop would sell it (to suggest a price when adding one). */
		itemFor?: (name: string, qty: number) => StockItem | undefined;
		onAddItem?: (item: StockItem) => void;
		onRemoveItem?: (name: string) => void;
	} = $props();

	const bought = $derived(purchases(shop));
	const cal = $derived(clock && getCalendar(clock.calendar));
	/** An in-world day, "14 Tarsakh". */
	const worldDay = (n: number) => (cal ? calendarDay(cal, n, { year: false }) : String(n));
	const wait = (text: string) => (cal ? formatWait(cal, text) : text);
	/** Days since the last restock, and whether that makes it due. */
	const restock = $derived.by(() => {
		if (!clock || shop.restockedDay === undefined) return undefined;
		const since = clock.today - shop.restockedDay;
		return { since, due: clock.restockEvery !== null && since >= clock.restockEvery };
	});
	const formatDay = (day: string) =>
		new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

	let editingRumour = $state(false);
	let editing = $state(false);
	let editingStock = $state(false);

	let newItem = $state('');
	let newQty = $state(1);
	let newPrice = $state<number | undefined>(undefined);
	/** The catalog item being added, priced for this shop, if it's in the catalog. */
	const suggested = $derived(newItem.trim() ? itemFor?.(newItem, newQty) : undefined);

	function addItem(event: SubmitEvent) {
		event.preventDefault();
		const name = newItem.trim();
		if (!name || !onAddItem) return;
		const price = newPrice ?? suggested?.price;
		if (price === undefined || price < 0) return;
		const qty = Math.max(1, Math.round(newQty) || 1);
		onAddItem(suggested ? { ...suggested, price } : { name, category: 'Other', price, qty });
		newItem = '';
		newQty = 1;
		newPrice = undefined;
	}

	function removeThis() {
		const tracked = shop.visited ? ' and everything you tracked there' : '';
		if (!confirm(`Remove ${shop.name}? Its keeper and stock${tracked} go with it.`)) return;
		onRemove?.();
	}

	const relation = $derived(relationOf(shop));
	const relationLabel = (r: Relation) => RELATIONS.find((x) => x.value === r)?.label ?? r;
	const returning = $derived(returningGreeting(shop));
	const word = $derived(wordOfKin(shop, kin));
	const prices = $derived(partyPrices(shop, standingPrices));
	/** A listed price as this keeper would charge the party. */
	const price = (gp: number) => (prices.factor === 1 ? gp : roundPrice(gp * prices.factor));

	let noteOpen = $state(false);
	/** Focus the note box only when it's opened by hand, not on page load. */
	let focusNote = false;
	function openNote() {
		focusNote = true;
		noteOpen = true;
	}
	function focusIfOpened(el: HTMLElement) {
		if (focusNote) el.focus();
		focusNote = false;
	}

	function reroll() {
		if (
			shop.visited &&
			!confirm(
				`The party has been to ${shop.name}. Reroll it anyway? The new keeper won't remember them.`
			)
		)
			return;
		onReroll?.();
	}

	const typeLabel = $derived(
		shop.name.includes('Peddler')
			? 'Traveling peddler'
			: (SHOP_RULES.find((r) => r.type === shop.type)?.label ?? shop.type)
	);

	const grouped = $derived.by(() => {
		const groups: Record<string, StockItem[]> = {};
		for (const item of shop.stock) (groups[item.category] ??= []).push(item);
		return Object.entries(groups);
	});
</script>

<article
	class="card shop"
	id="shop-{shop.id}"
	class:visited={shop.visited}
	style:--family={family.color}
>
	<header>
		<div class="emblem" aria-hidden="true">{family.emblem}</div>
		<div class="titles">
			<p class="type">
				{typeLabel}
				{#if shop.visited && !onVisited}<span class="stamp dm-only">Visited</span>{/if}
			</p>
			<h3>{shop.name}</h3>
		</div>
		{#if onVisited || onReroll || onRename}
			<div class="head-actions no-print">
				{#if onVisited}
					<button
						class="btn small visit"
						type="button"
						aria-pressed={!!shop.visited}
						onclick={() => onVisited(!shop.visited)}
						title={shop.visited ? 'Mark as not visited' : 'The party has been here'}
					>
						{shop.visited ? '✓ Visited' : 'Not visited'}
					</button>
				{/if}
				<div class="row-actions">
					{#if onReroll}
						<button
							class="btn small"
							type="button"
							onclick={reroll}
							title="New shopkeeper and stock"
						>
							Reroll
						</button>
					{/if}
					{#if onRename}
						<button
							class="btn small"
							type="button"
							aria-expanded={editing}
							onclick={() => (editing = !editing)}
							title="Rename the shop or keeper, or remove the shop"
						>
							Edit
						</button>
					{/if}
				</div>
			</div>
		{/if}
	</header>

	{#if editing && onRename}
		<div class="edit-names no-print">
			<label class="wide">
				<span>Shop name</span>
				<input
					value={shop.name}
					onchange={(e) => onRename({ shopName: e.currentTarget.value })}
					autocomplete="off"
				/>
			</label>
			<label>
				<span>First name</span>
				<input
					value={shop.keeper.firstName}
					onchange={(e) => onRename({ firstName: e.currentTarget.value })}
					autocomplete="off"
				/>
			</label>
			<label>
				<span>Surname</span>
				<input
					value={shop.keeper.surname ?? ''}
					placeholder={family.surname}
					onchange={(e) => onRename({ surname: e.currentTarget.value })}
					autocomplete="off"
				/>
			</label>
			<p class="edit-hint muted wide">
				Leave the surname blank to use the family's ({family.surname}). Either way they're one of
				{family.groupName}, for kin and standing.
			</p>
			<div class="edit-actions wide">
				{#if onRemove}
					<button class="link danger" type="button" onclick={removeThis}>Remove this shop</button>
				{/if}
				<button class="btn small" type="button" onclick={() => (editing = false)}>Done</button>
			</div>
		</div>
	{/if}

	<section class="keeper">
		<div class="identity">
			<p class="who">
				<strong>{keeperName(shop.keeper, family)}</strong>
				<span class="muted">
					· {shop.keeper.age}
					{family.race.toLowerCase()} of {family.groupName}
				</span>
			</p>
			{#if relation}
				{#if onRelation}
					<div
						class="standing no-print"
						role="radiogroup"
						aria-label="How the party stands with them"
					>
						<span class="muted">Party standing:</span>
						{#each RELATIONS as r (r.value)}
							<label class="pill {r.value}" class:on={relation === r.value}>
								<input
									type="radio"
									name="relation-{shop.id}"
									value={r.value}
									checked={relation === r.value}
									onchange={() => onRelation(r.value)}
								/>
								<span aria-hidden="true">{r.symbol}</span>
								{r.label}
							</label>
						{/each}
					</div>
				{/if}
				<p class="standing-print dm-only" class:print-only={!!onRelation}>
					<span class="muted">Party standing:</span>
					<span class="rel {relation}">{relationLabel(relation)}</span>
				</p>
			{/if}
		</div>
		{#if (returning && relation) || shop.keeper.greeting || word}
			<div class="voice dm-only">
				{#if returning && relation}
					<blockquote class="said {relation}">
						<span class="said-label">Returning</span>
						“{returning}”
					</blockquote>
					{#if shop.keeper.greeting}
						<p class="first-greeting muted">First visit: “{shop.keeper.greeting}”</p>
					{/if}
				{:else}
					{#if shop.keeper.greeting}
						<blockquote>“{shop.keeper.greeting}”</blockquote>
					{/if}
					{#if word}
						<blockquote class="said {word.relation}">
							<span class="said-label">Has heard of the party</span>
							“{word.text}”
						</blockquote>
					{/if}
				{/if}
			</div>
		{/if}
		{#if shop.keeper.quirks.length}
			<ul class="quirks dm-only">
				{#each shop.keeper.quirks as quirk (quirk)}
					<li>{quirk}</li>
				{/each}
			</ul>
		{/if}
		<dl class="terms dm-only">
			<div>
				<dt>Bargaining</dt>
				<dd>{shop.keeper.bargaining.label}</dd>
			</div>
			{#if prices.reasons.length}
				<div>
					<dt>Prices for the party</dt>
					<dd>
						{prices.reasons.join(', ')} <span class="muted">(already in the prices below)</span>
					</dd>
				</div>
			{/if}
		</dl>
		{#if shop.keeper.rumour}
			<div class="rumour dm-only" class:told={shop.keeper.rumour.told}>
				{#if editingRumour && onEditRumour}
					<label class="rumour-edit">
						<span class="label">Rumor</span>
						<textarea
							rows="3"
							value={shop.keeper.rumour.text}
							onchange={(e) => onEditRumour({ text: e.currentTarget.value })}
							{@attach (el) => el.focus()}></textarea>
					</label>
				{:else}
					<p>
						<span class="label">Rumor</span>
						{#if shop.keeper.rumour.custom}<span class="mine">yours</span>{/if}
						{#if shop.keeper.rumour.edited}<span class="mine">edited</span>{/if}
						<RumourText
							text={shop.keeper.rumour.text}
							places={shop.keeper.rumour.places}
							{region}
						/>
					</p>
				{/if}
				<p class="truth-row">
					{#if editingRumour && onEditRumour}
						<select
							class="truth {shop.keeper.rumour.truth.replace(' ', '-')}"
							aria-label="Is it true?"
							value={shop.keeper.rumour.truth}
							onchange={(e) => onEditRumour({ truth: e.currentTarget.value as Truth })}
						>
							{#each TRUTHS as t (t)}<option value={t}>DM: {t}</option>{/each}
						</select>
					{:else}
						<span class="truth {shop.keeper.rumour.truth.replace(' ', '-')}">
							DM: {shop.keeper.rumour.truth}
						</span>
					{/if}
					<span class="rumour-actions">
						{#if onTold}
							<label class="told-toggle no-print">
								<input
									type="checkbox"
									checked={!!shop.keeper.rumour.told}
									onchange={(e) => onTold(e.currentTarget.checked)}
								/>
								Told to the party
							</label>
						{:else if shop.keeper.rumour.told}
							<span class="muted">Told to the party</span>
						{/if}
						{#if onEditRumour}
							<button
								class="link no-print"
								type="button"
								onclick={() => (editingRumour = !editingRumour)}
							>
								{editingRumour ? 'Done' : 'Edit'}
							</button>
						{/if}
						{#if onRumour && !shop.keeper.rumour.told && !editingRumour}
							<button class="link no-print" type="button" onclick={onRumour}>Another rumor</button>
						{/if}
					</span>
				</p>
			</div>
		{/if}
		{#if kin.length}
			<p class="kin dm-only">
				<span class="muted">Kin the party has met:</span>
				{#each kin as k, i (`${k.townId}:${k.shop}`)}
					{i ? ', ' : ''}{k.firstName}
					(<!-- -->{#if k.here}{k.shop}, here{:else}<a
							href="{resolve('/towns')}?id={encodeURIComponent(k.townId)}"
							title={k.shop}
						>
							{k.town}
						</a>{/if}{#if k.relation !== 'neutral'}, <span class="rel {k.relation}">
							{relationLabel(k.relation).toLowerCase()}
						</span>{/if})
				{/each}
			</p>
		{/if}
		<div class="extras">
			{#if onNote && (shop.keeper.note || noteOpen)}
				<label class="note-field no-print">
					<span class="muted">DM note</span>
					<textarea
						rows="2"
						value={shop.keeper.note ?? ''}
						placeholder="Promised to bring back the hammer. Owes them 5 gp."
						onchange={(e) => onNote(e.currentTarget.value)}
						{@attach focusIfOpened}></textarea>
				</label>
			{:else if onNote}
				<button class="link add-note no-print" type="button" onclick={openNote}>
					+ Add a note
				</button>
			{/if}
			{#if shop.keeper.note}
				<p class="keeper-note dm-only" class:print-only={!!onNote}>
					<span class="muted">DM note:</span>
					{shop.keeper.note}
				</p>
			{/if}
			<details class="family-traits dm-only">
				<summary>Family traits: {family.groupName}</summary>
				<dl>
					<dt>Look</dt>
					<dd>{family.signature}</dd>
					<dt>Personality</dt>
					<dd>{family.personality}</dd>
					<dt>Voice tip</dt>
					<dd>{family.voice}</dd>
				</dl>
			</details>
		</div>
	</section>

	<details class="stock" open>
		<summary>Stock ({shop.stock.length} items)</summary>
		{#if bought.length || onRestock || onAddItem}
			<div class="stock-tools dm-only">
				{#if bought.length}
					<p class="bought">
						<span class="muted">The party bought:</span>
						{bought.map((b) => `${b.count}× ${b.name}`).join(', ')}
					</p>
				{/if}
				{#if restock}
					<span class="restocked muted" class:due={restock.due}>
						Restocked {worldDay(shop.restockedDay!)}{restock.due ? ': due again' : ''}
					</span>
				{/if}
				{#if onRestock}
					<button
						class="link no-print"
						type="button"
						onclick={onRestock}
						title="Time passes: new stock, same keeper. Special orders stay."
					>
						Restock
					</button>
				{/if}
				{#if onAddItem}
					<button
						class="link no-print"
						type="button"
						aria-expanded={editingStock}
						onclick={() => (editingStock = !editingStock)}
						title="Add items to this shop or take them off the shelves"
					>
						{editingStock ? 'Done editing' : 'Edit stock'}
					</button>
				{/if}
			</div>
		{/if}
		{#if shop.stock.length === 0}
			<p class="muted">The shelves are bare today.</p>
		{:else}
			<table>
				<thead>
					<tr>
						<th scope="col">Item</th>
						<th scope="col" class="num">Qty</th>
						<th scope="col" class="num">Price</th>
					</tr>
				</thead>
				{#each grouped as [category, items] (category)}
					<tbody>
						<tr class="cat"><th colspan="3" scope="colgroup">{category}</th></tr>
						{#each items as item (item.name)}
							{@const left = remaining(item)}
							<tr class:sold-out={left === 0}>
								<td>
									{#if editingStock && onRemoveItem}<button
											class="remove-item no-print"
											type="button"
											onclick={() => onRemoveItem(item.name)}
											aria-label="Remove {item.name}"
											title="Take it off the shelves"
										>
											✕
										</button>{/if}
									{item.name}
									{#if item.rarity}<span class="rarity {item.rarity.replace(' ', '-')}">
											{item.rarity}
										</span>{/if}
									{#if item.mustHave}<span
											class="tag dm-only"
											title="One of the campaign's town minimums, so this town keeps some"
										>
											kept in the back
										</span>{:else if item.added}<span
											class="tag dm-only"
											title="You added this: it stays through restocks"
										>
											added
										</span>{/if}
									{#if item.note}<span class="note">{item.note}</span>{/if}
								</td>
								<td class="num qty">
									{#if left < 0}
										—
									{:else if onSell}
										<span class="stepper">
											<button
												class="step no-print"
												type="button"
												disabled={left === 0}
												onclick={() => onSell(item.name, 1)}
												aria-label="The party buys one {item.name}"
												title="The party buys one"
											>
												−
											</button>
											<span class="left">{left === 0 ? 'sold out' : left}</span>
											{#if item.sold}
												<button
													class="step no-print"
													type="button"
													onclick={() => onSell(item.name, -1)}
													aria-label="Undo selling one {item.name}"
													title="Undo a sale"
												>
													+
												</button>
											{:else}
												<span class="no-print" aria-hidden="true"></span>
											{/if}
										</span>
									{:else}
										<span class="left">{left === 0 ? 'sold out' : left}</span>
									{/if}
								</td>
								<td class="num price">{formatPrice(price(item.price))}</td>
							</tr>
						{/each}
					</tbody>
				{/each}
			</table>
		{/if}
		{#if editingStock && onAddItem}
			<form class="add-item no-print" onsubmit={addItem}>
				<label class="item">
					<span>Add an item</span>
					<input
						bind:value={newItem}
						list="item-names-{shop.id}"
						placeholder="e.g. Potion of healing"
						autocomplete="off"
					/>
				</label>
				<label class="small-field">
					<span>How many</span>
					<input type="number" min="1" max="999" bind:value={newQty} />
				</label>
				<label class="small-field">
					<span>Price (gp)</span>
					<input
						type="number"
						min="0"
						step="any"
						bind:value={newPrice}
						placeholder={suggested ? String(suggested.price) : ''}
						required={!suggested}
					/>
				</label>
				<button class="btn small add" type="submit" disabled={!newItem.trim()}>Add</button>
				<datalist id="item-names-{shop.id}">
					{#each allCatalogItems() as item (item.name)}
						<option value={item.name}></option>
					{/each}
				</datalist>
				<p class="muted add-hint">
					{#if suggested}
						{formatPrice(suggested.price)} here, from the item lists. Type a price to change it.
					{:else if newItem.trim()}
						Not in the item lists, so it's your own: give it a price.
					{:else}
						Pick from the item lists or type your own. Items you add stay through restocks.
					{/if}
				</p>
			</form>
		{/if}
		{#if shop.specialOrders.length}
			<div class="orders">
				<h4>Can be ordered in</h4>
				<ul>
					{#each shop.specialOrders as order (order.name)}
						<li class:ordered={order.order && !order.order.collected}>
							<span>
								{order.name}: <span class="price">{formatPrice(price(order.price))}</span>
								<span class="muted">({wait(order.wait)})</span>
							</span>
							{#if order.order?.collected}
								<span class="order-state done">✓ Collected</span>
							{:else if order.order}
								{@const state = orderState(order.order, clock?.today)}
								<span class="order-state" class:ready={state === 'ready'}>
									{#if clock && order.order.readyDay !== undefined}
										{#if state === 'ready'}
											📦 Ready to collect
										{:else}
											Ordered {order.order.placedDay !== undefined
												? worldDay(order.order.placedDay)
												: formatDay(order.order.at)}, due {worldDay(order.order.readyDay)}
											({relativeDay(order.order.readyDay, clock.today)})
										{/if}
									{:else}
										Ordered {formatDay(order.order.at)}
									{/if}
									{#if onOrder && clock && order.order.readyDay !== undefined}
										{#if state === 'waiting'}
											<button
												class="link no-print"
												type="button"
												onclick={() => onOrder(order.name, 'ready')}
												title="It came in early"
											>
												Here now
											</button>
										{/if}
										<button
											class="link no-print"
											type="button"
											onclick={() => onOrder(order.name, 'delay')}
											title="Held up on the road: due a {cal?.week.name} later"
										>
											Delay
										</button>
									{/if}
									{#if onOrder}
										<button
											class="link no-print"
											type="button"
											onclick={() => onOrder(order.name, 'collect')}
										>
											Collected
										</button>
										<button
											class="link no-print"
											type="button"
											onclick={() => onOrder(order.name, 'cancel')}
										>
											Cancel
										</button>
									{/if}
								</span>
							{:else if onOrder}
								<button
									class="link no-print"
									type="button"
									onclick={() => onOrder(order.name, 'order')}
								>
									Order
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</details>
</article>

<style>
	.shop {
		--frame: var(--family);
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		min-width: 0;
		container-type: inline-size;
	}
	/* Same red small caps and fading rule as other container headings. */
	header,
	.stock > summary {
		background: linear-gradient(to right, var(--frame), transparent) no-repeat left bottom / 100%
			2px;
	}
	header {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		/*
		 * Space the rule evenly: emblem-to-rule and rule-to-name both match the
		 * card's 1rem top padding (the 2px rule sits inside this padding, and the
		 * card's 0.75rem gap plus the margin make up the space below).
		 */
		padding-bottom: calc(1rem + 2px);
		margin-bottom: 0.25rem;
	}
	.head-actions {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.35rem;
	}
	.row-actions {
		display: flex;
		gap: 0.35rem;
	}
	/* On a narrow card the buttons get their own row, so the name has room. */
	@container (max-width: 30rem) {
		header {
			flex-wrap: wrap;
		}
		.head-actions {
			flex: 1 0 100%;
			flex-direction: row;
			justify-content: space-between;
			align-items: center;
		}
	}
	.edit-names {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.5rem 0.75rem;
		padding: 0.75rem;
		border: 1px dashed var(--line);
		font-size: 0.88rem;
	}
	.edit-names .wide {
		grid-column: 1 / -1;
	}
	.edit-names label span {
		display: block;
		font-weight: 600;
		margin-bottom: 0.2rem;
	}
	.edit-hint {
		margin: 0;
		font-size: 0.8rem;
	}
	.edit-actions {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.edit-actions .btn {
		margin-left: auto;
	}
	.link.danger {
		color: var(--danger);
		padding-left: 0;
	}
	.stamp {
		margin-left: 0.4rem;
		color: var(--good);
		border: 1px solid currentColor;
		padding: 0 0.35rem;
		letter-spacing: 0.04em;
	}
	.standing {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem;
		margin: 0;
		font-size: 0.85rem;
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.1rem 0.5rem;
		border: 1px solid var(--line);
		cursor: pointer;
	}
	.pill input {
		position: absolute;
		opacity: 0;
		width: 1px;
		height: 1px;
	}
	.pill:has(input:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
	}
	.pill.on {
		font-weight: 600;
		border-color: currentColor;
	}
	.pill.positive.on,
	.rel.positive {
		color: var(--good);
	}
	.pill.neutral.on {
		color: var(--ink);
	}
	.pill.negative.on,
	.rel.negative {
		color: var(--danger);
	}
	.pill.on.positive {
		background: color-mix(in srgb, var(--good) 10%, transparent);
	}
	.pill.on.negative {
		background: color-mix(in srgb, var(--danger) 10%, transparent);
	}
	.standing-print {
		margin: 0;
		font-size: 0.9rem;
	}
	.rel {
		font-weight: 600;
	}
	.print-only {
		display: none;
	}
	@media print {
		.print-only {
			display: block;
		}
	}
	.emblem {
		font-size: 1.6rem;
		width: 2.75rem;
		height: 2.75rem;
		flex: none;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: color-mix(in srgb, var(--family) 18%, transparent);
		border: 2px solid var(--family);
	}
	.titles {
		flex: 1;
		min-width: 0;
	}
	.type {
		margin: 0;
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	h3,
	.stock > summary {
		font-family: var(--serif);
		font-variant: small-caps;
		letter-spacing: 0.02em;
		color: var(--accent);
	}
	h3 {
		margin: 0;
		font-size: 1.4rem;
		overflow-wrap: break-word;
		hyphens: auto;
	}
	.stock > summary {
		padding-bottom: 0.35rem;
		margin-bottom: 0.5rem;
	}
	.stock {
		margin-top: 0.5rem;
	}
	/*
	 * The keeper's details come in separate blocks (who they are, what they
	 * say, their manner, terms, rumor, notes) with clear space between them,
	 * and tighter spacing inside each.
	 */
	.keeper {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.identity,
	.voice,
	.extras {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.extras {
		gap: 0.25rem;
	}
	.who {
		margin: 0;
	}
	blockquote {
		margin: 0;
		padding: 0.4rem 0.75rem;
		border-left: 3px solid var(--family);
		background: color-mix(in srgb, var(--family) 8%, transparent);
		font-family: var(--serif);
		font-style: italic;
	}
	.said {
		border-left-color: var(--muted);
	}
	.said.positive {
		border-left-color: var(--good);
		background: color-mix(in srgb, var(--good) 8%, transparent);
	}
	.said.negative {
		border-left-color: var(--danger);
		background: color-mix(in srgb, var(--danger) 8%, transparent);
	}
	.said-label,
	.terms dt,
	.rumour .label {
		display: block;
		font-family: var(--sans);
		font-style: normal;
		font-size: 0.7rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--muted);
	}
	.first-greeting {
		margin: 0;
		font-size: 0.85rem;
		font-style: italic;
	}
	.terms {
		display: grid;
		gap: 0.5rem;
		margin: 0;
		font-size: 0.92rem;
	}
	.terms dt {
		margin: 0 0 0.1rem;
	}
	.terms dd {
		margin: 0;
	}
	.note-field {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		font-size: 0.85rem;
	}
	.note-field textarea {
		font-size: 0.9rem;
		resize: vertical;
	}
	.add-note {
		align-self: flex-start;
		padding-left: 0;
	}
	.keeper-note {
		margin: 0;
		font-size: 0.9rem;
	}
	.quirks {
		margin: 0;
		padding-left: 1.1rem;
	}
	.quirks li + li {
		margin-top: 0.25rem;
	}
	.rumour {
		padding: 0.75rem 0.85rem;
		border: 1px dashed var(--line);
		font-size: 0.92rem;
	}
	.rumour p {
		margin: 0;
	}
	.rumour-edit {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}
	.rumour-edit textarea {
		font-size: 0.92rem;
		resize: vertical;
	}
	.truth-row select {
		width: auto;
		padding: 0 0.3rem;
		font-size: 0.8rem;
		background: transparent;
	}
	.rumour.told {
		border-style: solid;
		border-color: var(--good);
	}
	.rumour-actions {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0.25rem 0.6rem;
		white-space: nowrap;
	}
	.told-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		cursor: pointer;
		font-size: 0.85rem;
	}
	.told-toggle input {
		width: auto;
		margin: 0;
	}
	.rumour .label {
		margin-bottom: 0.2rem;
	}
	.mine {
		font-size: 0.7rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--accent);
		border: 1px solid currentColor;
		padding: 0 0.4rem;
		margin-right: 0.3rem;
		vertical-align: 1px;
	}
	.truth-row {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.4rem 0.75rem;
		margin-top: 0.65rem !important;
		font-size: 0.8rem;
	}
	.truth {
		white-space: nowrap;
		padding: 0 0.45rem;
		border: 1px solid currentColor;
	}
	.truth.true {
		color: var(--good);
	}
	.truth.partly-true {
		color: var(--warn);
	}
	.truth.false {
		color: var(--danger);
	}
	.link {
		background: none;
		border: 0;
		padding: 0.25rem;
		color: var(--accent);
		text-decoration: underline;
		cursor: pointer;
		font-size: 0.85rem;
	}
	.kin {
		margin: 0;
		font-size: 0.9rem;
	}
	details summary {
		cursor: pointer;
		font-weight: 600;
		padding: 0.25rem 0;
	}
	.family-traits {
		font-size: 0.9rem;
	}
	.family-traits summary {
		font-weight: 500;
		color: var(--muted);
	}
	dl {
		margin: 0.25rem 0 0;
	}
	dt {
		font-weight: 600;
		margin-top: 0.35rem;
	}
	dd {
		margin: 0;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.9rem;
	}
	th,
	td {
		text-align: left;
		padding: 0.3rem 0.25rem;
		border-bottom: 1px solid var(--line);
		vertical-align: top;
	}
	thead th {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--muted);
	}
	.cat th {
		background: var(--surface-2);
		font-family: var(--serif);
		font-size: 0.85rem;
		padding-top: 0.25rem;
	}
	.num {
		text-align: right;
		white-space: nowrap;
	}
	.price {
		font-variant-numeric: tabular-nums;
	}
	.note {
		display: block;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.rarity {
		font-size: 0.7rem;
		padding: 0 0.35rem;
		margin-left: 0.25rem;
		border: 1px solid currentColor;
		white-space: nowrap;
	}
	.rarity.common {
		color: var(--muted);
	}
	.rarity.uncommon {
		color: var(--good);
	}
	.rarity.rare {
		color: var(--rare);
	}
	.rarity.very-rare {
		color: var(--very-rare);
	}
	.tag {
		font-size: 0.7rem;
		padding: 0 0.35rem;
		margin-left: 0.25rem;
		border: 1px dashed currentColor;
		color: var(--accent);
		white-space: nowrap;
	}
	.stock-tools {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.4rem;
		font-size: 0.88rem;
	}
	.stock-tools .link {
		margin-left: auto;
	}
	.stock-tools .link + .link {
		margin-left: 0;
	}
	.remove-item {
		background: none;
		border: 1px solid var(--line);
		color: var(--danger);
		cursor: pointer;
		font-size: 0.7rem;
		line-height: 1;
		padding: 0.15rem 0.3rem;
		margin-right: 0.3rem;
	}
	.add-item {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 0.5rem 0.6rem;
		margin-top: 0.6rem;
		padding: 0.6rem;
		border: 1px dashed var(--line);
		font-size: 0.88rem;
	}
	.add-item label span {
		display: block;
		font-weight: 600;
		margin-bottom: 0.2rem;
	}
	.add-item .item {
		flex: 1 1 100%;
	}
	.add-item .small-field {
		flex: 1 1 5rem;
	}
	.add-item .small-field input {
		width: 100%;
	}
	.add-hint {
		flex: 1 1 100%;
		margin: 0;
		font-size: 0.8rem;
	}
	.bought {
		margin: 0;
	}
	.qty {
		white-space: nowrap;
	}
	.stepper {
		display: inline-grid;
		grid-template-columns: 1.35rem minmax(1.8rem, auto) 1.35rem;
		align-items: center;
		justify-items: center;
		gap: 0.15rem;
	}
	.step {
		width: 1.35rem;
		height: 1.35rem;
		padding: 0;
		line-height: 1;
		font-size: 0.85rem;
		border: 1px solid var(--line);
		background: var(--surface);
		color: var(--ink);
		cursor: pointer;
		vertical-align: 1px;
	}
	.step:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.sold-out td:first-child,
	.sold-out .price {
		color: var(--muted);
		text-decoration: line-through;
	}
	.sold-out .left {
		color: var(--muted);
		font-size: 0.72rem;
	}
	/* Without the DM's buttons, the count is just a number. */
	:global(:root[data-view='players']) .stepper {
		display: inline;
	}
	@media print {
		.stepper {
			display: inline;
		}
	}
	.orders li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 0.5rem;
	}
	.orders li.ordered {
		font-weight: 600;
	}
	.order-state {
		font-size: 0.85rem;
		color: var(--warn);
	}
	.order-state.done {
		color: var(--good);
	}
	.order-state.ready {
		color: var(--good);
		font-weight: 600;
	}
	.restocked {
		font-size: 0.85rem;
	}
	.restocked.due {
		color: var(--warn);
		font-weight: 600;
	}
	.orders .link {
		font-size: 0.82rem;
		padding: 0 0.2rem;
	}
	.orders h4 {
		margin: 0.75rem 0 0.25rem;
		font-size: 0.95rem;
	}
	.orders ul {
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: 0.9rem;
	}
	.orders li {
		padding: 0.1rem 0;
		border-bottom: 1px dashed var(--line);
	}
	.orders li:last-child {
		border-bottom: 0;
	}
	@media print {
		.stock:not([open]) {
			display: block;
		}
	}
</style>
