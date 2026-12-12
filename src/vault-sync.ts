import { Notice, TFile, TFolder, normalizePath, requestUrl, type App } from "obsidian";
import {
	DEFAULT_MIND_MAP_FOLDER,
	PocketApiError,
	PocketClient,
	connectionFailureMessage,
	connectionSuccessMessage,
	extractMindMapLinks,
	extractSummaryMarkdown,
	lookbackStartDate,
	indexExistingNotes,
	mergeMindMapEntries,
	mergeNote,
	mindMapEntryFromNote,
	parseSpeakerAliases,
	isManagedHubBody,
	planMindMapFiles,
	planSync,
	recordingMatchesTagFilter,
	recordingTimestamp,
	recordingTitle,
	renderNewNote,
	selectForFetch,
	shouldWriteCanvas,
	type ExistingNote,
	type HttpRequest,
	type HttpResponse,
	type MindMapEntry,
	type Recording,
	type SpeakerAlias,
} from "./core";
import { filesInFolder, markdownFilesInFolder, vaultWideMarkdownFiles } from "./vault-scope";
import { linkRecordingsIntoDailyNotes, writeActionItemsRollup, writeBasesView, type DailyLinkInput } from "./vault-features";

export interface VaultSyncSettings {
	apiKey: string;
	folder: string;
	filenamePattern: string;
	notePathTemplate: string;
	includeTranscript: boolean;
	includeActionItems: boolean;
	lookbackDays: number;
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
	mindMapMaxRecordings: number;
}

export interface VaultSyncResult {
	ok: boolean;
	created: number;
	updated: number;
	errors: string[];
}

export interface MindMapApplyResult {
	hubsCreated: number;
	canvasWritten: boolean;
	errors: string[];
}

export interface VaultSyncOptions {
	force: boolean;
	reason: "manual" | "startup" | "interval";
	now?: Date;
}

const DEFAULT_FOLDER = "HeyPocket";
const DEFAULT_PATTERN = "YYYY-MM-DD Title";

/**
 * Obsidian adapter. HTTP goes through requestUrl so the plugin works on mobile.
 * Core planning and markdown rendering stay free of Obsidian imports.
 */
export async function probePocketConnection(apiKey: string): Promise<string> {
	const client = new PocketClient({
		apiKey,
		request: (request) => obsidianRequest(request),
		maxAttempts: 1,
	});
	try {
		return connectionSuccessMessage(await client.probeConnection());
	} catch (error) {
		return connectionFailureMessage(error);
	}
}

