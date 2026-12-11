import { sanitizeFilename } from "./filename";

/** Folder used when a speaker has no alias. Mind map links point here instead of a second copy of a mapped note. */
export const PEOPLE_HUB_ROOT = "HeyPocket/Mind Map/People";

const RAW_SPEAKER = /^SPEAKER_(\d+)$/i;

export interface SpeakerAlias {
	pocketName: string;
	notePath: string;
}

export interface ResolvedSpeaker {
	displayName: string;
	/** Vault path without a .md extension. */
	linkPath: string;
	aliased: boolean;
}

export interface TranscriptSpeakerInput {
	speaker?: string;
	speakerName?: string;
}

/**
 * One mapping per line: `Pocket name = vault note`.
 * Blank lines are ignored. A line without `=` is ignored. Later lines win.
 */
export function parseSpeakerAliases(text: string): SpeakerAlias[] {
	const byName = new Map<string, SpeakerAlias>();
	for (const line of text.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const splitAt = trimmed.indexOf("=");
		if (splitAt <= 0) continue;
		const pocketName = collapseSpace(trimmed.slice(0, splitAt));
		const notePath = cleanNotePath(trimmed.slice(splitAt + 1));
		if (!pocketName || !notePath) continue;
		byName.set(aliasKey(pocketName), { pocketName, notePath });
	}
	return [...byName.values()];
}

/** `SPEAKER_00` becomes `Speaker 1`. Any other label is returned unchanged. */
export function formatRawSpeakerLabel(label: string): string {
	const match = RAW_SPEAKER.exec(label.trim());
	const digits = match?.[1];
	if (digits === undefined) return label.trim();
	const index = Number(digits);
	if (!Number.isSafeInteger(index) || index < 0) return label.trim();
	return `Speaker ${index + 1}`;
}

export function resolveSpeaker(label: string, aliases: readonly SpeakerAlias[]): ResolvedSpeaker {
	const trimmed = label.trim();
	const formatted = formatRawSpeakerLabel(trimmed);
	const alias = findAlias(trimmed, aliases) ?? findAlias(formatted, aliases);
	if (alias) {
		return {
			displayName: pathBasename(alias.notePath),
			linkPath: alias.notePath,
			aliased: true,
		};
	}
	const displayName = formatted || "Speaker";
	return {
		displayName,
		linkPath: `${PEOPLE_HUB_ROOT}/${sanitizeFilename(displayName)}`,
		aliased: false,
	};
}

/**
 * Prefer a Pocket display name, then the raw speaker id.
 * An alias on either one wins over the generated Speaker N label.
 */
export function resolveTranscriptSpeaker(
	segment: TranscriptSpeakerInput,
	aliases: readonly SpeakerAlias[],
): ResolvedSpeaker | null {
	const named = segment.speakerName?.trim() ?? "";
	const raw = segment.speaker?.trim() ?? "";
	const alias = (named ? findAlias(named, aliases) : undefined) ?? (raw ? findAlias(raw, aliases) : undefined);
	if (alias) {
		return {
			displayName: pathBasename(alias.notePath),
			linkPath: alias.notePath,
			aliased: true,
		};
	}
	const primary = named || raw;
	if (!primary) return null;
	const formatted = formatRawSpeakerLabel(primary);
	const formattedAlias = findAlias(formatted, aliases);
	if (formattedAlias) {
		return {
			displayName: pathBasename(formattedAlias.notePath),
			linkPath: formattedAlias.notePath,
			aliased: true,
		};
	}
	return {
		displayName: formatted,
		linkPath: `${PEOPLE_HUB_ROOT}/${sanitizeFilename(formatted)}`,
		aliased: false,
	};
}

/** Wikilink used by a mind map. Mapped speakers open the vault note. Others use the people hub. */
export function speakerWikilink(resolved: ResolvedSpeaker): string {
	const base = pathBasename(resolved.linkPath);
	if (base === resolved.displayName) return `[[${resolved.linkPath}]]`;
	return `[[${resolved.linkPath}|${escapeWikiLabel(resolved.displayName)}]]`;
}

function findAlias(label: string, aliases: readonly SpeakerAlias[]): SpeakerAlias | undefined {
	const key = aliasKey(label);
	if (!key) return undefined;
	return aliases.find((alias) => aliasKey(alias.pocketName) === key);
}

function aliasKey(value: string): string {
	return collapseSpace(value).toLowerCase();
}

function collapseSpace(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

function cleanNotePath(value: string): string | null {
	const normalized = value.trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/\.md$/i, "");
	const segments = normalized
		.split("/")
		.map((segment) => sanitizeFilename(segment))
		.filter((segment) => segment.length > 0 && segment !== "." && segment !== "..");
	if (segments.length === 0) return null;
	return segments.join("/");
}

function pathBasename(path: string): string {
	const parts = path.split("/");
	return parts[parts.length - 1] ?? path;
}

function escapeWikiLabel(value: string): string {
	return value.replace(/[\]|#]/g, " ").replace(/\s+/g, " ").trim() || "Untitled";
}
