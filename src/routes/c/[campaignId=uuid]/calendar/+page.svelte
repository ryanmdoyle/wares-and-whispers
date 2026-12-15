<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import {
		CALENDARS,
		REPEATS,
		SEASON_LABEL,
		describeDay,
		formatDay,
		getCalendar,
		monthGrid,
		occursOn,
		relativeDay,
		upcoming,
		type CalendarId
	} from '#lib/calendar.ts';
	import DateFields from '#lib/components/DateFields.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const clock = $derived(data.clock);
	const cal = $derived(getCalendar(clock?.calendar));
	const today = $derived(clock?.today ?? 0);
	const show = (n: number, year = false) => formatDay(cal, n, { year });

	// ── Setting up ──────────────────────────────────────────────────────────

	let chosen = $state<CalendarId>('harptos');
	const chosenCal = $derived(getCalendar(chosen));
	const startDay = $derived(chosenCal.toDay(chosenCal.start)!);
	let changing = $state(false);

	// ── Coming up ───────────────────────────────────────────────────────────

	const AHEAD = 30;
	const events = $derived(data.clock ? data.events : []);
	const due = $derived(data.clock ? data.due : []);

	interface Soon {
		day: number;
		icon: string;
		text: string;
	}

	const soon = $derived.by((): Soon[] => {
		if (!data.clock) return [];
		const out: Soon[] = [];
		for (const d of upcoming(cal, events, today, AHEAD)) {
			if (d.festival) out.push({ day: d.day, icon: '🎉', text: `${d.festival} (festival)` });
			for (const e of d.events) {
				out.push({
					day: d.day,
					icon: e.players ? '📌' : '🔒',
					text: `${e.title}${e.town ? `, ${e.town}` : ''}`
				});
			}
		}
		for (const o of data.orders) {
			if (o.readyDay < today + AHEAD) {
				out.push({
					day: Math.max(o.readyDay, today),
					icon: '📦',
					text: `${o.item} ${o.readyDay <= today ? 'is ready' : 'arrives'} at ${o.shop}, ${o.town}`
				});
			}
		}
		const every = data.clock.restockEvery;
		const dueNow = new Set(data.due.map((t) => t.id));
		if (every) {
			for (const t of data.soon) {
				if (dueNow.has(t.id)) continue;
				out.push({
					day: t.since + every,
					icon: '🧺',
					text: `${t.name} is due a restock${t.held ? ' (held)' : ''}`
				});
			}
		}
		return out.sort((a, b) => a.day - b.day);
	});

	// ── The month ───────────────────────────────────────────────────────────

	const shownMonth = $derived.by(() => {
		const param = Number(page.url.searchParams.get('month'));
		return Number.isInteger(param) && page.url.searchParams.has('month') ? param : today;
	});
	const grid = $derived(monthGrid(cal, shownMonth));
	const monthHref = (n: number) => `?month=${n}`;

	/** What to mark on a day of the month. */
	function marks(n: number) {
		if (!data.clock) return { events: [], busy: false, orders: 0 };
		return {
			events: events.filter((e) => occursOn(cal, e, n)).map((e) => e.title),
			busy: data.journal.some((j) => j.day === n) || data.activity.some((a) => a.day === n),
			orders: data.orders.filter((o) => o.readyDay === n).length
		};
	}

	// ── The journal ─────────────────────────────────────────────────────────

	const ICONS: Record<string, string> = {
		note: '📝',
		arrived: '🏘️',
		time: '⏳',
		met: '🤝',
		heard: '👂',
		bought: '🪙',
		ordered: '📦',
		collected: '✅'
	};

	interface Line {
		key: string;
		kind: string;
		text: string;
		town: string | null;
		id?: string;
		players?: boolean;
	}

	const days = $derived.by(() => {
		if (!data.clock) return [];
		const byDay = new Map<number, Line[]>();
		const add = (day: number, line: Line) => {
			const list = byDay.get(day) ?? [];
			list.push(line);
			byDay.set(day, list);
		};
		// Entries come newest first; within a day, show them in the order they happened.
		for (const j of [...data.journal].reverse()) {
			add(j.day, {
				key: j.id,
				kind: j.kind,
				text: j.text,
				town: j.town,
				id: j.id,
				players: j.players
			});
		}
		data.activity.forEach((a, i) =>
			add(a.day, { key: `a${i}`, kind: a.kind, text: a.text, town: a.town })
		);
		return [...byDay.entries()]
			.sort((a, b) => b[0] - a[0])
			.map(([day, lines]) => ({
				day,
				lines,
				towns: [...new Set(lines.map((l) => l.town).filter(Boolean))]
			}));
	});

	let journalLimit = $state(20);

	/** For `use:enhance`: asks before submitting. */
	const askFirst =
		(question: string) =>
		({ cancel }: { cancel: () => void }) => {
			if (!confirm(question)) cancel();
		};

	const keep =
		() =>
		async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
			update({ reset: false });
