<script lang="ts">
	import '../app.css';
	import { goto } from '$app/navigation';
	import { asset, resolve } from '$app/paths';
	import { page } from '$app/state';
	import CampaignMenu from '#lib/components/CampaignMenu.svelte';
	import { titleFor } from '#lib/seo.ts';
	import { campaigns } from '#lib/stores/campaigns.svelte.ts';
	import { theme } from '#lib/stores/theme.svelte.ts';
	import { view } from '#lib/stores/view.svelte.ts';
	import { onMount } from 'svelte';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// Player view is a flag on <html> so the stylesheet can hide DM-only parts anywhere.
	$effect(() => {
		document.documentElement.dataset.view = view.players ? 'players' : 'dm';
	});

	// A pinned theme sets color-scheme on <html>; with none, the system setting decides.
	$effect(() => {
		const root = document.documentElement;
		if (theme.chosen) root.dataset.theme = theme.chosen;
		else delete root.dataset.theme;
	});

	/**
	 * Whether this browser's own state (its campaigns, the light/dark choice)
	 * can be shown. A page rendered on the server (How it works) can't know
	 * them, so those controls wait until the page is running here.
	 */
	let hydrated = $state(false);
	onMount(() => (hydrated = true));

	/** Players on a party's link see the page and nothing else of the app. */
	const playing = $derived(page.route.id?.startsWith('/play') ?? false);

	/** Signed in, the pages are the current campaign's; signed out, this browser's. */
	const campaignId = $derived(data.user ? data.campaignId : null);

	/** What you use at the table, every session. */
	const links = $derived(
		campaignId
			? [
					{ href: resolve('/'), label: 'Generate', match: '/' },
					{ href: `/c/${campaignId}/towns`, label: 'Towns', match: '/c/[campaignId=uuid]/towns' },
					{ href: `/c/${campaignId}/party`, label: 'Party', match: '/c/[campaignId=uuid]/party' },
					{
						href: `/c/${campaignId}/calendar`,
						label: 'Calendar',
						match: '/c/[campaignId=uuid]/calendar'
					}
				]
			: [
					{ href: resolve('/'), label: 'Generate', match: '/' },
					{ href: resolve('/towns'), label: 'Towns', match: '/towns' },
					{ href: resolve('/party'), label: 'Party', match: '/party' }
				]
	);

	/** Setting up the campaign, now and then: in the campaign menu. */
	const setup = $derived(
		(campaignId
			? [
					{
						href: `/c/${campaignId}/families`,
						label: 'Families',
						match: '/c/[campaignId=uuid]/families'
					},
					{
						href: `/c/${campaignId}/rumors`,
						label: 'Rumors',
						match: '/c/[campaignId=uuid]/rumors'
					},
					{
						href: `/c/${campaignId}/settings`,
						label: 'Settings & player links',
						match: '/c/[campaignId=uuid]/settings'
					}
				]
			: [
					{ href: resolve('/families'), label: 'Families', match: '/families' },
					{ href: resolve('/rumors'), label: 'Rumors', match: '/rumors' },
					{ href: resolve('/campaigns'), label: 'Campaigns & settings', match: '/campaigns' }
				]
		).map((link) => ({ ...link, current: current(link.match) }))
	);

	/** The campaign menu's campaigns: the account's, or this browser's once it's running. */
	const menuCampaigns = $derived(
		campaignId
			? data.campaigns
			: hydrated
				? campaigns.list.map(({ id, name }) => ({ id, name }))
				: []
	);
	const menuCurrent = $derived(campaignId ?? (hydrated ? campaigns.active.id : ''));
	const menuName = $derived(menuCampaigns.find((c) => c.id === menuCurrent)?.name ?? '');

	function current(match: string) {
		const id = page.route.id ?? '';
		return match === '/' ? id === '/' : id === match || id.startsWith(`${match}/`);
	}

	/** Switches campaign, staying on the same kind of page (a town's page goes to the list). */
	function switchCampaign(id: string) {
		const route = page.route.id ?? '';
		if (route.startsWith('/c/[campaignId=uuid]/')) {
			const section = route.split('/')[3];
			goto(`/c/${id}/${section}`);
		} else {
			// Makes it the current campaign, then comes back here.
			goto(`/c/${id}?next=${encodeURIComponent(page.url.pathname + page.url.search)}`);
		}
	}
</script>

<svelte:head>
	<title>{titleFor(page.route.id)}</title>
</svelte:head>

