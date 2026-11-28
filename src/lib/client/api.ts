/** Sends JSON to one of the app's endpoints and returns its JSON answer, or throws its message. */
export async function postJson<T>(url: string, body: unknown): Promise<T> {
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json' },
		body: JSON.stringify(body)
	});
	if (!response.ok) {
		let message = `Something went wrong (${response.status}).`;
		try {
			message = ((await response.json()) as { message?: string }).message ?? message;
		} catch {
			// Not JSON: keep the generic message.
		}
		throw new Error(message);
	}
	return response.json() as Promise<T>;
}
