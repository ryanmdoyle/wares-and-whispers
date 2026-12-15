<script lang="ts">
	import { enhance } from '$app/forms';
	import SettlementView from '#lib/components/SettlementView.svelte';
	import { postJson } from '#lib/client/api.ts';
	import { view } from '#lib/stores/view.svelte.ts';
	import { TOWN_LINKS, type TownLinks, type TownOp, type TownPage } from '#lib/townops.ts';
	import { setContext } from 'svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** The town as the server last sent it; a change replaces it with the answer. */
	let page = $derived<TownPage>(data.page);
	const town = $derived(page.town);
	const base = $derived(`/c/${data.campaign.id}`);
	const here = $derived(data.party.currentTownId === town.id);
	let problem = $state('');

	/** Changes go one at a time, in the order they were made. */
	let queue: Promise<unknown> = Promise.resolve();

	function run(op: TownOp): Promise<void> {
		const next = queue.then(async () => {
			try {
				page = await postJson<TownPage>(`${base}/towns/${town.id}/ops`, op);
				problem = '';
			} catch (err) {
				problem = err instanceof Error ? err.message : 'That change could not be saved.';
			}
		});
		queue = next;
		return next;
	}

	setContext<TownLinks>(TOWN_LINKS, {
		saved: (name) => {
			const saved = data.towns.find((t) => t.name === name);
			return saved && { href: `${base}/towns/${saved.id}` };
		}
	});

	let notes = $derived(town.notes ?? '');
</script>

<svelte:head>
	<title>{town.name} · Wares & Whispers</title>
</svelte:head>

<div class="toolbar no-print">
	<a class="btn" href="{base}/towns">← All towns</a>
	<form method="POST" action="?/here" use:enhance>
		<input type="hidden" name="here" value={here ? 'false' : 'true'} />
		<button
			class="btn"
			type="submit"
			aria-pressed={here}
			title="Mark this as the town {data.party.name} is in now"
		>
			{here ? '📍 Party is here' : 'Party is here?'}
		</button>
	</form>
	{#if data.campaign.clock?.restockEvery}
		<button
			class="btn"
			type="button"
			aria-pressed={!!town.restockHeld}
			onclick={() => run({ op: 'holdRestocks', value: !town.restockHeld })}
			title="Held, passing time doesn't restock this town: after a raid, a siege, a blizzard"
		>
			{town.restockHeld ? '✋ Restocks held' : 'Hold restocks'}
		</button>
	{/if}
	<button class="btn" type="button" onclick={() => window.print()}>Print</button>
	<button
		class="btn"
		type="button"
		onclick={() => view.toggle(true)}
		title="Hide rumors, quirks, notes and other DM details to show or print for the players"
	>
		Player view
	</button>
	<form
		method="POST"
		action="?/forget"
		use:enhance={({ cancel }) => {
			if (
				!confirm(
					`Forget ${town.name}? Everything the parties did here goes too. This can't be undone.`
				)
			)
				cancel();
		}}
	>
		<button class="btn danger" type="submit">Forget town</button>
	</form>
</div>

{#if problem}
	<p class="card problem no-print" role="alert">{problem}</p>
{/if}

<SettlementView
	settlement={town}
	{run}
	context={{
		families: data.families,
		kin: page.kin,
		standingPrices: data.campaign.standingPrices,
		mustHaves: data.mustHaves,
		minimumsHref: `${base}/settings#town-minimums`,
		clock: data.campaign.clock ?? undefined
	}}
/>

<section class="card notes dm-only">
	<label for="notes"><h2>DM notes</h2></label>
	<textarea
		id="notes"
		rows="5"
		placeholder="What did the party buy? Who did they annoy? What did they promise?"
		bind:value={notes}
		onchange={() => run({ op: 'notes', notes })}></textarea>
</section>

<style>
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}
	.toolbar form {
		display: contents;
	}
	.problem {
		padding: 0.6rem 0.9rem;
		color: var(--danger);
		--frame: var(--danger);
	}
	.notes {
		margin-top: 1.25rem;
		padding: 1rem;
	}
</style>
