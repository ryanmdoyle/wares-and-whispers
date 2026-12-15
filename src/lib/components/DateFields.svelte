<script lang="ts">
	import { getCalendar, type CalendarId } from '#lib/calendar.ts';

	/**
	 * A date in the campaign's calendar as form fields: `year`, `month` (a
	 * month number, or `festival:<name>` for a festival day) and `day`. The
	 * server reads them with `dateInput` (src/lib/server/calendar.ts).
	 */
	let {
		calendar,
		value,
		legend = 'Date'
	}: {
		calendar: CalendarId;
		/** The day to start on. */
		value: number;
		legend?: string;
	} = $props();

	const cal = $derived(getCalendar(calendar));
	// Fields start from `value` and are the user's from then on.
	const start = $derived(cal.parts(value));
	let year = $state(0);
	let month = $state('');
	let day = $state(1);
	let seeded = $state<string | null>(null);
	$effect.pre(() => {
		const key = `${calendar}:${value}`;
		if (seeded === key) return;
		seeded = key;
		year = start.year;
		month = start.festival ? `festival:${start.festival}` : String(start.month ?? '');
		day = start.day ?? 1;
	});

	const parts = $derived(cal.yearParts(year));
	const days = $derived.by(() => {
		const part = parts.find((p) => 'month' in p && String(p.month) === month);
		return part && 'days' in part ? part.days : 30;
	});
	const festival = $derived(month.startsWith('festival:'));
</script>

<fieldset class="date">
	<legend class="visually-hidden">{legend}</legend>
	{#if cal.id === 'days'}
		<label>
			<span>Day</span>
			<input name="day" type="number" min="1" max="100000" bind:value={day} required />
		</label>
		<input type="hidden" name="year" value="0" />
	{:else}
		{#if !festival}
			<label class="day">
				<span>Day</span>
				<select name="day" bind:value={day}>
					{#each Array.from({ length: days }, (_, i) => i + 1) as d (d)}
						<option value={d}>{d}</option>
					{/each}
				</select>
			</label>
		{/if}
		<label class="month">
			<span>{cal.id === 'harptos' ? 'Month or festival' : 'Month'}</span>
			<select name="month" bind:value={month}>
				{#each parts as part ('month' in part ? part.month : part.festival)}
					{#if 'month' in part}
						<option value={String(part.month)}>{part.name}</option>
					{:else}
						<option value="festival:{part.festival}">{part.festival} (festival)</option>
					{/if}
				{/each}
			</select>
		</label>
		<label class="year">
			<span>Year{cal.era ? ` (${cal.era})` : ''}</span>
			<input name="year" type="number" min="-100000" max="100000" bind:value={year} required />
		</label>
	{/if}
</fieldset>

<style>
	.date {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		border: 0;
		padding: 0;
		margin: 0;
	}
	label span {
		display: block;
		font-size: 0.85rem;
		font-weight: 600;
		margin-bottom: 0.25rem;
	}
	.day select {
		width: 5rem;
	}
	.month select {
		width: 13rem;
	}
	.year input {
		width: 7rem;
	}
</style>
