import { Notice, TFile, TFolder, normalizePath, requestUrl, requireApiVersion, type App } from "obsidian";
import {
	DEFAULT_MIND_MAP_FOLDER,
	buildLinkContext,
	buildPersonFocusCanvas,
	isDecisionsNote,
	normalizeThreadRules,
	parseIgnoreTerms,
	personFocusCanvasPath,
	replaceConnectionsSection,
	serializeMindMapCanvas,
	type LinkContext,
	type ThreadRules,
	DEFAULT_WAIT_BUDGET_MS,
	PocketApiError,
	NoteIndex,
	PocketClient,
	SyncCancelledError,
	isAuthError,
	isDeferrable,
	waitNoticeText,
	type WaitEvent,
	connectionFailureMessage,
	connectionSuccessMessage,
	needsTranscriptDetail,
	filterRecordings,
	formatSyncSummary,
	hasCustomTemplate,
	mergeMindMapEntries,
	mergeNote,
	mindMapEntryFromNote,
	mindMapEntryFromRecording,
	withoutCheckedActionItems,
	parseSpeakerAliases,
	isGeneratedOnlyHub,
	refreshHubFile,
	planMindMapFiles,
	noteNeedsWrite,
	planSync,
	readNoteIdentity,
	recordingMatchesTagFilter,
	renderNewNote,
	resolveSyncStartDate,
	selectForFetch,
	shouldWriteCanvas,
	type ExistingNote,
	type HttpRequest,
	type HttpResponse,
	type MindMapEntry,
	type MindMapHubWrite,
	type NoteRenderOptions,
	type Recording,
	type SpeakerAlias,
	type SyncDateRange,
} from "./core";
import { filesInFolder, markdownFilesInFolder } from "./vault-scope";
import { linkRecordingsIntoDailyNotes, writeActionItemsRollup, writeBasesView, type DailyLinkInput } from "./vault-features";

export interface VaultSyncSettings {
	apiKey: string;
	folder: string;
	filenamePattern: string;
	notePathTemplate: string;
	includeTranscript: boolean;
	includeActionItems: boolean;
	lookbackDays: number;
	dateRange: SyncDateRange;
	sinceDate: string;
	minDurationSeconds: number;
	noteTemplate: string;
	includeTags: string;
	excludeTags: string;
	linkDailyNotes: boolean;
	dailyNotesHeading: string;
	dailyNotesFolder: string;
	enableBasesView: boolean;
	enableActionItemsRollup: boolean;
	actionItemsRollupPath: string;
	useTasksDueDateFormat: boolean;
	speakerAliases: string;
	enableMindMap: boolean;
	mindMapFolder: string;
	mindMapGraphLinks: boolean;
	mindMapCanvas: boolean;
	mindMapRecentDays: number;
	ownerName: string;
	threadMinRecordings: number;
	maxThreads: number;
	threadIgnoreTerms: string;
}

export interface VaultSyncResult {
	ok: boolean;
	created: number;
	updated: number;
	/** Notes that were already identical, so nothing was written. */
	unchanged: number;
	/** Recordings shorter than the minimum duration. */
	skippedShort: number;
	/** Recordings dated before the date range. */
	skippedOutOfRange: number;
	errors: string[];
}

export interface MindMapApplyResult {
	hubsCreated: number;
	/** Old generated notes moved to the trash. */
	hubsRetired: number;
	/** Recording notes whose Connections section changed. */
	notesRelinked: number;
	canvasWritten: boolean;
	errors: string[];
}

export interface VaultSyncOptions {
	force: boolean;
	reason: "manual" | "startup" | "interval";
	now?: Date;
	/**
	 * Where each recording note was last seen, for finding a note that was moved out of the notes
	 * folder. The plugin keeps it current from rename and delete events and saves it with its data.
	 */
	noteIndex?: NoteIndex;
	/** Aborting cancels a wait on HeyPocket and ends the sync without writing anything more. */
	signal?: AbortSignal;
}

const DEFAULT_FOLDER = "HeyPocket";
const DEFAULT_PATTERN = "YYYY-MM-DD Title";

/**
 * Obsidian adapter. HTTP goes through requestUrl so the plugin works on mobile.
 * Core planning and markdown rendering stay free of Obsidian imports.
 */
