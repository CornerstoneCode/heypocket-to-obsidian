import { describe, expect, it } from "vitest";
import { PocketApiError, PocketClient, UNAVAILABLE_MESSAGE, pacingDelayMs, type HttpRequest, type HttpResponse } from "../src/core";

function json(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse {
	return { status, headers, body: JSON.stringify(body) };
}

const okList = (id: string, headers: Record<string, string> = {}) =>
	json(200, { success: true, data: [{ id, title: id }], pagination: { page: 1, has_more: false } }, headers);

function client(responses: HttpResponse[], now = () => 1_000_000) {
	const calls: HttpRequest[] = [];
	const delays: number[] = [];
	const instance = new PocketClient({
		apiKey: "pk_test",
		now,
		random: () => 1,
		request: (req) => {
			calls.push(req);
			const next = responses.shift();
			return next ? Promise.resolve(next) : Promise.reject(new Error("No scripted response left."));
		},
		sleep: (ms) => {
			delays.push(ms);
			return Promise.resolve();
		},
	});
	return { instance, calls, delays };
}

describe("retries for 502, 503, and 504", () => {
	it("retries a 504 with exponential backoff and then succeeds", async () => {
		const { instance, calls, delays } = client([json(504, {}), json(502, {}), okList("rec_1")]);
		const recordings = await instance.listRecordings();
		expect(recordings.map((item) => item.id)).toEqual(["rec_1"]);
		expect(calls).toHaveLength(3);
		expect(delays).toEqual([1000, 2000]);
	});

	it("respects Retry-After on a 503", async () => {
		const { instance, delays } = client([json(503, {}, { "Retry-After": "7" }), okList("rec_1")]);
		await instance.listRecordings();
		expect(delays).toEqual([7000]);
	});

	it("shows the plain unavailable message after the last attempt", async () => {
		const { instance, calls } = client([json(504, {}), json(504, {}), json(504, {}), json(504, {}), json(504, {})]);
		const error = await instance.listRecordings().catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(PocketApiError);
		expect((error as PocketApiError).message).toBe("HeyPocket is temporarily unavailable. Try again in a few minutes.");
		expect((error as PocketApiError).message).toBe(UNAVAILABLE_MESSAGE);
		expect((error as PocketApiError).status).toBe(504);
		expect(calls).toHaveLength(5);
	});

	it("does not retry a 500 or a 401", async () => {
		const first = client([json(500, { success: false, error: "boom" })]);
		await expect(first.instance.listRecordings()).rejects.toThrow("boom");
		expect(first.calls).toHaveLength(1);
		const second = client([json(401, {})]);
		await expect(second.instance.listRecordings()).rejects.toThrow("Pocket rejected the API key.");
		expect(second.calls).toHaveLength(1);
	});

	it("retries Test connection on a 504 and reports the plain message when it persists", async () => {
		const ok = client([json(504, {}), json(200, { success: true, data: [], pagination: { total: 4 } })]);
		await expect(ok.instance.probeConnection()).resolves.toMatchObject({ total: 4 });
		expect(ok.calls).toHaveLength(2);
		const down = client([json(503, {}), json(503, {}), json(503, {}), json(503, {}), json(503, {})]);
		await expect(down.instance.probeConnection()).rejects.toThrow(UNAVAILABLE_MESSAGE);
		expect(down.calls).toHaveLength(5);
	});
});

describe("rate limit pacing", () => {
	it("waits until the reset when two or fewer requests remain", async () => {
		const now = 1_800_000_000_000;
		const reset = String(now / 1000 + 20);
		const { instance, delays, calls } = client(
			[
				json(200, { success: true, data: [{ id: "a" }], pagination: { has_more: true } }, { "x-ratelimit-remaining": "2", "x-ratelimit-reset": reset }),
				okList("b", { "x-ratelimit-remaining": "40", "x-ratelimit-reset": reset }),
			],
			() => now,
		);
		await instance.listRecordings({ limit: 1 });
		expect(calls).toHaveLength(2);
		expect(delays).toEqual([20_000]);
	});

	it("does not wait while plenty of requests remain", async () => {
		const { instance, delays } = client([
			json(200, { success: true, data: [{ id: "a" }], pagination: { has_more: true } }, { "x-ratelimit-remaining": "3", "x-ratelimit-reset": "9999999999" }),
			okList("b"),
		]);
		await instance.listRecordings({ limit: 1 });
		expect(delays).toEqual([]);
	});

	it("caps the pause at 60 seconds and falls back to one second without a reset header", () => {
		const now = 1_000_000;
		expect(pacingDelayMs({ "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "99999999999" }, now)).toBe(60_000);
		expect(pacingDelayMs({ "x-ratelimit-remaining": "1" }, now)).toBe(1000);
		expect(pacingDelayMs({ "x-ratelimit-remaining": "5" }, now)).toBe(0);
		expect(pacingDelayMs({}, now)).toBe(0);
	});

	it("keeps requests sequential", async () => {
		let inFlight = 0;
		let maxInFlight = 0;
		const instance = new PocketClient({
			apiKey: "pk_test",
			sleep: () => Promise.resolve(),
			request: async (req) => {
				inFlight += 1;
				maxInFlight = Math.max(maxInFlight, inFlight);
				await Promise.resolve();
				inFlight -= 1;
				if (req.url.includes("/public/recordings?")) {
					return json(200, { success: true, data: [{ id: "a" }, { id: "b" }], pagination: { has_more: false } });
				}
				return json(200, { success: true, data: { id: "x" } });
			},
		});
		const list = await instance.listRecordings();
		for (const item of list) await instance.getRecording(item.id, { includeTranscript: false });
		expect(maxInFlight).toBe(1);
	});
});

describe("test connection message when Pocket is down", () => {
	it("says HeyPocket is temporarily unavailable for 502, 503, and 504", async () => {
		const { connectionFailureMessage, PocketApiError: ApiError, UNAVAILABLE_MESSAGE: unavailable } = await import("../src/core");
		for (const status of [502, 503, 504]) expect(connectionFailureMessage(new ApiError("x", status))).toBe(unavailable);
		expect(connectionFailureMessage(new ApiError("x", 401))).toContain("rejected the API key");
	});
});
