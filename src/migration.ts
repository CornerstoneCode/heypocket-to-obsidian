import { Modal, Notice, Setting, TFile, TFolder, normalizePath, parseLinktext, requireApiVersion, type App } from "obsidian";
import {
	ARCHIVE_FOLDER,
	BASES_FILE_NAME,
	MEETINGS_BASE_FILE_NAME,
	MEETINGS_FOLDER,
	NoteIndex,
	PEOPLE_BASE_FILE_NAME,
	PEOPLE_FOLDER,
	PROJECTS_FOLDER,
	PocketClient,
	SERIES_FOLDER,
	THREADS_BASE_FILE_NAME,
	TOPICS_BASE_FILE_NAME,
	TRANSCRIPTS_FOLDER,
	allocateRenderedPath,
	applyLinkFixes,
	dataRoot,
	type LinkFix,
	localDate,
	parseLocalParts,
	recordingLocalParts,
	recordingTitle,
	sanitizeVaultFilePath,
	structuredNotePath,
	type Recording,
} from "./core";
import { ensureFolder, errorMessage, indexNotes, notesFromIndex, obsidianRequest, parentFolder, redact } from "./vault-sync";
import { filesInFolder, markdownFilesInFolder } from "./vault-scope";

/**
 * Upgrading an existing vault to the 1.6.0 visual workspace (All data/ + top-level signal views).
 * Nothing is deleted: meeting notes and raw folders move with Obsidian's own rename, every link
 * across the vault is rewritten to the new path, and older generated hubs/bases move into
 * All data/Archive.
 */

export interface MigrationMove {
	id: string;
	from: string;
	to: string;
}

export interface MigrationPlan {
	moves: MigrationMove[];
	/** Notes that stay where they are: already in place, moved by you outside the notes folder, or duplicates. */
	leftInPlace: number;
	/** Meeting notes found. */
	meetingNotes: number;
	archive: { from: string; to: string }[];
	archiveRoot: string;
}

export interface MigrationSettings {
	folder: string;
	mindMapFolder: string;
	actionItemsRollupPath: string;
}

export interface MigrationResult {
	moved: number;
	archived: number;
	errors: string[];
}

function isUnder(path: string, folder: string): boolean {
	return folder === "" || path === folder || path.startsWith(`${folder}/`);
}

function containsMeetingNote(app: App, folder: TFolder): boolean {
	for (const file of filesInFolder(app, folder.path)) {
		if (file.extension !== "md") continue;
		const id: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.["heypocket_id"];
		if (typeof id === "string" && id.trim()) return true;
	}
	return false;
}

function fallbackTitleAndParts(app: App, notePath: string, timeZone?: string): { title: string; parts: ReturnType<typeof parseLocalParts> } {
	const file = app.vault.getAbstractFileByPath(notePath);
	const fm = file instanceof TFile ? app.metadataCache.getFileCache(file)?.frontmatter : undefined;
	const rawDate = typeof fm?.["date"] === "string" ? fm["date"].trim() : "";
	const rawTitle = typeof fm?.["title"] === "string" ? fm["title"].trim() : "";
	const baseName = file instanceof TFile ? file.basename : notePath.split("/").pop()?.replace(/\.md$/i, "") ?? "Untitled";
	const dateMatch = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/.exec(baseName);
	const title = rawTitle || dateMatch?.[2]?.trim() || baseName;
	const dateStr = rawDate || dateMatch?.[1] || "";
	return { title, parts: dateStr ? parseLocalParts(dateStr, timeZone) : undefined };
}

/**
 * Work out every move before anything changes for a classic vault (1.2.2 through 1.5.0 classic).
 * Notes are matched by recording id when present in the API response, and fall back to frontmatter
 * date and title so no old recording note is left stranded at the top level.
 */
