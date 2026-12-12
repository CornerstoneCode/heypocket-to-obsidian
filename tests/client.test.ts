import { afterEach, describe, expect, it, vi } from "vitest";
import { PocketApiError, PocketClient, defaultSleep, retryDelayMs, type HttpRequest, type HttpResponse } from "../src/core";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse {
	return {
		status,
		headers,
		body: JSON.stringify(body),
	};
}

function scripted(responses: Array<HttpResponse | Error>): { request: (req: HttpRequest) => Promise<HttpResponse>; calls: HttpRequest[] } {
	const calls: HttpRequest[] = [];
	return {
		calls,
		request: (req) => {
			calls.push(req);
			const next = responses.shift();
			if (!next) return Promise.reject(new Error("No scripted response left."));
			if (next instanceof Error) return Promise.reject(next);
			return Promise.resolve(next);
		},
	};
}

describe("Pocket API client", () => {
	it("pages through recordings with the documented query and stops when has_more is false", async () => {
		const delays: number[] = [];
		const { request, calls } = scripted([
			jsonResponse(200, {
				success: true,
				data: [{ id: "rec_1", title: "One", updated_at: "2026-01-02T00:00:00.000Z" }],
				pagination: { page: 1, limit: 100, total: 2, total_pages: 2, has_more: true },
			}),
			jsonResponse(200, {
				success: true,
				data: [{ id: "rec_2", title: "Two", updated_at: "2026-01-03T00:00:00.000Z" }],
				pagination: { page: 2, limit: 100, total: 2, total_pages: 2, has_more: false },
			}),
		]);
		const client = new PocketClient({
			apiKey: "pk_test",
			request,
			sleep: (ms) => {
				delays.push(ms);
				return Promise.resolve();
			},
		});

		const recordings = await client.listRecordings({ startDate: "2026-01-01", limit: 500 });
		expect(recordings.map((item) => item.id)).toEqual(["rec_1", "rec_2"]);
		expect(delays).toEqual([]);
		expect(calls).toHaveLength(2);

		const first = new URL(calls[0]?.url ?? "");
		const second = new URL(calls[1]?.url ?? "");
		expect(`${first.origin}${first.pathname}`).toBe("https://public.heypocketai.com/api/v1/public/recordings");
		expect(first.searchParams.get("page")).toBe("1");
		expect(first.searchParams.get("limit")).toBe("100");
		expect(first.searchParams.get("start_date")).toBe("2026-01-01");
		expect(second.searchParams.get("page")).toBe("2");
		expect(calls[0]?.headers["Authorization"]).toBe("Bearer pk_test");
		expect(calls[0]?.headers["Accept"]).toBe("application/json");
		expect(calls[0]?.method).toBe("GET");
	});

	it("stops when a page is empty even if has_more is true", async () => {
		const { request, calls } = scripted([
			jsonResponse(200, {
				success: true,
				data: [],
				pagination: { page: 1, limit: 100, has_more: true },
			}),
		]);
		const client = new PocketClient({ apiKey: "pk_test", request, sleep: () => Promise.resolve() });
		await expect(client.listRecordings()).resolves.toEqual([]);
		expect(calls).toHaveLength(1);
	});

	it("backs off on 429 using Retry-After and then continues", async () => {
		const delays: number[] = [];
		const { request, calls } = scripted([
			jsonResponse(429, { success: false, error: "slow down", error_code: "rate_limited" }, { "Retry-After": "2" }),
			jsonResponse(200, {
				success: true,
				data: [{ id: "rec_1" }],
				pagination: { has_more: false, page: 1, limit: 100 },
			}),
		]);
		const client = new PocketClient({
			apiKey: "pk_test",
			request,
			sleep: (ms) => {
				delays.push(ms);
				return Promise.resolve();
			},
		});
		const recordings = await client.listRecordings();
		expect(recordings.map((item) => item.id)).toEqual(["rec_1"]);
		expect(delays).toEqual([2000]);
		expect(calls).toHaveLength(2);
	});

	it("uses exponential delay when Retry-After is absent and gives up after the last 429", async () => {
		const delays: number[] = [];
		const { request } = scripted([
			jsonResponse(429, { error: "slow down", error_code: "rate_limited" }),
			jsonResponse(429, { error: "slow down", error_code: "rate_limited" }),
		]);
		const client = new PocketClient({
			apiKey: "pk_test",
			request,
			maxAttempts: 2,
			sleep: (ms) => {
				delays.push(ms);
				return Promise.resolve();
			},
		});
		await expect(client.listRecordings()).rejects.toMatchObject({
			name: "PocketApiError",
			status: 429,
			message: "slow down (rate_limited)",
		});
		expect(delays).toEqual([1000]);
	});

	it("retries a network failure and does not put the API key in the error", async () => {
		const { request, calls } = scripted([
			new Error("socket hang up pk_test"),
			jsonResponse(200, { success: true, data: [], pagination: { has_more: false } }),
		]);
		const client = new PocketClient({
			apiKey: "pk_test",
			request,
			sleep: () => Promise.resolve(),
		});
		await expect(client.listRecordings()).resolves.toEqual([]);
		expect(calls).toHaveLength(2);

		const failing = new PocketClient({
			apiKey: "pk_test",
			request: () => Promise.reject(new Error("socket hang up pk_test")),
			maxAttempts: 1,
			sleep: () => Promise.resolve(),
		});
		await expect(failing.listRecordings()).rejects.toThrow(/Network error: socket hang up/);
	});

	it("does not retry a 401 and keeps the key out of the message", async () => {
		const { request, calls } = scripted([jsonResponse(401, { error: "Unauthorized", error_code: "unauthorized" })]);
		const client = new PocketClient({ apiKey: "pk_test", request, sleep: () => Promise.resolve() });
		let caught: unknown;
		try {
			await client.listRecordings();
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(PocketApiError);
		expect((caught as Error).message).toBe("Unauthorized (unauthorized)");
		expect((caught as Error).message).not.toContain("pk_test");
		expect(calls).toHaveLength(1);
	});

	it("loads one recording with the documented include flags", async () => {
		const { request, calls } = scripted([
			jsonResponse(200, {
				success: true,
				data: { id: "rec_abc123", title: "Team Standup", summarizations: null, transcript: { segments: [] } },
			}),
		]);
		const client = new PocketClient({ apiKey: "pk_test", request, sleep: () => Promise.resolve() });
		const recording = await client.getRecording("rec a/b", { includeTranscript: false });
		expect(recording.id).toBe("rec_abc123");
		const url = new URL(calls[0]?.url ?? "");
		expect(`${url.origin}${url.pathname}`).toBe("https://public.heypocketai.com/api/v1/public/recordings/rec%20a%2Fb");
		expect(url.searchParams.get("include_transcript")).toBe("false");
		expect(url.searchParams.get("include_summarizations")).toBe("true");
	});

	it("rejects a failed success flag and non-JSON bodies", async () => {
		const failed = new PocketClient({
			apiKey: "pk_test",
			request: () => Promise.resolve(jsonResponse(200, { success: false, error: "nope", error_code: "bad_request" })),
			sleep: () => Promise.resolve(),
		});
		await expect(failed.listRecordings()).rejects.toThrow("nope (bad_request)");

		const broken = new PocketClient({
			apiKey: "pk_test",
			request: () => Promise.resolve({ status: 200, headers: {}, body: "not-json" }),
			sleep: () => Promise.resolve(),
		});
		await expect(broken.listRecordings()).rejects.toThrow(/non-JSON/);
	});
});

describe("retry delay", () => {
	const now = Date.parse("2026-02-18T12:00:00.000Z");

	it("reads Retry-After seconds and HTTP dates, otherwise backs off", () => {
		expect(retryDelayMs({ "Retry-After": "2" }, 0, now)).toBe(2000);
		expect(retryDelayMs({ "retry-after": "Wed, 18 Feb 2026 12:00:05 GMT" }, 0, now)).toBe(5000);
		expect(retryDelayMs({}, 0, now)).toBe(1000);
		expect(retryDelayMs({}, 3, now)).toBe(8000);
	});

	it("uses x-ratelimit-reset seconds when Retry-After is absent", () => {
		const reset = String(now / 1000 + 4);
		expect(retryDelayMs({ "x-ratelimit-reset": reset }, 0, now)).toBe(4000);
		expect(retryDelayMs({ "X-RateLimit-Reset": reset }, 0, now)).toBe(4000);
	});

	it("caps a far-future reset and does not wait when the reset is already past", () => {
		expect(retryDelayMs({ "x-ratelimit-reset": String(now / 1000 + 3600) }, 0, now)).toBe(60_000);
		expect(retryDelayMs({ "x-ratelimit-reset": String(now / 1000 - 30) }, 4, now)).toBe(0);
	});

	it("prefers a usable Retry-After over x-ratelimit-reset", () => {
		const reset = String(now / 1000 + 30);
		expect(retryDelayMs({ "Retry-After": "2", "x-ratelimit-reset": reset }, 0, now)).toBe(2000);
	});

	it("falls back to x-ratelimit-reset when Retry-After is not a delay, then to backoff", () => {
		const reset = String(now / 1000 + 4);
		expect(retryDelayMs({ "Retry-After": "soon", "x-ratelimit-reset": reset }, 0, now)).toBe(4000);
		expect(retryDelayMs({ "x-ratelimit-reset": "soon" }, 1, now)).toBe(2000);
	});
});

describe("429 reset header", () => {
	it("waits until x-ratelimit-reset when a 429 has no Retry-After", async () => {
		const now = Date.parse("2026-02-18T12:00:00.000Z");
		const reset = String(now / 1000 + 4);
		const delays: number[] = [];
		const { request, calls } = scripted([
			jsonResponse(
				429,
				{ success: false, error: "slow down" },
				{
					"x-ratelimit-limit": "50",
					"x-ratelimit-remaining": "0",
					"x-ratelimit-reset": reset,
				},
			),
			jsonResponse(200, {
				success: true,
				data: [{ id: "rec_1" }],
				pagination: { has_more: false },
			}),
		]);
		const client = new PocketClient({
			apiKey: "pk_test",
			request,
			now: () => now,
			sleep: (ms) => {
				delays.push(ms);
				return Promise.resolve();
			},
		});
		const recordings = await client.listRecordings();
		expect(recordings.map((item) => item.id)).toEqual(["rec_1"]);
		expect(delays).toEqual([4000]);
		expect(calls).toHaveLength(2);
	});
});

describe("connection probe", () => {
	it("requests one recording and reports the total and rate limit headers", async () => {
		const { request, calls } = scripted([
			jsonResponse(
				200,
				{
					success: true,
					data: [{ id: "rec_1", title: "One" }],
					pagination: { page: 1, limit: 1, total: 42, has_more: true },
				},
				{ "X-RateLimit-Remaining": "98", "X-RateLimit-Limit": "100" },
			),
		]);
		const client = new PocketClient({ apiKey: "pk_test", request, sleep: () => Promise.resolve() });
		await expect(client.probeConnection()).resolves.toEqual({ total: 42, remaining: "98", limit: "100" });
		expect(calls).toHaveLength(1);
		const url = new URL(calls[0]?.url ?? "");
		expect(url.pathname).toBe("/api/v1/public/recordings");
		expect(url.searchParams.get("limit")).toBe("1");
		expect(url.searchParams.get("page")).toBe("1");
	});

	it("does not retry a network error or a rejected key", async () => {
		const network = scripted([new Error("offline"), jsonResponse(200, { success: true, data: [] })]);
		const client = new PocketClient({
			apiKey: "pk_test",
			request: network.request,
			sleep: () => Promise.resolve(),
			maxAttempts: 5,
		});
		await expect(client.probeConnection()).rejects.toMatchObject({ message: "Network error: offline" });
		expect(network.calls).toHaveLength(1);

		const rejected = scripted([jsonResponse(401, { success: false, error: "bad key" })]);
		const rejectedClient = new PocketClient({ apiKey: "pk_bad", request: rejected.request });
		await expect(rejectedClient.probeConnection()).rejects.toMatchObject({ status: 401 });
		expect(rejected.calls).toHaveLength(1);
	});
});

describe("default sleep", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("uses window.setTimeout when a window exists", async () => {
		const setTimeoutSpy = vi.fn((handler: () => void, _ms?: number) => {
			handler();
			return 1;
		});
		vi.stubGlobal("window", { setTimeout: setTimeoutSpy });
		await defaultSleep(25);
		expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
		expect(setTimeoutSpy.mock.calls[0]?.[1]).toBe(25);
	});

	it("waits for the delay before it resolves", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("window", globalThis);
		let done = false;
		const pending = defaultSleep(1000).then(() => {
			done = true;
		});
		await vi.advanceTimersByTimeAsync(999);
		expect(done).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(done).toBe(true);
	});
});
