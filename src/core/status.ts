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
