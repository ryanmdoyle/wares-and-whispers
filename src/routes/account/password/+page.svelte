<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
</script>

<svelte:head>
	<title>New password · Wares & Whispers</title>
</svelte:head>

<header class="head">
	<h1>Choose a new password</h1>
</header>

{#if form && 'saved' in form && form.saved}
	<section class="card notice" role="status">
		<h2>Password changed</h2>
		<p>Use it next time you sign in. You're still signed in here.</p>
		<p><a class="btn primary" href={resolve('/c')}>Go to your campaigns</a></p>
	</section>
{:else}
	<section class="card auth">
		{#if form && 'message' in form}
			<p class="problem" role="alert">{form.message}</p>
		{/if}
		<form
			method="POST"
			use:enhance={() => {
				busy = true;
				return async ({ update }) => {
					await update();
					busy = false;
				};
			}}
		>
			<!-- Which account this is, so a password manager updates the right login. -->
			<label>
				<span>Account</span>
				<input name="username" type="email" autocomplete="username" value={data.email} readonly />
			</label>
			<label>
				<span>New password</span>
				<input name="password" type="password" autocomplete="new-password" required minlength="6" />
			</label>
			<p class="muted hint">At least 6 characters.</p>
			<div class="actions">
				<button class="btn primary" disabled={busy}>Save password</button>
			</div>
		</form>
	</section>
{/if}

<style>
	.head,
	.auth,
	.notice {
		max-width: 28rem;
		margin-inline: auto;
	}
	.auth,
	.notice {
		padding: 1rem 1.25rem 1.25rem;
	}
	form {
		display: grid;
		gap: 0.6rem;
	}
	label {
		display: grid;
		gap: 0.25rem;
	}
	label span {
		font-weight: 600;
		font-size: 0.92rem;
	}
	input[readonly] {
		opacity: 0.75;
	}
	.hint {
		margin: 0;
		font-size: 0.88rem;
	}
	.problem {
		margin: 0 0 0.75rem;
		padding: 0.5rem 0.75rem;
		border-left: 3px solid var(--danger);
		background: var(--surface-2);
	}
	.notice h2 {
		margin-top: 0;
	}
</style>
