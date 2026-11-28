import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coalesce } from '#lib/live.ts';

describe('coalescing live-update pings', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('refreshes once for a burst of pings', async () => {
		const refresh = vi.fn(async () => {});
		const live = coalesce(refresh, 2000);
		for (let i = 0; i < 10; i++) live.ping();
		await vi.advanceTimersByTimeAsync(0);
		expect(refresh).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(5000);
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('waits out the gap, then catches the last change', async () => {
		const refresh = vi.fn(async () => {});
		const live = coalesce(refresh, 2000);
		live.ping();
		await vi.advanceTimersByTimeAsync(0);
		live.ping();
		live.ping();
		await vi.advanceTimersByTimeAsync(1999);
		expect(refresh).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	it('never refreshes twice at once, and refreshes again after a ping during one', async () => {
		let finish = () => {};
		const refresh = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
		const live = coalesce(refresh, 0);
		live.ping();
		await vi.advanceTimersByTimeAsync(0);
		live.ping(); // while the first refresh is still loading
		await vi.advanceTimersByTimeAsync(100);
		expect(refresh).toHaveBeenCalledTimes(1);
		finish();
		await vi.advanceTimersByTimeAsync(0);
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	it('keeps going after a failed refresh', async () => {
		const refresh = vi
			.fn()
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue(undefined);
		const live = coalesce(refresh, 0);
		live.ping();
		await vi.advanceTimersByTimeAsync(0);
		live.ping();
		await vi.advanceTimersByTimeAsync(0);
		expect(refresh).toHaveBeenCalledTimes(2);
		live.stop();
	});
});