export async function probePocketConnection(apiKey: string, signal?: AbortSignal): Promise<string> {
	const client = new PocketClient({
		apiKey,
		request: (request) => obsidianRequest(request),
		// A button press should not wait long, so Test connection retries for at most half a minute.
		waitBudgetMs: TEST_CONNECTION_WAIT_BUDGET_MS,
		...(signal ? { signal } : {}),
		onWait: waitNotifier("manual"),
	});
	try {
		return connectionSuccessMessage(await client.probeConnection());
	} catch (error) {
		if (error instanceof SyncCancelledError) return "HeyPocket connection test was cancelled.";
		return connectionFailureMessage(error);
	}
}

const TEST_CONNECTION_WAIT_BUDGET_MS = 30_000;
/** A background sync may wait out a long rate limit, since nobody is watching it. A sync you started waits less. */
export const BACKGROUND_WAIT_BUDGET_MS = 30 * 60_000;

/**
 * Tells the user about a pause, calmly. A sync you started shows every pause of five seconds or
 * more. A background sync shows only its first rate limit pause, and never the pacing pauses.
 */
export function waitNotifier(reason: VaultSyncOptions["reason"]): (event: WaitEvent) => void {
	let shown = false;
	return (event) => {
		if (reason !== "manual" && (shown || event.kind === "pacing")) return;
		const text = waitNoticeText(event);
		if (!text) return;
		shown = true;
		new Notice(text);
	};
}