export async function planStructuredMigration(
	app: App,
	settings: MigrationSettings,
	recordings: readonly Recording[],
	noteIndex: NoteIndex,
	now: Date,
	timeZone?: string,
): Promise<MigrationPlan> {
	const root = normalizePath(settings.folder.trim() || "HeyPocket") || "HeyPocket";
	const base = dataRoot(root);
	const meetingsRoot = `${base}/${MEETINGS_FOLDER}`;
	const archivePrefix = `${base}/${ARCHIVE_FOLDER}`;
	const legacyArchivePrefix = `${root}/${ARCHIVE_FOLDER}`;
	const byId = new Map(recordings.map((recording) => [recording.id.trim(), recording]));
	const scoped = await indexNotes(markdownFilesInFolder(app, root), app);
	const moved = await notesFromIndex(app, noteIndex, [...byId.keys()], scoped);
	const notes = [...scoped, ...moved].filter(
		(note) => !isUnder(note.path, archivePrefix) && !isUnder(note.path, legacyArchivePrefix),
	);
	const taken = new Set<string>();
	const isTaken = (path: string) => taken.has(path) || app.vault.getAbstractFileByPath(path) !== null;
	const moves: MigrationMove[] = [];
	let leftInPlace = 0;
	const seen = new Set<string>();
	for (const note of [...notes].sort((a, b) => a.path.localeCompare(b.path))) {
		const id = note.heypocketId.trim();
		if (seen.has(id) || !isUnder(note.path, root) || isUnder(note.path, meetingsRoot)) {
			leftInPlace += 1;
			continue;
		}
		seen.add(id);
		const recording = byId.get(id);
		const desired = recording
			? structuredNotePath(root, recordingTitle(recording), recordingLocalParts(recording, timeZone))
			: (() => {
					const fallback = fallbackTitleAndParts(app, note.path, timeZone);
					return structuredNotePath(root, fallback.title, fallback.parts);
				})();
		const target = allocateRenderedPath(desired, id, isTaken);
		taken.add(target);
		moves.push({ id, from: note.path, to: target });
	}

	const archiveRoot = `${archivePrefix}/Classic layout ${localDate(parseLocalParts(now.toISOString(), timeZone))}`;
	const archive: { from: string; to: string }[] = [];
	const mindMap = app.vault.getAbstractFileByPath(normalizePath(settings.mindMapFolder.trim() || `${root}/Mind Map`));
	if (mindMap instanceof TFolder && mindMap.path !== root && !isUnder(root, mindMap.path) && !isUnder(mindMap.path, base)) {
		if (!containsMeetingNote(app, mindMap)) {
			archive.push({ from: mindMap.path, to: `${archiveRoot}/${mindMap.name}` });
		} else {
			for (const file of filesInFolder(app, mindMap.path)) {
				const id: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.["heypocket_id"];
				if (typeof id === "string" && id.trim()) continue;
				archive.push({ from: file.path, to: `${archiveRoot}/${file.path.slice(mindMap.path.length + 1)}` });
			}
		}
	}
	for (const name of [BASES_FILE_NAME, PEOPLE_BASE_FILE_NAME, THREADS_BASE_FILE_NAME, TOPICS_BASE_FILE_NAME, MEETINGS_BASE_FILE_NAME]) {
		const file = app.vault.getAbstractFileByPath(`${root}/${name}`);
		if (file instanceof TFile) archive.push({ from: file.path, to: `${archiveRoot}/${name}` });
	}
	const rollup = app.vault.getAbstractFileByPath(normalizePath(sanitizeVaultFilePath(settings.actionItemsRollupPath, `${root}/HeyPocket Action Items.md`)));
	if (rollup instanceof TFile) archive.push({ from: rollup.path, to: `${archiveRoot}/${rollup.name}` });
	return { moves, leftInPlace, meetingNotes: notes.length, archive, archiveRoot };
}

/**
 * Plan the 1.5.0 structured -> 1.6.0 visual workspace move: tuck Meetings, Transcripts, Series,
 * Projects, People, and Archive into All data/ and archive the old top-level HeyPocket Meetings.base.
 */
