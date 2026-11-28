<script lang="ts">
	import { page } from '$app/state';

	// A player link that's closed (410) or not in use (404): say so plainly,
	// with a way back once the DM reopens it.
	const closed = $derived(page.status === 410);
</script>

<svelte:head>
	<title>{closed ? 'Closed for now' : 'Link not found'} · Wares & Whispers</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="card notice">
	<h1>
		{closed ? 'Closed for now' : page.status === 404 ? 'Link not found' : 'Something went wrong'}
	</h1>
	<p>{page.error?.message}</p>
	{#if closed}
		<button class="btn primary" type="button" onclick={() => location.reload()}>Reload</button>
	{/if}
</section>

<style>
	.notice {
		max-width: 30rem;
		margin: 2rem auto;
		padding: 1rem 1.25rem 1.25rem;
	}
	h1 {
		margin-top: 0;
	}
</style>