export async function runVaultSync(app: App, settings: VaultSyncSettings, options: VaultSyncOptions): Promise<VaultSyncResult> {
	const apiKey = settings.apiKey.trim();
	const folder = settings.folder.trim() || DEFAULT_FOLDER;
	const filenamePattern = settings.filenamePattern.trim() || DEFAULT_PATTERN;
	const client = new PocketClient({
		apiKey,
		request: (request) => obsidianRequest(request),
		waitBudgetMs: options.reason === "manual" ? DEFAULT_WAIT_BUDGET_MS : BACKGROUND_WAIT_BUDGET_MS,
		...(options.signal ? { signal: options.signal } : {}),
		onWait: waitNotifier(options.reason),
	});
	const startDate = resolveSyncStartDate(
		{ dateRange: settings.dateRange, lookbackDays: settings.lookbackDays, sinceDate: settings.sinceDate },
		options.now ?? new Date(),
	);
	const empty = { created: 0, updated: 0, unchanged: 0, skippedShort: 0, skippedOutOfRange: 0 };

	let listed: Recording[];
	try {
		listed = await client.listRecordings({ startDate, limit: 100 });
	} catch (error) {
		if (error instanceof SyncCancelledError) return { ok: false, ...empty, errors: [] };
		const message = redact(errorMessage(error), apiKey);
		new Notice(`HeyPocket sync failed: ${message}`);
		return { ok: false, ...empty, errors: [message] };
	}

	const tagged = listed.filter((recording) =>
		recordingMatchesTagFilter(recording, settings.includeTags, settings.excludeTags),
	);
	const filterOptions = { minDurationSeconds: settings.minDurationSeconds, startDate };
	const listFilter = filterRecordings(tagged, filterOptions);
	const shortIds = new Set(listFilter.tooShort.map((item) => item.id));
	const outOfRangeIds = new Set(listFilter.outOfRange.map((item) => item.id));
	const visible = listFilter.kept;
	const wantedIds = visible.map((recording) => recording.id);
	const noteIndex = options.noteIndex ?? new NoteIndex();
	const scopedNotes = await indexNotes(markdownFilesInFolder(app, folder), app);
	for (const note of scopedNotes) noteIndex.set(note.heypocketId, note.path);
	// A note moved out of the notes folder is found by its remembered path, never by listing the vault.
	const movedNotes = await notesFromIndex(app, noteIndex, wantedIds, scopedNotes);
	const existing = [...scopedNotes, ...movedNotes];
	const selection = selectForFetch(visible, existing, options.force);
	const fetched: Recording[] = [];
	const errors: string[] = [];
	const template = hasCustomTemplate(settings.noteTemplate) ? settings.noteTemplate : undefined;
	// Pocket returns the speaker list only with the transcript. Mind map hubs need it, so ask for it
	// even when the note itself leaves the Transcript section out.
	const includeTranscript = needsTranscriptDetail({
		includeTranscript: settings.includeTranscript,
		enableMindMap: settings.enableMindMap,
		mindMapGraphLinks: settings.mindMapGraphLinks,
		template,
	});

	// A 429 or a temporary outage is waited out inside the client. If the wait budget runs out, the
	// recordings already fetched are still written below, the rest wait for the next sync, and
	// nothing is duplicated, because a recording that already has a note is matched by its id.
	for (const [index, item] of selection.fetch.entries()) {
		try {
			fetched.push(await client.getRecording(item.id, { includeTranscript }));
		} catch (error) {
			if (error instanceof SyncCancelledError) return { ok: false, ...empty, errors: [] };
			const message = redact(errorMessage(error), apiKey);
			if (isAuthError(error)) {
				errors.push(message);
				break;
			}
			if (isDeferrable(error)) {
				const waiting = selection.fetch.length - index;
				errors.push(`${message} ${waiting} ${waiting === 1 ? "recording is" : "recordings are"} waiting for the next sync.`);
				break;
			}
			errors.push(`${item.id}: ${message}`);
		}
	}

	// The list response may omit duration. Check the detail response as well.
	const detailFilter = filterRecordings(fetched, filterOptions);
	for (const item of detailFilter.tooShort) shortIds.add(item.id);
	for (const item of detailFilter.outOfRange) outOfRangeIds.add(item.id);
	const detailed = detailFilter.kept;

	const plan = planSync({
		recordings: detailed,
		existing,
		folder,
		filenamePattern,
		notePathTemplate: settings.notePathTemplate,
		force: options.force,
		isPathTaken: (path) => app.vault.getAbstractFileByPath(normalizePath(path)) !== null,
	});

	let created = 0;
	let updated = 0;
	let unchanged = 0;
	const aliases = parseSpeakerAliases(settings.speakerAliases);
	const mindMapFolder = normalizePath(settings.mindMapFolder.trim() || DEFAULT_MIND_MAP_FOLDER) || DEFAULT_MIND_MAP_FOLDER;
	const graphLinks = settings.enableMindMap && settings.mindMapGraphLinks;
	const entryOptions = {
		speakerAliases: aliases,
		includeActionItems: settings.includeActionItems,
		tasksDueDate: settings.useTasksDueDateFormat,
		ownerName: settings.ownerName,
	};
	// People and threads are picked across the whole vault before any note is written, so each
	// note's Connections section matches the hubs from the first write and later syncs change nothing.
	let context: LinkContext | undefined;
	if (graphLinks) {
		try {
			const scanned = await readMindMapEntries(app, folder, aliases);
			const incoming: MindMapEntry[] = [];
			for (const action of [...plan.creates, ...plan.updates]) {
				incoming.push(await syncedMindMapEntry(app, action.recording, normalizePath(action.path), entryOptions));
			}
			context = buildLinkContext(mergeMindMapEntries(scanned, incoming), {
				ownerName: settings.ownerName,
				threadRules: threadRulesFrom(settings),
				speakerAliases: aliases,
			}).context;
		} catch (error) {
			errors.push(`Mind map: ${errorMessage(error)}`);
		}
	}
	const renderOptions: NoteRenderOptions = {
		includeTranscript: settings.includeTranscript,
		includeActionItems: settings.includeActionItems,
		tasksDueDate: settings.useTasksDueDateFormat,
		speakerAliases: aliases,
		ownerName: settings.ownerName,
		...(graphLinks ? { mindMap: { folder: mindMapFolder, graphLinks: true, ...(context ? { context } : {}) } } : {}),
		...(template ? { template } : {}),
	};
	const linked: DailyLinkInput[] = [];
	const freshEntries: MindMapEntry[] = [];

	for (const action of plan.creates) {
		try {
			const path = normalizePath(action.path);
			const outcome = await createNoteSafely(app, path, action.recording, renderOptions);
			if (outcome === "created") created += 1;
			else if (outcome === "updated") updated += 1;
			else unchanged += 1;
			noteIndex.set(action.recording.id, path);
			linked.push({ path, recording: action.recording });
			if (settings.enableMindMap) freshEntries.push(await syncedMindMapEntry(app, action.recording, path, entryOptions));
		} catch (error) {
			errors.push(`${action.id}: ${redact(errorMessage(error), apiKey)}`);
		}
	}

	for (const action of plan.updates) {
		const file = app.vault.getAbstractFileByPath(action.path);
		if (!(file instanceof TFile)) {
			errors.push(`${action.id}: note is missing at ${action.path}.`);
			continue;
		}
		try {
			if (await mergeIfChanged(app, file, action.recording, renderOptions)) updated += 1;
			else unchanged += 1;
			noteIndex.set(action.recording.id, file.path);
			linked.push({ path: action.path, recording: action.recording });
			if (settings.enableMindMap) freshEntries.push(await syncedMindMapEntry(app, action.recording, file.path, entryOptions));
		} catch (error) {
			errors.push(`${action.id}: ${redact(errorMessage(error), apiKey)}`);
		}
	}

	for (const skip of [...selection.unchanged, ...plan.skips]) {
		const recording = visible.find((item) => item.id === skip.id) ?? detailed.find((item) => item.id === skip.id);
		if (!recording) continue;
		linked.push({ path: skip.path, recording });
	}

	errors.push(
		...(await linkRecordingsIntoDailyNotes(
			app,
			{
				enabled: settings.linkDailyNotes,
				heading: settings.dailyNotesHeading,
				folderOverride: settings.dailyNotesFolder,
			},
			linked,
		)),
	);
	errors.push(...(await writeBasesView(app, folder, settings.enableBasesView, graphLinks)));
	errors.push(...(await writeActionItemsRollup(app, settings.actionItemsRollupPath, settings.enableActionItemsRollup, folder)));

	if (settings.enableMindMap) {
		const mindMap = await applyMindMap(app, { ...settings, mindMapFolder }, freshEntries);
		errors.push(...mindMap.errors.map((message) => redact(message, apiKey)));
	}

	const duplicates = uniqueDuplicates([...selection.duplicates, ...plan.duplicates]);
	const skipped = selection.unchanged.length + plan.skips.length + unchanged;
	const skippedShort = shortIds.size;
	const skippedOutOfRange = outOfRangeIds.size;
	reportSync(
		{
			created,
			updated,
			skipped,
			skippedShort,
			skippedOutOfRange,
			minDurationSeconds: settings.minDurationSeconds,
			duplicates,
			errors,
		},
		options.reason,
	);
	return { ok: errors.length === 0, created, updated, unchanged, skippedShort, skippedOutOfRange, errors };
}

