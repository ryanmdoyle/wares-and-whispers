import { createRng } from '#lib/rng.ts';

/*
 * In-world calendars. A campaign's date is one whole number, its day: the
 * same number means the same day whichever way it's shown, so the database
 * only ever stores days and a calendar turns them into "12 Tarsakh 1491 DR".
 *
 * Each calendar here is a set of rules (how long months are, which festival
 * days fall between them, how many days make a week), not data a DM edits.
 */

export type CalendarId = 'harptos' | 'gregorian' | 'days';

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';

export interface Month {
	name: string;
	/** What common folk call it ("the Claw of Storms"). */
	nickname?: string;
	season: Season;
}

/** A day named the way a DM would pick it: a year, then a month and day or a festival. */
export interface DateParts {
	year: number;
	/** 1–12. Missing on a festival day, and in a calendar without months. */
	month?: number;
	/** Day of the month (or, counting days, the day number from 1). */
	day?: number;
	/** A festival day that sits between months (Harptos). */
	festival?: string;
}

/** Everything a calendar knows about one day. */
export interface DayParts extends DateParts {
	/** Day of the week, from 1. Missing on festival days, which belong to no week. */
	weekday?: number;
	/** Which week of the month it falls in, from 1 (Harptos's 1st, 2nd and 3rd tenday). */
	week?: number;
	season?: Season;
}

/** One stretch of a year as a date picker lists it: a month, or a festival day. */
export type YearPart = { month: number; name: string; days: number } | { festival: string };

export interface CalendarSystem {
	id: CalendarId;
	label: string;
	blurb: string;
	week: { name: string; plural: string; length: number };
	/** Names for the days of the week, shortest first: for the month grid's header. */
	weekdays: string[];
	/** How long "a month" is when an order says "1–2 months". */
	monthDays: number;
	months: Month[];
	/** After the year: "1491 DR". */
	era: string;
	/** A sensible first date for a new campaign. */
	start: DateParts;
	/** The day for a date, or null if the calendar has no such date. */
	toDay(parts: DateParts): number | null;
	parts(day: number): DayParts;
	/** The months and festival days of a year, in order. */
	yearParts(year: number): YearPart[];
}

const DAY_MS = 86_400_000;

// ── The Calendar of Harptos (the Forgotten Realms) ─────────────────────────

const HARPTOS_MONTHS: Month[] = [
	{ name: 'Hammer', nickname: 'Deepwinter', season: 'winter' },
	{ name: 'Alturiak', nickname: 'the Claw of Winter', season: 'winter' },
	{ name: 'Ches', nickname: 'the Claw of Sunsets', season: 'spring' },
	{ name: 'Tarsakh', nickname: 'the Claw of Storms', season: 'spring' },
	{ name: 'Mirtul', nickname: 'the Melting', season: 'spring' },
	{ name: 'Kythorn', nickname: 'the Time of Flowers', season: 'summer' },
	{ name: 'Flamerule', nickname: 'Summertide', season: 'summer' },
	{ name: 'Eleasis', nickname: 'Highsun', season: 'summer' },
	{ name: 'Eleint', nickname: 'the Fading', season: 'autumn' },
	{ name: 'Marpenoth', nickname: 'Leaffall', season: 'autumn' },
	{ name: 'Uktar', nickname: 'the Rotting', season: 'autumn' },
	{ name: 'Nightal', nickname: 'the Drawing Down', season: 'winter' }
];

/** Festival days, after the month they follow. Shieldmeet comes only every fourth year. */
const HARPTOS_FESTIVALS: { name: string; after: number; leapOnly?: boolean; season: Season }[] = [
	{ name: 'Midwinter', after: 1, season: 'winter' },
	{ name: 'Greengrass', after: 4, season: 'spring' },
	{ name: 'Midsummer', after: 7, season: 'summer' },
	{ name: 'Shieldmeet', after: 7, leapOnly: true, season: 'summer' },
	{ name: 'Highharvestide', after: 9, season: 'autumn' },
	{ name: 'Feast of the Moon', after: 11, season: 'autumn' }
];

const harptosLeap = (year: number) => ((year % 4) + 4) % 4 === 0;

/** Days before 1 Hammer of `year`, counting from 1 Hammer of year 0 (a leap year). */
function harptosYearStart(year: number): number {
	// 365 a year, plus a Shieldmeet for each multiple of 4 in [0, year).
	return 365 * year + Math.floor((year + 3) / 4);
}