export function planVisualWorkspaceUpgrade(
	app: App,
	settings: Pick<MigrationSettings, "folder">,
	now: Date,
	timeZone?: string,
): MigrationPlan {
	const root = normalizePath(settings.folder.trim() || "HeyPocket") || "HeyPocket";
	const base = dataRoot(root);
	const archiveRoot = `${base}/${ARCHIVE_FOLDER}/Previous layout ${localDate(parseLocalParts(now.toISOString(), timeZone))}`;
	const archive: { from: string; to: string }[] = [];
	const moves: MigrationMove[] = [];
	let meetingNotes = 0;

	const legacyFolders = [MEETINGS_FOLDER, TRANSCRIPTS_FOLDER, SERIES_FOLDER, PROJECTS_FOLDER, PEOPLE_FOLDER, ARCHIVE_FOLDER];
	for (const name of legacyFolders) {
		const fromPath = normalizePath(`${root}/${name}`);
		const toPath = normalizePath(`${base}/${name}`);
		const folder = app.vault.getAbstractFileByPath(fromPath);
		if (!(folder instanceof TFolder)) continue;
		const folderFiles = filesInFolder(app, folder.path);
		if (name === MEETINGS_FOLDER) meetingNotes += folderFiles.filter((f) => f.extension === "md").length;
		if (!app.vault.getAbstractFileByPath(toPath)) {
			// Whole-folder rename moves the entire tree atomically and leaves no empty legacy folder.
			archive.push({ from: fromPath, to: toPath });
		} else {
			for (const file of folderFiles) {
				const rel = file.path.slice(fromPath.length + 1);
				moves.push({ id: "", from: file.path, to: normalizePath(`${toPath}/${rel}`) });
			}
		}
	}

	for (const name of [MEETINGS_BASE_FILE_NAME, BASES_FILE_NAME, PEOPLE_BASE_FILE_NAME, TOPICS_BASE_FILE_NAME]) {
		const file = app.vault.getAbstractFileByPath(`${root}/${name}`);
		if (file instanceof TFile) archive.push({ from: file.path, to: `${archiveRoot}/${name}` });
	}

	return { moves, leftInPlace: 0, meetingNotes, archive, archiveRoot };
}

/**
 * Run a plan. Files and folders move with a plain rename, so Obsidian never asks about each one,
 * and every link to a moved file is then rewritten to its new place. Nothing is ever deleted.
 */
export async function applyStructuredMigration(
	app: App,
	plan: MigrationPlan,
	noteIndex?: NoteIndex,
): Promise<MigrationResult> {
	const errors: string[] = [];
	let archived = 0;
	let moved = 0;
	const destinations = new Map<string, string>();
	for (const item of plan.archive) {
		const node = app.vault.getAbstractFileByPath(item.from);
		if (node instanceof TFolder) {
			for (const file of filesInFolder(app, node.path)) destinations.set(file.path, item.to + file.path.slice(node.path.length));
		} else if (node instanceof TFile) {
			destinations.set(node.path, item.to);
		}
	}
	for (const move of plan.moves) destinations.set(move.from, move.to);
	const fixes = await collectLinkFixes(app, destinations);
	const done = new Map<string, string>();

	for (const item of plan.archive) {
		try {
			const node = app.vault.getAbstractFileByPath(item.from);
			if (!node || app.vault.getAbstractFileByPath(item.to)) continue;
			await ensureFolder(app, parentFolder(item.to));
			await app.vault.rename(node, item.to);
			if (node instanceof TFolder) {
				for (const [from, to] of destinations) {
					if (from.startsWith(item.from + "/")) {
						done.set(from, to);
						noteIndex?.rename(from, to);
					}
				}
			} else {
				done.set(item.from, item.to);
				noteIndex?.rename(item.from, item.to);
			}
			archived += 1;
		} catch (error) {
			errors.push(`${item.from}: ${errorMessage(error)}`);
		}
	}
	for (const move of plan.moves) {
		try {
			const file = app.vault.getAbstractFileByPath(move.from);
			if (!(file instanceof TFile) || app.vault.getAbstractFileByPath(move.to)) continue;
			await ensureFolder(app, parentFolder(move.to));
			await app.vault.rename(file, move.to);
			done.set(move.from, move.to);
			noteIndex?.rename(move.from, move.to);
			moved += 1;
		} catch (error) {
			errors.push(`${move.from}: ${errorMessage(error)}`);
		}
	}

	// Point every link at the new place. Only links to files that really moved are touched.
	const bySource = new Map<string, LinkFix[]>();
	for (const item of fixes) {
		const to = done.get(item.target);
		if (!to) continue;
		const source = done.get(item.source) ?? item.source;
		const list = bySource.get(source) ?? [];
		list.push({ start: item.start, end: item.end, original: item.original, newPath: to, subpath: item.subpath, ...(item.canvasFile ? { canvasFile: true } : {}) });
		bySource.set(source, list);
	}
	for (const [source, list] of bySource) {
		try {
			const file = app.vault.getAbstractFileByPath(source);
			if (!(file instanceof TFile)) continue;
			await app.vault.process(file, (data) => applyMovedLinkFixes(data, list));
		} catch (error) {
			errors.push(`${source}: ${errorMessage(error)}`);
		}
	}
	return { moved, archived, errors };
}