/**
 * Create a note without ever making a second copy of a recording.
 * Another device may have written this exact path through Obsidian Sync or
 * iCloud after the vault was indexed. When the file at the path already holds
 * the same `heypocket_id`, it is merged in place instead, and identical content
 * is not written again, so sync services see no change and make no conflict copy.
 */
async function createNoteSafely(
	app: App,
	path: string,
	recording: Recording,
	renderOptions: NoteRenderOptions,
): Promise<"created" | "updated" | "unchanged"> {
	const adopt = async (): Promise<"updated" | "unchanged" | null> => {
		const existing = app.vault.getAbstractFileByPath(path);
		if (!(existing instanceof TFile)) return null;
		const identity = readNoteIdentity(await app.vault.read(existing));
		if (identity?.heypocketId !== recording.id.trim()) return null;
		return (await mergeIfChanged(app, existing, recording, renderOptions)) ? "updated" : "unchanged";
	};

	const early = await adopt();
	if (early) return early;
	if (app.vault.getAbstractFileByPath(path)) {
		throw new Error(`Cannot create ${path} because another file is already there.`);
	}
	await ensureFolder(app, parentFolder(path));
	try {
		await app.vault.create(path, renderNewNote(recording, renderOptions));
		return "created";
	} catch (error) {
		const late = await adopt();
		if (late) return late;
		throw error;
	}
}

/**
 * Merge a recording into an existing note only when the result differs.
 * The merge runs again inside vault.process on the latest file text, so an
 * edit that lands between the read and the write is not lost.
 */
async function mergeIfChanged(app: App, file: TFile, recording: Recording, renderOptions: NoteRenderOptions): Promise<boolean> {
	const current = await app.vault.read(file);
	if (!noteNeedsWrite(current, mergeNote(current, recording, renderOptions))) return false;
	await app.vault.process(file, (data) => mergeNote(data, recording, renderOptions));
	return true;
}