function harptosYearParts(year: number): YearPart[] {
	const out: YearPart[] = [];
	HARPTOS_MONTHS.forEach((m, i) => {
		out.push({ month: i + 1, name: m.name, days: 30 });
		for (const f of HARPTOS_FESTIVALS) {
			if (f.after === i + 1 && (!f.leapOnly || harptosLeap(year))) out.push({ festival: f.name });
		}
	});
	return out;
}

const harptos: CalendarSystem = {
	id: 'harptos',
	label: 'Calendar of Harptos (Forgotten Realms)',
	blurb:
		'Twelve months of 30 days, each split into three tendays, with five festival days between ' +
		'months and Shieldmeet every fourth year.',
	week: { name: 'tenday', plural: 'tendays', length: 10 },
	weekdays: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
	monthDays: 30,
	months: HARPTOS_MONTHS,
	era: 'DR',
	start: { year: 1491, month: 1, day: 1 },
	toDay({ year, month, day, festival }) {
		if (!Number.isInteger(year)) return null;
		let offset = 0;
		for (const part of harptosYearParts(year)) {
			if ('festival' in part) {
				if (festival && part.festival === festival) return harptosYearStart(year) + offset;
				offset += 1;
				continue;
			}
			if (!festival && part.month === month) {
				if (!day || !Number.isInteger(day) || day < 1 || day > part.days) return null;
				return harptosYearStart(year) + offset + day - 1;
			}
			offset += part.days;
		}
		return null;
	},
	parts(n) {
		let year = Math.floor(n / 365.25);
		while (harptosYearStart(year) > n) year--;
		while (harptosYearStart(year + 1) <= n) year++;
		let offset = n - harptosYearStart(year);
		for (const part of harptosYearParts(year)) {
			if ('festival' in part) {
				if (offset === 0) {
					const season = HARPTOS_FESTIVALS.find((f) => f.name === part.festival)!.season;
					return { year, festival: part.festival, season };
				}
				offset -= 1;
				continue;
			}
			if (offset < part.days) {
				const day = offset + 1;
				return {
					year,
					month: part.month,
					day,
					weekday: ((day - 1) % 10) + 1,
					week: Math.ceil(day / 10),
					season: HARPTOS_MONTHS[part.month - 1].season
				};
			}
			offset -= part.days;
		}
		throw new Error(`Day ${n} isn't in year ${year}`);
	},
	yearParts: harptosYearParts
};

// ── Real-world months ──────────────────────────────────────────────────────

const GREGORIAN_MONTHS: Month[] = [
	{ name: 'January', season: 'winter' },
	{ name: 'February', season: 'winter' },
	{ name: 'March', season: 'spring' },
	{ name: 'April', season: 'spring' },
	{ name: 'May', season: 'spring' },
	{ name: 'June', season: 'summer' },
	{ name: 'July', season: 'summer' },
	{ name: 'August', season: 'summer' },
	{ name: 'September', season: 'autumn' },
	{ name: 'October', season: 'autumn' },
	{ name: 'November', season: 'autumn' },
	{ name: 'December', season: 'winter' }
];

/** Midnight UTC on a date, for any year (Date.UTC reads years below 100 as 19xx). */
function utc(year: number, month: number, day: number): Date {
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	return date;
}

const monthLength = (year: number, month: number) => utc(year, month + 1, 0).getUTCDate();

const gregorian: CalendarSystem = {
	id: 'gregorian',
	label: 'Real-world months',
	blurb: 'January to December, seven-day weeks and leap years, with whatever year you like.',
	week: { name: 'week', plural: 'weeks', length: 7 },
	weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
	monthDays: 30,
	months: GREGORIAN_MONTHS,
	era: '',
	start: { year: 1200, month: 4, day: 1 },
	toDay({ year, month, day }) {
		if (!Number.isInteger(year) || !month || month < 1 || month > 12) return null;
		if (!day || !Number.isInteger(day) || day < 1 || day > monthLength(year, month)) return null;
		return Math.round(utc(year, month, day).getTime() / DAY_MS);
	},
	parts(n) {
		const date = new Date(n * DAY_MS);
		const month = date.getUTCMonth() + 1;
		const day = date.getUTCDate();
		return {
			year: date.getUTCFullYear(),
			month,
			day,
			// Monday is 1.
			weekday: ((date.getUTCDay() + 6) % 7) + 1,
			week: Math.ceil(day / 7),
			season: GREGORIAN_MONTHS[month - 1].season
		};
	},
	yearParts: (year) =>
		GREGORIAN_MONTHS.map((m, i) => ({ month: i + 1, name: m.name, days: monthLength(year, i + 1) }))
};

// ── Just counting days ─────────────────────────────────────────────────────

