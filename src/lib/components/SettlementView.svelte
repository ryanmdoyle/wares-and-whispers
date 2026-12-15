<script lang="ts">
	import { resolve } from '$app/paths';
	import ShopCard from '#lib/components/ShopCard.svelte';
	import { SHOP_RULES, getTier } from '#lib/data/tiers.ts';
	import { getRegion } from '#lib/data/regions.ts';
	import {
		addBookShop,
		detailAnotherShop,
		familyForShop,
		itemForShop,
		missingMustHaves,
		rerollRumour,
		rerollShop,
		restock,
		stockMustHaves
	} from '#lib/generator.ts';
	import { families } from '#lib/stores/families.svelte.ts';
	import { towns } from '#lib/stores/towns.svelte.ts';
	import { addStockItem, removeShop, removeStockItem, renameShop } from '#lib/edit.ts';
	import { campaigns } from '#lib/stores/campaigns.svelte.ts';
	import {
		editRumour,
		sell,
		setNote,
		setOrder,
		setRelation,
		setRumourTold,
		setVisited,
		townProgress
	} from '#lib/tracking.ts';
	import type { TownContext, TownOp } from '#lib/townops.ts';
	import type { FamilyRole, Settlement, Shop, ShopType } from '#lib/types.ts';
	import { tick, type Snippet } from 'svelte';

	/**
	 * Pass `run` to send each change to the server as a `TownOp` (a saved town
	 * in an account), with `context` for the campaign's families, kin and
	 * must-haves. Without them it works in the browser, as before: `onChange`
	 * allows rerolling shops and rumours, `onTrack` records what the party has
	 * done (visits, rumours told, standing; defaults to `onChange`), and the
	 * stores supply families and kin. `actions` puts buttons in a column to the
	 * right of the town's name and description.
	 */
	let {
		settlement,
		run,
		context,
		onChange,
		onTrack = onChange,
		actions
	}: {
		settlement: Settlement;
		run?: (op: TownOp) => Promise<void>;
		context?: TownContext;
		onChange?: (next: Settlement) => void;
		onTrack?: (next: Settlement) => void;
		actions?: Snippet;
	} = $props();

	const progress = $derived(townProgress(settlement));
	const editable = $derived(Boolean(run || onChange));
	const trackable = $derived(Boolean(run || onTrack));

	/** What the browser-only app feeds the generator for this town. */
	const input = () => towns.inputFor(undefined, settlement.id);

	/**
	 * Makes a change: on the server when there's `run`, otherwise here with the
	 * pure function `local`, handed to `onChange` (or `onTrack` for tracking).
	 */
	async function act(op: TownOp, local: () => Settlement, tracking = false) {
		if (run) return run(op);
		const handler = tracking ? onTrack : onChange;
		handler?.(local());
	}

	const familyOf = (id: FamilyRole) =>
		context?.families.find((f) => f.id === id) ?? families.get(id);
	const kinOf = (shop: Shop) =>
		context
			? (context.kin[shop.id] ?? [])
			: towns.kinOf(familyForShop(shop.type), settlement.id, shop.id);
	const standingPrices = $derived(
		context?.standingPrices ?? campaigns.active.standingPrices ?? true
	);
	const mustHaves = $derived(context?.mustHaves ?? campaigns.active.mustHaves ?? []);

	/** Makes a change that adds a shop, then scrolls to the new one. */
	async function addAndShow(op: TownOp, local: () => Settlement) {
		const before = new Set(settlement.shops.map((s) => s.id));
		await act(op, local);
		await tick();
		const added = settlement.shops.find((s) => !before.has(s.id));
		if (added) document.getElementById(`shop-${added.id}`)?.scrollIntoView();
	}

	/** Writes up one more shop of a type, then scrolls to it. */
	function detailAnother(type: ShopType) {
		return addAndShow({ op: 'detailAnother', type }, () =>
			detailAnotherShop(settlement, type, input())
		);
	}

	let newShopType = $state<ShopType>('inn');
	let newShopName = $state('');

	/** Adds a shop to a town from a book, then scrolls to it. */
	async function addShop(event: SubmitEvent) {
		event.preventDefault();
		const type = newShopType;
		const name = newShopName;
		newShopName = '';
		await addAndShow({ op: 'addShop', type, name }, () =>
			addBookShop(settlement, type, input(), name)
		);
	}

	/** Time passes: new stock in one shop, or all of them. */
	function restockShops(shopId?: string) {
		const sold = settlement.shops.some(
			(s) => (!shopId || s.id === shopId) && s.stock.some((i) => i.sold)
		);
		const what = shopId ? 'this shop' : 'every shop in town';
		if (sold && !confirm(`Restock ${what}? What the party bought is cleared.`)) return;
		return act(shopId ? { op: 'restock', shopId } : { op: 'restock' }, () =>
			restock(settlement, input(), shopId)
		);
	}

	/** Town minimums this town lacks (a town saved before they were added). */
	const missing = $derived(missingMustHaves(settlement, mustHaves));

	const tier = $derived(getTier(settlement.tier));
	const region = $derived(getRegion(settlement.region));

	const totals = $derived(
		SHOP_RULES.filter((r) => settlement.shopTotals[r.type]).map((r) => {
			const total = settlement.shopTotals[r.type] ?? 0;
			const shown = settlement.shops.filter((s) => s.type === r.type).length;
			return { type: r.type, label: r.label, total, shown };
		})
	);
