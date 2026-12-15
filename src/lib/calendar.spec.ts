import { describe, expect, it } from 'vitest';
import {
	CALENDARS,
	formatDay,
	formatSpan,
	formatWait,
	getCalendar,
	monthGrid,
	occursOn,
	parseWait,
	relativeDay,
	upcoming,
	waitDays
} from '#lib/calendar.ts';

const harptos = getCalendar('harptos');
const gregorian = getCalendar('gregorian');
const days = getCalendar('days');

const h = (day: number, month: number, year = 1491) => harptos.toDay({ year, month, day })!;

describe('every calendar', () => {
	it.each(CALENDARS.map((c) => [c.id, c] as const))(
		'%s: a day turns into a date and back again',
		(_id, cal) => {
			const start = cal.toDay(cal.start)!;
			// Counting days starts at Day 1: there's nothing before it.
			for (
				let n = Math.max(cal.id === 'days' ? 0 : -Infinity, start - 800);
				n < start + 1500;
				n++
			) {
				const p = cal.parts(n);
				expect(cal.toDay(p)).toBe(n);
			}
		}
	);
});

describe('Calendar of Harptos', () => {
	it('names days, festivals and years', () => {
		expect(formatDay(harptos, h(1, 4))).toBe('1 Tarsakh 1491 DR');
		expect(formatDay(harptos, h(30, 4) + 1)).toBe('Greengrass 1491 DR');
		expect(formatDay(harptos, h(30, 4) + 2)).toBe('1 Mirtul 1491 DR');
		expect(formatDay(harptos, h(12, 4), { year: false })).toBe('12 Tarsakh');
	});

	it('has 365 days, or 366 with Shieldmeet every fourth year', () => {
		expect(h(1, 1, 1492) - h(1, 1, 1491)).toBe(365);
		expect(h(1, 1, 1493) - h(1, 1, 1492)).toBe(366);
		const leap = harptos.yearParts(1492).filter((p) => 'festival' in p);
		expect(leap.map((p) => ('festival' in p ? p.festival : ''))).toEqual([
			'Midwinter',
			'Greengrass',
			'Midsummer',
			'Shieldmeet',
			'Highharvestide',
			'Feast of the Moon'
		]);
		expect(harptos.toDay({ year: 1491, festival: 'Shieldmeet' })).toBeNull();
	});

	it('splits months into tendays, and festival days are in none', () => {
		expect(harptos.parts(h(20, 4))).toMatchObject({ week: 2, weekday: 10, season: 'spring' });
		expect(harptos.parts(h(30, 4) + 1)).toEqual({
			year: 1491,
			festival: 'Greengrass',
			season: 'spring'
		});
	});

	it('refuses dates that do not exist', () => {
		expect(harptos.toDay({ year: 1491, month: 4, day: 31 })).toBeNull();
		expect(harptos.toDay({ year: 1491, month: 13, day: 1 })).toBeNull();
	});

	it('lays a month out as three tendays, with the festival after it', () => {
		const grid = monthGrid(harptos, h(12, 4));
		expect(grid.title).toBe('Tarsakh 1491 DR');
		expect(grid.rows).toHaveLength(3);
		expect(grid.rows[1][1]).toBe(h(12, 4));
		expect(grid.festivals.map((d) => formatDay(harptos, d))).toEqual(['Greengrass 1491 DR']);
		expect(formatDay(harptos, grid.next)).toBe('1 Mirtul 1491 DR');
		expect(formatDay(harptos, grid.prev)).toBe('30 Ches 1491 DR');
		// On the festival day itself, the month before shows.
		expect(monthGrid(harptos, grid.festivals[0]).title).toBe('Tarsakh 1491 DR');
	});

	it('keeps market day on the last day of every tenday, festivals or not', () => {
		const market = { day: h(10, 4), repeat: 'week' as const };
		const dates = upcoming(harptos, [market], h(1, 4), 45)
			.filter((d) => d.events.length)
			.map((d) => formatDay(harptos, d.day, { year: false }));
		expect(dates).toEqual(['10 Tarsakh', '20 Tarsakh', '30 Tarsakh', '10 Mirtul']);
	});

	it('lists festivals among what is coming up', () => {
		const soon = upcoming(harptos, [], h(25, 4), 10);
		expect(soon.map((d) => d.festival)).toEqual(['Greengrass']);
	});

	it('repeats monthly and yearly events on the same date', () => {
		const rent = { day: h(5, 4), repeat: 'month' as const };
		expect(occursOn(harptos, rent, h(5, 5))).toBe(true);
		expect(occursOn(harptos, rent, h(5, 3))).toBe(false);
		const feast = { day: h(30, 4) + 1, repeat: 'year' as const };
		expect(occursOn(harptos, feast, harptos.toDay({ year: 1492, festival: 'Greengrass' })!)).toBe(
			true
		);
		const once = { day: h(5, 4), repeat: 'none' as const };
		expect(occursOn(harptos, once, h(5, 5))).toBe(false);
	});

	it('counts waits in tendays', () => {
		expect(formatWait(harptos, '1–2 weeks')).toBe('1–2 tendays');
		expect(formatWait(harptos, '1–2 months')).toBe('1–2 months');
		expect(formatSpan(harptos, 10)).toBe('a tenday');
		expect(formatSpan(harptos, 23)).toBe('2 tendays and 3 days');
		expect(formatSpan(harptos, 1)).toBe('1 day');
	});
});

