import { Notice, TFile, TFolder, normalizePath, requestUrl, type App } from "obsidian";
import {
	PocketApiError,
	PocketClient,
	connectionFailureMessage,
	connectionSuccessMessage,
	lookbackStartDate,
	mergeNote,
	parseSpeakerAliases,
	planSync,
	recordingMatchesTagFilter,
	renderNewNote,
	selectForFetch,
	type ExistingNote,
	type HttpRequest,
	type HttpResponse,
	type Recording,
} from "./core";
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
}

export interface VaultSyncResult {
	ok: boolean;
	created: number;
	updated: number;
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
	const existing = indexExisting(app);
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
	const renderOptions = {
		includeTranscript: settings.includeTranscript,
		includeActionItems: settings.includeActionItems,
		tasksDueDate: settings.useTasksDueDateFormat,
		speakerAliases: aliases,
	};
	const linked: DailyLinkInput[] = [];

	for (const action of plan.creates) {
		try {
			const path = normalizePath(action.path);
			await ensureFolder(app, parentFolder(path));
			await app.vault.create(path, renderNewNote(action.recording, renderOptions));
			created += 1;
			linked.push({ path, recording: action.recording });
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
	errors.push(...(await writeActionItemsRollup(app, settings.actionItemsRollupPath, settings.enableActionItemsRollup)));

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

function indexExisting(app: App): ExistingNote[] {
	const notes: ExistingNote[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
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
