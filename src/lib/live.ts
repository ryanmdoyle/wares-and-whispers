/**
 * Folds a burst of "something changed" pings into as few refreshes as
 * possible: never two at once, and at most one every `gap` milliseconds.
 * A ping during a refresh (or during the gap) gets one more refresh after it,
 * so the last change is never missed.
 */
export function coalesce(refresh: () => Promise<unknown>, gap = 2000) {
	let running = false;
	let again = false;
	let last = -Infinity;
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function run() {
		running = true;
		again = false;
		last = Date.now();
		try {
			await refresh();
		} catch {
			// The next ping (or the slow poll) tries again.
		} finally {
			running = false;
			if (again) ping();
		}
	}

	function ping() {
		if (running) {
			again = true;
			return;
		}
		if (timer) return;
		const wait = Math.max(0, last + gap - Date.now());
		timer = setTimeout(() => {
			timer = undefined;
			void run();
		}, wait);
	}

	return {
		ping,
		stop() {
			clearTimeout(timer);
			timer = undefined;
		}
	};
}
