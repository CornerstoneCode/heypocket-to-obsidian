import { describe, expect, it } from "vitest";
import {
	SYNC_DATE_RANGES,
	SYNC_DATE_RANGE_LABELS,
	dateRangeFromLookbackDays,
	filterRecordings,
	isBeforeStartDate,
	isBelowMinimumDuration,
	isIsoCalendarDate,
	isSyncDateRange,
	normalizeSinceDate,
	resolveSyncStartDate,
	type Recording,
} from "../src/core";

const now = new Date("2026-12-12T15:00:00.000Z");

function rec(id: string, partial: Partial<Recording> = {}): Recording {
	return { id, recording_at: "2026-12-01T10:00:00.000Z", duration: 600, ...partial };
}

describe("date range", () => {
	it("resolves each range to a UTC start date", () => {
		const settings = { lookbackDays: 14, sinceDate: "2026-06-01" };
		expect(resolveSyncStartDate({ ...settings, dateRange: "all" }, now)).toBeUndefined();
		expect(resolveSyncStartDate({ ...settings, dateRange: "last_7_days" }, now)).toBe("2026-12-05");
		expect(resolveSyncStartDate({ ...settings, dateRange: "last_30_days" }, now)).toBe("2026-11-12");
		expect(resolveSyncStartDate({ ...settings, dateRange: "last_90_days" }, now)).toBe("2026-09-13");
		expect(resolveSyncStartDate({ ...settings, dateRange: "custom_days" }, now)).toBe("2026-11-28");
		expect(resolveSyncStartDate({ ...settings, dateRange: "custom_days", lookbackDays: 0 }, now)).toBeUndefined();
		expect(resolveSyncStartDate({ ...settings, dateRange: "since_date" }, now)).toBe("2026-06-01");
	});

	it("falls back to all history when the since date is missing or invalid", () => {
		expect(resolveSyncStartDate({ dateRange: "since_date", lookbackDays: 30, sinceDate: "" }, now)).toBeUndefined();
		expect(resolveSyncStartDate({ dateRange: "since_date", lookbackDays: 30, sinceDate: "June 1" }, now)).toBeUndefined();
	});

	it("maps a 1.2.x lookback value to the matching range", () => {
		expect(dateRangeFromLookbackDays(0)).toBe("all");
		expect(dateRangeFromLookbackDays(7)).toBe("last_7_days");
		expect(dateRangeFromLookbackDays(30)).toBe("last_30_days");
		expect(dateRangeFromLookbackDays(90)).toBe("last_90_days");
		expect(dateRangeFromLookbackDays(12)).toBe("custom_days");
		expect(dateRangeFromLookbackDays(Number.NaN)).toBe("all");
	});

	it("validates range names and calendar dates", () => {
		for (const range of SYNC_DATE_RANGES) {
			expect(isSyncDateRange(range)).toBe(true);
			expect(SYNC_DATE_RANGE_LABELS[range].length).toBeGreaterThan(0);
		}
		expect(isSyncDateRange("forever")).toBe(false);
		expect(isSyncDateRange(30)).toBe(false);
		expect(isIsoCalendarDate("2024-02-29")).toBe(true);
		expect(isIsoCalendarDate("2026-02-29")).toBe(false);
		expect(isIsoCalendarDate("2026-13-01")).toBe(false);
		expect(isIsoCalendarDate("2026-1-01")).toBe(false);
		expect(normalizeSinceDate(" 2026-03-01 ")).toBe("2026-03-01");
		expect(normalizeSinceDate("2026-02-30")).toBe("");
		expect(normalizeSinceDate(null)).toBe("");
	});
});

describe("recording filters", () => {
	it("leaves out short recordings only when a minimum is set and the duration is known", () => {
		expect(isBelowMinimumDuration(rec("a", { duration: 9 }), 10)).toBe(true);
		expect(isBelowMinimumDuration(rec("a", { duration: 10 }), 10)).toBe(false);
		expect(isBelowMinimumDuration(rec("a", { duration: 9 }), 0)).toBe(false);
		expect(isBelowMinimumDuration(rec("a", { duration: undefined }), 10)).toBe(false);
	});

	it("leaves out recordings dated before the start date and keeps undated ones", () => {
		expect(isBeforeStartDate(rec("a", { recording_at: "2026-11-30T23:59:00.000Z" }), "2026-12-01")).toBe(true);
		expect(isBeforeStartDate(rec("a", { recording_at: "2026-12-01T00:00:00.000Z" }), "2026-12-01")).toBe(false);
		expect(isBeforeStartDate(rec("a", { recording_at: undefined, created_at: undefined }), "2026-12-01")).toBe(false);
		expect(isBeforeStartDate(rec("a"), undefined)).toBe(false);
	});

	it("splits recordings into kept, too short, and out of range without throwing", () => {
		const result = filterRecordings(
			[
				rec("keep"),
				rec("pocket", { duration: 4 }),
				rec("old", { recording_at: "2025-01-01T00:00:00.000Z" }),
				rec("old-and-short", { recording_at: "2025-01-01T00:00:00.000Z", duration: 2 }),
				rec("unknown", { duration: undefined }),
			],
			{ minDurationSeconds: 10, startDate: "2026-11-01" },
		);
		expect(result.kept.map((item) => item.id)).toEqual(["keep", "unknown"]);
		expect(result.tooShort.map((item) => item.id)).toEqual(["pocket"]);
		expect(result.outOfRange.map((item) => item.id)).toEqual(["old", "old-and-short"]);
	});

	it("keeps everything with default filters", () => {
		const all = [rec("a", { duration: 1 }), rec("b", { recording_at: "2001-01-01T00:00:00.000Z" })];
		expect(filterRecordings(all, { minDurationSeconds: 0 }).kept).toHaveLength(2);
	});
});
