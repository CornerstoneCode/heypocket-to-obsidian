import { UNAVAILABLE_MESSAGE } from "./client";

export interface ConnectionProbe {
	total: number | null;
	remaining: string | null;
	limit: string | null;
}

export function connectionSuccessMessage(probe: ConnectionProbe): string {
	const parts = ["HeyPocket connected."];
	if (probe.total !== null) {
		const noun = probe.total === 1 ? "recording" : "recordings";
		parts.push(`${formatCount(probe.total)} ${noun}.`);
	}
	const quota = rateLimitText(probe.remaining, probe.limit);
	if (quota) parts.push(quota);
	return parts.join(" ");
}

export function connectionFailureMessage(error: unknown): string {
	const status = readStatus(error);
	if (status === 401) return "HeyPocket could not connect. Pocket rejected the API key.";
	if (status === 429) return "HeyPocket could not connect. Pocket rate limit reached. Try again later.";
	if (status === 502 || status === 503 || status === 504) return UNAVAILABLE_MESSAGE;
	const message = error instanceof Error ? error.message.trim() : "";
	if (message.toLowerCase().startsWith("network error") || status === undefined) {
		if (status === undefined) return "HeyPocket could not connect. Check your network and try again.";
	}
	if (status !== undefined) return `HeyPocket could not connect. Pocket request failed (${status}).`;
	return "HeyPocket could not connect. Check your network and try again.";
}

function rateLimitText(remaining: string | null, limit: string | null): string | null {
	if (remaining && limit) return `Rate limit remaining: ${remaining}/${limit}.`;
	if (remaining) return `Rate limit remaining: ${remaining}.`;
	return null;
}

function formatCount(total: number): string {
	return Number.isInteger(total) ? String(total) : String(total);
}

function readStatus(error: unknown): number | undefined {
	if (!error || typeof error !== "object" || !("status" in error)) return undefined;
	const status = (error as { status?: unknown }).status;
	return typeof status === "number" ? status : undefined;
}
