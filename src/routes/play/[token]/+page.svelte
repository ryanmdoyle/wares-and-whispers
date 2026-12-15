<script lang="ts">
	import { page } from '$app/state';
	import { PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';
	import {
		SEASON_LABEL,
		describeDay,
		formatDay as worldDate,
		formatWait,
		getCalendar,
		relativeDay
	} from '#lib/calendar.ts';
	import { coalesce } from '#lib/live.ts';
	import { getRegion } from '#lib/data/regions.ts';
	import { getTier } from '#lib/data/tiers.ts';
	import { formatPrice } from '#lib/money.ts';
	import type { PlayerShop, PlayerTown, PlayerUpdate, PlayerView } from '#lib/playerview.ts';
	import { RELATIONS } from '#lib/tracking.ts';
	import { onMount } from 'svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	/** What the party knows. Changes replace parts of it (one town, the lists) as they come in. */
	let view = $derived<PlayerView>(data.view);
	const here = $derived(view.towns.find((t) => t.id === view.hereId));
	const elsewhere = $derived(view.towns.filter((t) => t.id !== view.hereId));

	/** Listening for the DM's changes as they happen (else checking every minute). */
	let live = $state(false);
	/** The link has closed: the page keeps what it shows but stops listening and checking. */
	let ended = $state(false);
	let stopAll = () => {};
	function end() {
		ended = true;
		live = false;
		stopAll();
	}
	// Closes on its own when the link does (moved later if the DM keeps it open).
	$effect(() => {
		if (ended) return;
		const wait = Date.parse(view.closesAt) - Date.now();
		const timer = setTimeout(end, Math.min(Math.max(0, wait), 2 ** 31 - 1));
		return () => clearTimeout(timer);
	});

	/** What to fetch on the next refresh: everything, or just these towns. */
	let wanted = { all: false, towns: new Set<string>(), seq: '' };

	async function getJson<T>(path: string): Promise<T> {
		const response = await fetch(`${page.url.pathname.replace(/\/$/, '')}/${path}`);
		// 410: the DM closed the link (or it ran its 12 hours).
		if (response.status === 410) end();
		if (!response.ok) throw new Error(String(response.status));
		return response.json() as Promise<T>;
	}

	/** Fetches what the pings since the last refresh asked for, and nothing else. */
	async function refresh() {
		const { all, towns, seq } = wanted;
		wanted = { all: false, towns: new Set(), seq: '' };
		const query = seq ? `?seq=${seq}` : '';
		if (all) {
			view = await getJson<PlayerView>(`view${query}`);
			return;
		}
		for (const townId of towns) {
			const update = await getJson<PlayerUpdate>(`town/${townId}${query}`);
			if (!update.town) continue; // a town this party doesn't know
			const town = update.town;
			const known = view.towns.some((t) => t.id === town.id);
			view = {
				...view,
				closesAt: update.closesAt,
				hereId: update.hereId,
				heard: update.heard,
				orders: update.orders,
				bought: update.bought,
				clock: update.clock,
				towns: known ? view.towns.map((t) => (t.id === town.id ? town : t)) : [town, ...view.towns]
			};
		}
	}

	onMount(() => {
		// Pings say what changed: a town, or (without one) something across the
		// campaign. Bursts are folded into one refresh, a couple of seconds apart.
		const refresher = coalesce(refresh);
		const want = (townId: string | undefined, seq: string) => {
			if (townId) wanted.towns.add(townId);
			else wanted.all = true;
			// Asked for after the newest change, the answer covers every change before it,
			// and players asking about the same newest change share one database read.
			if (seq && (!wanted.seq || Number(seq) > Number(wanted.seq))) wanted.seq = seq;
			refresher.ping();
		};
		let stop = () => {};
		let connectedBefore = false;
		if (PUBLIC_SUPABASE_URL && PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
			void import('@supabase/supabase-js').then(({ createClient }) => {
				if (ended) return;
				const client = createClient(PUBLIC_SUPABASE_URL!, PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
					auth: { persistSession: false, autoRefreshToken: false }
				});
				const channel = client
					.channel(view.topic)
					.on('broadcast', { event: 'changed' }, ({ payload }) => {
						const message = payload as { townId?: unknown; seq?: unknown };
						want(
							typeof message.townId === 'string' ? message.townId : undefined,
							typeof message.seq === 'number' ? String(message.seq) : ''
						);
					})
					.subscribe((status) => {
						const was = live;
						live = status === 'SUBSCRIBED';
						// Back after a dropped connection (not the first connect): catch up.
						if (live && !was && connectedBefore) want(undefined, '');
						if (live) connectedBefore = true;
					});
				stop = () => void client.removeChannel(channel);
			});
		}
		// Only without live updates: check once a minute while the page is on screen.
		let lastPoll = Date.now();
		const timer = setInterval(() => {
			if (ended || live || document.visibilityState !== 'visible') return;
			if (Date.now() - lastPoll < 60_000) return;
			lastPoll = Date.now();
			want(undefined, '');
		}, 10_000);
		stopAll = () => {
			clearInterval(timer);
			refresher.stop();
			stop();
		};
		return () => stopAll();
	});

	let query = $state('');
	/** "Where can we buy…?" across every shop the party has been to. */
	const matches = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (q.length < 2) return [];
		return view.towns
			.flatMap((town) =>
				town.shops.flatMap((shop) => [
					...shop.stock
						.filter((i) => i.name.toLowerCase().includes(q))
						.map((i) => ({ name: i.name, price: i.price, shop, town, wait: '' })),
					...shop.orderable
						.filter((o) => o.name.toLowerCase().includes(q))
						.map((o) => ({ name: o.name, price: o.price, shop, town, wait: o.wait }))
				])
			)
			.sort((a, b) => Number(!!a.wait) - Number(!!b.wait) || a.price - b.price)
			.slice(0, 30);
	});

	const standing = (s: PlayerShop['standing']) => RELATIONS.find((r) => r.value === s)!;
	const formatDay = (day: string) =>
		new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
	/** The in-world date, when the DM keeps one. */
	const clock = $derived(view.clock);
	const cal = $derived(clock && getCalendar(clock.calendar));
	const worldDay = (n: number, year = false) => (cal ? worldDate(cal, n, { year }) : '');
	const wait = (text: string) => (cal ? formatWait(cal, text) : text);
	let journalAll = $state(false);
	const journal = $derived(clock ? (journalAll ? clock.journal : clock.journal.slice(-12)) : []);

	const totalShops = (town: PlayerTown) =>
		Object.values(town.shopTotals).reduce((a, b) => a + (b ?? 0), 0);
