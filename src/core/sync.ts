import { allocatePath, allocateRenderedPath, renderFilename, renderNotePathTemplate } from "./filename";
import { recordingTimestamp, recordingTitle } from "./note";
import { templateUsesPlaceholder } from "./template";
import type { Recording } from "./types";

export interface ExistingNote {
	path: string;
	heypocketId: string;
	heypocketUpdated: string | null;
}

export interface ExistingIndexInput {
	/** Recording ids that the current sync run will look up. */
	wantedIds: string[];
	/** Notes already found by walking the configured notes folder. */
	scoped: ExistingNote[];
	/**
	 * Lists notes that carry a `heypocket_id` anywhere in the vault. It is called at most once,
	 * and only when at least one wanted id was not found in the notes folder.
	 */
	loadVaultWide: () => ExistingNote[];
}

/**
 * Index existing notes by recording id. The configured folder is read first. When a wanted id
 * is missing there, one vault-wide lookup by `heypocket_id` finds notes that were moved out of
 * the folder, or that were written under a previous Folder setting, so they are updated in place
 * and never duplicated. Vault-wide results only add ids the folder walk did not find.
 */
/**
 * Recording ids that the folder walk did not find. Callers that read notes asynchronously use
 * this to decide whether the single vault-wide lookup is needed at all.
 */
export function missingNoteIds(wantedIds: readonly string[], scoped: readonly ExistingNote[]): Set<string> {
	const found = new Set(scoped.map((note) => note.heypocketId.trim()));
	return new Set(wantedIds.map((id) => id.trim()).filter((id) => id !== "" && !found.has(id)));
}

export function indexExistingNotes(input: ExistingIndexInput): ExistingNote[] {
	const found = new Set(input.scoped.map((note) => note.heypocketId.trim()));
	const missing = new Set(input.wantedIds.map((id) => id.trim()).filter((id) => id !== "" && !found.has(id)));
	if (missing.size === 0) return input.scoped;
	const known = new Set(input.scoped.map((note) => note.path));
	const extra = input.loadVaultWide().filter((note) => missing.has(note.heypocketId.trim()) && !known.has(note.path));
	return [...input.scoped, ...extra];
}

export interface SyncPlanInput {
	recordings: Recording[];
	existing: ExistingNote[];
	folder: string;
	filenamePattern: string;
	/**
	 * When set, new notes use this template instead of `filenamePattern`.
	 * Tokens: `{{year}}`, `{{month}}`, `{{day}}`, `{{date}}`, `{{title}}`, `{{id}}`.
	 */
	notePathTemplate?: string;
	force: boolean;
	isPathTaken?: (path: string) => boolean;
}

export interface PlannedCreate {
	kind: "create";
	id: string;
	path: string;
	recording: Recording;
}

export interface PlannedUpdate {
	kind: "update";
	id: string;
	path: string;
	recording: Recording;
}

export interface PlannedSkip {
	kind: "skip";
	id: string;
	path: string;
}

export interface PlannedDuplicate {
	kind: "duplicate";
	id: string;
	paths: string[];
}

export interface SyncPlan {
	creates: PlannedCreate[];
	updates: PlannedUpdate[];
	skips: PlannedSkip[];
	duplicates: PlannedDuplicate[];
}

export interface FetchSelection {
	fetch: Recording[];
	unchanged: { id: string; path: string }[];
	duplicates: { id: string; paths: string[] }[];
}

/**
 * UTC calendar date for the list endpoint `start_date` filter.
 * `days <= 0` means no filter (all history). Otherwise the date is today UTC minus `days`.
 * The list API filters by recording date, so this window applies on every sync.
 */
export function lookbackStartDate(days: number, now: Date): string | undefined {
	if (!Number.isFinite(days) || days <= 0) return undefined;
	const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
	utc.setUTCDate(utc.getUTCDate() - Math.floor(days));
	return utc.toISOString().slice(0, 10);
}

/**
 * Decide which listed recordings need a detail request.
 * Unchanged `updated_at` values are skipped. Duplicate vault notes are reported
 * and not fetched.
 */