</script>

<svelte:head>
	<title>Calendar · {data.campaign.name} · Wares & Whispers</title>
</svelte:head>

{#if !clock || changing}
	<header class="head">
		<h1>Calendar</h1>
		<p class="muted">
			Keep the in-world date. Then passing time restocks shops, brings special orders in on the day
			they're due, and dates everything the party does in a journal you and your players can look
			back on.
		</p>
	</header>

	<section class="card block">
		<h2>{clock ? 'Change the calendar' : 'Start keeping a date'}</h2>
		<form
			method="POST"
			action="?/setUp"
			use:enhance={() =>
				async ({ update }) => {
					changing = false;
					await update();
				}}
		>
			<fieldset class="choices">
				<legend class="label">Calendar</legend>
				{#each CALENDARS as option (option.id)}
					<label class="choice">
						<input type="radio" name="calendar" value={option.id} bind:group={chosen} />
						<span>
							<strong>{option.label}</strong>
							<small class="muted">{option.blurb}</small>
						</span>
					</label>
				{/each}
			</fieldset>
			<div>
				<span class="label">Today in the world is</span>
				{#key chosen}
					<DateFields
						calendar={chosen}
						value={clock && clock.calendar === chosen ? today : startDay}
					/>
				{/key}
			</div>
			<label class="field">
				<span class="label">Shops restock on their own every</span>
				<span class="inline">
					<input
						name="restockEvery"
						type="number"
						min="1"
						max="3650"
						value={clock ? (clock.restockEvery ?? '') : chosenCal.week.length}
						placeholder="never"
					/>
					days
				</span>
				<small class="muted">
					When time passes, shops this long since their last restock get fresh stock. Leave it empty
					to restock only by hand. A town can be held, after a raid say, from its page.
				</small>
			</label>
			{#if clock}
				<p class="muted warn">
					Changing the calendar starts every shop's restock clock again from the new date. Dates
					already in the journal and on orders stay as day numbers, so they'll read differently in a
					different calendar.
				</p>
			{/if}
			<div class="actions">
				<button class="btn primary" type="submit">{clock ? 'Save' : 'Start the calendar'}</button>
				{#if clock}
					<button class="btn" type="button" onclick={() => (changing = false)}>Cancel</button>
				{/if}
			</div>
		</form>
	</section>
{:else}
	{@const p = cal.parts(today)}
	<header class="head today">
		<p class="kicker">Today in the world</p>
		<h1>{show(today, true)}</h1>
		<p class="muted">
			{describeDay(cal, today)}{#if p.season}. {SEASON_LABEL[p.season]}{/if}. The party:
			<strong>{data.party.name}</strong>.
		</p>
	</header>

	<div class="pair">
		<section class="card block" id="pass-time">
			<h2>Pass time</h2>
			<div class="quick">
				{#each [1, cal.week.length, cal.monthDays] as n (n)}
					<form method="POST" action="?/passTime" use:enhance={keep}>
						<input type="hidden" name="days" value={n} />
						<input type="hidden" name="restock" value="on" />
						<button class="btn" type="submit">
							+{n === 1 ? '1 day' : n === cal.week.length ? `1 ${cal.week.name}` : '1 month'}
						</button>
					</form>
				{/each}
			</div>
			<form class="custom" method="POST" action="?/passTime" use:enhance={keep}>
				<label>
					<span class="visually-hidden">Days</span>
					<input name="days" type="number" min="1" max="3650" value="3" required />
				</label>
				<span>days</span>
				<label class="check">
					<input type="checkbox" name="restock" checked />
					<span>Restock shops that come due</span>
				</label>
				<button class="btn" type="submit">Pass</button>
			</form>
			{#if form && 'passed' in form && form.passed}
				{@const passed = form.passed}
				<div class="passed" role="status">
					<p><strong>Now {show(passed.to, true)}.</strong></p>
					{#if passed.restocked.length}
						<p>
							🧺 Restocked {passed.restocked
								.map((r) => `${r.town} (${r.shops} shop${r.shops === 1 ? '' : 's'})`)
								.join(', ')}.
						</p>
					{/if}
					{#if passed.held.length}
						<p>✋ Held, not restocked: {passed.held.join(', ')}.</p>
					{/if}
					{#if passed.ready.length}
						<p>
							📦 Ready to collect: {passed.ready
								.map((r) => `${r.item} at ${r.shop}, ${r.town}`)
								.join('; ')}.
						</p>
					{/if}
				</div>
			{/if}
			{#if form && 'message' in form && form.message}
				<p class="error" role="alert">{form.message}</p>
			{/if}

			{#if clock.restockEvery}
				<h3>Due a restock</h3>
				{#if due.length}
					<ul class="plain">
						{#each due as town (town.id)}
							<li>
								<a href="/c/{data.campaign.id}/towns/{town.id}">{town.name}</a>:
								{town.shops} shop{town.shops === 1 ? '' : 's'}, last restocked {show(town.since)}
								{#if town.held}<span class="held">held</span>{/if}
							</li>
						{/each}
					</ul>
					<p class="muted small">They restock the next time you pass time.</p>
				{:else}
					<p class="muted">Nothing yet. Shops restock every {clock.restockEvery} days.</p>
				{/if}
			{:else}
				<p class="muted small">Shops only restock by hand. Set an interval under Settings below.</p>
			{/if}

			<details>
				<summary>Jump to a date</summary>
				<form class="jump" method="POST" action="?/setDate" use:enhance>
					<DateFields calendar={cal.id} value={today} legend="New date" />
					<p class="muted small">Forward or back, without restocking anything.</p>
					<button class="btn" type="submit">Set the date</button>
				</form>
			</details>
		</section>

		<section class="card block" id="coming-up">
			<h2>Coming up</h2>
			{#if soon.length}
				<ul class="soon">
					{#each soon as item, i (i)}
						<li>
							<span class="when">
								{show(item.day)}
								<small class="muted">{relativeDay(item.day, today)}</small>
							</span>
							<span>{item.icon} {item.text}</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="muted">Nothing in the next {AHEAD} days. Add market days and festivals below.</p>
			{/if}
			<p class="muted small">🔒 marks events only you can see.</p>
		</section>
	</div>

	<section class="card block" id="month">
		<div class="month-head">
			<a class="btn small" href={monthHref(grid.prev)} data-sveltekit-noscroll>‹ Earlier</a>
			<h2>{grid.title}</h2>
			<a class="btn small" href={monthHref(grid.next)} data-sveltekit-noscroll>Later ›</a>
		</div>
		<div class="grid-wrap">
			<table class="grid" class:tendays={cal.id === 'harptos'}>
				<thead>
					<tr>
						{#if cal.id === 'harptos'}<th class="visually-hidden">Tenday</th>{/if}
						{#each cal.weekdays as name (name)}<th scope="col">{name}</th>{/each}
					</tr>
				</thead>
				<tbody>
					{#each grid.rows as row, r (r)}
						<tr>
							{#if cal.id === 'harptos'}
								<th scope="row" class="tenday">{['1st', '2nd', '3rd'][r]}</th>
							{/if}
							{#each row as n, c (c)}
								{#if n === null}
									<td class="empty"></td>
								{:else}
									{@const m = marks(n)}
									<td class:today={n === today} class:past={n < today}>
										<span class="num">{cal.parts(n).day}</span>
										{#each m.events as title (title)}<span class="ev">{title}</span>{/each}
										{#if m.orders}<span class="dot" title="Order due">📦</span>{/if}
										{#if m.busy}<span class="dot" title="Something happened">•</span>{/if}
									</td>
								{/if}
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#each grid.festivals as n (n)}
			{@const m = marks(n)}
			<p class="festival" class:today={n === today}>
				🎉 <strong>{show(n)}</strong>, a festival day between months{#if m.events.length}: {m.events.join(
						', '
					)}{/if}{#if n === today}. <em>Today.</em>{/if}
			</p>
		{/each}
	</section>

	<div class="pair">
		<section class="card block" id="events">
			<h2>Events</h2>
			<p class="muted">
				Market days, festivals in a town, deadlines. Players see the ones you show them on their
				link, under "Coming up".
			</p>
			{#if events.length}
				<ul class="events">
					{#each events as e (e.id)}
						{@const repeat = REPEATS.find((r) => r.value === e.repeat)!}
						<li>
							<span>
								<strong>{e.title}</strong>{#if e.town}, {e.town}{/if}
								<small class="muted">
									{e.repeat === 'none'
										? show(e.day, true)
										: `${repeat.label(cal)}, from ${show(e.day, true)}`}
									{e.players ? '' : '· only you'}
								</small>
							</span>
							<form method="POST" action="?/removeEvent" use:enhance>
								<input type="hidden" name="id" value={e.id} />
								<button class="btn small danger" type="submit" aria-label="Remove {e.title}">
									Remove
								</button>
							</form>
						</li>
					{/each}
				</ul>
			{/if}
			<form class="add-event" method="POST" action="?/addEvent" use:enhance>
				<label class="field">
					<span class="label">What</span>
					<input name="title" required maxlength="300" placeholder="Market day" />
				</label>
				<DateFields calendar={cal.id} value={today} legend="When" />
				<div class="row">
					<label>
						<span class="label">Repeats</span>
						<select name="repeat">
							{#each REPEATS as r (r.value)}<option value={r.value}>{r.label(cal)}</option>{/each}
						</select>
					</label>
					<label>
						<span class="label">Where</span>
						<select name="townId">
							<option value="">Anywhere</option>
							{#each data.towns as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
						</select>
					</label>
				</div>
				<label class="check">
					<input type="checkbox" name="players" checked />
					<span>Show players</span>
				</label>
				<button class="btn add" type="submit">Add event</button>
			</form>
		</section>

		<section class="card block" id="journal">
			<h2>Journal: {data.party.name}</h2>
			<p class="muted">
				What happened, day by day. Keepers met, rumors heard, purchases and orders fill in on their
				own. Arrivals and the notes you show players appear on their link as "Our adventure so far".
			</p>
			<form class="add-note" method="POST" action="?/addNote" use:enhance>
				<label class="field">
					<span class="label">What happened {show(today)}</span>
					<textarea name="text" rows="2" required maxlength="5000"></textarea>
				</label>
				<label class="check">
					<input type="checkbox" name="players" />
					<span>Show players</span>
				</label>
				<button class="btn add" type="submit">Add to the journal</button>
			</form>
			{#if days.length}
				<ol class="days">
					{#each days.slice(0, journalLimit) as d (d.day)}
						<li>
							<h3>
								{show(d.day, true)}
								{#if d.towns.length}<small class="muted">· {d.towns.join(', ')}</small>{/if}
							</h3>
							<ul class="lines">
								{#each d.lines as line (line.key)}
									<li class={line.kind}>
										<span class="icon" aria-hidden="true">{ICONS[line.kind]}</span>
										<span class="text">{line.text}</span>
										{#if line.id && line.kind !== 'time'}
											<span class="tools">
												<form method="POST" action="?/showNote" use:enhance>
													<input type="hidden" name="id" value={line.id} />
													<input type="hidden" name="players" value={String(!line.players)} />
													<button
														class="btn small"
														class:on={line.players}
														type="submit"
														aria-pressed={line.players}
														title="Show this on the player link"
													>
														{line.players ? 'Players see it' : 'Only you'}
													</button>
												</form>
												{#if line.kind === 'note'}
													<form
														method="POST"
														action="?/removeNote"
														use:enhance={askFirst('Remove this note from the journal?')}
													>
														<input type="hidden" name="id" value={line.id} />
														<button class="btn small danger" type="submit">Remove</button>
													</form>
												{/if}
											</span>
										{/if}
									</li>
								{/each}
							</ul>
						</li>
					{/each}
				</ol>
				{#if days.length > journalLimit}
					<button class="btn small" type="button" onclick={() => (journalLimit += 20)}>
						Show earlier days
					</button>
				{/if}
			{:else}
				<p class="muted">Nothing yet. Mark a shop visited or pass some time.</p>
			{/if}
		</section>
	</div>

	<section class="card block" id="calendar-settings">
		<h2>Settings</h2>
		<form class="inline-form" method="POST" action="?/restockEvery" use:enhance={keep}>
			<label>
				<span class="label">Shops restock on their own every</span>
				<span class="inline">
					<input
						name="restockEvery"
						type="number"
						min="1"
						max="3650"
						value={clock.restockEvery ?? ''}
						placeholder="never"
					/>
					days
				</span>
			</label>
			<button class="btn" type="submit">Save</button>
			{#if form && 'saved' in form && form.saved === 'restockEvery'}
				<span class="muted" role="status">✓ Saved</span>
			{/if}
		</form>
		<p class="muted small">Calendar: {cal.label}.</p>
		<div class="actions">
			<button
				class="btn"
				type="button"
				onclick={() => {
					chosen = cal.id;
					changing = true;
				}}
			>
				Change the calendar or start date
			</button>
			<form
				method="POST"
				action="?/stop"
				use:enhance={askFirst(
					'Stop keeping a date? Passing time and the journal go away until you start again; what was dated stays.'
				)}
			>
				<button class="btn danger" type="submit">Stop keeping a date</button>
			</form>
		</div>
	</section>
{/if}

<style>
	.head p {
		margin: 0 0 1rem;
	}
	.today h1 {
		font-size: 2rem;
		margin-bottom: 0.2rem;
	}
	.kicker {
		margin: 0 !important;
		font-variant: small-caps;
		letter-spacing: 0.04em;
		color: var(--accent);
		font-weight: 700;
	}
	.block {
		padding: 1rem;
		margin-bottom: 1rem;
	}
	.block h2 {
		margin-top: 0;
	}
	.block h3 {
		font-size: 1rem;
		margin: 1rem 0 0.35rem;
	}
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
	.label {
		display: block;
		font-size: 0.85rem;
		font-weight: 600;
		margin-bottom: 0.25rem;
	}
	.field {
		align-self: stretch;
	}
	.field small {
		display: block;
		margin-top: 0.25rem;
	}
	.inline {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.inline input {
		width: 6rem;
	}
	.choices {
		border: 0;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 0.5rem;
	}
	.choice,
	.check {
		display: flex;
		gap: 0.5rem;
		align-items: flex-start;
		font-size: 0.92rem;
	}
	.choice input,
	.check input {
		width: auto;
		margin-top: 0.25rem;
	}
	.choice small {
		display: block;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}
	.warn {
		border-left: 3px solid var(--warn);
		padding-left: 0.6rem;
	}
	.small {
		font-size: 0.85rem;
	}
	.quick {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}
	.custom,
	.inline-form {
		flex-direction: row;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
	}
	.inline-form {
		align-items: flex-end;
	}
	.custom input[type='number'] {
		width: 5.5rem;
	}
	.passed {
		margin-top: 0.75rem;
		padding: 0.5rem 0.75rem;
		background: color-mix(in srgb, var(--good) 10%, var(--surface));
		border-left: 3px solid var(--good);
	}
	.passed p {
		margin: 0.2rem 0;
	}
	.error {
		color: var(--danger);
	}
	.plain {
		margin: 0;
		padding-left: 1.2rem;
	}
	.held {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--warn);
		font-weight: 700;
		margin-left: 0.3rem;
	}
	details {
		margin-top: 1rem;
	}
	summary {
		cursor: pointer;
		color: var(--accent);
	}
	.jump {
		margin-top: 0.75rem;
	}
	.jump p {
		margin: 0;
	}
	.soon {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 0.4rem;
	}
	.soon li {
		display: grid;
		grid-template-columns: 9.5rem 1fr;
		gap: 0.5rem;
	}
	.when small {
		display: block;
		font-size: 0.8rem;
	}
	.month-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}
	.month-head h2 {
		flex: 1;
		text-align: center;
		margin: 0;
	}
	.grid-wrap {
		overflow-x: auto;
		margin-top: 0.75rem;
	}
	.grid {
		width: 100%;
		border-collapse: collapse;
		table-layout: fixed;
		min-width: 36rem;
	}
	.grid th {
		font-size: 0.8rem;
		color: var(--muted);
		font-weight: 600;
		padding: 0.2rem;
	}
	.grid .tenday {
		width: 2.5rem;
		text-align: left;
	}
	.grid td {
		border: 1px solid var(--line);
		vertical-align: top;
		height: 4.2rem;
		padding: 0.2rem 0.3rem;
		font-size: 0.78rem;
	}
	.grid td.empty {
		background: var(--surface-2);
	}
	.grid td.past {
		color: var(--muted);
	}
	.grid td.today {
		outline: 3px solid var(--accent);
		outline-offset: -3px;
		background: color-mix(in srgb, var(--accent) 8%, var(--surface));
	}
	.num {
		display: block;
		font-weight: 700;
	}
	.ev {
		display: block;
		line-height: 1.2;
		color: var(--accent);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.dot {
		margin-right: 0.2rem;
	}
	.festival {
		margin: 0.6rem 0 0;
	}
	.festival.today {
		font-weight: 600;
	}
	.events {
		list-style: none;
		padding: 0;
		margin: 0 0 1rem;
		display: grid;
		gap: 0.5rem;
	}
	.events li {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		align-items: center;
	}
	.events small {
		display: block;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.row select {
		width: 12rem;
	}
	.add-note {
		margin-bottom: 1rem;
	}
	.days {
		list-style: none;
		padding: 0;
		margin: 0 0 0.75rem;
	}
	.days > li + li {
		margin-top: 0.75rem;
	}
	.days h3 {
		margin: 0 0 0.3rem;
		font-size: 1rem;
	}
	.lines {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 0.3rem;
	}
	.lines li {
		display: flex;
		gap: 0.4rem;
		align-items: flex-start;
		font-size: 0.92rem;
	}
	.lines .time {
		color: var(--muted);
	}
	.lines .text {
		flex: 1;
		white-space: pre-line;
	}
	.tools {
		display: flex;
		gap: 0.3rem;
	}
	.tools form {
		flex-direction: row;
	}
</style>