export async function runVaultSync(app: App, settings: VaultSyncSettings, options: VaultSyncOptions): Promise<VaultSyncResult> {
	const apiKey = settings.apiKey.trim();
	const folder = settings.folder.trim() || DEFAULT_FOLDER;
	const filenamePattern = settings.filenamePattern.trim() || DEFAULT_PATTERN;
	const client = new PocketClient({
		apiKey,
		request: (request) => obsidianRequest(request),
	});

	let listed: Recording[];
	try {
		listed = await client.listRecordings({
			startDate: lookbackStartDate(settings.lookbackDays, options.now ?? new Date()),
			limit: 100,
		});
	} catch (error) {
		const message = redact(errorMessage(error), apiKey);
		new Notice(`HeyPocket sync failed: ${message}`);
		return { ok: false, created: 0, updated: 0, errors: [message] };
	}

	const visible = listed.filter((recording) =>
		recordingMatchesTagFilter(recording, settings.includeTags, settings.excludeTags),
	);
	const existing = indexExistingNotes({
		wantedIds: visible.map((recording) => recording.id),
		scoped: indexNotes(markdownFilesInFolder(app, folder), app),
		loadVaultWide: () => indexNotes(vaultWideMarkdownFiles(app), app),
	});
	const selection = selectForFetch(visible, existing, options.force);
	const detailed: Recording[] = [];
	const errors: string[] = [];

	for (const item of selection.fetch) {
		try {
			detailed.push(
				await client.getRecording(item.id, {
					includeTranscript: settings.includeTranscript,
				}),
			);
		} catch (error) {
			errors.push(`${item.id}: ${redact(errorMessage(error), apiKey)}`);
		}
	}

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
	const aliases = parseSpeakerAliases(settings.speakerAliases);
	const mindMapFolder = normalizePath(settings.mindMapFolder.trim() || DEFAULT_MIND_MAP_FOLDER) || DEFAULT_MIND_MAP_FOLDER;
	const graphLinks = settings.enableMindMap && settings.mindMapGraphLinks;
	const renderOptions = {
		includeTranscript: settings.includeTranscript,
		includeActionItems: settings.includeActionItems,
		tasksDueDate: settings.useTasksDueDateFormat,
		speakerAliases: aliases,
		...(graphLinks ? { mindMap: { folder: mindMapFolder, graphLinks: true } } : {}),
	};
	const linked: DailyLinkInput[] = [];
	const freshEntries: MindMapEntry[] = [];

	for (const action of plan.creates) {
		try {
			const path = normalizePath(action.path);
			await ensureFolder(app, parentFolder(path));
			await app.vault.create(path, renderNewNote(action.recording, renderOptions));
			created += 1;
			linked.push({ path, recording: action.recording });
			if (settings.enableMindMap) freshEntries.push(entryFromRecording(action.recording, path));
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
			await app.vault.process(file, (data) => mergeNote(data, action.recording, renderOptions));
			updated += 1;
			linked.push({ path: action.path, recording: action.recording });
			if (settings.enableMindMap) freshEntries.push(entryFromRecording(action.recording, file.path));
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
	errors.push(...(await writeBasesView(app, folder, settings.enableBasesView)));
	errors.push(...(await writeActionItemsRollup(app, settings.actionItemsRollupPath, settings.enableActionItemsRollup, folder)));

	if (settings.enableMindMap) {
		const mindMap = await applyMindMap(app, { ...settings, mindMapFolder }, freshEntries);
		errors.push(...mindMap.errors.map((message) => redact(message, apiKey)));
	}

	const duplicates = uniqueDuplicates([...selection.duplicates, ...plan.duplicates]);
	const skipped = selection.unchanged.length + plan.skips.length;
	reportSync(
		{
			created,
			updated,
			skipped,
			duplicates,
			errors,
		},
		options.reason,
	);
	return { ok: errors.length === 0, created, updated, errors };
}

/**
 * Refresh hub notes and the canvas from the vault.
 * Canvas output is a normal file write. It does not call the core Canvas plugin,
 * so a vault with that plugin turned off still syncs.
 */
export async function applyMindMap(
	app: App,
	settings: Pick<
		VaultSyncSettings,
		"enableMindMap" | "mindMapFolder" | "mindMapGraphLinks" | "mindMapCanvas" | "mindMapMaxRecordings" | "speakerAliases"
	> &
		Partial<Pick<VaultSyncSettings, "folder">>,
	fresh: MindMapEntry[],
): Promise<MindMapApplyResult> {
	const empty = { hubsCreated: 0, canvasWritten: false, errors: [] as string[] };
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
		maxRecordings: settings.mindMapMaxRecordings,
		existingPaths: filesInFolder(app, folder).map((file) => file.path),
		speakerAliases: aliases,
	});

	let hubsCreated = 0;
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
		const path = normalizePath(hub.path);
		const existing = path ? app.vault.getAbstractFileByPath(path) : null;
		if (!(existing instanceof TFile)) continue;
		try {
			const current = await app.vault.read(existing);
			if (current === hub.body || !isManagedHubBody(current)) continue;
			await app.vault.modify(existing, hub.body);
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

	return { hubsCreated, canvasWritten, errors };
}

function entryFromRecording(recording: Recording, path: string): MindMapEntry {
	const title = recordingTitle(recording);
	return {
		id: recording.id.trim(),
		path,
		title,
		recordedAt: recordingTimestamp(recording),
		...extractMindMapLinks(recording, extractSummaryMarkdown(recording), title),
	};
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

async function obsidianRequest(request: HttpRequest): Promise<HttpResponse> {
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

/** Read `heypocket_id` and `heypocket_updated` from the metadata cache for each file. */
function indexNotes(files: TFile[], app: App): ExistingNote[] {
	const notes: ExistingNote[] = [];
	for (const file of files) {
		const frontmatter = readFrontmatter(app.metadataCache.getFileCache(file)?.frontmatter);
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

async function ensureFolder(app: App, folder: string): Promise<void> {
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

function parentFolder(path: string): string {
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

function errorMessage(error: unknown): string {
	if (error instanceof PocketApiError) return error.message;
	if (error instanceof Error && error.message.trim()) return error.message;
	return "Unknown error";
}

function redact(message: string, apiKey: string): string {
	if (!apiKey) return message;
	return message.split(apiKey).join("pk_redacted");
}

function uniqueDuplicates(items: { id: string; paths: string[] }[]): { id: string; paths: string[] }[] {
	const byId = new Map<string, { id: string; paths: string[] }>();
	for (const item of items) {
		if (!byId.has(item.id)) byId.set(item.id, { id: item.id, paths: [...item.paths].sort() });
	}
	return [...byId.values()];
}

function reportSync(
	result: {
		created: number;
		updated: number;
		skipped: number;
		duplicates: { id: string; paths: string[] }[];
		errors: string[];
	},
	reason: VaultSyncOptions["reason"],
): void {
	const interesting = result.created > 0 || result.updated > 0 || result.duplicates.length > 0 || result.errors.length > 0;
	if (reason !== "manual" && !interesting) return;

	const parts: string[] = [];
	if (result.created > 0) parts.push(`created ${result.created}`);
	if (result.updated > 0) parts.push(`updated ${result.updated}`);
	if (result.skipped > 0) parts.push(`skipped ${result.skipped}`);
	if (result.duplicates.length > 0) {
		parts.push(`${result.duplicates.length} duplicate ids left unchanged`);
	}
	if (result.errors.length > 0) parts.push(`${result.errors.length} errors`);
	const summary = parts.length > 0 ? `HeyPocket sync finished: ${parts.join(", ")}.` : "HeyPocket sync finished.";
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
