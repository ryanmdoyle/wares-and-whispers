<script lang="ts">
	import TownMinimums from '#lib/components/TownMinimums.svelte';
	import { getRegion } from '#lib/data/regions.ts';
	import { getTier } from '#lib/data/tiers.ts';
	import { familyForShop } from '#lib/generator.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const base = $derived(`/c/${data.campaign.id}`);
	const emblem = (type: Parameters<typeof familyForShop>[0]) =>
		data.families.find((f) => f.id === familyForShop(type))?.emblem ?? '';
</script>

<svelte:head>
	<title>Towns in {data.campaign.name} · Wares & Whispers</title>
</svelte:head>

<header class="list-head">
	<div>
		<h1>Towns in {data.campaign.name}</h1>
		<p class="muted">
			{#if data.parties.length > 1}
				Showing what <strong>{data.party.name}</strong> has seen.
				<a href="{base}/settings#parties">Switch party</a>.
			{:else}
				Saved to your account. <a href="/c">Other campaigns</a>.
			{/if}
		</p>
		<TownMinimums
			mustHaves={data.mustHaves}
			campaignName={data.campaign.name}
			href="{base}/settings#town-minimums"
		/>
	</div>
	<div class="io no-print">
		<a class="btn add" href="/">Generate a town</a>
		<a class="btn add" href="{base}/towns/new">Town from a book</a>
	</div>
</header>

{#if data.towns.length === 0}
	<div class="card empty">
		<p>No saved towns in this campaign yet.</p>
		<a class="btn primary" href="/">Generate one</a>
	</div>
{:else}
	<ul class="town-list">
		{#each data.towns as town (town.id)}
			{@const progress = town.progress}
			<li class="card" class:here={town.here}>
				<a href="{base}/towns/{town.id}">
					<span class="tier">{getTier(town.tier).label} · {getRegion(town.region).label}</span>
					<strong>{town.name}</strong>
					{#if town.here}<span class="here-badge">📍 The party is here</span>{/if}
					<span class="muted">
						Pop. {town.population.toLocaleString('en-US')} · {progress.shops}
						{progress.shops === 1 ? 'shop' : 'shops'}
						{#if town.fromBook}· from a book{/if}
					</span>
					{#if progress.visited}
						<span class="visited">
							Visited {progress.visited}/{progress.shops} · {progress.told}
							{progress.told === 1 ? 'rumor' : 'rumors'} heard
						</span>
					{:else}
						<span class="muted">Not visited yet</span>
					{/if}
					<span class="emblems" aria-hidden="true">
						{#each town.shopTypes as type, i (i)}{emblem(type)}{/each}
					</span>
				</a>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.list-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1rem;
	}
	.list-head p {
		margin: 0;
	}
	.io {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.empty {
		padding: 2rem;
		text-align: center;
	}
	.town-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr));
		gap: 0.75rem;
	}
	.town-list a {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.9rem 1rem;
		color: var(--ink);
		text-decoration: none;
	}
	.town-list a:hover {
		background: var(--surface-2);
	}
	.town-list strong {
		font-family: var(--serif);
		font-size: 1.2rem;
	}
	.tier {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--accent);
		font-weight: 600;
	}
	.town-list li.here {
		--frame: var(--accent);
	}
	.here-badge {
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--accent);
	}
	.visited {
		color: var(--good);
		font-size: 0.9rem;
	}
	.emblems {
		letter-spacing: 0.15em;
		margin-top: 0.25rem;
	}
</style>
