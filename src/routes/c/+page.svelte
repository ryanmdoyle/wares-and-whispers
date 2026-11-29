<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	let importing = $state(false);
</script>

<svelte:head>
	<title>Campaigns · Wares & Whispers</title>
</svelte:head>

<header class="head">
	<h1>Campaigns</h1>
	<p class="muted">
		A campaign is a world: its saved towns, families, rumors and town minimums. Each has one or more
		parties, and remembers which town names, shopkeepers, quirks and rumors it has used, so new
		towns don't repeat them until there's nothing fresh left.
	</p>
	{#if data.user}
		<p class="muted account">
			Signed in as {data.user.email} · <a href={resolve('/account/password')}>Change password</a>
		</p>
	{/if}
</header>

<form class="card create" method="POST" action="?/create">
	<label class="grow">
		<span>New campaign</span>
		<input name="name" placeholder="e.g. The Saltmarsh Run" autocomplete="off" />
	</label>
	{#if data.list.length}
		<label>
			<span>Families</span>
			<select name="copyFrom">
				<option value="">The built-in families</option>
				{#each data.list as c (c.id)}
					<option value={c.id}>Copy from “{c.name}”</option>
				{/each}
			</select>
		</label>
	{/if}
	<button class="btn primary" type="submit">Create</button>
</form>

<ul class="list">
	{#each data.list as campaign (campaign.id)}
		<li class="card campaign" class:active={campaign.id === data.campaignId}>
			<div class="row">
				<a class="name" href="/c/{campaign.id}/towns">{campaign.name}</a>
				{#if campaign.id === data.campaignId}<span class="badge">Current</span>{/if}
			</div>
			<p class="muted stats">
				{plural(campaign.towns, 'saved town', 'saved towns')} ·
				{plural(campaign.parties, 'party', 'parties')}
				{#if campaign.role !== 'owner'}· you're a DM here{/if}
			</p>
			<div class="actions">
				<a class="btn small" href="/c/{campaign.id}/towns">Open</a>
				<a class="btn small" href="/c/{campaign.id}/settings">Settings</a>
			</div>
		</li>
	{/each}
</ul>

<section class="card import">
	<h2>Bring in towns from this browser</h2>
	<p>
		Used Wares & Whispers before accounts? On the old site, open <strong>Saved towns</strong> and
		click <strong>Export backup</strong>, then choose that file here. Every campaign in it comes in
		as a new campaign, with its towns, families, rumors and everything the party did. Nothing you
		already have changes.
	</p>
	<form
		method="POST"
		action="?/import"
		enctype="multipart/form-data"
		use:enhance={() => {
			importing = true;
			return async ({ update }) => {
				await update();
				importing = false;
			};
		}}
	>
		<input type="file" name="backup" accept="application/json,.json" required />
		<button class="btn add" type="submit" disabled={importing}>
			{importing ? 'Importing…' : 'Import backup'}
		</button>
	</form>
	{#if form && 'importError' in form}
		<p class="problem" role="alert">{form.importError}</p>
	{/if}
	{#if form && 'imported' in form && form.imported}
		<div role="status">
			<p>
				Imported
				{#each form.imported.campaigns as c, i (c.id)}
					{i ? ', ' : ''}<a href="/c/{c.id}/towns">{c.name}</a>
					({plural(c.towns, 'town', 'towns')}){/each}.
			</p>
			{#if form.imported.skipped.length}
				<p class="muted">
					Skipped
					{#each form.imported.skipped as s, i (i)}
						{i ? '; ' : ''}{s.name} ({s.reason}){/each}.
				</p>
			{/if}
		</div>
	{/if}
</section>

<style>
	.head {
		margin-bottom: 1rem;
	}
	.head .account {
		font-size: 0.9rem;
	}
	.head p {
		max-width: 68ch;
		margin: 0;
	}
	.create {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 0.75rem 1rem;
		padding: 1rem;
		margin-bottom: 1.25rem;
	}
	.create label > span {
		display: block;
		font-size: 0.85rem;
		font-weight: 600;
		margin-bottom: 0.25rem;
	}
	.grow {
		flex: 1 1 220px;
		min-width: 0;
	}
	.list {
		list-style: none;
		margin: 0 0 1.5rem;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
		gap: 0.75rem;
	}
	.campaign {
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		--frame: var(--line);
	}
	.campaign.active {
		--frame: var(--accent);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.name {
		font-family: var(--serif);
		font-size: 1.2rem;
		font-weight: 700;
		color: var(--ink);
	}
	.badge {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--accent);
		font-weight: 700;
	}
	.stats {
		margin: 0;
		font-size: 0.9rem;
	}
	.actions {
		display: flex;
		gap: 0.5rem;
		margin-top: auto;
	}
	.import {
		padding: 1rem;
	}
	.import h2 {
		margin-top: 0;
	}
	.import p {
		max-width: 68ch;
	}
	.import form {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: center;
	}
	.import input[type='file'] {
		width: auto;
		flex: 1 1 260px;
	}
	.problem {
		color: var(--danger);
	}
</style>
