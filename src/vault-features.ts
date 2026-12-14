import { TFile, TFolder, normalizePath, requireApiVersion, type App } from "obsidian";
import {
	BASES_FILE_NAME,
	PEOPLE_BASE_FILE_NAME,
	THREADS_BASE_FILE_NAME,
	TOPICS_BASE_FILE_NAME,
	appendDailyNoteLink,
	extractNoteOpenQuestions,
	dailyNoteFilePath,
	extractOpenActionItems,
	joinVaultPath,
	recordingDate,
	recordingTitle,
	renderActionItemsRollup,
	renderPeopleBase,
	renderRecordingsBase,
	renderThreadsBase,
	renderTopicsBase,
	resolveDailyNoteLocation,
	sanitizeVaultFilePath,
	type ActionRollupNote,
	type Recording,
} from "./core";
import { markdownFilesInFolder } from "./vault-scope";

export interface DailyLinkInput {
	path: string;
	recording: Recording;
}

export interface DailyNotesPreferences {
	enabled: boolean;
	heading: string;
	folderOverride: string;
}

const DEFAULT_ROLLUP_PATH = "HeyPocket/HeyPocket Action Items.md";
const DEFAULT_NOTES_FOLDER = "HeyPocket";

export async function linkRecordingsIntoDailyNotes(
	app: App,
	preferences: DailyNotesPreferences,
	recordings: readonly DailyLinkInput[],
): Promise<string[]> {
	if (!preferences.enabled || recordings.length === 0) return [];
	const core = await readDailyNotesCore(app);
	const location = resolveDailyNoteLocation({
		folderOverride: preferences.folderOverride,
		coreFolder: core.folder,
		coreFormat: core.format,
	});
	const template = core.templatePath ? await readOptionalFile(app, core.templatePath) : "";
	const errors: string[] = [];
	const seen = new Set<string>();
	for (const item of recordings) {
		const date = recordingDate(item.recording);
		if (!date) continue;
		const key = `${date}\n${item.path}`;
		if (seen.has(key)) continue;
		seen.add(key);
		try {
			const dailyPath = normalizePath(dailyNoteFilePath(date, location.folder, location.format));
			await writeDailyLink(app, dailyPath, preferences.heading, item.path, recordingTitle(item.recording), template);
		} catch (error) {
			errors.push(errorText(error));
		}
	}
	return errors;
}

/**
 * Write the recordings base. With mind map hubs on, also write the People and Topics bases
 * next to it, so person and topic hubs can be sorted and filtered in Obsidian Bases.
 */
export async function writeBasesView(
	app: App,
	folder: string,
	enabled: boolean,
	hubViews = false,
): Promise<string[]> {
	if (!enabled) return [];
	const files: Array<[string, string]> = [[BASES_FILE_NAME, renderRecordingsBase()]];
	if (hubViews) {
		files.push([PEOPLE_BASE_FILE_NAME, renderPeopleBase()], [THREADS_BASE_FILE_NAME, renderThreadsBase()]);
	}
	const errors: string[] = [];
	// 1.3.x wrote a Topics base. Threads replace topics, so it goes to the trash, unless you edited it.
	try {
		const legacy = app.vault.getAbstractFileByPath(normalizePath(joinVaultPath(folder, TOPICS_BASE_FILE_NAME)));
		if (legacy instanceof TFile && (await app.vault.read(legacy)) === renderTopicsBase()) {
			if (requireApiVersion("1.6.6")) await app.fileManager.trashFile(legacy);
			else await app.vault.trash(legacy, true);
		}
	} catch (error) {
		errors.push(errorText(error));
	}
	for (const [name, body] of files) {
		try {
			await writeVaultFile(app, normalizePath(joinVaultPath(folder, name)), body);
		} catch (error) {
			errors.push(errorText(error));
		}
	}
	return errors;
}

/**
 * Rebuild the open action items note from recording notes under the HeyPocket notes folder.
 * The rest of the vault is not scanned.
 */
export async function writeActionItemsRollup(
	app: App,
	rollupPath: string,
	enabled: boolean,
	notesFolder: string,
): Promise<string[]> {
	if (!enabled) return [];
	try {
		const path = normalizePath(sanitizeVaultFilePath(rollupPath, DEFAULT_ROLLUP_PATH));
		const notes = await collectRollupNotes(app, path, notesFolder.trim() || DEFAULT_NOTES_FOLDER);
		await writeVaultFile(app, path, renderActionItemsRollup(notes));
		return [];
	} catch (error) {
		return [errorText(error)];
	}
}

