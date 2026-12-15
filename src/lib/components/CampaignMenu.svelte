<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { onMount } from 'svelte';

	/**
	 * The current campaign's name as a button that opens what belongs to it:
	 * its setup pages (families, rumors, settings), the other campaigns to
	 * switch to, and signing in or out. A disclosure (a button and the panel it
	 * shows), so screen readers announce it as one; links and buttons inside
	 * work as normal.
	 */
	let {
		name,
		links,
		campaigns,
		currentId,
		onSwitch,
		allHref,
		current = false,
		signOutAction,
		signInHref,
		email
	}: {
		/** The current campaign's name; empty until the browser's campaigns are known. */
		name: string;
		/** Its setup pages. */
		links: { href: string; label: string; current: boolean }[];
		campaigns: { id: string; name: string }[];
		currentId: string;
		onSwitch: (id: string) => void;
		/** Where every campaign is listed and new ones are made, if not among `links`. */
		allHref?: string;
		/** One of the menu's pages is open. */
		current?: boolean;
		/** Set when signed in: where the sign-out form posts. */
		signOutAction?: string;
		/** Set when signed out and accounts are on. */
		signInHref?: string;
		email?: string;
	} = $props();

	let open = $state(false);
	let root: HTMLDivElement;
	let button: HTMLButtonElement;

	const others = $derived(campaigns.filter((c) => c.id !== currentId));

	afterNavigate(() => (open = false));

	onMount(() => {
		const outside = (e: PointerEvent) => {
			if (open && !root.contains(e.target as Node)) open = false;
		};
		document.addEventListener('pointerdown', outside);
		return () => document.removeEventListener('pointerdown', outside);
	});

	function keydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && open) {
			open = false;
			button.focus();
		}
	}

	/** Closes when focus leaves the menu (tabbing out of it). */
	function focusout(e: FocusEvent) {
		if (open && !root.contains(e.relatedTarget as Node | null)) open = false;
	}
</script>

<div class="menu" bind:this={root} onkeydown={keydown} onfocusout={focusout} role="presentation">
	<button
		bind:this={button}
		class="trigger"
		class:current
		type="button"
		aria-expanded={open}
		aria-controls="campaign-menu"
		title="This campaign's families, rumors and settings, and your other campaigns"
		onclick={() => (open = !open)}
	>
		<span class="visually-hidden">Campaign:</span>
		<span class="name">{name || 'Campaign'}</span>
		<svg class="caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
			<path d="M2 4.5 6 8.5 10 4.5" fill="none" stroke="currentColor" stroke-width="1.8" />
		</svg>
	</button>
	<div class="panel card" id="campaign-menu" hidden={!open}>
		<p class="label">{name || 'This campaign'}</p>
		<ul>
			{#each links as link (link.href)}
				<li>
					<a href={link.href} aria-current={link.current ? 'page' : undefined}>{link.label}</a>
				</li>
			{/each}
		</ul>
		{#if others.length}
			<p class="label">Switch to</p>
			<ul>
				{#each others as c (c.id)}
					<li>
						<button type="button" onclick={() => onSwitch(c.id)}>{c.name}</button>
					</li>
				{/each}
			</ul>
		{/if}
		<ul class="end">
			{#if allHref}<li><a href={allHref}>All campaigns, or a new one</a></li>{/if}
			{#if signOutAction}
				<li>
					<form method="POST" action={signOutAction}>
						<button type="submit">Sign out</button>
					</form>
					{#if email}<small class="muted">Signed in as {email}</small>{/if}
				</li>
			{:else if signInHref}
				<li><a href={signInHref}>Sign in</a></li>
			{/if}
		</ul>
	</div>
</div>

<style>
	.menu {
		position: relative;
	}
	.trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		max-width: 15rem;
		min-height: 2.25rem;
		padding: 0.3rem 0.6rem;
		border: 0;
		border-bottom: 2px solid var(--muted);
		background: var(--bg);
		color: var(--ink);
		font-size: 0.9rem;
		cursor: pointer;
	}
	.trigger:hover,
	.trigger[aria-expanded='true'] {
		background: var(--surface-2);
	}
	.trigger.current {
		border-bottom-color: var(--accent);
		font-weight: 600;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.caret {
		flex: none;
		transition: transform 0.15s;
	}
	.trigger[aria-expanded='true'] .caret {
		transform: rotate(180deg);
	}
	.panel {
		position: absolute;
		right: 0;
		top: calc(100% + 0.5rem);
		z-index: 20;
		width: 16rem;
		padding: 0.6rem 0.5rem 0.5rem;
		border-top-width: 3px;
		border-bottom-width: 3px;
	}
	.panel[hidden] {
		display: none;
	}
	.label {
		margin: 0.2rem 0.5rem 0.2rem;
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
		font-weight: 700;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	ul {
		list-style: none;
		margin: 0 0 0.4rem;
		padding: 0;
	}
	ul + .label,
	.end {
		border-top: 1px solid var(--line);
		padding-top: 0.4rem;
	}
	.end {
		margin-bottom: 0;
	}
	li a,
	li button {
		display: block;
		width: 100%;
		padding: 0.4rem 0.5rem;
		border: 0;
		background: none;
		color: var(--ink);
		font-size: 0.95rem;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	li a:hover,
	li button:hover {
		background: var(--surface-2);
	}
	li a[aria-current='page'] {
		font-weight: 600;
		box-shadow: inset 3px 0 0 var(--accent);
	}
	li small {
		display: block;
		padding: 0 0.5rem 0.2rem;
		font-size: 0.78rem;
		overflow-wrap: anywhere;
	}
</style>