/**
 * Hub entry for a recording that was just synced. Items you checked off in the note stay off
 * person hubs, even while Pocket still reports them as open, so hubs, the rollup, and a
 * later Rebuild HeyPocket Mind Map all agree.
 */
async function syncedMindMapEntry(
	app: App,
	recording: Recording,
	path: string,
	options: Parameters<typeof mindMapEntryFromRecording>[2],
): Promise<MindMapEntry> {
	const entry = mindMapEntryFromRecording(recording, path, options);
	if (!entry.actionItems || entry.actionItems.length === 0) return entry;
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) return entry;
	const actionItems = withoutCheckedActionItems(entry.actionItems, await app.vault.read(file));
	if (actionItems.length === entry.actionItems.length) return entry;
	const next: MindMapEntry = { ...entry, actionItems };
	if (actionItems.length === 0) delete next.actionItems;
	return next;
}

/**
 * Refresh hub notes and the canvas from the vault.
 * Canvas output is a normal file write. It does not call the core Canvas plugin,
 * so a vault with that plugin turned off still syncs.
 */
export async function applyMindMap(
	app: App,
	settings: MindMapSettings,
	fresh: MindMapEntry[],
): Promise<MindMapApplyResult> {
	const empty = { hubsCreated: 0, hubsRetired: 0, notesRelinked: 0, canvasWritten: false, errors: [] as string[] };
	if (!settings.enableMindMap) return empty;
	if (!settings.mindMapGraphLinks && !settings.mindMapCanvas) return empty;

	const folder = normalizePath(settings.mindMapFolder.trim() || DEFAULT_MIND_MAP_FOLDER) || DEFAULT_MIND_MAP_FOLDER;
	const aliases = parseSpeakerAliases(settings.speakerAliases);
	let scanned: MindMapEntry[] = [];
	try {
		scanned = await readMindMapEntries(app, (settings.folder ?? "").trim() || DEFAULT_FOLDER, aliases);
	} catch (error) {
		return { ...empty, errors: [`Mind map: ${errorMessage(error)}`] };
	}
	const entries = mergeMindMapEntries(scanned, fresh);
	const plan = planMindMapFiles({
		entries,
		folder,
		graphLinks: settings.mindMapGraphLinks,
		canvas: settings.mindMapCanvas,
		existingPaths: filesInFolder(app, folder).map((file) => file.path),
		speakerAliases: aliases,
		ownerName: settings.ownerName,
		threadRules: threadRulesFrom(settings),
		recentDays: settings.mindMapRecentDays,
	});

	let hubsCreated = 0;
	let hubsRetired = 0;
	let notesRelinked = 0;
	const errors: string[] = [];
	for (const hub of plan.hubs) {
		const path = normalizePath(hub.path);
		if (!path || app.vault.getAbstractFileByPath(path)) continue;
		try {
			await ensureFolder(app, parentFolder(path));
			await app.vault.create(path, hub.body);
			hubsCreated += 1;
		} catch (error) {
			errors.push(`Mind map: ${errorMessage(error)}`);
		}
	}
	for (const hub of plan.hubRefreshes) {
		try {
			await refreshHub(app, hub, false);
		} catch (error) {
			errors.push(`Mind map: ${errorMessage(error)}`);
		}
	}
	// A person behind a speaker alias gets the hub inside their own note, never a second note.
	for (const hub of plan.profileNotes) {
		const path = normalizePath(hub.path);
		if (!path) continue;
		try {
			const existing = app.vault.getAbstractFileByPath(path);
			if (existing instanceof TFile) {
				await refreshHub(app, hub, true);
			} else if (!existing) {
				await ensureFolder(app, parentFolder(path));
				await app.vault.create(path, hub.body);
				hubsCreated += 1;
			}
		} catch (error) {
			errors.push(`Mind map: ${errorMessage(error)}`);
		}
	}
	// A generated hub replaced by an alias note goes to the trash only when you never wrote in it.
	for (const retired of plan.retiredHubs) {
		const existing = app.vault.getAbstractFileByPath(normalizePath(retired));
		if (!(existing instanceof TFile)) continue;
		try {
			if (!isGeneratedOnlyHub(await app.vault.read(existing))) continue;
			// Respect the user's "Deleted files" preference.
			if (requireApiVersion("1.6.6")) await app.fileManager.trashFile(existing);
			hubsRetired += 1;
		} catch (error) {
			errors.push(`Mind map: ${errorMessage(error)}`);
		}
	}
	// Each recording note's Connections section follows the vault-wide people and threads.
	// Only a section that differs is written, so an upgrade rewrites each note once.
	for (const item of plan.connections) {
		const file = app.vault.getAbstractFileByPath(normalizePath(item.path));
		if (!(file instanceof TFile)) continue;
		try {
			const current = await app.vault.read(file);
			const next = replaceConnectionsSection(current, item.section);
			if (next === null || next === current) continue;
			await app.vault.process(file, (data) => replaceConnectionsSection(data, item.section) ?? data);
			notesRelinked += 1;
		} catch (error) {
			errors.push(`Mind map: ${errorMessage(error)}`);
		}
	}
	// The Decisions note is replaced only while it is still the one this plugin wrote.
	if (settings.mindMapGraphLinks || settings.mindMapCanvas) {
		const path = normalizePath(plan.decisionsPath);
		try {
			const existing = app.vault.getAbstractFileByPath(path);
			if (existing instanceof TFile) {
				const current = await app.vault.read(existing);
				if (isDecisionsNote(current) && current !== plan.decisionsBody) await app.vault.modify(existing, plan.decisionsBody);
			} else if (!existing) {
				await ensureFolder(app, parentFolder(path));
				await app.vault.create(path, plan.decisionsBody);
			}
		} catch (error) {
			errors.push(`Mind map: ${errorMessage(error)}`);
		}
	}

	let canvasWritten = false;
	if (plan.canvasPath && plan.canvasBody) {
		const path = normalizePath(plan.canvasPath);
		try {
			const existing = app.vault.getAbstractFileByPath(path);
			if (existing instanceof TFile) {
				const current = await app.vault.read(existing);
				if (shouldWriteCanvas(current, plan.canvasBody)) {
					await app.vault.modify(existing, plan.canvasBody);
					canvasWritten = true;
				}
			} else if (!existing) {
				await ensureFolder(app, parentFolder(path));
				await app.vault.create(path, plan.canvasBody);
				canvasWritten = true;
			} else {
				errors.push(`Mind map: cannot write the canvas because ${path} is not a file.`);
			}
		} catch (error) {
			errors.push(`Mind map: ${errorMessage(error)}`);
		}
	}

	return { hubsCreated, hubsRetired, notesRelinked, canvasWritten, errors };
}

