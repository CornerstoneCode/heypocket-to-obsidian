export type SyncStatusKind = "idle" | "syncing" | "synced" | "failed";

export function formatStatusBar(kind: SyncStatusKind, at?: Date): string {
	if (kind === "syncing") return "HeyPocket: syncing...";
	if (kind === "failed") return "HeyPocket: sync failed";
	if (kind === "synced") return `HeyPocket: synced ${formatClock(at ?? new Date())}`;
	return "HeyPocket";
}

/** Local time as `8:30 AM`. */
export function formatClock(date: Date): string {
	const hours24 = date.getHours();
	const minutes = String(date.getMinutes()).padStart(2, "0");
	const suffix = hours24 >= 12 ? "PM" : "AM";
	const hours = hours24 % 12 || 12;
	return `${hours}:${minutes} ${suffix}`;
}

export interface SyncSummaryInput {
	created: number;
	updated: number;
	/** Recordings already up to date, so nothing was written. */
	skipped: number;
	skippedShort: number;
	skippedOutOfRange: number;
	minDurationSeconds: number;
	duplicates: number;
	errors: number;
}

/**
 * The sync completion notice, for example
 * "HeyPocket Sync: synced 12 recordings (12 new, 3 unchanged)."
 */
export function formatSyncSummary(result: SyncSummaryInput): string {
	const synced = result.created + result.updated;
	const details: string[] = [];
	if (result.created > 0) details.push(`${result.created} new`);
	if (result.updated > 0) details.push(`${result.updated} updated`);
	if (result.skipped > 0) details.push(`${result.skipped} unchanged`);
	if (result.skippedShort > 0) details.push(`${result.skippedShort} shorter than ${result.minDurationSeconds}s left out`);
	if (result.skippedOutOfRange > 0) details.push(`${result.skippedOutOfRange} outside the date range left out`);
	if (result.duplicates > 0) details.push(`${result.duplicates} ${result.duplicates === 1 ? "duplicate id" : "duplicate ids"} left unchanged`);
	if (result.errors > 0) details.push(`${result.errors} ${result.errors === 1 ? "error" : "errors"}`);
	const headline = synced > 0
		? `synced ${synced} ${synced === 1 ? "recording" : "recordings"}`
		: result.errors > 0
			? "finished with errors"
			: "everything is up to date";
	const suffix = details.length > 0 ? ` (${details.join(", ")})` : "";
	return `HeyPocket Sync: ${headline}${suffix}.`;
}