const days: CalendarSystem = {
	id: 'days',
	label: 'Just count days',
	blurb: 'Day 1, day 2, day 3… No months or years, for a homebrew world without a calendar yet.',
	week: { name: 'week', plural: 'weeks', length: 7 },
	weekdays: ['1', '2', '3', '4', '5', '6', '7'],
	monthDays: 30,
	months: [],
	era: '',
	start: { year: 0, day: 1 },
	toDay: ({ day }) => (day && Number.isInteger(day) && day >= 1 ? day - 1 : null),
	parts: (n) => ({
		year: 0,
		day: n + 1,
		weekday: (((n % 7) + 7) % 7) + 1,
		week: Math.floor(n / 7) + 1
	}),
	yearParts: () => []
};

export const CALENDARS: CalendarSystem[] = [harptos, gregorian, days];
export const CALENDAR_IDS = CALENDARS.map((c) => c.id);

export function getCalendar(id: string | null | undefined): CalendarSystem {
	return CALENDARS.find((c) => c.id === id) ?? harptos;
}

// ── Showing days ───────────────────────────────────────────────────────────

const ordinal = (n: number) =>
	`${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/**
 * "12 Tarsakh 1491 DR", "Greengrass 1491 DR", "12 April 1200" or "Day 12".
 * `year: false` leaves the year off.
 */
export function formatDay(cal: CalendarSystem, n: number, { year = true } = {}): string {
	const p = cal.parts(n);
	if (cal.id === 'days') return `Day ${p.day}`;
	const yearText = year ? ` ${p.year}${cal.era ? ` ${cal.era}` : ''}` : '';
	if (p.festival) return `${p.festival}${yearText}`;
	return `${p.day} ${cal.months[p.month! - 1].name}${yearText}`;
}

/** "the 2nd tenday of Tarsakh", "a festival day", "Wednesday"-ish, for a subtitle. */
export function describeDay(cal: CalendarSystem, n: number): string {
	const p = cal.parts(n);
	if (p.festival) return 'a festival day between months';
	if (cal.id === 'harptos') {
		const month = cal.months[p.month! - 1];
		return `day ${p.weekday} of the ${ordinal(p.week!)} tenday of ${month.name}, ${month.nickname}`;
	}
	if (cal.id === 'gregorian') {
		const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
		return names[p.weekday! - 1];
	}
	return `day ${p.weekday} of week ${p.week}`;
}

/** "today", "tomorrow", "in 3 days", "yesterday", "5 days ago". */
export function relativeDay(n: number, today: number): string {
	const diff = n - today;
	if (diff === 0) return 'today';
	if (diff === 1) return 'tomorrow';
	if (diff === -1) return 'yesterday';
	return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}

/** "1 day", "3 days", "a tenday", "2 tendays and 3 days". */
export function formatSpan(cal: CalendarSystem, count: number): string {
	const { length, name, plural } = cal.week;
	const weeks = Math.floor(count / length);
	const rest = count % length;
	const dayText = `${rest} day${rest === 1 ? '' : 's'}`;
	if (!weeks) return `${count} day${count === 1 ? '' : 's'}`;
	const weekText = weeks === 1 ? `a ${name}` : `${weeks} ${plural}`;
	return rest ? `${weekText} and ${dayText}` : weekText;
}

export function seasonOf(cal: CalendarSystem, n: number): Season | undefined {
	return cal.parts(n).season;
}

export const SEASON_LABEL: Record<Season, string> = {
	winter: '❄️ Winter',
	spring: '🌱 Spring',
	summer: '☀️ Summer',
	autumn: '🍂 Autumn'
};

// ── A month at a glance ────────────────────────────────────────────────────

export interface MonthGrid {
	title: string;
	/** Rows of weeks; null pads a week that starts before the month. */
	rows: (number | null)[][];
	/** Festival days straight after this month (Harptos). */
	festivals: number[];
	/** A day in the month before and after, to page through. */
	prev: number;
	next: number;
}

/** The month (or, counting days, the four weeks) that `n` falls in, laid out by week. */
export function monthGrid(cal: CalendarSystem, n: number): MonthGrid {
	if (cal.id === 'days') {
		const first = Math.floor(n / 28) * 28;
		const rows = [0, 1, 2, 3].map((w) => Array.from({ length: 7 }, (_, d) => first + w * 7 + d));
		return {
			title: `Days ${first + 1}–${first + 28}`,
			rows,
			festivals: [],
			prev: Math.max(0, first - 28),
			next: first + 28
		};
	}
	let p = cal.parts(n);
	// A festival day shows with the month before it.
	let back = n;
	while (p.festival) p = cal.parts(--back);
	const year = p.year;
	const month = p.month!;
	const first = cal.toDay({ year, month, day: 1 })!;
	const length = cal.yearParts(year).find((x) => 'month' in x && x.month === month) as {
		days: number;
	};
	const width = cal.week.length;
	const lead = cal.id === 'harptos' ? 0 : cal.parts(first).weekday! - 1;
	const cells: (number | null)[] = [
		...Array.from({ length: lead }, () => null),
		...Array.from({ length: length.days }, (_, i) => first + i)
	];
	while (cells.length % width) cells.push(null);
	const rows: (number | null)[][] = [];
	for (let i = 0; i < cells.length; i += width) rows.push(cells.slice(i, i + width));

	const festivals: number[] = [];
	let after = first + length.days;
	while (cal.parts(after).festival) festivals.push(after++);
	const m = cal.months[month - 1];
	return {
		title: `${m.name} ${year}${cal.era ? ` ${cal.era}` : ''}`,
		rows,
		festivals,
		prev: first - 1,
		next: after
	};
}

// ── Events that come round again ───────────────────────────────────────────

export type Repeat = 'none' | 'week' | 'month' | 'year';

export const REPEATS: { value: Repeat; label: (cal: CalendarSystem) => string }[] = [
	{ value: 'none', label: () => 'Once' },
	{ value: 'week', label: (cal) => `Every ${cal.week.name}` },
	{ value: 'month', label: () => 'Every month' },
	{ value: 'year', label: () => 'Every year' }
];

export interface Recurring {
	/** The first time it happens. */
	day: number;
	repeat: Repeat;
}

/**
 * Whether something that first happens on `event.day` happens on `n`. Weekly
 * events keep their day of the week (a festival day, in no week, has none);
 * monthly ones their day of the month; yearly ones their date or festival.
 */
export function occursOn(cal: CalendarSystem, event: Recurring, n: number): boolean {
	if (n < event.day) return false;
	if (n === event.day) return true;
	if (event.repeat === 'none') return false;
	const a = cal.parts(event.day);
	const b = cal.parts(n);
	if (cal.id === 'days') {
		const step = { week: 7, month: 30, year: 360 }[event.repeat];
		return (n - event.day) % step === 0;
	}
	switch (event.repeat) {
		case 'week':
			return a.weekday !== undefined && a.weekday === b.weekday;
		case 'month':
			return a.day !== undefined && !a.festival && !b.festival && a.day === b.day;
		case 'year':
			return a.festival ? a.festival === b.festival : a.month === b.month && a.day === b.day;
	}
}

/** The festival on day `n`, if it's one. */
export function festivalOn(cal: CalendarSystem, n: number): string | undefined {
	return cal.parts(n).festival;
}

/** Each day from `from` for `count` days with the events that fall on it, skipping empty days. */
export function upcoming<T extends Recurring>(
	cal: CalendarSystem,
	events: T[],
	from: number,
	count: number
): { day: number; events: T[]; festival?: string }[] {
	const out: { day: number; events: T[]; festival?: string }[] = [];
	for (let n = from; n < from + count; n++) {
		const here = events.filter((e) => occursOn(cal, e, n));
		const festival = festivalOn(cal, n);
		if (here.length || festival) out.push({ day: n, events: here, ...(festival && { festival }) });
	}
	return out;
}

// ── Special orders ─────────────────────────────────────────────────────────

/** "1–2 weeks" → 1, 2, week. Undefined for waits that don't read that way. */
export function parseWait(
	wait: string
): { min: number; max: number; unit: 'week' | 'month' } | undefined {
	const m =
		/(\d+)\s*[–-]\s*(\d+)\s*(week|month)/i.exec(wait) ?? /(\d+)()\s*(week|month)/i.exec(wait);
	if (!m) return undefined;
	const min = Number(m[1]);
	const max = m[2] ? Number(m[2]) : min;
	return { min, max, unit: m[3].toLowerCase() as 'week' | 'month' };
}

/** How many days an order takes to arrive: somewhere in its wait, the same for the same `seed`. */
export function waitDays(cal: CalendarSystem, wait: string, seed: string): number {
	const range = parseWait(wait);
	if (!range) return cal.week.length;
	const unit = range.unit === 'week' ? cal.week.length : cal.monthDays;
	return createRng(`order:${seed}`).int(range.min * unit, range.max * unit);
}

/** The wait in the calendar's own words: "1–2 tendays". */
export function formatWait(cal: CalendarSystem, wait: string): string {
	if (cal.week.name === 'week') return wait;
	return wait.replace(/\bweeks\b/g, cal.week.plural).replace(/\bweek\b/g, cal.week.name);
}
