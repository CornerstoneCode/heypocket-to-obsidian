import { recordingDate } from "./note";
import { lookbackStartDate } from "./sync";
import type { Recording } from "./types";

/**
 * Smart sync filters: a date range for backfill and a minimum duration.
 * Both run before any detail request, so filtered recordings cost no API calls
 * beyond the list request, and notes already in the vault are never touched.
 */

export const SYNC_DATE_RANGES = [
	"all",
	"last_7_days",
	"last_30_days",
	"last_90_days",
	"custom_days",
	"since_date",
] as const;

export type SyncDateRange = (typeof SYNC_DATE_RANGES)[number];

export const SYNC_DATE_RANGE_LABELS: Record<SyncDateRange, string> = {
	all: "All time",
	last_7_days: "Last 7 days",
	last_30_days: "Last 30 days",
	last_90_days: "Last 90 days",
	custom_days: "Custom number of days",
	since_date: "Since a date",
};

const PRESET_DAYS: Partial<Record<SyncDateRange, number>> = {
	last_7_days: 7,
	last_30_days: 30,
	last_90_days: 90,
};

export interface DateRangeSettings {
	dateRange: SyncDateRange;
	/** Used when `dateRange` is `custom_days`. 0 means all history. */
	lookbackDays: number;
	/** `YYYY-MM-DD`, used when `dateRange` is `since_date`. */
	sinceDate: string;
}

export interface RecordingFilterOptions {
	/** Seconds. 0 keeps every recording. */
	minDurationSeconds: number;
	/** `YYYY-MM-DD`. Recordings dated before this UTC day are left out. */
	startDate?: string;
}

export interface RecordingFilterResult {
	kept: Recording[];
	tooShort: Recording[];
	outOfRange: Recording[];
}

export function isSyncDateRange(value: unknown): value is SyncDateRange {
	return typeof value === "string" && (SYNC_DATE_RANGES as readonly string[]).includes(value);
}

/**
 * Map a saved 1.2.x lookback value onto the date range setting,
 * so an upgrade keeps the same window.
 */
export function dateRangeFromLookbackDays(days: number): SyncDateRange {
	if (!Number.isFinite(days) || days <= 0) return "all";
	if (days === 7) return "last_7_days";
	if (days === 30) return "last_30_days";
	if (days === 90) return "last_90_days";
	return "custom_days";
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoCalendarDate(value: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(Date.UTC(year, month - 1, day));
	return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** A valid YYYY-MM-DD string, or an empty string. */
export function normalizeSinceDate(value: unknown): string {
	if (typeof value !== "string") return "";
	const trimmed = value.trim();
	return isIsoCalendarDate(trimmed) ? trimmed : "";
}

/**
 * UTC start date for the list request, or undefined for all history.
 * A `since_date` range without a valid date falls back to all history.
 */
export function resolveSyncStartDate(settings: DateRangeSettings, now: Date): string | undefined {
	const preset = PRESET_DAYS[settings.dateRange];
	if (preset !== undefined) return lookbackStartDate(preset, now);
	if (settings.dateRange === "custom_days") return lookbackStartDate(settings.lookbackDays, now);
	if (settings.dateRange === "since_date") {
		const since = normalizeSinceDate(settings.sinceDate);
		return since || undefined;
	}
	return undefined;
}

/** True when a minimum is set and the recording has a known duration below it. */
export function isBelowMinimumDuration(recording: Recording, minDurationSeconds: number): boolean {
	if (!Number.isFinite(minDurationSeconds) || minDurationSeconds <= 0) return false;
	const duration = recording.duration;
	if (typeof duration !== "number" || !Number.isFinite(duration)) return false;
	return duration < minDurationSeconds;
}

/** True when the recording has a known UTC date before the start date. Undated recordings are kept. */
export function isBeforeStartDate(recording: Recording, startDate: string | undefined): boolean {
	if (!startDate) return false;
	const date = recordingDate(recording);
	if (!date) return false;
	return date < startDate;
}

/**
 * Split recordings into those to sync and those the filters leave out.
 * The date check is a local safety net. Pocket already filters the list by `start_date`.
 */
export function filterRecordings(recordings: readonly Recording[], options: RecordingFilterOptions): RecordingFilterResult {
	const kept: Recording[] = [];
	const tooShort: Recording[] = [];
	const outOfRange: Recording[] = [];
	for (const recording of recordings) {
		if (isBeforeStartDate(recording, options.startDate)) {
			outOfRange.push(recording);
			continue;
		}
		if (isBelowMinimumDuration(recording, options.minDurationSeconds)) {
			tooShort.push(recording);
			continue;
		}
		kept.push(recording);
	}
	return { kept, tooShort, outOfRange };
}
