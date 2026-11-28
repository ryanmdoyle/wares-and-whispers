<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const PROBLEMS: Record<string, string> = {
		'auth-not-configured': "Signing in isn't set up on this server yet.",
		link: "That link didn't work. It may have expired or already been used. Try again, and use the newest email."
	};

	const message = $derived(
		form && 'message' in form ? form.message : data.problem && PROBLEMS[data.problem]
	);
	let busy = $state(false);

	/*
	 * Signing in and creating an account are separate forms, not two buttons
	 * on one: password managers decide what to offer from the password field's
	 * autocomplete (`current-password` to fill a saved login, `new-password`
	 * to suggest and save a new one), so one field can't serve both.
	 */
	const mode = $derived(page.url.searchParams.get('mode'));
	const signup = $derived(mode === 'signup');
	/** Forgot the password: email a link that signs you in to set a new one. */
	const reset = $derived(mode === 'reset');
	const next = $derived(page.url.searchParams.get('next'));
	const title = $derived(reset ? 'Reset your password' : signup ? 'Create an account' : 'Sign in');
	/** A query that keeps `?next=`, so signing in returns to the page that asked for it. */
	const keep = (query: string) => (next ? `${query}&next=${encodeURIComponent(next)}` : query);
</script>

<svelte:head>
	<title>{title} · Wares & Whispers</title>
</svelte:head>

<header class="head">
	<h1>{title}</h1>
	{#if !reset}
		<p class="muted">
			Save your campaigns, towns and parties to your account and pick them up on any device. You
			don't need one to generate towns.
		</p>
	{/if}
</header>

{#if data.devSignIn}
	<form class="card notice dev" method="POST" action="/dev/sign-in">
		<p>
			<strong>Developing locally:</strong> sign in as a test DM, using the local database instead of Supabase.
		</p>
		<button class="btn primary" type="submit">Sign in as the test DM</button>
	</form>
{/if}

{#if !data.configured}
	<p class="card notice">{PROBLEMS['auth-not-configured']}</p>
{:else if form && 'sent' in form && form.sent}
	<section class="card notice" role="status">
		<h2>Check your email</h2>
		<p>
			We've sent a link to <strong>{form.email}</strong>. Open it to confirm your account and you'll
			be signed in.
		</p>
	</section>
{:else if form && 'resetSent' in form && form.resetSent}
	<section class="card notice" role="status">
		<h2>Check your email</h2>
		<p>
			If there's an account for <strong>{form.email}</strong>, we've sent it a link. Open it to set
			a new password. It works once, so use the newest one if you asked more than once.
		</p>
	</section>
{:else}
	<section class="card auth">
		{#if message}
			<p class="problem" role="alert">{message}</p>
		{/if}

		{#if data.providers.length && !reset}
			<!-- A plain form: it leaves for Discord or Google, so no client-side enhancement. -->
			<form method="POST" action={keep('?/oauth')} class="providers">
				{#each data.providers as provider (provider.id)}
					<button class="btn" name="provider" value={provider.id}>
						Continue with {provider.label}
					</button>
				{/each}
			</form>

			<p class="or"><span>or with email</span></p>
		{/if}

		{#if reset}
			<form
				method="POST"
				action={keep('?/reset')}
				use:enhance={() => {
					busy = true;
					return async ({ update }) => {
						await update({ reset: false });
						busy = false;
					};
				}}
			>
				<p class="muted hint">
					Enter your account's email and we'll send you a link to set a new password.
				</p>
				<label>
					<span>Email</span>
					<input
						name="email"
						type="email"
						autocomplete="username"
						required
						value={form && 'email' in form ? form.email : ''}
					/>
				</label>
				<div class="actions">
					<button class="btn primary" disabled={busy}>Email me a link</button>
				</div>
			</form>
			<p class="switch">Remembered it? <a href={keep('?mode=signin')}>Sign in</a></p>
		{:else}
			{#key signup}
				<form
					method="POST"
					action={keep(signup ? '?/signup' : '?/signin')}
					use:enhance={() => {
						busy = true;
						return async ({ update }) => {
							await update({ reset: false });
							busy = false;
						};
					}}
				>
					<label>
						<span>Email</span>
						<input
							name="email"
							type="email"
							autocomplete="username"
							required
							value={form && 'email' in form ? form.email : ''}
						/>
					</label>
					<label>
						<span>Password</span>
						<input
							name="password"
							type="password"
							autocomplete={signup ? 'new-password' : 'current-password'}
							required
							minlength="6"
						/>
					</label>
					{#if signup}
						<p class="muted hint">At least 6 characters. We'll email you a link to confirm.</p>
					{/if}
					<div class="actions">
						<button class="btn primary" disabled={busy}>
							{signup ? 'Create account' : 'Sign in'}
						</button>
					</div>
				</form>
				<p class="switch">
					{#if signup}
						Have an account? <a href={keep('?mode=signin')}>Sign in</a>
					{:else}
						New here? <a href={keep('?mode=signup')}>Create an account</a>
						· <a href={keep('?mode=reset')}>Forgot your password?</a>
					{/if}
				</p>
			{/key}
		{/if}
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
	.auth {
		display: grid;
		gap: 1rem;
	}
	.providers,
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
	.hint {
		margin: 0;
		font-size: 0.88rem;
	}
	.switch {
		margin: 0;
		font-size: 0.92rem;
	}
	.actions {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.or {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin: 0;
		color: var(--muted);
		font-size: 0.9rem;
	}
	.or::before,
	.or::after {
		content: '';
		flex: 1;
		border-top: 1px solid var(--line);
	}
	.problem {
		margin: 0;
		padding: 0.5rem 0.75rem;
		border-left: 3px solid var(--danger);
		background: var(--surface-2);
	}
	.notice h2 {
		margin-top: 0;
	}
	.dev {
		margin-bottom: 1.5rem;
		--frame: var(--action);
	}
	.dev p {
		margin-top: 0;
	}
</style>
