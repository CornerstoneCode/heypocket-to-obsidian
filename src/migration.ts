import { Modal, Notice, Setting, TFile, TFolder, normalizePath, type App } from "obsidian";
import {
	BASES_FILE_NAME,
	NoteIndex,
	PEOPLE_BASE_FILE_NAME,
	PocketClient,
	THREADS_BASE_FILE_NAME,
	TOPICS_BASE_FILE_NAME,
	ARCHIVE_FOLDER,
	MEETINGS_FOLDER,
	allocateRenderedPath,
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
 * Switching an existing vault to the structured layout. Nothing is deleted: meeting notes move to
 * Meetings/YYYY/YYYY-MM by recording id with Obsidian's own rename, so every link to them keeps
 * working, and the older generated notes move into an archive folder.
 */

export interface MigrationMove {
	id: string;
	from: string;
	to: string;
}

export interface MigrationPlan {
	moves: MigrationMove[];
	/** Notes that stay where they are: already in place, moved by you outside the notes folder, or gone from HeyPocket. */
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

/**
 * Work out every move before anything changes. One list request per 100 recordings gives each
 * note its local date and time. Notes are matched by recording id, never by title.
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
	const meetingsRoot = `${root}/${MEETINGS_FOLDER}`;
	const byId = new Map(recordings.map((recording) => [recording.id.trim(), recording]));
	const scoped = await indexNotes(markdownFilesInFolder(app, root), app);
	const moved = await notesFromIndex(app, noteIndex, [...byId.keys()], scoped);
	const notes = [...scoped, ...moved].filter((note) => !isUnder(note.path, `${root}/${ARCHIVE_FOLDER}`));
	const taken = new Set<string>();
	const isTaken = (path: string) => taken.has(path) || app.vault.getAbstractFileByPath(path) !== null;
	const moves: MigrationMove[] = [];
	let leftInPlace = 0;
	const seen = new Set<string>();
	for (const note of [...notes].sort((a, b) => a.path.localeCompare(b.path))) {
		const id = note.heypocketId.trim();
		const recording = byId.get(id);
		if (seen.has(id) || !recording || !isUnder(note.path, root) || isUnder(note.path, meetingsRoot)) {
			leftInPlace += 1;
			continue;
		}
		seen.add(id);
		const target = allocateRenderedPath(structuredNotePath(root, recordingTitle(recording), recordingLocalParts(recording, timeZone)), id, isTaken);
		taken.add(target);
		moves.push({ id, from: note.path, to: target });
	}

	const archiveRoot = `${root}/${ARCHIVE_FOLDER}/Classic layout ${localDate(parseLocalParts(now.toISOString(), timeZone))}`;
	const archive: { from: string; to: string }[] = [];
	const mindMap = app.vault.getAbstractFileByPath(normalizePath(settings.mindMapFolder.trim() || `${root}/Mind Map`));
	if (mindMap instanceof TFolder && mindMap.path !== root && !isUnder(root, mindMap.path)) {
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
	for (const name of [BASES_FILE_NAME, PEOPLE_BASE_FILE_NAME, THREADS_BASE_FILE_NAME, TOPICS_BASE_FILE_NAME]) {
		const file = app.vault.getAbstractFileByPath(`${root}/${name}`);
		if (file instanceof TFile) archive.push({ from: file.path, to: `${archiveRoot}/${name}` });
	}
	const rollup = app.vault.getAbstractFileByPath(normalizePath(sanitizeVaultFilePath(settings.actionItemsRollupPath, `${root}/HeyPocket Action Items.md`)));
	if (rollup instanceof TFile) archive.push({ from: rollup.path, to: `${archiveRoot}/${rollup.name}` });
	return { moves, leftInPlace, meetingNotes: notes.length, archive, archiveRoot };
}

/** Run a plan. A move that fails is reported and skipped. Nothing is ever deleted. */
export async function applyStructuredMigration(app: App, plan: MigrationPlan): Promise<MigrationResult> {
	const errors: string[] = [];
	let archived = 0;
	let moved = 0;
	for (const item of plan.archive) {
		try {
			const file = app.vault.getAbstractFileByPath(item.from);
			if (!file || app.vault.getAbstractFileByPath(item.to)) continue;
			await ensureFolder(app, parentFolder(item.to));
			await app.fileManager.renameFile(file, item.to);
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
			await app.fileManager.renameFile(file, move.to);
			moved += 1;
		} catch (error) {
			errors.push(`${move.from}: ${errorMessage(error)}`);
		}
	}
	return { moved, archived, errors };
}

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
		private readonly apiKey: string,
	) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText("Switch to structured notes");
		this.contentEl.createEl("p", { text: "Checking your notes. Nothing changes until you confirm." });
		void this.load()
			.then((plan) => {
				this.plan = plan;
				this.render();
			})
			.catch((error: unknown) => {
				this.contentEl.empty();
				this.contentEl.createEl("p", { text: `Could not prepare the switch: ${redact(errorMessage(error), this.apiKey)}` });
			});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const plan = this.plan;
		if (!plan) return;
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("p", {
			text: `Meeting notes move into the meetings folder, by year and month, named by local date and time. Links to them keep working. Your own text, extra properties, and checked items stay as they are.`,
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
				samples.createEl("li").createEl("code", { text: `${move.from} → ${move.to}` });
			}
		}
		contentEl.createEl("p", {
			text: "After the switch, a full sync rewrites each note in the new format. Series, project, and people notes are created from your meetings. Nothing is deleted.",
		});
		new Setting(contentEl)
			.addButton((button) =>
				button
					.setButtonText("Switch now")
					.setCta()
					.onClick(() => {
						button.setDisabled(true);
						void this.confirm(plan).finally(() => this.close());
					}),
			)
			.addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()));
	}
}

export function migrationNotice(result: MigrationResult): void {
	const parts = [`moved ${result.moved} notes`, `archived ${result.archived} older items`];
	const tail = result.errors.length > 0 ? ` ${result.errors.length} could not move: ${result.errors[0] ?? ""}` : "";
	new Notice(`HeyPocket switched to structured notes: ${parts.join(", ")}.${tail}`, 10000);
}
