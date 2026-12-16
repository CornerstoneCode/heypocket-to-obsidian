import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	PocketClient,
	RATE_LIMITED_MESSAGE,
	SyncCancelledError,
	UNAVAILABLE_MESSAGE,
	isAuthError,
	isDeferrable,
	waitNoticeText,
	type HttpRequest,
	type HttpResponse,
	type WaitEvent,
} from "../src/core";

/**
 * Rate limit and outage handling with the real sleep on fake timers, so every wait is measured in
 * simulated milliseconds and nothing really pauses.
 */

const ok = (id = "rec_1"): HttpResponse => ({
	status: 200,
	headers: {},
	body: JSON.stringify({ success: true, data: { id, title: id } }),
});
const limited = (headers: Record<string, string> = {}): HttpResponse => ({
	status: 429,
	headers,
	body: JSON.stringify({ success: false, error: "slow down", error_code: "rate_limited" }),
});
const down = (status: number, headers: Record<string, string> = {}): HttpResponse => ({ status, headers, body: "{}" });

function setup(responses: HttpResponse[], options: { budget?: number; signal?: AbortSignal; random?: () => number; maxAttempts?: number } = {}) {
	const calls: HttpRequest[] = [];
	const events: WaitEvent[] = [];
	const client = new PocketClient({
		apiKey: "pk_test",
		random: options.random ?? (() => 1),
		...(options.budget !== undefined ? { waitBudgetMs: options.budget } : {}),
		...(options.signal ? { signal: options.signal } : {}),
		...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
		onWait: (event) => events.push(event),
		request: (req) => {
			calls.push(req);
			const next = responses.shift();
			return next ? Promise.resolve(next) : Promise.reject(new Error("No scripted response left."));
		},
	});
	return { client, calls, events };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date("2026-02-18T12:00:00.000Z"));
	vi.stubGlobal("window", globalThis);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("429 waits the time Pocket names", () => {
	it("waits Retry-After seconds, then resumes the same request", async () => {
		const { client, calls, events } = setup([limited({ "Retry-After": "12" }), ok("rec_9")]);
		let result = "";
		const pending = client.getRecording("rec_9", { includeTranscript: false }).then((recording) => {
			result = recording.id;
		});
		await vi.advanceTimersByTimeAsync(11_999);
		expect(calls).toHaveLength(1);
		expect(result).toBe("");
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(calls).toHaveLength(2);
		expect(calls[1]?.url).toBe(calls[0]?.url);
		expect(result).toBe("rec_9");
		expect(events).toEqual([{ ms: 12_000, kind: "rate-limit", status: 429 }]);
	});

	it("waits until an HTTP date in Retry-After", async () => {
		const { client, calls } = setup([limited({ "Retry-After": "Wed, 18 Feb 2026 12:00:20 GMT" }), ok()]);
		const pending = client.getRecording("rec_1", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(19_999);
		expect(calls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(calls).toHaveLength(2);
	});

	it("waits until x-ratelimit-reset when there is no Retry-After", async () => {
		const reset = String(Date.now() / 1000 + 8);
		const { client, calls } = setup([limited({ "x-ratelimit-reset": reset }), ok()]);
		const pending = client.getRecording("rec_1", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(7999);
		expect(calls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(calls).toHaveLength(2);
	});

	it("never turns Retry-After 0 into a tight loop", async () => {
		const { client, calls } = setup([limited({ "Retry-After": "0" }), ok()]);
		const pending = client.getRecording("rec_1", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(999);
		expect(calls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(calls).toHaveLength(2);
	});

	it("waits longer than a minute when Pocket asks for it, instead of retrying early", async () => {
		const { client, calls } = setup([limited({ "Retry-After": "150" }), ok()]);
		const pending = client.getRecording("rec_1", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(149_999);
		expect(calls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(calls).toHaveLength(2);
	});
});

describe("429 without a named wait backs off with jitter", () => {
	it("doubles from one second, between half and all of each step", async () => {
		const { client, events } = setup([limited(), limited(), limited(), ok()], { random: () => 0.5 });
		const pending = client.getRecording("rec_1", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(60_000);
		await pending;
		expect(events.map((event) => event.ms)).toEqual([750, 1500, 3000]);
	});

	it("keeps going through repeated 429s and still finishes", async () => {
		const { client, calls } = setup([limited({ "Retry-After": "2" }), limited({ "Retry-After": "2" }), limited({ "Retry-After": "2" }), ok()]);
		const pending = client.getRecording("rec_1", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(6000);
		await pending;
		expect(calls).toHaveLength(4);
	});

	it("gives up on a header-less 429 after eight tries with a retryable, plain message", async () => {
		const { client, calls } = setup(Array.from({ length: 8 }, () => limited()));
		const pending = client.getRecording("rec_1", { includeTranscript: false }).catch((error: unknown) => error);
		await vi.advanceTimersByTimeAsync(600_000);
		const error = await pending;
		expect(calls).toHaveLength(8);
		expect(error).toMatchObject({ status: 429, message: RATE_LIMITED_MESSAGE, retryable: true });
		expect(isDeferrable(error)).toBe(true);
		expect(isAuthError(error)).toBe(false);
	});
});

describe("503 and other outages", () => {
	it("honors Retry-After on a 503", async () => {
		const { client, calls, events } = setup([down(503, { "Retry-After": "30" }), ok()]);
		const pending = client.getRecording("rec_1", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(29_999);
		expect(calls).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(events).toEqual([{ ms: 30_000, kind: "unavailable", status: 503 }]);
	});

	it("backs off on a header-less 503 and reports the plain message after five tries", async () => {
		const { client, calls } = setup(Array.from({ length: 5 }, () => down(503)));
		const pending = client.getRecording("rec_1", { includeTranscript: false }).catch((error: unknown) => error);
		await vi.advanceTimersByTimeAsync(600_000);
		const error = await pending;
		expect(calls).toHaveLength(5);
		expect(error).toMatchObject({ status: 503, message: UNAVAILABLE_MESSAGE, retryable: true });
	});
});

describe("wait budget", () => {
	it("stops at once when Pocket asks for more than the budget left, without sleeping", async () => {
		const { client, calls, events } = setup([limited({ "Retry-After": "900" })], { budget: 600_000 });
		const error = await client.getRecording("rec_1", { includeTranscript: false }).catch((caught: unknown) => caught);
		expect(error).toMatchObject({ status: 429, message: RATE_LIMITED_MESSAGE, retryable: true });
		expect(calls).toHaveLength(1);
		expect(events).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("spends one budget across requests, then stops", async () => {
		const { client, calls } = setup([limited({ "Retry-After": "40" }), ok("a"), limited({ "Retry-After": "40" })], { budget: 60_000 });
		const first = client.getRecording("a", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(40_000);
		await first;
		const error = await client.getRecording("b", { includeTranscript: false }).catch((caught: unknown) => caught);
		expect(error).toMatchObject({ status: 429, retryable: true });
		expect(calls).toHaveLength(3);
	});

	it("keeps retrying a scheduled sync far longer than a manual one", async () => {
		const { client, calls } = setup([...Array.from({ length: 20 }, () => limited({ "Retry-After": "60" })), ok()], { budget: 30 * 60_000 });
		const pending = client.getRecording("rec_1", { includeTranscript: false });
		await vi.advanceTimersByTimeAsync(20 * 60_000);
		await pending;
		expect(calls).toHaveLength(21);
	});
});

describe("auth errors stop at once", () => {
	it("does not retry a 401 or a 403, and says so plainly", async () => {
		for (const status of [401, 403]) {
			const { client, calls, events } = setup([{ status, headers: {}, body: JSON.stringify({ success: false, error: "Nope" }) }]);
			const error = await client.getRecording("rec_1", { includeTranscript: false }).catch((caught: unknown) => caught);
			expect(isAuthError(error), String(status)).toBe(true);
			expect(isDeferrable(error)).toBe(false);
			expect(calls).toHaveLength(1);
			expect(events).toEqual([]);
		}
	});

	it("gives a 403 without a body a clear message", async () => {
		const { client } = setup([{ status: 403, headers: {}, body: "" }]);
		await expect(client.getRecording("rec_1", { includeTranscript: false })).rejects.toThrow(/denied access/);
	});
});

describe("cancelling a wait", () => {
	it("ends a wait when the plugin unloads, clears the timer, and sends nothing more", async () => {
		const controller = new AbortController();
		const { client, calls } = setup([limited({ "Retry-After": "120" }), ok()], { signal: controller.signal });
		const pending = client.getRecording("rec_1", { includeTranscript: false }).catch((error: unknown) => error);
		await vi.advanceTimersByTimeAsync(5000);
		expect(vi.getTimerCount()).toBe(1);
		controller.abort();
		const error = await pending;
		expect(error).toBeInstanceOf(SyncCancelledError);
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(200_000);
		expect(calls).toHaveLength(1);
	});

	it("does not start a request after the signal aborted", async () => {
		const controller = new AbortController();
		controller.abort();
		const { client, calls } = setup([ok()], { signal: controller.signal });
		await expect(client.getRecording("rec_1", { includeTranscript: false })).rejects.toBeInstanceOf(SyncCancelledError);
		expect(calls).toHaveLength(0);
	});
});

describe("Test connection", () => {
	it("waits out a short 429, then reports the count", async () => {
		const { client, calls } = setup([limited({ "Retry-After": "4" }), { status: 200, headers: {}, body: JSON.stringify({ success: true, data: [], pagination: { total: 3 } }) }]);
		const pending = client.probeConnection();
		await vi.advanceTimersByTimeAsync(4000);
		await expect(pending).resolves.toMatchObject({ total: 3 });
		expect(calls).toHaveLength(2);
	});
});

describe("wait notices", () => {
	it("are calm, skip short waits, and use no long dashes", () => {
		expect(waitNoticeText({ ms: 4000, kind: "rate-limit" })).toBeNull();
		expect(waitNoticeText({ ms: 45_000, kind: "rate-limit" })).toBe("HeyPocket asked us to slow down, resuming in 45s.");
		expect(waitNoticeText({ ms: 150_000, kind: "pacing" })).toBe("HeyPocket asked us to slow down, resuming in 3 min.");
		expect(waitNoticeText({ ms: 20_000, kind: "unavailable" })).toBe("HeyPocket is temporarily unavailable, trying again in 20s.");
		for (const kind of ["rate-limit", "unavailable", "network", "pacing"] as const) {
			expect(waitNoticeText({ ms: 20_000, kind }) ?? "").not.toMatch(/[\u2013\u2014]/);
		}
		expect(RATE_LIMITED_MESSAGE).not.toMatch(/[\u2013\u2014]/);
	});
});