export type MindMapSettings = Pick<
	VaultSyncSettings,
	| "enableMindMap"
	| "mindMapFolder"
	| "mindMapGraphLinks"
	| "mindMapCanvas"
	| "mindMapRecentDays"
	| "speakerAliases"
	| "ownerName"
	| "threadMinRecordings"
	| "maxThreads"
	| "threadIgnoreTerms"
> &
	Partial<Pick<VaultSyncSettings, "folder">>;

function threadRulesFrom(settings: Pick<VaultSyncSettings, "threadMinRecordings" | "maxThreads" | "threadIgnoreTerms">): ThreadRules {
	return normalizeThreadRules({
		minRecordings: settings.threadMinRecordings,
		maxThreads: settings.maxThreads,
		ignoreTerms: parseIgnoreTerms(settings.threadIgnoreTerms),
	});
}

/**
 * Write and open the focus canvas for the person in the active note: a person hub, or your own
 * note behind a speaker alias. Reads only the notes folder.
 */
export async function openPersonFocusMap(app: App, settings: MindMapSettings, file: TFile): Promise<void> {
	const folder = normalizePath(settings.mindMapFolder.trim() || DEFAULT_MIND_MAP_FOLDER) || DEFAULT_MIND_MAP_FOLDER;
	const aliases = parseSpeakerAliases(settings.speakerAliases);
	const person = personForNote(app, file, aliases);
	if (!person) {
		new Notice("Open a HeyPocket person note first, then run this command.");
		return;
	}
	try {
		const scanned = await readMindMapEntries(app, (settings.folder ?? "").trim() || DEFAULT_FOLDER, aliases);
		const { entries } = buildLinkContext(scanned, {
			ownerName: settings.ownerName,
			threadRules: threadRulesFrom(settings),
			speakerAliases: aliases,
		});
		const canvas = buildPersonFocusCanvas(entries, person, { folder, hubFiles: settings.mindMapGraphLinks, speakerAliases: aliases });
		if (!canvas) {
			new Notice(`No HeyPocket meetings mention ${person} yet.`);
			return;
		}
		const path = normalizePath(personFocusCanvasPath(folder, person));
		const body = serializeMindMapCanvas(canvas);
		let target = app.vault.getAbstractFileByPath(path);
		if (target instanceof TFile) {
			if ((await app.vault.read(target)) !== body) await app.vault.modify(target, body);
		} else if (!target) {
			await ensureFolder(app, parentFolder(path));
			target = await app.vault.create(path, body);
		}
		if (target instanceof TFile) await app.workspace.getLeaf(true).openFile(target);
	} catch (error) {
		new Notice(`HeyPocket focus map failed: ${errorMessage(error)}`);
	}
}

