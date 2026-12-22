import { Notice, TFile, normalizePath, requireApiVersion, type App } from "obsidian";
import {
	ARCHIVE_FOLDER,
	BASES_FILE_NAME,
	DEFAULT_WAIT_BUDGET_MS,
	NoteIndex,
	OVERVIEW_TREE_FILE_NAME,
	PEOPLE_BASE_FILE_NAME,
	PocketClient,
	RELATIONSHIP_MAP_FILE_NAME,
	STRUCTURED_OWNED_KEYS,
	SyncCancelledError,
	THREADS_BASE_FILE_NAME,
	allocateRenderedPath,
	catalogEntryFromRecording,
	checkTasksInNote,
	collectRollupChecks,
	computeStructuredHubMeta,
	dataRoot,
	detectStructure,
	filterRecordings,
	hubPath,
	isAuthError,
	isDeferrable,
	isEmptyRecording,
	isGeneratedOnlyHubNote,
	isStructuredNote,
	relinkNote,
	localDate,
	mergeOwned,
	noteNeedsWrite,
	parseLocalParts,
	parseNameList,
	parseProjectAliases,
	parseSpeakerAliases,
	readMeetingRecord,
	readNoteIdentity,
	recordingLocalParts,
	recordingMatchesTagFilter,
	recordingTitle,
	renderOverviewTreeCanvas,
	renderRelationshipMapCanvas,
	renderStructuredHubBlock,
	renderStructuredHubNote,
	renderStructuredPeopleBase,
	renderStructuredThreadsBase,
	renderMeetingsBase,
	renderRollupNote,
	renderStructuredBlock,
	renderStructuredFrontmatterLines,
	renderStructuredNote,
	renderStructuredRollupBlock,
	renderTranscriptNote,
	replaceOrAppendBlock,
	resolveSpeaker,
	resolveSyncStartDate,
	sanitizeVaultFilePath,
	selectForFetch,
	structuredFrontmatterValues,
	structuredNotePath,
	transcriptPathFor,
	updateStructuredHubNote,
	PEOPLE_FOLDER,
	PROJECTS_FOLDER,
	SERIES_FOLDER,
	type CatalogEntry,
	type Detection,
	type ExistingNote,
	type HubKind,
	type MeetingLinks,
	type MeetingRecord,
	type Recording,
	type SpeakerAlias,
	type StructuredRules,
} from "./core";
import {
	BACKGROUND_WAIT_BUDGET_MS,
	ensureFolder,
	errorMessage,
	indexNotes,
	notesFromIndex,
	obsidianRequest,
	parentFolder,
	redact,
	reportSync,
	uniqueDuplicates,
	waitNotifier,
	type VaultSyncOptions,
	type VaultSyncResult,
	type VaultSyncSettings,
} from "./vault-sync";
import { filesInFolder, markdownFilesInFolder } from "./vault-scope";
import { linkRecordingsIntoDailyNotes, type DailyLinkInput } from "./vault-features";

/** What a structured sync remembers between runs. Saved with the plugin data. */
export interface StructuredSyncState {
	/** When the last complete sync finished, as an ISO timestamp. */
	lastSyncAt?: string;
	/** The date range that sync covered. A different range lists the whole range again. */
	rangeKey?: string;
	/** Recordings skipped because they had no summary and no action items, with their updated time. */
	emptyIds: Record<string, string>;
	/** Set when you switch layouts, until every older note has been rewritten. */
	migrationPending?: boolean;
}

export interface StructuredSyncSettings extends VaultSyncSettings {
	projectAliases: string;
	projectIgnore: string;
	peopleHide: string;
	peopleMinMeetings: number;
}

export interface StructuredSyncOptions extends VaultSyncOptions {
	state: StructuredSyncState;
	/** For tests. Your local time zone when left out. */
	timeZone?: string;
}

const DEFAULT_ROOT = "HeyPocket";
/** Detail requests per sync. Anything left waits for the next sync, so a large backlog never runs for hours. */
export const MAX_FETCH_PER_SYNC = 200;
/** An incremental sync looks back this far before the last sync, to catch late edits in HeyPocket. */
const INCREMENTAL_OVERLAP_DAYS = 7;

