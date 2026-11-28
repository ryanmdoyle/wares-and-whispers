<script lang="ts">
	import { resolve } from '$app/paths';
	import { getTier } from '#lib/data/tiers.ts';
	import { placeQuery, splitPlaces } from '#lib/places.ts';
	import { towns } from '#lib/stores/towns.svelte.ts';
	import { TOWN_LINKS, type TownLinks } from '#lib/townops.ts';
	import type { RegionId, RumourPlace } from '#lib/types.ts';
	import { getContext } from 'svelte';

	/**
	 * Rumour text with the towns it names as links: to the saved town if the
	 * party has one by that name, otherwise to build it on the Generate page.
	 */
	let {
		text,
		places = [],
		region = 'heartland'
	}: { text: string; places?: RumourPlace[]; region?: RegionId } = $props();

	const parts = $derived(splitPlaces(text, places));
	/** Saved towns in an account; without it, the browser's saved towns. */
	const links = getContext<TownLinks | undefined>(TOWN_LINKS);

	function savedLink(name: string) {
		if (links) return links.saved(name)?.href;
		const saved = towns.list.find((t) => t.name === name);
		return saved && `${resolve('/towns')}?id=${encodeURIComponent(saved.id)}`;
	}

	function link(place: RumourPlace) {
		const saved = savedLink(place.name);
		if (saved) return { href: saved, title: `Open ${place.name}` };
		return {
			href: `${resolve('/')}?${placeQuery(place, region)}`,
			title: `Build ${place.name} (${getTier(place.tier).label.toLowerCase()})`
		};
	}
</script>

<!-- prettier-ignore -->
{#each parts as part, i (i)}{#if part.place}{@const l = link(part.place)}<a class="place" href={l.href} title={l.title}>{part.text}</a>{:else}{part.text}{/if}{/each}

<style>
	.place {
		text-decoration-style: dotted;
	}
</style>
