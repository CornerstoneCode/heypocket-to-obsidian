import { describe, expect, it } from "vitest";
import { connectionFailureMessage, connectionSuccessMessage, formatClock, formatStatusBar, PocketApiError } from "../src/core";

describe("status bar text", () => {
	it("uses a short local time", () => {
		expect(formatClock(new Date(2026, 1, 17, 8, 30))).toBe("8:30 AM");
		expect(formatClock(new Date(2026, 1, 17, 0, 5))).toBe("12:05 AM");
		expect(formatClock(new Date(2026, 1, 17, 15, 0))).toBe("3:00 PM");
		expect(formatStatusBar("synced", new Date(2026, 1, 17, 8, 30))).toBe("HeyPocket: synced 8:30 AM");
		expect(formatStatusBar("syncing")).toBe("HeyPocket: syncing...");
		expect(formatStatusBar("failed")).toBe("HeyPocket: sync failed");
		expect(formatStatusBar("idle")).toBe("HeyPocket");
	});
});

describe("connection notice", () => {
	it("includes the recording count and the remaining quota when Pocket sends them", () => {
		expect(connectionSuccessMessage({ total: 128, remaining: "98", limit: "100" })).toBe(
			"HeyPocket connected. 128 recordings. Rate limit remaining: 98/100.",
		);
		expect(connectionSuccessMessage({ total: 1, remaining: null, limit: null })).toBe(
			"HeyPocket connected. 1 recording.",
		);
		expect(connectionSuccessMessage({ total: null, remaining: null, limit: null })).toBe("HeyPocket connected.");
	});

	it("explains a rejected key, a rate limit, and a network failure", () => {
		expect(connectionFailureMessage(new PocketApiError("Pocket rejected the API key.", 401))).toBe(
			"HeyPocket could not connect. Pocket rejected the API key.",
		);
		expect(connectionFailureMessage(new PocketApiError("Pocket rate limit reached.", 429, undefined, true))).toBe(
			"HeyPocket could not connect. Pocket rate limit reached. Try again later.",
		);
		expect(connectionFailureMessage(new PocketApiError("Network error: offline"))).toBe(
			"HeyPocket could not connect. Check your network and try again.",
		);
		expect(connectionFailureMessage(new PocketApiError("Pocket request failed (500).", 500))).toBe(
			"HeyPocket could not connect. Pocket request failed (500).",
		);
	});
});