</script>

<section class="settlement">
	<div class="top">
		<header class="head">
			<p class="tier">
				{tier.label} · {region.label} · population {settlement.population.toLocaleString('en-US')}
			</p>
			<h1>{settlement.name}</h1>
			{#if settlement.description}
				<p class="blurb description">{settlement.description}</p>
			{:else}
				<p class="muted blurb">{tier.blurb} {region.blurb}</p>
			{/if}
			<p class="known-for"><strong>Known for:</strong> {region.specialities.join(', ')}</p>
			{#if progress.visited || progress.told}
				<p class="progress dm-only">
					The party has visited {progress.visited} of {progress.shops}
					{progress.shops === 1 ? 'shop' : 'shops'} and heard {progress.told} of {progress.rumours}
					{progress.rumours === 1 ? 'rumor' : 'rumors'}.
				</p>
			{/if}
		</header>
		{#if actions}
			<div class="actions no-print">{@render actions()}</div>
		{/if}
	</div>

	<div class="summary">
		<div class="card box">
			<h2>Shops in town</h2>
			{#if totals.length === 0}
				<p class="muted">
					No shops at all. Folk here trade with each other, or wait for market day in the next town.
				</p>
			{:else}
				<ul>
					{#each totals as t (t.label)}
						<li>
							<span>{t.label}</span>
							<span class="count">
								{t.total}
								{#if t.total > t.shown}
									<span class="muted">{`(${t.shown} detailed)`}</span>
									{#if editable}
										<button
											class="link no-print"
											type="button"
											onclick={() => detailAnother(t.type)}
											title="Write up another {t.label.toLowerCase()} the party can visit"
										>
											+ Detail one
										</button>
									{/if}
								{/if}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if settlement.fromBook && editable}
				<form class="add-shop no-print" onsubmit={addShop}>
					<select bind:value={newShopType} aria-label="Kind of shop to add">
						{#each SHOP_RULES as rule (rule.type)}
							<option value={rule.type}>{rule.label}</option>
						{/each}
					</select>
					<input
						bind:value={newShopName}
						placeholder="Name from the book (optional)"
						aria-label="Shop name"
						autocomplete="off"
					/>
					<button class="btn small add" type="submit">Add shop</button>
				</form>
			{/if}
		</div>
		{#if settlement.trades.length}
			<div class="card box">
				<h2>Also around town (approx.)</h2>
				<ul>
					{#each settlement.trades as trade (trade.label)}
						<li>
							<span>{trade.label}</span><span class="count">
								{trade.count.toLocaleString('en-US')}
							</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>

	{#if editable && settlement.shops.length}
		<div class="shops-bar no-print">
			<button class="btn small" type="button" onclick={() => restockShops()}>
				Restock every shop
			</button>
			<span class="muted">
				Time passes: new stock everywhere, same keepers. Special orders stay.
			</span>
		</div>
		{#if missing.length}
			<div class="shops-bar no-print">
				<button
					class="btn small add"
					type="button"
					onclick={() => act({ op: 'stockMustHaves' }, () => stockMustHaves(settlement, mustHaves))}
				>
					Add town minimums
				</button>
				<span class="muted">
					Not in town yet: {missing.map((m) => m.name).join(', ')}.
					<a href={context?.minimumsHref ?? `${resolve('/campaigns')}#town-minimums`}>
						Change them
					</a>
				</span>
			</div>
		{/if}
	{/if}
	<div class="shops">
		{#each settlement.shops as shop (shop.id)}
			{@const familyId = familyForShop(shop.type)}
			{@const id = shop.id}
			<ShopCard
				{shop}
				family={familyOf(familyId)}
				kin={kinOf(shop)}
				{standingPrices}
				clock={context?.clock}
				region={settlement.region}
				onReroll={editable
					? () => act({ op: 'rerollShop', shopId: id }, () => rerollShop(settlement, id, input()))
					: undefined}
				onRumour={editable
					? () =>
							act({ op: 'rerollRumour', shopId: id }, () => rerollRumour(settlement, id, input()))
					: undefined}
				onVisited={trackable
					? (value) =>
							act(
								{ op: 'visited', shopId: id, value },
								() => setVisited(settlement, id, value),
								true
							)
					: undefined}
				onTold={trackable
					? (value) =>
							act(
								{ op: 'told', shopId: id, value },
								() => setRumourTold(settlement, id, value),
								true
							)
					: undefined}
				onRelation={trackable
					? (value) =>
							act(
								{ op: 'relation', shopId: id, value },
								() => setRelation(settlement, id, value),
								true
							)
					: undefined}
				onNote={trackable
					? (value) =>
							act({ op: 'note', shopId: id, value }, () => setNote(settlement, id, value), true)
					: undefined}
				onEditRumour={trackable
					? (patch) =>
							act(
								{ op: 'editRumour', shopId: id, patch },
								() => editRumour(settlement, id, patch),
								true
							)
					: undefined}
				onSell={trackable
					? (item, delta) =>
							act(
								{ op: 'sell', shopId: id, item, delta },
								() => sell(settlement, id, item, delta),
								true
							)
					: undefined}
				onOrder={trackable
					? (name, action) =>
							act(
								{ op: 'order', shopId: id, name, action },
								() => setOrder(settlement, id, name, action),
								true
							)
					: undefined}
				onRestock={editable ? () => restockShops(id) : undefined}
				onRename={trackable
					? (patch) =>
							act(
								{ op: 'rename', shopId: id, patch },
								() => renameShop(settlement, id, patch),
								true
							)
					: undefined}
				onRemove={editable
					? () => act({ op: 'removeShop', shopId: id }, () => removeShop(settlement, id))
					: undefined}
				itemFor={(name, qty) => itemForShop(settlement, shop, name, qty)}
				onAddItem={trackable
					? (item) =>
							act(
								{ op: 'addItem', shopId: id, item },
								() => addStockItem(settlement, id, item),
								true
							)
					: undefined}
				onRemoveItem={trackable
					? (name) =>
							act(
								{ op: 'removeItem', shopId: id, name },
								() => removeStockItem(settlement, id, name),
								true
							)
					: undefined}
			/>
		{/each}
	</div>
</section>

<style>
	.top {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: start;
		gap: 1rem 2rem;
		margin-bottom: 1rem;
	}
	@media (max-width: 700px) {
		.top {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.tier {
		margin: 0;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-size: 0.8rem;
		color: var(--accent);
		font-weight: 600;
	}
	h1 {
		font-size: clamp(1.8rem, 5vw, 2.6rem);
		margin: 0.1rem 0 0.2rem;
		overflow-wrap: anywhere;
	}
	.blurb {
		margin: 0;
		max-width: 70ch;
	}
	.description {
		white-space: pre-line;
		font-family: var(--serif);
		font-style: italic;
	}
	.known-for,
	.progress {
		margin: 0.35rem 0 0;
	}
	.progress {
		color: var(--good);
		font-weight: 600;
	}
	.summary {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 0.75rem;
		margin-bottom: 1.25rem;
	}
	.box {
		padding: 0.85rem 1rem;
	}
	.box ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.box li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.2rem 0;
		border-bottom: 1px dashed var(--line);
	}
	.box li:last-child {
		border-bottom: 0;
	}
	.count {
		font-variant-numeric: tabular-nums;
		font-weight: 600;
		text-align: right;
	}
	.link {
		background: none;
		border: 0;
		padding: 0 0 0 0.35rem;
		color: var(--accent);
		text-decoration: underline;
		cursor: pointer;
		font-size: 0.82rem;
		font-weight: 500;
	}
	.add-shop {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.5rem;
		margin-top: 0.75rem;
		padding-top: 0.6rem;
		border-top: 1px dashed var(--line);
	}
	.add-shop select {
		flex: 1 1 9rem;
		min-width: 0;
	}
	.add-shop input {
		flex: 2 1 10rem;
		min-width: 0;
	}
	.shops-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.75rem;
		margin-bottom: 0.75rem;
		font-size: 0.88rem;
	}
	.shops {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
		gap: 1rem;
		align-items: start;
	}
</style>