/** Rewrite moved links, and bare paths stored in canvas file nodes. */
function applyMovedLinkFixes(text: string, fixes: readonly (LinkFix & { canvasFile?: boolean })[]): string {
	let result = applyLinkFixes(
		text,
		fixes.filter((fix) => !fix.canvasFile),
	);
	for (const fix of [...fixes].filter((fix) => fix.canvasFile).sort((a, b) => b.start - a.start)) {
		if (result.slice(fix.start, fix.end) !== fix.original) continue;
		result = result.slice(0, fix.start) + fix.newPath + result.slice(fix.end);
	}
	return result;
}

interface PendingFix {
	source: string;
	target: string;
	start: number;
	end: number;
	original: string;
	subpath: string;
	/** A canvas file node stores the bare path, so it is replaced directly. */
	canvasFile?: boolean;
}

/**
 * Links that point at a file about to move. Found by reading the notes and canvases themselves,
 * not only Obsidian's link index: right after Obsidian starts, that index can still be incomplete,
 * and a link it has not resolved yet would be left pointing at the old place.
 */
async function collectLinkFixes(app: App, destinations: ReadonlyMap<string, string>): Promise<PendingFix[]> {
	const fixes: PendingFix[] = [];
	if (destinations.size === 0) return fixes;
	const allFiles = filesInFolder(app, "");
	const known = new Set(allFiles.map((file) => file.path));
	const byName = new Map<string, string[]>();
	for (const path of known) {
		const name = (path.split("/").pop() ?? path).toLowerCase();
		byName.set(name, [...(byName.get(name) ?? []), path]);
	}
	const existing = (path: string): string | null => {
		if (known.has(path)) return path;
		if (known.has(path + ".md")) return path + ".md";
		if (known.has(path + ".canvas")) return path + ".canvas";
		return null;
	};
	const resolve = (linkpath: string, source: string): string | null => {
		let clean = linkpath.trim();
		try {
			clean = decodeURI(clean);
		} catch {
			// Keep the link as written when it is not valid percent-encoding.
		}
		clean = clean.replace(/^\/+/, "");
		if (!clean) return null;
		const direct = existing(normalizePath(clean));
		if (direct) return direct;
		const folder = parentFolder(source);
		if (folder) {
			const relative = existing(normalizePath(folder + "/" + clean));
			if (relative) return relative;
		}
		if (!clean.includes("/")) {
			const lower = clean.toLowerCase();
			for (const name of [lower, lower + ".md", lower + ".canvas"]) {
				const matches = byName.get(name);
				if (matches && matches.length === 1) return matches[0] ?? null;
			}
		}
		const cached = app.metadataCache.getFirstLinkpathDest(linkpath, source);
		return cached ? cached.path : null;
	};

	for (const file of allFiles) {
		const lowerPath = file.path.toLowerCase();
		const isMarkdown = lowerPath.endsWith(".md");
		const isCanvas = lowerPath.endsWith(".canvas");
		if (!isMarkdown && !isCanvas) continue;
		let text: string;
		try {
			text = await app.vault.read(file);
		} catch {
			continue;
		}
		for (const match of text.matchAll(LINK_PATTERN)) {
			const original = match[0];
			const linktext = match[1] !== undefined ? match[1] : (match[2] ?? "");
			const trimmed = linktext.trim();
			if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) continue;
			const { path, subpath } = parseLinktext(trimmed);
			const dest = resolve(path, file.path);
			if (!dest || !destinations.has(dest)) continue;
			const start = match.index ?? 0;
			fixes.push({ source: file.path, target: dest, start, end: start + original.length, original, subpath });
		}
		if (isCanvas) {
			for (const match of text.matchAll(CANVAS_FILE_PATTERN)) {
				const raw = match[2] ?? "";
				const dest = existing(normalizePath(raw)) ?? raw;
				if (!destinations.has(dest)) continue;
				const start = (match.index ?? 0) + (match[1] ?? "").length;
				fixes.push({ source: file.path, target: dest, start, end: start + raw.length, original: raw, subpath: "", canvasFile: true });
			}
		}
	}
	return fixes;
}

