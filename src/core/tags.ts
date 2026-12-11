import { pocketTagNames } from "./note";
import type { Recording } from "./types";

/** Comma-separated tag names, trimmed, de-duplicated, compared without case. */
export function parseTagFilter(value: string): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const part of value.split(",")) {
		const tag = part.trim().toLowerCase();
		if (!tag || seen.has(tag)) continue;
		seen.add(tag);
		result.push(tag);
	}
	return result;
}

/**
 * Exclude wins. An empty include list keeps every recording that is not excluded.
 * A recording with no tags fails a non-empty include list.
 */
export function recordingMatchesTagFilter(recording: Recording, includeRaw: string, excludeRaw: string): boolean {
	const include = parseTagFilter(includeRaw);
	const exclude = parseTagFilter(excludeRaw);
	const names = new Set(pocketTagNames(recording).map((name) => name.toLowerCase()));
	if (exclude.some((tag) => names.has(tag))) return false;
	if (include.length === 0) return true;
	return include.some((tag) => names.has(tag));
}