interface NoteSlot {
	path: string;
	content: string;
	record: MeetingRecord;
}

export function emptyStructuredState(): StructuredSyncState {
	return { emptyIds: {} };
}

export function structuredRules(settings: StructuredSyncSettings): StructuredRules {
	return {
		ownerName: settings.ownerName,
		peopleMinMeetings: settings.peopleMinMeetings,
		peopleHide: parseNameList(settings.peopleHide),
		projectAliases: parseProjectAliases(settings.projectAliases),
		projectIgnore: parseNameList(settings.projectIgnore),
	};
}

function rangeKeyOf(settings: VaultSyncSettings): string {
	return [settings.dateRange, settings.lookbackDays, settings.sinceDate].join("|");
}

function dayBefore(iso: string, days: number): string | undefined {
	const time = Date.parse(iso);
	if (!Number.isFinite(time)) return undefined;
	return new Date(time - days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The structured layout sync. Notes are written as each recording arrives, so a long backlog shows
 * up in the vault right away and a stopped sync keeps everything it already wrote.
 */
export async function runStructuredSync(
	app: App,
	settings: StructuredSyncSettings,
	options: StructuredSyncOptions,
): Promise<VaultSyncResult> {
	const apiKey = settings.apiKey.trim();
	const root = normalizePath(settings.folder.trim() || DEFAULT_ROOT) || DEFAULT_ROOT;
	const state = options.state;
	const now = options.now ?? new Date();
	const timeZone = options.timeZone;
	const client = new PocketClient({
		apiKey,
		request: (request) => obsidianRequest(request),
		waitBudgetMs: options.reason === "manual" ? DEFAULT_WAIT_BUDGET_MS : BACKGROUND_WAIT_BUDGET_MS,
		...(options.signal ? { signal: options.signal } : {}),
		onWait: waitNotifier(options.reason),
	});
	const rangeStart = resolveSyncStartDate(
		{ dateRange: settings.dateRange, lookbackDays: settings.lookbackDays, sinceDate: settings.sinceDate },
		now,
	);
	const rangeKey = rangeKeyOf(settings);
	const migrating = state.migrationPending === true;
	const incremental = !options.force && !migrating && !!state.lastSyncAt && state.rangeKey === rangeKey;
	let listStart = rangeStart;
	if (incremental && state.lastSyncAt) {
		const since = dayBefore(state.lastSyncAt, INCREMENTAL_OVERLAP_DAYS);
		if (since && (!listStart || since > listStart)) listStart = since;
	}
	if (migrating) listStart = undefined;
	const empty = { created: 0, updated: 0, unchanged: 0, skippedShort: 0, skippedOutOfRange: 0 };

	let listed: Recording[];
	try {
		listed = await client.listRecordings({ ...(listStart ? { startDate: listStart } : {}), limit: 100 });
	} catch (error) {
		if (error instanceof SyncCancelledError) return { ok: false, ...empty, errors: [] };
		const message = redact(errorMessage(error), apiKey);
		new Notice(`HeyPocket sync failed: ${message}`);
		return { ok: false, ...empty, errors: [message] };
	}

	const aliases = parseSpeakerAliases(settings.speakerAliases);
	const rules = structuredRules(settings);
	const errors: string[] = [];

	// Every meeting note the plugin manages: the notes folder (excluding Archive), plus notes you moved elsewhere.
	const noteIndex = options.noteIndex ?? new NoteIndex();
	const archivePrefix = `${dataRoot(root)}/${ARCHIVE_FOLDER}/`;
	const legacyArchivePrefix = `${root}/${ARCHIVE_FOLDER}/`;
	const activeFiles = markdownFilesInFolder(app, root).filter(
		(file) => !file.path.startsWith(archivePrefix) && !file.path.startsWith(legacyArchivePrefix),
	);
	const scopedNotes = await indexNotes(activeFiles, app);
	for (const note of scopedNotes) noteIndex.set(note.heypocketId, note.path);
	const movedNotes = await notesFromIndex(app, noteIndex, listed.map((item) => item.id), scopedNotes);
	const existing: ExistingNote[] = [...scopedNotes, ...movedNotes];
	const slots = new Map<string, NoteSlot>();
	for (const note of existing) {
		const file = app.vault.getAbstractFileByPath(normalizePath(note.path));
		if (!(file instanceof TFile)) continue;
		const content = await app.vault.cachedRead(file);
		const record = readMeetingRecord(file.path, content);
		if (record && !slots.has(record.id)) slots.set(record.id, { path: file.path, content, record });
	}

	const tagged = listed.filter((recording) => recordingMatchesTagFilter(recording, settings.includeTags, settings.excludeTags));
	const filterOptions = { minDurationSeconds: settings.minDurationSeconds, startDate: rangeStart };
	const listFilter = filterRecordings(tagged, filterOptions);
	const shortIds = new Set(listFilter.tooShort.map((item) => item.id));
	const outOfRangeIds = new Set(listFilter.outOfRange.map((item) => item.id));
	// While switching layouts, older notes outside the date range are rewritten too, but no new notes are added for them.
	const visible = migrating
		? [...listFilter.kept, ...listFilter.outOfRange.filter((item) => slots.has(item.id.trim()))]
		: listFilter.kept;
	if (migrating) for (const item of listFilter.outOfRange) if (slots.has(item.id.trim())) outOfRangeIds.delete(item.id);

	// Detect series, projects, and people from what is known before fetching anything.
	const catalog = new Map<string, CatalogEntry>();
	for (const slot of slots.values()) {
		catalog.set(slot.record.id, {
			id: slot.record.id,
			title: slot.record.title,
			date: slot.record.date,
			when: slot.record.when,
			speakers: slot.record.attendees,
		});
	}
	for (const recording of visible) {
		const entry = catalogEntryFromRecording(recording, aliases, timeZone);
		const previous = catalog.get(entry.id);
		catalog.set(entry.id, entry.speakers.length > 0 || !previous ? entry : { ...entry, speakers: previous.speakers });
	}
	const detection = detectStructure([...catalog.values()], rules);
	const linksFor = (id: string): MeetingLinks => meetingLinks(root, catalog.get(id), detection, settings.ownerName, aliases);

	// Pick what to fetch. Unchanged notes are skipped, and so are empty recordings that have not changed.
	const selection = selectForFetch(visible, existing, options.force);
	const classicIds = new Set([...slots.values()].filter((slot) => !isStructuredNote(slot.content)).map((slot) => slot.record.id));
	const fetchList: Recording[] = [...selection.fetch];
	if (migrating) {
		for (const item of selection.unchanged) {
			if (!classicIds.has(item.id)) continue;
			const recording = visible.find((entry) => entry.id === item.id);
			if (recording) fetchList.push(recording);
		}
	}
	const wanted = fetchList.filter((recording) => {
		if (options.force || slots.has(recording.id)) return true;
		const remembered = state.emptyIds[recording.id];
		return !(remembered && remembered === (recording.updated_at ?? ""));
	});
	const skippedEmptyUnchanged = fetchList.length - wanted.length;
	const batch = wanted.slice(0, MAX_FETCH_PER_SYNC);
	let deferred = wanted.length - batch.length;

	let created = 0;
	let updated = 0;
	let unchanged = 0;
	let skippedEmpty = 0;
	const linked: DailyLinkInput[] = [];
	const written = new Set<string>();
	const isTaken = (path: string) => app.vault.getAbstractFileByPath(normalizePath(path)) !== null;

	for (const [index, item] of batch.entries()) {
		let recording: Recording;
		try {
			recording = await client.getRecording(item.id, { includeTranscript: settings.includeTranscript });
		} catch (error) {
			if (error instanceof SyncCancelledError) return { ok: false, created, updated, unchanged, skippedShort: shortIds.size, skippedOutOfRange: outOfRangeIds.size, errors: [] };
			const message = redact(errorMessage(error), apiKey);
			if (isAuthError(error)) {
				errors.push(message);
				break;
			}
			if (isDeferrable(error)) {
				const waiting = batch.length - index + deferred;
				deferred = 0;
				errors.push(`${message} ${waiting} ${waiting === 1 ? "recording is" : "recordings are"} waiting for the next sync.`);
				break;
			}
			errors.push(`${item.id}: ${message}`);
			continue;
		}
		const detail = filterRecordings([recording], filterOptions);
		const slot = slots.get(recording.id.trim());
		if (detail.tooShort.length > 0) {
			shortIds.add(recording.id);
			continue;
		}
		if (detail.outOfRange.length > 0 && !(migrating && slot)) {
			outOfRangeIds.add(recording.id);
			continue;
		}
		if (!slot && isEmptyRecording(recording)) {
			state.emptyIds[recording.id] = recording.updated_at ?? "";
			skippedEmpty += 1;
			continue;
		}
		delete state.emptyIds[recording.id];
		const entry = catalogEntryFromRecording(recording, aliases, timeZone);
		if (entry.speakers.length === 0) entry.speakers = catalog.get(entry.id)?.speakers ?? [];
		catalog.set(entry.id, entry);
		const links = linksFor(recording.id);
		try {
			const outcome = await writeMeeting(app, root, recording, links, slot, settings, aliases, timeZone, isTaken);
			if (outcome.kind === "created") created += 1;
			else if (outcome.kind === "updated") updated += 1;
			else unchanged += 1;
			const record = readMeetingRecord(outcome.path, outcome.content);
			if (record) slots.set(record.id, { path: outcome.path, content: outcome.content, record });
			noteIndex.set(recording.id, outcome.path);
			written.add(recording.id);
			linked.push({ path: outcome.path, recording });
		} catch (error) {
			errors.push(`${recording.id}: ${redact(errorMessage(error), apiKey)}`);
		}
	}
	if (deferred > 0) {
		errors.push(`${deferred} more ${deferred === 1 ? "recording is" : "recordings are"} waiting for the next sync.`);
	}

	// Notes that were not rewritten still get the right links when series, projects, or people change.
	for (const slot of [...slots.values()]) {
		if (written.has(slot.record.id) || !isStructuredNote(slot.content)) continue;
		try {
			const next = relinkNote(slot.content, linksFor(slot.record.id));
			if (next === slot.content) continue;
			const file = app.vault.getAbstractFileByPath(slot.path);
			if (!(file instanceof TFile)) continue;
			const saved = await app.vault.process(file, (data) => relinkNote(data, linksFor(slot.record.id)));
			const record = readMeetingRecord(slot.path, saved);
			if (record) slots.set(record.id, { path: slot.path, content: saved, record });
		} catch (error) {
			errors.push(`${slot.path}: ${errorMessage(error)}`);
		}
	}

	// Items you checked in the rollup are checked in their meeting notes before anything is rebuilt.
	const rollupPath = normalizePath(sanitizeVaultFilePath(settings.actionItemsRollupPath, `${root}/HeyPocket Action Items.md`));
	if (settings.enableActionItemsRollup) {
		try {
			await applyRollupChecks(app, rollupPath, slots);
		} catch (error) {
			errors.push(`Action items: ${errorMessage(error)}`);
		}
	}

	const meetings = [...slots.values()].filter((slot) => isStructuredNote(slot.content)).map((slot) => slot.record);
	errors.push(...(await writeHubs(app, root, meetings, detection, aliases, settings.ownerName)));
	if (settings.enableActionItemsRollup) {
		const today = localDate(parseLocalParts(now.toISOString(), timeZone));
		errors.push(...(await writeRollup(app, rollupPath, meetings, settings.ownerName, today)));
	}
	if (settings.enableBasesView) {
		errors.push(...(await writeStructuredBasesViews(app, root)));
	}
	errors.push(...(await writeVisualMaps(app, root, meetings, detection, aliases, settings.ownerName)));
	errors.push(
		...(await linkRecordingsIntoDailyNotes(
			app,
			{ enabled: settings.linkDailyNotes, heading: settings.dailyNotesHeading, folderOverride: settings.dailyNotesFolder },
			linked,
		)),
	);

	const complete = errors.length === 0 && deferred === 0;
	if (complete) {
		state.lastSyncAt = now.toISOString();
		state.rangeKey = rangeKey;
		if (migrating && [...slots.values()].every((slot) => isStructuredNote(slot.content) || !visible.some((item) => item.id === slot.record.id))) {
			delete state.migrationPending;
		}
	}

	const duplicates = uniqueDuplicates(selection.duplicates);
	const skipped = selection.unchanged.length + unchanged + skippedEmpty + skippedEmptyUnchanged;
	reportSync(
		{
			created,
			updated,
			skipped,
			skippedShort: shortIds.size,
			skippedOutOfRange: outOfRangeIds.size,
			minDurationSeconds: settings.minDurationSeconds,
			duplicates,
			errors,
		},
		options.reason,
	);
	return {
		ok: errors.length === 0,
		created,
		updated,
		unchanged,
		skippedShort: shortIds.size,
		skippedOutOfRange: outOfRangeIds.size,
		errors,
	};
}

/** Links for one meeting: its series, projects, and the people in it who have a People page. */
export function meetingLinks(
	root: string,
	entry: CatalogEntry | undefined,
	detection: Detection,
	ownerName: string,
	aliases: readonly SpeakerAlias[],
): MeetingLinks {
	if (!entry) return { attendees: [], projects: [] };
	const owner = ownerName.trim().toLowerCase();
	const attendees = entry.speakers
		.filter((name) => name.toLowerCase() !== owner)
		.map((name) => (detection.people.has(name) ? { name, path: personPath(root, name, aliases) } : { name }));
	const series = detection.seriesById.get(entry.id);
	const projects = (detection.projectsById.get(entry.id) ?? []).map((name) => ({ name, path: hubPath(root, "project", name) }));
	return {
		attendees,
		projects,
		...(series ? { series: { name: series, path: hubPath(root, "series", series) } } : {}),
	};
}

/** A speaker alias that points at a vault note makes that note the person's page. */
export function personPath(root: string, name: string, aliases: readonly SpeakerAlias[]): string {
	const resolved = resolveSpeaker(name, aliases);
	if (resolved.aliased) return resolved.linkPath.toLowerCase().endsWith(".md") ? resolved.linkPath : `${resolved.linkPath}.md`;
	return hubPath(root, "person", name);
}

async function writeIfChanged(app: App, path: string, content: string): Promise<boolean> {
	const existing = app.vault.getAbstractFileByPath(path);
	if (existing instanceof TFile) {
		if ((await app.vault.read(existing)) === content) return false;
		await app.vault.modify(existing, content);
		return true;
	}
	if (existing) throw new Error(`Cannot write ${path} because a folder is there.`);
	await ensureFolder(app, parentFolder(path));
	await app.vault.create(path, content);
	return true;
}

async function writeMeeting(
	app: App,
	root: string,
	recording: Recording,
	links: MeetingLinks,
	slot: NoteSlot | undefined,
	settings: StructuredSyncSettings,
	aliases: readonly SpeakerAlias[],
	timeZone: string | undefined,
	isTaken: (path: string) => boolean,
): Promise<{ kind: "created" | "updated" | "unchanged"; path: string; content: string }> {
	const path = slot?.path ?? allocateRenderedPath(structuredNotePath(root, recordingTitle(recording), recordingLocalParts(recording, timeZone)), recording.id, isTaken);
	let transcriptPath: string | undefined;
	if (settings.includeTranscript) {
		transcriptPath = transcriptPathFor(root, path);
		await writeIfChanged(app, transcriptPath, renderTranscriptNote(recording, path, aliases));
	}
	const renderOptions = {
		ownerName: settings.ownerName,
		speakerAliases: aliases,
		includeActionItems: settings.includeActionItems,
		...(transcriptPath ? { transcriptPath } : {}),
		...(timeZone ? { timeZone } : {}),
	};
	const merge = (current: string) =>
		mergeOwned(
			current,
			STRUCTURED_OWNED_KEYS,
			(tags) => renderStructuredFrontmatterLines(structuredFrontmatterValues(recording, links, tags, timeZone)),
			renderStructuredBlock(recording, links, renderOptions),
		);
	const update = async (file: TFile): Promise<{ kind: "updated" | "unchanged"; path: string; content: string }> => {
		const current = await app.vault.read(file);
		const next = merge(current);
		if (!noteNeedsWrite(current, next)) return { kind: "unchanged", path: file.path, content: current };
		const saved = await app.vault.process(file, merge);
		return { kind: "updated", path: file.path, content: saved };
	};
	const existing = app.vault.getAbstractFileByPath(path);
	if (existing instanceof TFile) {
		const identity = readNoteIdentity(await app.vault.read(existing));
		if (identity?.heypocketId === recording.id.trim()) return update(existing);
		throw new Error(`Cannot create ${path} because another file is already there.`);
	}
	await ensureFolder(app, parentFolder(path));
	const content = renderStructuredNote(recording, links, renderOptions);
	try {
		await app.vault.create(path, content);
	} catch (error) {
		// Another device may have written the same note a moment ago. Merge into it instead of failing.
		const late = app.vault.getAbstractFileByPath(path);
		if (late instanceof TFile && readNoteIdentity(await app.vault.read(late))?.heypocketId === recording.id.trim()) return update(late);
		throw error;
	}
	return { kind: "created", path, content };
}

async function applyRollupChecks(app: App, rollupPath: string, slots: Map<string, NoteSlot>): Promise<void> {
	const file = app.vault.getAbstractFileByPath(rollupPath);
	if (!(file instanceof TFile)) return;
	const checks = collectRollupChecks(await app.vault.read(file));
	if (checks.size === 0) return;
	for (const slot of slots.values()) {
		const titles = checks.get(slot.path);
		if (!titles) continue;
		const next = checkTasksInNote(slot.content, titles);
		if (next === slot.content) continue;
		const note = app.vault.getAbstractFileByPath(slot.path);
		if (!(note instanceof TFile)) continue;
		const saved = await app.vault.process(note, (data) => checkTasksInNote(data, titles));
		const record = readMeetingRecord(slot.path, saved);
		if (record) slots.set(record.id, { path: slot.path, content: saved, record });
	}
}

async function writeRollup(app: App, path: string, meetings: readonly MeetingRecord[], ownerName: string, today: string): Promise<string[]> {
	try {
		const block = renderStructuredRollupBlock(meetings, { ownerName, today });
		const file = app.vault.getAbstractFileByPath(path);
		if (file instanceof TFile) {
			const current = await app.vault.read(file);
			const next = replaceOrAppendBlock(current, block);
			if (next !== current) await app.vault.process(file, (data) => replaceOrAppendBlock(data, block));
		} else {
			await writeIfChanged(app, path, renderRollupNote(block));
		}
		return [];
	} catch (error) {
		return [`Action items: ${errorMessage(error)}`];
	}
}

/**
 * Series, project, and people notes. Each is rebuilt from the meeting notes. A hub that no longer
 * applies goes to the trash only when it holds nothing you wrote.
 */
async function writeHubs(
	app: App,
	root: string,
	meetings: readonly MeetingRecord[],
	detection: Detection,
	aliases: readonly SpeakerAlias[],
	ownerName: string,
): Promise<string[]> {
	const errors: string[] = [];
	const groups = new Map<string, { kind: HubKind; name: string; meetings: MeetingRecord[] }>();
	const add = (kind: HubKind, name: string, path: string, meeting: MeetingRecord) => {
		const group = groups.get(path) ?? { kind, name, meetings: [] };
		group.meetings.push(meeting);
		groups.set(path, group);
	};
	const seriesNames = new Set(detection.seriesById.values());
	const projectNames = new Set([...detection.projectsById.values()].flat());
	for (const meeting of meetings) {
		if (meeting.series && seriesNames.has(meeting.series)) add("series", meeting.series, hubPath(root, "series", meeting.series), meeting);
		for (const project of meeting.projects) if (projectNames.has(project)) add("project", project, hubPath(root, "project", project), meeting);
		for (const person of meeting.attendees) {
			if (detection.people.has(person)) add("person", person, personPath(root, person, aliases), meeting);
		}
	}
	for (const [path, group] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
		try {
			const block = renderStructuredHubBlock(group.kind, group.name, group.meetings);
			const meta = computeStructuredHubMeta(group.kind, group.name, group.meetings, ownerName);
			const file = app.vault.getAbstractFileByPath(path);
			if (file instanceof TFile) {
				const current = await app.vault.read(file);
				if (updateStructuredHubNote(current, block, meta) !== current) {
					await app.vault.process(file, (data) => updateStructuredHubNote(data, block, meta));
				}
			} else {
				await writeIfChanged(app, path, renderStructuredHubNote(group.kind, block, meta));
			}
		} catch (error) {
			errors.push(`${path}: ${errorMessage(error)}`);
		}
	}
	// Retire hubs that no longer apply, only inside the plugin's own hub folders under All data.
	const base = dataRoot(root);
	for (const folder of [SERIES_FOLDER, PROJECTS_FOLDER, PEOPLE_FOLDER]) {
		for (const file of filesInFolder(app, `${base}/${folder}`)) {
			if (file.extension !== "md" || groups.has(file.path)) continue;
			try {
				const content = await app.vault.read(file);
				if (!/^---[\s\S]*?heypocket_hub:/m.test(content) || !isGeneratedOnlyHubNote(content)) continue;
				if (requireApiVersion("1.6.6")) {
					await app.fileManager.trashFile(file);
				}
			} catch (error) {
				errors.push(`${file.path}: ${errorMessage(error)}`);
			}
		}
	}

	return errors;
}



/** Write top-level HeyPocket Threads.base and raw All data Bases tables. */
export async function writeStructuredBasesViews(app: App, root: string): Promise<string[]> {
	const errors: string[] = [];
	const base = dataRoot(root);
	const targets: [string, string][] = [
		[normalizePath(`${root}/${THREADS_BASE_FILE_NAME}`), renderStructuredThreadsBase(root)],
		[normalizePath(`${base}/${BASES_FILE_NAME}`), renderMeetingsBase(root)],
		[normalizePath(`${base}/${PEOPLE_BASE_FILE_NAME}`), renderStructuredPeopleBase(root)],
	];
	for (const [path, content] of targets) {
		try {
			await writeIfChanged(app, path, content);
		} catch (error) {
			errors.push(`Bases (${path}): ${errorMessage(error)}`);
		}
	}
	return errors;
}

/** Write both top-level native Obsidian JSON Canvases: Relationship Map and Overview Tree. */
export async function writeVisualMaps(
	app: App,
	root: string,
	meetings: readonly MeetingRecord[],
	detection: Detection,
	aliases: readonly SpeakerAlias[],
	ownerName: string,
): Promise<string[]> {
	const errors: string[] = [];
	const input = { root, meetings, detection, aliases, ownerName };
	const targets: [string, string][] = [
		[normalizePath(`${root}/${RELATIONSHIP_MAP_FILE_NAME}`), renderRelationshipMapCanvas(input)],
		[normalizePath(`${root}/${OVERVIEW_TREE_FILE_NAME}`), renderOverviewTreeCanvas(input)],
	];
	for (const [path, content] of targets) {
		try {
			await writeIfChanged(app, path, content);
		} catch (error) {
			errors.push(`Canvas (${path}): ${errorMessage(error)}`);
		}
	}
	return errors;
}

/** Rebuild both visual Canvases directly from existing structured meeting notes in the vault. */
export async function rebuildVisualMapsFromVault(
	app: App,
	settings: Pick<
		StructuredSyncSettings,
		"folder" | "ownerName" | "speakerAliases" | "projectAliases" | "projectIgnore" | "peopleHide" | "peopleMinMeetings"
	>,
): Promise<string[]> {
	const root = normalizePath(settings.folder.trim() || DEFAULT_ROOT) || DEFAULT_ROOT;
	const archivePrefix = `${dataRoot(root)}/${ARCHIVE_FOLDER}/`;
	const legacyArchivePrefix = `${root}/${ARCHIVE_FOLDER}/`;
	const files = markdownFilesInFolder(app, root).filter(
		(file) => !file.path.startsWith(archivePrefix) && !file.path.startsWith(legacyArchivePrefix),
	);
	const meetings: MeetingRecord[] = [];
	const catalog: CatalogEntry[] = [];
	for (const file of files) {
		const content = await app.vault.cachedRead(file);
		if (!isStructuredNote(content)) continue;
		const record = readMeetingRecord(file.path, content);
		if (!record) continue;
		meetings.push(record);
		catalog.push({
			id: record.id,
			title: record.title,
			date: record.date,
			when: record.when,
			speakers: record.attendees,
		});
	}
	const aliases = parseSpeakerAliases(settings.speakerAliases);
	const detection = detectStructure(catalog, structuredRules(settings as StructuredSyncSettings));
	return writeVisualMaps(app, root, meetings, detection, aliases, settings.ownerName);
}