async function writeDailyLink(
	app: App,
	dailyPath: string,
	heading: string,
	notePath: string,
	title: string,
	template: string,
): Promise<void> {
	const existing = app.vault.getAbstractFileByPath(dailyPath);
	if (existing instanceof TFile) {
		const current = await app.vault.read(existing);
		if (appendDailyNoteLink(current, heading, notePath, title) === current) return;
		await app.vault.process(existing, (data) => appendDailyNoteLink(data, heading, notePath, title));
		return;
	}
	if (existing) {
		throw new Error(`Cannot create the daily note ${dailyPath} because a folder already exists there.`);
	}
	await ensureFolder(app, parentFolder(dailyPath));
	await app.vault.create(dailyPath, appendDailyNoteLink(template, heading, notePath, title));
}

async function collectRollupNotes(app: App, rollupPath: string, notesFolder: string): Promise<ActionRollupNote[]> {
	const notes: ActionRollupNote[] = [];
	for (const file of markdownFilesInFolder(app, notesFolder)) {
		if (normalizePath(file.path) === rollupPath) continue;
		const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!isHeyPocketNote(frontmatter)) continue;
		const content = await app.vault.cachedRead(file);
		const openItems = extractOpenActionItems(content);
		const openQuestions = extractNoteOpenQuestions(content);
		if (openItems.length === 0 && openQuestions.length === 0) continue;
		notes.push({
			path: file.path,
			title: frontmatterTitle(frontmatter, file.basename),
			date: frontmatterDate(frontmatter?.["date"]),
			openItems,
			...(openQuestions.length > 0 ? { openQuestions } : {}),
		});
	}
	return notes;
}

function isHeyPocketNote(frontmatter: Record<string, unknown> | undefined): frontmatter is Record<string, unknown> {
	if (!frontmatter) return false;
	if (frontmatter["source"] === "heypocket") return true;
	return typeof frontmatter["heypocket_id"] === "string" && frontmatter["heypocket_id"].trim().length > 0;
}

function frontmatterTitle(frontmatter: Record<string, unknown> | undefined, fallback: string): string {
	const title = frontmatter?.["title"];
	if (typeof title === "string" && title.trim()) return title.trim();
	return fallback;
}

function frontmatterDate(value: unknown): string | null {
	if (typeof value === "string") {
		const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
		return match?.[1] ?? null;
	}
	return null;
}

interface DailyNotesCore {
	folder: string;
	format: string;
	templatePath: string;
}

async function readDailyNotesCore(app: App): Promise<DailyNotesCore> {
	const fromPlugin = readInternalDailyNotes(app);
	if (fromPlugin) return fromPlugin;
	const raw = await readOptionalFile(app, `${app.vault.configDir}/daily-notes.json`);
	if (!raw) return { folder: "", format: "", templatePath: "" };
	try {
		const parsed = JSON.parse(raw) as { folder?: unknown; format?: unknown; template?: unknown };
		return {
			folder: typeof parsed.folder === "string" ? parsed.folder : "",
			format: typeof parsed.format === "string" ? parsed.format : "",
			templatePath: typeof parsed.template === "string" ? parsed.template : "",
		};
	} catch {
		return { folder: "", format: "", templatePath: "" };
	}
}

function readInternalDailyNotes(app: App): DailyNotesCore | null {
	const plugins = (
		app as App & {
			internalPlugins?: {
				getPluginById?: (id: string) => { instance?: { options?: Record<string, unknown> } } | null;
			};
		}
	).internalPlugins;
	const plugin = plugins?.getPluginById?.("daily-notes");
	const options = plugin?.instance?.options;
	if (!options) return null;
	return {
		folder: typeof options["folder"] === "string" ? options["folder"] : "",
		format: typeof options["format"] === "string" ? options["format"] : "",
		templatePath: typeof options["template"] === "string" ? options["template"] : "",
	};
}

async function readOptionalFile(app: App, path: string): Promise<string> {
	const normalized = normalizePath(path);
	if (!normalized) return "";
	const file = app.vault.getAbstractFileByPath(normalized);
	if (file instanceof TFile) {
		try {
			return await app.vault.cachedRead(file);
		} catch {
			return "";
		}
	}
	try {
		return await app.vault.adapter.read(normalized);
	} catch {
		return "";
	}
}

async function writeVaultFile(app: App, path: string, content: string): Promise<void> {
	await ensureFolder(app, parentFolder(path));
	const existing = app.vault.getAbstractFileByPath(path);
	if (existing instanceof TFile) {
		if ((await app.vault.read(existing)) === content) return;
		await app.vault.modify(existing, content);
		return;
	}
	if (existing) {
		throw new Error(`Cannot write ${path} because a folder already exists there.`);
	}
	await app.vault.create(path, content);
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

function errorText(error: unknown): string {
	if (error instanceof Error && error.message.trim()) return error.message.trim();
	return "Unknown error";
}