describe('real-world months', () => {
	it('names days and lays out weeks from Monday', () => {
		const day = gregorian.toDay({ year: 1200, month: 4, day: 1 })!;
		expect(formatDay(gregorian, day)).toBe('1 April 1200');
		const grid = monthGrid(gregorian, gregorian.toDay({ year: 2026, month: 12, day: 15 })!);
		expect(grid.title).toBe('December 2026');
		// 1 December 2026 is a Tuesday.
		expect(grid.rows[0][0]).toBeNull();
		expect(formatDay(gregorian, grid.rows[0][1]!)).toBe('1 December 2026');
	});

	it('handles leap years and years below 100', () => {
		expect(gregorian.toDay({ year: 2023, month: 2, day: 29 })).toBeNull();
		expect(gregorian.toDay({ year: 2024, month: 2, day: 29 })).not.toBeNull();
		const early = gregorian.toDay({ year: 42, month: 3, day: 1 })!;
		expect(formatDay(gregorian, early)).toBe('1 March 42');
	});
});

describe('just counting days', () => {
	it('counts from day 1 in blocks of four weeks', () => {
		expect(formatDay(days, 0)).toBe('Day 1');
		const grid = monthGrid(days, 30);
		expect(grid.title).toBe('Days 29–56');
		expect(grid.prev).toBe(0);
		const weekly = { day: 2, repeat: 'week' as const };
		expect(occursOn(days, weekly, 9)).toBe(true);
		expect(occursOn(days, weekly, 10)).toBe(false);
	});
});

describe('orders and relative days', () => {
	it('reads waits', () => {
		expect(parseWait('1–2 weeks')).toEqual({ min: 1, max: 2, unit: 'week' });
		expect(parseWait('1–2 months')).toEqual({ min: 1, max: 2, unit: 'month' });
		expect(parseWait('soon')).toBeUndefined();
	});

	it('picks an arrival within the wait, the same every time for the same order', () => {
		const seen = new Set<number>();
		for (let i = 0; i < 50; i++) {
			const n = waitDays(harptos, '3–4 weeks', `order-${i}`);
			expect(n).toBeGreaterThanOrEqual(30);
			expect(n).toBeLessThanOrEqual(40);
			seen.add(n);
		}
		expect(seen.size).toBeGreaterThan(3);
		expect(waitDays(harptos, '3–4 weeks', 'x')).toBe(waitDays(harptos, '3–4 weeks', 'x'));
		expect(waitDays(gregorian, '1–2 weeks', 'x')).toBeLessThanOrEqual(14);
	});

	it('says when', () => {
		expect(relativeDay(5, 5)).toBe('today');
		expect(relativeDay(6, 5)).toBe('tomorrow');
		expect(relativeDay(4, 5)).toBe('yesterday');
		expect(relativeDay(9, 5)).toBe('in 4 days');
		expect(relativeDay(1, 5)).toBe('4 days ago');
	});
});