/** Wikilinks (with optional alias or embed) and Markdown links. */
const LINK_PATTERN = /!?\[\[([^\]|\n]*?)(?:\|[^\]\n]*)?\]\]|!?\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
/** File nodes in a canvas, which store the vault path directly. */
const CANVAS_FILE_PATTERN = /("file"\s*:\s*")([^"]+)(")/g;

/** Every recording in HeyPocket, for matching notes by id. */
export async function listAllRecordings(apiKey: string, signal?: AbortSignal): Promise<Recording[]> {
	const client = new PocketClient({ apiKey, request: (request) => obsidianRequest(request), ...(signal ? { signal } : {}) });
	return client.listRecordings({ limit: 100 });
}

/** Shows what the switch will do, and runs it only when you confirm. */
export class StructuredMigrationModal extends Modal {
	private plan: MigrationPlan | null = null;

	constructor(
		app: App,
		private readonly load: () => Promise<MigrationPlan>,
		private readonly confirm: (plan: MigrationPlan) => Promise<void>,
		private readonly secretToRedact = "",
	) {
		super(app);
	}

	onOpen(): void {
		if (requireApiVersion("1.5.1")) this.setTitle("Switch to visual workspace");
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("p", { text: "Checking your notes and HeyPocket recordings..." });
		void this.load()
			.then((plan) => {
				this.plan = plan;
				this.renderPlan();
			})
			.catch((error) => {
				contentEl.empty();
				const message = redact(errorMessage(error), this.secretToRedact);
				contentEl.createEl("p", { text: `Could not prepare the switch: ${message}` });
				new Setting(contentEl).addButton((button) => button.setButtonText("Close").onClick(() => this.close()));
			});
	}

	private renderPlan(): void {
		const plan = this.plan;
		if (!plan) return;
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("p", {
			text: "Meeting notes move into the meetings folder, by year and month, named by local date and time. Links to them keep working. Your own text, extra properties, and checked items stay as they are.",
		});
		const list = contentEl.createEl("ul");
		list.createEl("li", { text: `${plan.meetingNotes} meeting notes found` });
		list.createEl("li", { text: `${plan.moves.length} move to the new folders` });
		list.createEl("li", { text: `${plan.leftInPlace} stay where they are` });
		list.createEl("li", { text: `${plan.archive.length} older generated notes and views move to ${plan.archiveRoot}` });
		if (plan.moves.length > 0) {
			contentEl.createEl("p", { text: "Examples:" });
			const samples = contentEl.createEl("ul");
			for (const move of plan.moves.slice(0, 5)) {
				samples.createEl("li").createEl("code", { text: `${move.from} -> ${move.to}` });
			}
		}
		contentEl.createEl("p", {
			text: "After the switch, a full sync rewrites each note in the new format and builds the threads view and visual maps. Nothing is deleted.",
		});
		new Setting(contentEl)
			.addButton((button) =>
				button
					.setButtonText("Switch now")
					.setCta()
					.onClick(() => {
						button.setDisabled(true);
						this.close();
						new Notice("Updating vault to the visual workspace. This can take a minute for a large vault.");
						void this.confirm(plan);
					}),
			)
			.addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()));
	}
}

export function migrationNotice(result: MigrationResult): void {
	const tail = result.errors.length > 0 ? ` (${result.errors.length} could not move: ${result.errors[0] ?? ""})` : "";
	new Notice(
		`HeyPocket Sync updated your vault to the new visual workspace. Previous hub files were archived under All data/Archive.${tail}`,
		10000,
	);
}