<header class="site-header no-print">
	<div class="inner">
		<a class="brand" href={resolve('/')}>
			<img src={asset('favicon.svg')} alt="" width="28" height="28" />
			<span>Wares &amp; Whispers</span>
		</a>
		{#if !playing}
			<nav aria-label="Main">
				{#each links as link (link.href)}
					<a href={link.href} aria-current={current(link.match) ? 'page' : undefined}>
						{link.label}
					</a>
				{/each}
			</nav>
			<div class="tools">
				<CampaignMenu
					name={menuName}
					links={setup}
					campaigns={menuCampaigns}
					currentId={menuCurrent}
					onSwitch={(id) => (campaignId ? switchCampaign(id) : campaigns.select(id))}
					allHref={campaignId ? '/c' : undefined}
					current={setup.some((l) => l.current)}
					signOutAction={data.user ? resolve('/logout') : undefined}
					signInHref={!data.user && data.accounts ? resolve('/login') : undefined}
					email={data.user?.email}
				/>
				{#if hydrated}
					<button
						class="theme-toggle"
						type="button"
						onclick={() => theme.toggle()}
						aria-label={theme.current === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
						title={theme.current === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
					>
						{#if theme.current === 'dark'}
							<!-- Sun: shown in dark mode, switches to light. -->
							<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
								<circle cx="12" cy="12" r="4.5" fill="currentColor" />
								<g stroke="currentColor" stroke-width="2" stroke-linecap="round">
									<path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22" />
									<path d="M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
								</g>
							</svg>
						{:else}
							<!-- Moon: shown in light mode, switches to dark. -->
							<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
								<path
									fill="currentColor"
									d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"
								/>
							</svg>
						{/if}
					</button>
				{/if}
			</div>
		{/if}
	</div>
</header>

{#if view.players}
	<div class="view-bar" role="status">
		<span><strong>Player view</strong> · only what the party can see</span>
		<span class="view-actions">
			<button class="btn small" type="button" onclick={() => window.print()}>Print</button>
			<button class="btn small primary" type="button" onclick={() => view.toggle(false)}>
				Back to DM view
			</button>
		</span>
	</div>
{/if}

<main>
	{@render children()}
</main>

{#if !playing}
	<footer class="site-footer no-print">
		<a href={resolve('/how-it-works')}>How it works</a>
		<span aria-hidden="true">·</span>
		<span>Free, unofficial D&amp;D 5e tools. Items and prices from the SRD 5.1 (CC-BY-4.0).</span>
	</footer>
{/if}

<style>
	.site-header {
		border-bottom: 1px solid var(--line);
		background: var(--surface);
	}
	/* One row: the name, the everyday links, then the campaign menu. */
	.inner {
		max-width: 1100px;
		margin: 0 auto;
		padding: 0.6rem 1rem;
		display: grid;
		grid-template-columns: auto 1fr auto;
		grid-template-areas: 'brand nav tools';
		align-items: center;
		gap: 0.5rem 1.25rem;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-family: var(--serif);
		font-size: 1.35rem;
		font-weight: 700;
		color: var(--ink);
		text-decoration: none;
		grid-area: brand;
		white-space: nowrap;
	}
	nav {
		grid-area: nav;
		display: flex;
		gap: 0.25rem;
	}
	.tools {
		grid-area: tools;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.5rem;
	}
	/*
	 * Narrow screens: the name and the campaign menu on top, the links in a row
	 * of their own below that scrolls sideways rather than wrapping or hiding
	 * behind a menu button (Party and Calendar stay one tap away at the table).
	 */
	@media (max-width: 860px) {
		.inner {
			grid-template-columns: 1fr auto;
			grid-template-areas: 'brand tools' 'nav nav';
			padding-bottom: 0.3rem;
		}
		nav {
			overflow-x: auto;
			scrollbar-width: none;
			margin: 0 -1rem;
			padding: 0 1rem 0.2rem;
		}
		nav a {
			white-space: nowrap;
		}
	}
	@media (max-width: 420px) {
		.brand {
			font-size: 1.15rem;
		}
	}
	.theme-toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.25rem;
		height: 2.25rem;
		padding: 0;
		border: 0;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.theme-toggle:hover {
		background: var(--surface-2);
		color: var(--ink);
	}
	nav a {
		padding: 0.4rem 0.7rem;
		color: var(--muted);
		text-decoration: none;
	}
	nav a:hover {
		background: var(--surface-2);
		color: var(--ink);
	}
	nav a[aria-current='page'] {
		background: var(--surface-2);
		color: var(--ink);
		font-weight: 600;
	}
	.view-bar {
		position: sticky;
		top: 0;
		z-index: 5;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		padding: 0.5rem 1rem;
		background: var(--surface-2);
		border-bottom: 2px solid var(--accent);
		font-size: 0.92rem;
	}
	.view-actions {
		display: flex;
		gap: 0.5rem;
	}
	@media print {
		.view-bar {
			display: none;
		}
	}
	.site-footer {
		max-width: 1100px;
		margin: 0 auto;
		padding: 1rem 1rem 2rem;
		border-top: 1px solid var(--line);
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.6rem;
		color: var(--muted);
		font-size: 0.85rem;
	}
	main {
		max-width: 1100px;
		margin: 0 auto;
		padding: 1.25rem 1rem 4rem;
	}
</style>