function personForNote(app: App, file: TFile, aliases: readonly SpeakerAlias[]): string | null {
	const frontmatter = readFrontmatter(app.metadataCache.getFileCache(file)?.frontmatter);
	const isPerson = frontmatter?.["type"] === "heypocket-person" || frontmatter?.["heypocket_hub"] === "person";
	const notePath = file.path.replace(/\.md$/i, "").toLowerCase();
	const alias = aliases.find((item) => item.notePath.trim().replace(/\\/g, "/").replace(/\.md$/i, "").toLowerCase() === notePath);
	if (alias) return alias.pocketName.trim() || file.basename;
	return isPerson ? file.basename : null;
}

/**
 * Refresh the managed part of a hub. The new text is computed again inside vault.process on the
 * latest file content, so an edit made outside the markers between the read and the write is kept.
 */
async function refreshHub(app: App, hub: MindMapHubWrite, userNote: boolean): Promise<boolean> {
	const path = normalizePath(hub.path);
	const existing = path ? app.vault.getAbstractFileByPath(path) : null;
	if (!(existing instanceof TFile)) return false;
	const current = await app.vault.read(existing);
	if (refreshHubFile(current, hub, { userNote }) === null) return false;
	await app.vault.process(existing, (data) => refreshHubFile(data, hub, { userNote }) ?? data);
	return true;
}

async function readMindMapEntries(app: App, notesFolder: string, aliases: readonly SpeakerAlias[]): Promise<MindMapEntry[]> {
	const entries: MindMapEntry[] = [];
	for (const file of markdownFilesInFolder(app, notesFolder)) {
		const frontmatter = readFrontmatter(app.metadataCache.getFileCache(file)?.frontmatter);
		const rawId = frontmatter?.["heypocket_id"];
		if (typeof rawId !== "string" || rawId.trim() === "") continue;
		const content = await app.vault.cachedRead(file);
		const entry = mindMapEntryFromNote(file.path, content, aliases);
		if (entry) entries.push(entry);
	}
	return entries;
}

export async function obsidianRequest(request: HttpRequest): Promise<HttpResponse> {
	const response = await requestUrl({
		url: request.url,
		method: request.method,
		headers: request.headers,
		throw: false,
	});
	return {
		status: response.status,
		headers: normalizeHeaders(response.headers),
		body: response.text,
	};
}

/**
 * Notes for wanted recordings that are not in the notes folder, found through the remembered
 * path. An entry is trusted only when the file is still there and its own heypocket_id matches.
 * A missing file or a different id means the entry is stale, so it is dropped.
 */
export async function notesFromIndex(
	app: App,
	noteIndex: NoteIndex,
	wantedIds: readonly string[],
	scoped: readonly ExistingNote[],
): Promise<ExistingNote[]> {
	const found = new Set(scoped.map((note) => note.heypocketId.trim()));
	const notes: ExistingNote[] = [];
	for (const rawId of wantedIds) {
		const id = rawId.trim();
		if (!id || found.has(id)) continue;
		const path = noteIndex.get(id);
		if (!path) continue;
		const file = app.vault.getAbstractFileByPath(normalizePath(path));
		if (!(file instanceof TFile)) {
			noteIndex.delete(id);
			continue;
		}
		const [note] = await indexNotes([file], app);
		if (note && note.heypocketId.trim() === id) {
			found.add(id);
			notes.push(note);
			noteIndex.set(id, file.path);
		} else {
			noteIndex.delete(id);
		}
	}
	return notes;
}

