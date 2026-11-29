<script lang="ts">
	import { applyAction, deserialize, enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import MustHaves from '#lib/components/MustHaves.svelte';
	import type { MustHave } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** Runs one of this page's form actions from code, then refreshes the page's data. */
	async function post(action: string, fields: Record<string, string>) {
		const body = new FormData();
		for (const [key, value] of Object.entries(fields)) body.append(key, value);
		const response = await fetch(`?/${action}`, {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await response.text());
		if (result.type === 'success') await invalidateAll();
		await applyAction(result);
		return result;
	}

	async function saveMustHaves(list: MustHave[]) {
		await post('mustHaves', { list: JSON.stringify(list) });
	}

	async function stockMustHaves() {
		const result = await post('stockMustHaves', {});
		return result.type === 'success' ? Number(result.data?.stocked ?? 0) : 0;
	}

	const origin = $derived(typeof location === 'undefined' ? '' : location.origin);
	let copied = $state<string | null>(null);

	async function copy(text: string, id: string) {
		try {
			await navigator.clipboard.writeText(text);
			copied = id;
			setTimeout(() => (copied = null), 1500);
		} catch {
			// Clipboard blocked: the link is right there to select.
		}
	}

	/** "11:40 PM", or "Sat 11:40 PM" when it isn't today. */
	function when(iso: string) {
		const at = new Date(iso);
		const today = at.toDateString() === new Date().toDateString();
		return at.toLocaleString(undefined, {
			...(today ? {} : { weekday: 'short' }),
			hour: 'numeric',
			minute: '2-digit'
		});
	}
	const isOpen = (closesAt: string | null) => !!closesAt && Date.parse(closesAt) > Date.now();

	/** For `use:enhance`: asks before submitting. */
	const askFirst =
		(question: string) =>
		({ cancel }: { cancel: () => void }) => {
			if (!confirm(question)) cancel();
		};
</script>

<svelte:head>
	<title>{data.campaign.name} · Wares & Whispers</title>
</svelte:head>

<header class="head">
	<h1>{data.campaign.name}</h1>
	<p class="muted">
		The campaign's settings and parties, their player links and the items every town keeps.
	</p>
</header>

<div class="pair">
	<section class="card block">
		<h2>Settings</h2>
		<form
			method="POST"
			action="?/settings"
			use:enhance={() =>
				async ({ update }) =>
					update({ reset: false })}
		>
			<label class="field">
				<span>Name</span>
				<input name="name" value={data.campaign.name} required maxlength="120" />
			</label>
			<label class="check">
				<input type="checkbox" name="avoidRepeats" checked={data.campaign.avoidRepeats} />
				<span>
					Avoid repeats
					<small class="muted">
						Skip names, quirks and rumors used in this campaign's saved towns. A seed shared from
						here can differ in those details for someone else.
					</small>
				</span>
			</label>
			<label class="check">
				<input type="checkbox" name="standingPrices" checked={data.campaign.standingPrices} />
				<span>
					Standing changes prices
					<small class="muted">
						Keepers charge a party 10% less when on positive terms and 20% more when on negative
						terms. Regulars always get any discount their keeper promises.
					</small>
				</span>
			</label>
			<div class="actions">
				<button class="btn primary" type="submit">Save settings</button>
				{#if form && 'saved' in form}<span class="muted" role="status">✓ Saved</span>{/if}
			</div>
		</form>
	</section>

	<section class="card block" id="parties">
		<h2>Parties</h2>
		<p class="muted">
			Each party keeps its own record: keepers met, standing, rumors heard, what it bought and
			ordered, and where it is. Stock is shared, so what one party buys is gone for the others.
			Pages show the party picked here.
		</p>
		<ul class="parties">
			{#each data.parties as party (party.id)}
				{@const current = party.id === data.party.id}
				<li class:current>
					<form class="rename" method="POST" action="?/renameParty" use:enhance>
						<input type="hidden" name="partyId" value={party.id} />
						<label>
							<span class="visually-hidden">Party name</span>
							<input name="name" value={party.name} required maxlength="120" />
						</label>
						<button class="btn small" type="submit">Rename</button>
					</form>
					{#if current}
						<span class="badge">Shown</span>
					{:else}
						<form method="POST" action="?/chooseParty" use:enhance>
							<input type="hidden" name="partyId" value={party.id} />
							<button class="btn small" type="submit">Show this party</button>
						</form>
					{/if}
					{#if data.parties.length > 1}
						<form
							method="POST"
							action="?/deleteParty"
							use:enhance={askFirst(
								`Delete ${party.name} and everything it did? The towns stay. This can't be undone.`
							)}
						>
							<input type="hidden" name="partyId" value={party.id} />
							<button class="btn small danger" type="submit">Delete</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
		<form class="add-party" method="POST" action="?/createParty" use:enhance>
			<label>
				<span class="visually-hidden">New party</span>
				<input name="name" placeholder="A second party, e.g. The Tuesday group" maxlength="120" />
			</label>
			<button class="btn small add" type="submit">Add party</button>
		</form>
	</section>
</div>

<section class="card block" id="player-links">
	<h2>Player links</h2>
	<p class="muted">A page for your players: a link they open on their phones, no account needed.</p>
	<ul class="explain">
		<li>
			<strong>They see only what their party knows:</strong> towns they've been told about or been to,
			shops they've visited (at their prices), rumors they've heard, their orders and purchases. Never
			your notes, quirks, or whether a rumor is true.
		</li>
		<li><strong>It's live:</strong> visits, sales and rumors you mark show up within seconds.</li>
		<li>
			<strong>It's open for 12 hours at a time.</strong> Reopen it at the start of each session. It's
			the same link, so players can bookmark it, and nobody can follow along between sessions.
		</li>
		<li>
			<strong>New link</strong> replaces it, and the old one stops working.
			<strong>Turn off</strong> ends it.
		</li>
	</ul>
	{#each data.parties as party (party.id)}
		<div class="link-row">
			<h3>{party.name}</h3>
			<div class="player-link">
				{#if party.playerToken}
					{@const url = `${origin}/play/${party.playerToken}`}
					{@const open = isOpen(party.playerLinkClosesAt)}
					<a href={url} target="_blank" rel="noopener">{url}</a>
					<button class="btn small" type="button" onclick={() => copy(url, party.id)}>
						{copied === party.id ? 'Copied!' : 'Copy'}
					</button>
					<span class="link-state" class:closed={!open}>
						{open ? `Open until ${when(party.playerLinkClosesAt!)}` : 'Closed'}
					</span>
					<form method="POST" action="?/reopenPlayerLink" use:enhance>
						<input type="hidden" name="partyId" value={party.id} />
						<button
							class="btn small"
							class:add={!open}
							type="submit"
							title="Open the same link for 12 hours from now"
						>
							{open ? 'Keep open 12 more hours' : 'Reopen for 12 hours'}
						</button>
					</form>
					<form
						method="POST"
						action="?/newPlayerLink"
						use:enhance={askFirst('Make a new link? The old one stops working.')}
					>
						<input type="hidden" name="partyId" value={party.id} />
						<button class="btn small" type="submit">New link</button>
					</form>
					<form method="POST" action="?/closePlayerLink" use:enhance>
						<input type="hidden" name="partyId" value={party.id} />
						<button class="btn small danger" type="submit">Turn off</button>
					</form>
				{:else}
					<form method="POST" action="?/newPlayerLink" use:enhance>
						<input type="hidden" name="partyId" value={party.id} />
						<button class="btn small add" type="submit">Make a player link</button>
					</form>
				{/if}
			</div>
		</div>
	{/each}
</section>

<MustHaves
	card
	mustHaves={data.mustHaves}
	onChange={saveMustHaves}
	onStock={stockMustHaves}
	lacking={data.lacking}
/>

<section class="card block danger-zone">
	<h2>Delete campaign</h2>
	<p class="muted">Deletes every town, family change, rumor and party in it.</p>
	<form
		method="POST"
		action="?/deleteCampaign"
		use:enhance={askFirst(
			`Delete ${data.campaign.name} and everything in it? This can't be undone.`
		)}
	>
		<button class="btn danger" type="submit">Delete {data.campaign.name}</button>
	</form>
</section>

<style>
	.head p {
		margin: 0 0 1rem;
	}
	.block {
		padding: 1rem;
		margin-bottom: 1rem;
	}
	.block h2 {
		margin-top: 0;
	}
	/* Settings and Parties side by side, one above the other when there's no room. */
	.pair {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
		margin-bottom: 1rem;
	}
	.pair > .block {
		flex: 1 1 22rem;
		min-width: 0;
		margin-bottom: 0;
	}
	form {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.75rem;
	}
	.field,
	.check {
		align-self: stretch;
	}
	.field span {
		display: block;
		font-size: 0.85rem;
		font-weight: 600;
		margin-bottom: 0.25rem;
	}
	.field input {
		max-width: 28rem;
	}
	.check {
		display: flex;
		gap: 0.5rem;
		align-items: flex-start;
		font-size: 0.92rem;
	}
	.check input {
		width: auto;
		margin-top: 0.2rem;
	}
	.check small {
		display: block;
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.parties {
		list-style: none;
		padding: 0;
		margin: 0 0 0.75rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.parties li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}
	.parties form,
	.add-party {
		flex-direction: row;
		align-items: center;
		gap: 0.5rem;
	}
	.rename input,
	.add-party input {
		width: min(100%, 18rem);
	}
	.explain {
		margin: 0 0 1rem;
		padding-left: 1.2rem;
		display: grid;
		gap: 0.35rem;
		font-size: 0.92rem;
	}
	.link-row + .link-row {
		margin-top: 1rem;
	}
	.link-row h3 {
		margin: 0 0 0.4rem;
		font-size: 1rem;
	}
	.player-link {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.6rem;
		font-size: 0.9rem;
	}
	.player-link a {
		overflow-wrap: anywhere;
	}
	.link-state {
		color: var(--good);
		font-weight: 600;
	}
	.link-state.closed {
		color: var(--muted);
	}
	/* The party being shown: on, so green like other on/off states. */
	.badge {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--good);
		font-weight: 700;
	}
	.danger-zone {
		--frame: var(--danger);
	}
</style>