</script>

<svelte:head>
	<title>{view.party} · Wares & Whispers</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#snippet shopCard(shop: PlayerShop)}
	{@const s = standing(shop.standing)}
	<article class="card shop" style:--frame={shop.family.color} id="shop-{shop.id}">
		<header>
			<span class="emblem" aria-hidden="true">{shop.family.emblem}</span>
			<div>
				<h3>{shop.name}</h3>
				<p class="muted">{shop.keeper}, of {shop.family.name}</p>
			</div>
			<span class="pill {shop.standing}" title="How things stand with them">
				{s.symbol}
				{s.label}
			</span>
		</header>
		{#if shop.greeting}<p class="greeting">“{shop.greeting}”</p>{/if}
		{#if shop.stock.length}
			<table>
				<thead>
					<tr><th>Item</th><th class="num">Left</th><th class="num">Price</th></tr>
				</thead>
				<tbody>
					{#each shop.stock as item (item.name)}
						<tr>
							<td>
								{item.name}
								{#if item.note}<small class="muted">{item.note}</small>{/if}
							</td>
							<td class="num">{item.left < 0 ? '—' : item.left}</td>
							<td class="num">{formatPrice(item.price)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<p class="muted">Sold out.</p>
		{/if}
		{#if shop.orderable.length}
			<p class="order-title">Can be ordered in</p>
			<ul class="orderable">
				{#each shop.orderable as o (o.name)}
					<li>{o.name}: {formatPrice(o.price)} <span class="muted">({wait(o.wait)})</span></li>
				{/each}
			</ul>
		{/if}
	</article>
{/snippet}

{#snippet townBlock(town: PlayerTown)}
	<p class="tier">
		{getTier(town.tier).label} · {getRegion(town.region).label} · population {town.population.toLocaleString(
			'en-US'
		)}
	</p>
	{#if town.description}<p class="description">{town.description}</p>{/if}
	{#if town.shops.length}
		<div class="shops">
			{#each town.shops as shop (shop.id)}{@render shopCard(shop)}{/each}
		</div>
	{:else}
		<p class="muted">You haven't been into any of its {totalShops(town)} shops yet.</p>
	{/if}
{/snippet}

<header class="head">
	<h1>{view.party}</h1>
	<p class="muted">
		{view.campaign} ·
		{#if ended}closed{:else if live}<span class="live">● live</span>{:else}checks for changes every
			minute{/if}
	</p>
</header>

{#if ended}
	<p class="card notice closed-note" role="status">
		This link has closed, so this page has stopped updating. Ask your DM to reopen it, then
		<button class="btn small" type="button" onclick={() => location.reload()}>reload</button>
	</p>
{/if}

{#if clock && cal}
	{@const p = cal.parts(clock.today)}
	<section class="card block today">
		<p class="kicker">Today</p>
		<p class="date">{worldDay(clock.today, true)}</p>
		<p class="muted">
			{describeDay(cal, clock.today)}{#if p.season}. {SEASON_LABEL[p.season]}{/if}.
		</p>
		{#if clock.upcoming.length}
			<h2>Coming up</h2>
			<ul class="soon">
				{#each clock.upcoming.slice(0, 8) as u, i (i)}
					<li>
						{#if u.festival}
							🎉 <strong>{u.title}</strong>, a festival day
							<span class="muted">({relativeDay(u.day, clock.today)})</span>
						{:else}
							<strong>{worldDay(u.day)}</strong>
							<span class="muted">({relativeDay(u.day, clock.today)})</span>:
							{u.title}{#if u.town}, {u.town}{/if}
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

{#if here}
	<section class="here">
		<h2>📍 You're in {here.name}</h2>
		{@render townBlock(here)}
	</section>
{/if}

<section class="card block">
	<h2>Where can we buy…?</h2>
	<input
		bind:value={query}
		placeholder="longsword, healing, rope…"
		aria-label="Look for an item in shops you've been to"
	/>
	{#if query.trim().length >= 2}
		{#if matches.length}
			<ul class="matches">
				{#each matches as m, i (i)}
					<li>
						<strong>{m.name}</strong>
						{formatPrice(m.price)} at {m.shop.name}, {m.town.name}
						{#if m.wait}<span class="muted">(order: {wait(m.wait)})</span>{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted">None of the shops you've been to have that.</p>
		{/if}
	{/if}
</section>

{#if view.heard.length}
	<section class="card block">
		<h2>What you've heard</h2>
		<ul class="heard">
			{#each view.heard as h, i (i)}
				<li>“{h.text}” <span class="muted">{h.keeper}, {h.shop}, {h.town}</span></li>
			{/each}
		</ul>
	</section>
{/if}

{#if view.orders.length || view.bought.length}
	<section class="card block two">
		{#if view.orders.length}
			<div>
				<h2>Waiting on</h2>
				<ul>
					{#each view.orders as o, i (i)}
						<li>
							<strong>{o.item}</strong>
							{formatPrice(o.price)} from {o.shop}, {o.town}
							{#if clock && o.readyDay !== undefined}
								{#if o.readyDay <= clock.today}
									<span class="ready">📦 ready to collect</span>
								{:else}
									<span class="muted">
										(due {worldDay(o.readyDay)}, {relativeDay(o.readyDay, clock.today)})
									</span>
								{/if}
							{:else}
								<span class="muted">(ordered {formatDay(o.at)}, {o.wait})</span>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if view.bought.length}
			<div>
				<h2>Bought</h2>
				<ul>
					{#each view.bought as b, i (i)}
						<li>
							{b.items.map((item) => `${item.count}× ${item.name}`).join(', ')}
							<span class="muted">from {b.shop}, {b.town}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</section>
{/if}

{#if journal.length}
	<section class="card block">
		<h2>Our adventure so far</h2>
		{#if clock && !journalAll && clock.journal.length > journal.length}
			<button class="btn small" type="button" onclick={() => (journalAll = true)}>
				Show the start
			</button>
		{/if}
		<table class="journal">
			<tbody>
				{#each journal as j, i (i)}
					<tr>
						<th scope="row">{worldDay(j.day)}</th>
						<td>{j.town ?? ''}</td>
						<td class="what">{j.text}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
{/if}

{#if elsewhere.length}
	<section>
		<h2 class="section-title">{here ? 'Other towns you know' : 'Towns you know'}</h2>
		{#each elsewhere as town (town.id)}
			<details class="card town">
				<summary><strong>{town.name}</strong></summary>
				{@render townBlock(town)}
			</details>
		{/each}
	</section>
{:else if !here}
	<p class="card block muted">Your DM hasn't shared any towns with this link yet.</p>
{/if}

<style>
	.head p {
		margin: 0 0 1rem;
	}
	.live {
		color: var(--good);
		font-weight: 600;
	}
	.closed-note {
		padding: 0.75rem 1rem;
		margin-bottom: 1.5rem;
	}
	h2 {
		margin-top: 0;
	}
	.here {
		margin-bottom: 1.25rem;
	}
	.block {
		padding: 1rem;
		margin-bottom: 1rem;
	}
	.two {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
		gap: 1rem 2rem;
	}
	.tier {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--accent);
		font-weight: 600;
		margin: 0 0 0.5rem;
	}
	.description {
		max-width: 70ch;
	}
	.shops {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
		gap: 0.75rem;
	}
	.shop {
		padding: 0.9rem 1rem;
	}
	.shop header {
		display: flex;
		align-items: flex-start;
		gap: 0.6rem;
	}
	.shop header > div {
		flex: 1;
		min-width: 0;
	}
	.shop h3 {
		margin: 0;
		font-family: var(--serif);
	}
	.shop header p {
		margin: 0.1rem 0 0;
		font-size: 0.88rem;
	}
	.emblem {
		font-size: 1.6rem;
		line-height: 1;
	}
	.pill {
		font-size: 0.78rem;
		font-weight: 600;
		padding: 0.15rem 0.5rem;
		border: 1px solid currentColor;
		white-space: nowrap;
	}
	.pill.positive {
		color: var(--good);
	}
	.pill.negative {
		color: var(--danger);
	}
	.pill.neutral {
		color: var(--muted);
	}
	.greeting {
		font-style: italic;
		margin: 0.6rem 0;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.92rem;
	}
	th {
		text-align: left;
		font-size: 0.78rem;
		color: var(--muted);
		font-weight: 600;
		border-bottom: 1px solid var(--line);
	}
	td {
		padding: 0.3rem 0;
		border-bottom: 1px dashed var(--line);
		vertical-align: top;
	}
	td small {
		display: block;
	}
	.num {
		text-align: right;
		white-space: nowrap;
		padding-left: 0.75rem;
	}
	.order-title {
		font-weight: 600;
		margin: 0.75rem 0 0.25rem;
		font-size: 0.9rem;
	}
	.orderable,
	.matches,
	.heard,
	.two ul {
		margin: 0;
		padding-left: 1.1rem;
	}
	.orderable li,
	.matches li,
	.heard li,
	.two li {
		margin: 0.25rem 0;
	}
	.block input {
		width: 100%;
		margin-bottom: 0.5rem;
	}
	.section-title {
		margin: 1.5rem 0 0.75rem;
	}
	.town {
		padding: 0.75rem 1rem;
		margin-bottom: 0.75rem;
	}
	.town summary {
		cursor: pointer;
		font-family: var(--serif);
		font-size: 1.15rem;
	}
	.town[open] summary {
		margin-bottom: 0.5rem;
	}
	.today .kicker {
		margin: 0;
		font-variant: small-caps;
		letter-spacing: 0.04em;
		color: var(--accent);
		font-weight: 700;
	}
	.today .date {
		margin: 0;
		font-family: var(--serif);
		font-size: 1.6rem;
		line-height: 1.2;
	}
	.today p {
		margin-bottom: 0.4rem;
	}
	.today h2 {
		margin-top: 0.75rem;
	}
	.soon {
		margin: 0;
		padding-left: 1.2rem;
	}
	.ready {
		color: var(--good);
		font-weight: 600;
	}
	.journal {
		width: 100%;
		border-collapse: collapse;
		margin-top: 0.5rem;
		font-size: 0.92rem;
	}
	.journal th,
	.journal td {
		text-align: left;
		vertical-align: top;
		padding: 0.3rem 0.5rem 0.3rem 0;
		border-bottom: 1px dashed var(--line);
	}
	.journal th {
		white-space: nowrap;
		font-weight: 600;
	}
	.journal .what {
		white-space: pre-line;
	}
</style>