/**
 * Read the recording id and updated time for each file. Synced ids live in each note's own
 * frontmatter, not in a shared state file, so two devices never overwrite each
 * other's tracking. A file that Obsidian has not indexed yet, such as a note a
 * peer device just delivered, is read directly so it is not created twice.
 */
export async function indexNotes(files: TFile[], app: App): Promise<ExistingNote[]> {
	const notes: ExistingNote[] = [];
	for (const file of files) {
		const cache = app.metadataCache.getFileCache(file);
		if (!cache) {
			try {
				const identity = readNoteIdentity(await app.vault.cachedRead(file));
				if (identity) notes.push({ path: file.path, ...identity });
			} catch {
				// An unreadable file cannot be a synced note. Skip it.
			}
			continue;
		}
		const frontmatter = readFrontmatter(cache.frontmatter);
		if (!frontmatter) continue;
		const rawId = frontmatter["heypocket_id"];
		if (typeof rawId !== "string" || rawId.trim() === "") continue;
		notes.push({
			path: file.path,
			heypocketId: rawId.trim(),
			heypocketUpdated: frontmatterString(frontmatter["heypocket_updated"]),
		});
	}
	return notes;
}

function readFrontmatter(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== "object") return null;
	return value as Record<string, unknown>;
}

function frontmatterString(value: unknown): string | null {
	if (typeof value === "string" && value.trim()) return value.trim();
	if (value instanceof Date) return value.toISOString();
	return null;
}

export async function ensureFolder(app: App, folder: string): Promise<void> {
	const normalized = normalizePath(folder);
	if (!normalized) return;
	const parts = normalized.split("/");
	let current = "";
	for (const part of parts) {
		current = current ? `${current}/${part}` : part;
		const found = app.vault.getAbstractFileByPath(current);
		if (found instanceof TFolder) continue;
		if (found) {
			throw new Error(`Cannot create the folder ${current} because a file already exists there.`);
		}
		await app.vault.createFolder(current);
	}
}

export function parentFolder(path: string): string {
	const index = path.lastIndexOf("/");
	return index === -1 ? "" : path.slice(0, index);
}

function normalizeHeaders(headers: Record<string, string>): Record<string, string> {
	const result: Record<string, string> = {};
	for (const [key, value] of Object.entries(headers)) {
		if (typeof value === "string") result[key] = value;
	}
	return result;
}

export function errorMessage(error: unknown): string {
	if (error instanceof PocketApiError) return error.message;
	if (error instanceof Error && error.message.trim()) return error.message;
	return "Unknown error";
}

export function redact(message: string, apiKey: string): string {
	if (!apiKey) return message;
	return message.split(apiKey).join("pk_redacted");
}

export function uniqueDuplicates(items: { id: string; paths: string[] }[]): { id: string; paths: string[] }[] {
	const byId = new Map<string, { id: string; paths: string[] }>();
	for (const item of items) {
		if (!byId.has(item.id)) byId.set(item.id, { id: item.id, paths: [...item.paths].sort() });
	}
	return [...byId.values()];
}

export function reportSync(
	result: {
		created: number;
		updated: number;
		skipped: number;
		skippedShort: number;
		skippedOutOfRange: number;
		minDurationSeconds: number;
		duplicates: { id: string; paths: string[] }[];
		errors: string[];
	},
	reason: VaultSyncOptions["reason"],
): void {
	const interesting = result.created > 0 || result.updated > 0 || result.duplicates.length > 0 || result.errors.length > 0;
	if (reason !== "manual" && !interesting) return;

	const summary = formatSyncSummary({
		created: result.created,
		updated: result.updated,
		skipped: result.skipped,
		skippedShort: result.skippedShort,
		skippedOutOfRange: result.skippedOutOfRange,
		minDurationSeconds: result.minDurationSeconds,
		duplicates: result.duplicates.length,
		errors: result.errors.length,
	});
	new Notice(summary);

	if (result.duplicates.length > 0) {
		const sample = result.duplicates
			.slice(0, 3)
			.map((item) => `${item.id} (${item.paths.join(", ")})`)
			.join("; ");
		new Notice(`HeyPocket found duplicate notes and did not merge them: ${sample}`);
	}
	const firstError = result.errors[0];
	if (firstError) new Notice(`HeyPocket sync error: ${firstError}`);
}