export function selectForFetch(listed: Recording[], existing: ExistingNote[], force: boolean): FetchSelection {
	const grouped = groupExisting(existing);
	const fetch: Recording[] = [];
	const unchanged: { id: string; path: string }[] = [];
	const duplicates: { id: string; paths: string[] }[] = [];

	for (const recording of dedupeRecordings(listed)) {
		const id = recording.id.trim();
		if (!id) continue;
		const notes = grouped.get(id) ?? [];
		if (notes.length > 1) {
			duplicates.push({ id, paths: notes.map((note) => note.path).sort() });
			continue;
		}
		const note = notes[0];
		if (
			!force &&
			note &&
			note.heypocketUpdated &&
			recording.updated_at &&
			note.heypocketUpdated === recording.updated_at
		) {
			unchanged.push({ id, path: note.path });
			continue;
		}
		fetch.push(recording);
	}

	return { fetch, unchanged, duplicates };
}

/**
 * Plan creates, in-place updates, skips, and duplicate reports.
 * Existing notes are matched by `heypocket_id` anywhere in the vault index,
 * so a renamed or moved note is updated at its current path.
 */
export function planSync(input: SyncPlanInput): SyncPlan {
	const grouped = groupExisting(input.existing);
	const taken = new Set(input.existing.map((note) => note.path));
	const isTaken = (path: string) => taken.has(path) || (input.isPathTaken?.(path) ?? false);
	const creates: PlannedCreate[] = [];
	const updates: PlannedUpdate[] = [];
	const skips: PlannedSkip[] = [];
	const duplicates: PlannedDuplicate[] = [];
	const seen = new Set<string>();

	for (const recording of dedupeRecordings(input.recordings)) {
		const id = recording.id.trim();
		if (!id || seen.has(id)) continue;
		seen.add(id);
		const notes = grouped.get(id) ?? [];
		if (notes.length > 1) {
			duplicates.push({ kind: "duplicate", id, paths: notes.map((note) => note.path).sort() });
			continue;
		}
		const note = notes[0];
		if (
			!input.force &&
			note &&
			note.heypocketUpdated &&
			recording.updated_at &&
			note.heypocketUpdated === recording.updated_at
		) {
			skips.push({ kind: "skip", id, path: note.path });
			continue;
		}
		if (note) {
			updates.push({ kind: "update", id, path: note.path, recording });
			continue;
		}
		const path =
			input.notePathTemplate !== undefined
				? allocateRenderedPath(
						renderNotePathTemplate(input.folder, input.notePathTemplate, {
							title: recordingTitle(recording),
							iso: recordingTimestamp(recording),
							id,
						}),
						id,
						isTaken,
					)
				: allocatePath(
						input.folder,
						renderFilename(input.filenamePattern, {
							title: recordingTitle(recording),
							iso: recordingTimestamp(recording),
						}),
						id,
						isTaken,
					);
		taken.add(path);
		creates.push({ kind: "create", id, path, recording });
	}

	return { creates, updates, skips, duplicates };
}

function groupExisting(existing: ExistingNote[]): Map<string, ExistingNote[]> {
	const grouped = new Map<string, ExistingNote[]>();
	for (const note of existing) {
		const id = note.heypocketId.trim();
		if (!id) continue;
		const list = grouped.get(id) ?? [];
		list.push(note);
		grouped.set(id, list);
	}
	return grouped;
}

function dedupeRecordings(listed: Recording[]): Recording[] {
	const byId = new Map<string, Recording>();
	const order: string[] = [];
	for (const recording of listed) {
		const id = recording.id?.trim();
		if (!id) continue;
		const previous = byId.get(id);
		if (!previous) {
			byId.set(id, { ...recording, id });
			order.push(id);
			continue;
		}
		const prevTime = previous.updated_at ?? "";
		const nextTime = recording.updated_at ?? "";
		if (nextTime >= prevTime) byId.set(id, { ...recording, id });
	}
	return order.map((id) => byId.get(id)).filter((item): item is Recording => item !== undefined);
}

export interface DetailFetchSettings {
	includeTranscript: boolean;
	enableMindMap: boolean;
	mindMapGraphLinks: boolean;
	/** Custom note template text. Empty or undefined means the built-in layout. */
	template?: string;
}

/**
 * True when the detail request must ask Pocket for the transcript block.
 * Pocket sends the speaker list only with the transcript, so People hubs, graph links, and the
 * {{people}} and {{transcript}} template placeholders all need it. Asking for it does not put
 * a Transcript section in the note. That stays controlled by the Include transcript setting.
 */
export function needsTranscriptDetail(settings: DetailFetchSettings): boolean {
	return (
		settings.includeTranscript ||
		settings.enableMindMap ||
		settings.mindMapGraphLinks ||
		templateUsesPlaceholder(settings.template, "transcript") ||
		templateUsesPlaceholder(settings.template, "people")
	);
}
