import { Notice, Plugin, TFile, TFolder, debounce, normalizePath } from "obsidian";
import {
	DEFAULT_MAX_THREADS,
	DEFAULT_MIND_MAP_FOLDER,
	DEFAULT_OVERVIEW_DAYS,
	DEFAULT_THREAD_MIN_RECORDINGS,
	MISSING_API_KEY_MESSAGE,
	MISSING_OWNER_MESSAGE,
	migrateApiKey,
	resolveApiKey,
	syncBlocker,
	dateRangeFromLookbackDays,
	filenamePatternToTemplate,
	isSyncDateRange,
	NoteIndex,
	normalizeSinceDate,
	type SyncDateRange,
	formatStatusBar,
	type SyncStatusKind,
	DEFAULT_PEOPLE_MIN_MEETINGS,
	mergeGraphColorGroups,
} from "./core";
import {
	emptyStructuredState,
	rebuildVisualMapsFromVault,
	runStructuredSync,
	writeStructuredBasesViews,
	type StructuredSyncState,
} from "./structured-sync";
import {
	StructuredMigrationModal,
	applyStructuredMigration,
	listAllRecordings,
	migrationNotice,
	planStructuredMigration,
	planVisualWorkspaceUpgrade,
	type MigrationPlan,
} from "./migration";
import { HeyPocketSettingTab, secretStore } from "./settings";
import { applyMindMap, ensureFolder, openPersonFocusMap, probePocketConnection, runVaultSync, type VaultSyncOptions } from "./vault-sync";
import { writeActionItemsRollup, writeBasesView } from "./vault-features";

export interface HeyPocketSettings {
	/** Name of the Obsidian secret that holds the API key. Empty when secret storage is not used. */
	apiKeySecretName: string;
	/** Plaintext fallback used only when Obsidian secret storage is unavailable. */
	apiKey: string;
	folder: string;
	filenamePattern: string;
	syncOnStartup: boolean;
	autoSyncIntervalMinutes: number;
	includeTranscript: boolean;
	includeActionItems: boolean;
	lookbackDays: number;
	/** Which recordings to import by recording date. Upgrades derive it from lookbackDays. */
	dateRange: SyncDateRange;
	/** YYYY-MM-DD, used when dateRange is since_date. */
	sinceDate: string;
	/** Seconds. Shorter recordings are left out. 0 syncs everything. */
	minDurationSeconds: number;
	/** Markdown template for the note body. Empty uses the built-in layout. */
	noteTemplate: string;
	notePathTemplate: string;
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
	/** On for new installs. A vault with saved settings keeps its saved choice. */
	enableMindMap: boolean;
	mindMapFolder: string;
	mindMapGraphLinks: boolean;
	mindMapCanvas: boolean;
	/** Days before your newest recording that the overview canvas covers. */
	mindMapRecentDays: number;
	/** Your name as it appears in HeyPocket. Required before the first sync. */
	ownerName: string;
	/** A name becomes a thread once this many meetings mention it. */
	threadMinRecordings: number;
	maxThreads: number;
	/** Words that never become threads, one per line or comma separated. */
	threadIgnoreTerms: string;
	/**
	 * structured: Meetings/YYYY/YYYY-MM notes with series, project, and people notes. classic: the
	 * 1.4 layout. New installs start structured. A vault that already has settings stays classic
	 * until you switch.
	 */
	layout: NoteLayout;
	/** Structured layout. One per line: text in a meeting title, an equals sign, then the project. */
	projectAliases: string;
	/** Structured layout. Words or names that are never a project. */
	projectIgnore: string;
	/** Structured layout. Names that never get a People note. */
	peopleHide: string;
	/** Structured layout. A named speaker gets a People note after this many meetings. */
	peopleMinMeetings: number;
}

export type NoteLayout = "classic" | "structured";

/** Workspace schema version: 2 = 1.6.0 All data/ + visual workspace layout. */
export const CURRENT_WORKSPACE_VERSION = 2;

export const DEFAULT_SETTINGS: HeyPocketSettings = {
	apiKeySecretName: "",
	apiKey: "",
	folder: "HeyPocket",
	filenamePattern: "YYYY-MM-DD Title",
	syncOnStartup: true,
	autoSyncIntervalMinutes: 30,
	includeTranscript: false,
	includeActionItems: true,
	lookbackDays: 30,
	dateRange: "last_30_days",
	sinceDate: "",
	minDurationSeconds: 0,
	noteTemplate: "",
	notePathTemplate: "{{date}} {{title}}",
	includeTags: "",
	excludeTags: "",
	linkDailyNotes: false,
	dailyNotesHeading: "## Conversations",
	dailyNotesFolder: "",
	enableBasesView: true,
	enableActionItemsRollup: false,
	actionItemsRollupPath: "HeyPocket/HeyPocket Action Items.md",
	useTasksDueDateFormat: false,
	speakerAliases: "",
	enableMindMap: true,
	mindMapFolder: DEFAULT_MIND_MAP_FOLDER,
	mindMapGraphLinks: true,
	mindMapCanvas: true,
	mindMapRecentDays: DEFAULT_OVERVIEW_DAYS,
	ownerName: "",
	threadMinRecordings: DEFAULT_THREAD_MIN_RECORDINGS,
	maxThreads: DEFAULT_MAX_THREADS,
	threadIgnoreTerms: "",
	layout: "structured",
	projectAliases: "",
	projectIgnore: "",
	peopleHide: "",
	peopleMinMeetings: DEFAULT_PEOPLE_MIN_MEETINGS,
};

export default class HeyPocketSyncPlugin extends Plugin {
	settings: HeyPocketSettings = { ...DEFAULT_SETTINGS };
	/** Where each recording note was last seen. Saved with the settings, never read from the whole vault. */
	private noteIndex = new NoteIndex();
	/** What the structured sync remembers between runs. Saved with the settings. */
	private structuredState: StructuredSyncState = emptyStructuredState();
	/** Persisted workspace schema version so the 1.6.0 auto-restructure runs once and never loops. */
	private workspaceVersion = CURRENT_WORKSPACE_VERSION;
	private readonly saveIndexSoon = debounce(() => void this.persistNoteIndex(), 2000, true);
	private syncing = false;
	private unloaded = false;
	/** Cancels a wait on HeyPocket when the plugin is turned off. */
	private readonly abort = new AbortController();
	private autoSyncId: number | null = null;
	private statusItem: HTMLElement | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();
		await this.migrateLegacyApiKey();

		this.registerNoteIndexEvents();
		this.addSettingTab(new HeyPocketSettingTab(this.app, this));
		this.addCommand({
			id: "sync-now",
			name: "Sync now",
			callback: () => {
				void this.sync({ force: false, reason: "manual" });
			},
		});
		this.addCommand({
			id: "resync-all",
			name: "Resync all",
			callback: () => {
				void this.sync({ force: true, reason: "manual" });
			},
		});
		this.addCommand({
			id: "rebuild-bases-view",
			name: "Rebuild HeyPocket Bases view",
			callback: () => {
				void this.rebuildBasesView();
			},
		});
		this.addCommand({
			id: "rebuild-action-items",
			name: "Rebuild HeyPocket action items",
			callback: () => {
				void this.rebuildActionItems();
			},
		});
		this.addCommand({
			id: "switch-to-structured",
			name: "Switch to structured notes",
			checkCallback: (checking) => {
				if (this.settings.layout !== "classic") return false;
				if (!checking) this.openMigration();
				return true;
			},
		});
		this.addCommand({
			id: "rebuild-visual-maps",
			name: "Rebuild HeyPocket visual maps",
			callback: () => {
				void this.rebuildVisualMaps();
			},
		});
		this.addCommand({
			id: "apply-graph-colors",
			name: "Apply HeyPocket graph colors",
			callback: () => {
				void this.applyGraphColors();
			},
		});
		this.addCommand({
			id: "rebuild-mind-map",
			name: "Rebuild HeyPocket Mind Map",
			callback: () => {
				void this.rebuildMindMap();
			},
		});
		this.addCommand({
			id: "open-focus-map",
			name: "Open HeyPocket focus map for this person",
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || file.extension !== "md" || !this.settings.enableMindMap || this.settings.layout !== "classic") return false;
				if (!checking) void openPersonFocusMap(this.app, this.settings, file);
				return true;
			},
		});
		this.addRibbonIcon("mic", "Sync HeyPocket", () => {
			void this.sync({ force: false, reason: "manual" });
		});
		this.mountStatusBar();

		this.scheduleAutoSync();
		if (!this.settings.ownerName.trim() && this.resolveApiKey()) {
			// A suggestion only. Sync never waits for your name.
			this.app.workspace.onLayoutReady(() => {
				if (!this.unloaded) new Notice(MISSING_OWNER_MESSAGE, 8000);
			});
		}
		if (this.settings.syncOnStartup) {
			this.app.workspace.onLayoutReady(() => {
				if (this.unloaded) return;
				void this.sync({ force: false, reason: "startup" });
			});
		}
	}

	onunload(): void {
		this.unloaded = true;
		this.abort.abort();
		if (this.noteIndex.needsSave) void this.persistNoteIndex();
		if (this.autoSyncId !== null) {
			window.clearInterval(this.autoSyncId);
			this.autoSyncId = null;
		}
	}

	async loadSettings(): Promise<void> {
		const data = (await this.loadData()) as
			| (Partial<HeyPocketSettings> & { noteIndex?: unknown; structuredState?: unknown; workspaceVersion?: unknown })
			| null;
		this.noteIndex = new NoteIndex(data?.noteIndex);
		this.structuredState = readStructuredState(data?.structuredState);
		const freshInstall = data === null || data === undefined;
		this.workspaceVersion = freshInstall
			? CURRENT_WORKSPACE_VERSION
			: typeof data.workspaceVersion === "number" && Number.isFinite(data.workspaceVersion)
				? Math.floor(data.workspaceVersion)
				: 1;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data ?? {});
		delete (this.settings as { noteIndex?: unknown }).noteIndex;
		delete (this.settings as { structuredState?: unknown }).structuredState;
		delete (this.settings as { workspaceVersion?: unknown }).workspaceVersion;
		this.settings.apiKey = typeof this.settings.apiKey === "string" ? this.settings.apiKey : "";
		this.settings.apiKeySecretName =
			typeof this.settings.apiKeySecretName === "string" ? this.settings.apiKeySecretName : "";
		this.settings.folder = typeof this.settings.folder === "string" ? this.settings.folder : DEFAULT_SETTINGS.folder;
		this.settings.filenamePattern =
			typeof this.settings.filenamePattern === "string"
				? this.settings.filenamePattern
				: DEFAULT_SETTINGS.filenamePattern;
		this.settings.syncOnStartup = this.settings.syncOnStartup === true;
		this.settings.includeTranscript = this.settings.includeTranscript === true;
		this.settings.includeActionItems = this.settings.includeActionItems !== false;
		this.settings.autoSyncIntervalMinutes = nonNegativeInt(
			this.settings.autoSyncIntervalMinutes,
			DEFAULT_SETTINGS.autoSyncIntervalMinutes,
		);
		this.settings.lookbackDays = nonNegativeInt(this.settings.lookbackDays, DEFAULT_SETTINGS.lookbackDays);
		this.settings.dateRange =
			data && isSyncDateRange(data.dateRange) ? data.dateRange : dateRangeFromLookbackDays(this.settings.lookbackDays);
		this.settings.sinceDate = normalizeSinceDate(this.settings.sinceDate);
		this.settings.minDurationSeconds = nonNegativeInt(this.settings.minDurationSeconds, 0);
		this.settings.noteTemplate = settingString(this.settings.noteTemplate, "");
		this.settings.includeTags = settingString(this.settings.includeTags, "");
		this.settings.excludeTags = settingString(this.settings.excludeTags, "");
		this.settings.dailyNotesFolder = settingString(this.settings.dailyNotesFolder, "");
		this.settings.speakerAliases = settingString(this.settings.speakerAliases, "");
		this.settings.dailyNotesHeading = nonEmptyString(
			this.settings.dailyNotesHeading,
			DEFAULT_SETTINGS.dailyNotesHeading,
		);
		this.settings.actionItemsRollupPath = nonEmptyString(
			this.settings.actionItemsRollupPath,
			DEFAULT_SETTINGS.actionItemsRollupPath,
		);
		this.settings.linkDailyNotes = this.settings.linkDailyNotes === true;
		// New installs get the visual workspace, Bases views, and action items rollup on. A vault that
		// already has saved settings keeps its API key and settings, then auto-upgrades once.
		this.settings.enableBasesView = freshInstall ? DEFAULT_SETTINGS.enableBasesView : data.enableBasesView === true;
		// New installs start on the structured layout, which keeps one action items note. A vault that
		// already has settings keeps its layout and every choice it made until you switch.
		this.settings.layout = data && (data.layout === "structured" || data.layout === "classic") ? data.layout : freshInstall ? "structured" : "classic";
		this.settings.enableActionItemsRollup = freshInstall ? true : data.enableActionItemsRollup === true;
		this.settings.useTasksDueDateFormat = this.settings.useTasksDueDateFormat === true;
		if (data && typeof data.notePathTemplate === "string") {
			this.settings.notePathTemplate = data.notePathTemplate.trim() || DEFAULT_SETTINGS.notePathTemplate;
		} else {
			const pattern =
				data && typeof data.filenamePattern === "string" ? data.filenamePattern : DEFAULT_SETTINGS.filenamePattern;
			this.settings.notePathTemplate = filenamePatternToTemplate(pattern);
		}
		this.settings.enableMindMap = freshInstall ? false : data.enableMindMap === true;
		this.settings.mindMapGraphLinks = this.settings.mindMapGraphLinks !== false;
		this.settings.mindMapCanvas = this.settings.mindMapCanvas !== false;
		this.settings.mindMapFolder = normalizeMindMapFolder(this.settings.mindMapFolder);
		this.settings.mindMapRecentDays = positiveInt(this.settings.mindMapRecentDays, DEFAULT_SETTINGS.mindMapRecentDays);
		this.settings.ownerName = settingString(this.settings.ownerName, "").replace(/\s+/g, " ").trim();
		this.settings.threadMinRecordings = Math.max(2, positiveInt(this.settings.threadMinRecordings, DEFAULT_SETTINGS.threadMinRecordings));
		this.settings.maxThreads = positiveInt(this.settings.maxThreads, DEFAULT_SETTINGS.maxThreads);
		this.settings.threadIgnoreTerms = settingString(this.settings.threadIgnoreTerms, "");
		this.settings.projectAliases = settingString(this.settings.projectAliases, "");
		this.settings.projectIgnore = settingString(this.settings.projectIgnore, "");
		this.settings.peopleHide = settingString(this.settings.peopleHide, "");
		this.settings.peopleMinMeetings = positiveInt(this.settings.peopleMinMeetings, DEFAULT_SETTINGS.peopleMinMeetings);
		delete (this.settings as { mindMapMaxRecordings?: unknown }).mindMapMaxRecordings;
	}

	async saveSettings(): Promise<void> {
		const stored = this.storedData();
		this.settings.apiKey = stored.apiKey;
		await this.saveData(stored);
		this.noteIndex.markSaved();
		this.scheduleAutoSync();
	}

	private storedData(): HeyPocketSettings & { noteIndex: Record<string, string>; structuredState: StructuredSyncState; workspaceVersion: number } {
		return {
			...this.settings,
			apiKey: this.settings.apiKeySecretName.trim() ? "" : this.settings.apiKey,
			noteIndex: this.noteIndex.toJSON(),
			structuredState: this.structuredState,
			workspaceVersion: this.workspaceVersion,
		};
	}

	private async persistNoteIndex(): Promise<void> {
		if (!this.noteIndex.needsSave) return;
		await this.saveData(this.storedData());
		this.noteIndex.markSaved();
	}

	/**
	 * Keep the remembered note paths current. A rename or move updates the path, a delete drops it,
	 * and a note that carries a heypocket_id is remembered where it lands, so a note moved out of
	 * the notes folder is still found on the next sync.
	 */
	private registerNoteIndexEvents(): void {
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				this.noteIndex.rename(oldPath, file.path);
				if (file instanceof TFile && file.extension === "md") {
					const id: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.["heypocket_id"];
					if (typeof id === "string" && id.trim()) this.noteIndex.set(id, file.path);
				}
				if (this.noteIndex.needsSave) this.saveIndexSoon();
			}),
		);
		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				this.noteIndex.removePath(file.path);
				if (this.noteIndex.needsSave) this.saveIndexSoon();
			}),
		);
	}

	resolveApiKey(): string {
		return resolveApiKey(this.settings, secretStore(this.app));
	}

	async sync(options: VaultSyncOptions): Promise<void> {
		if (this.syncing) {
			if (options.reason === "manual") new Notice("HeyPocket sync is already running.");
			return;
		}
		const apiKey = this.resolveApiKey();
		const blocked = syncBlocker({ apiKey });
		if (blocked) {
			if (options.reason === "manual") new Notice(blocked);
			return;
		}
		this.syncing = true;
		this.renderStatus("syncing");
		try {
			await this.relocateDefaultRollup();
			if (this.workspaceVersion < CURRENT_WORKSPACE_VERSION) {
				await this.upgradeToVisualWorkspace(apiKey, false);
			}
			const shared = {
				apiKey,
				folder: this.settings.folder,
				filenamePattern: this.settings.filenamePattern,
				notePathTemplate: this.settings.notePathTemplate,
				includeTranscript: this.settings.includeTranscript,
				includeActionItems: this.settings.includeActionItems,
				lookbackDays: this.settings.lookbackDays,
				dateRange: this.settings.dateRange,
				sinceDate: this.settings.sinceDate,
				minDurationSeconds: this.settings.minDurationSeconds,
				noteTemplate: this.settings.noteTemplate,
				includeTags: this.settings.includeTags,
				excludeTags: this.settings.excludeTags,
				linkDailyNotes: this.settings.linkDailyNotes,
				dailyNotesHeading: this.settings.dailyNotesHeading,
				dailyNotesFolder: this.settings.dailyNotesFolder,
				enableBasesView: this.settings.enableBasesView,
				enableActionItemsRollup: this.settings.enableActionItemsRollup,
				actionItemsRollupPath: this.settings.actionItemsRollupPath,
				useTasksDueDateFormat: this.settings.useTasksDueDateFormat,
				speakerAliases: this.settings.speakerAliases,
				enableMindMap: this.settings.enableMindMap,
				mindMapFolder: this.settings.mindMapFolder,
				mindMapGraphLinks: this.settings.mindMapGraphLinks,
				mindMapCanvas: this.settings.mindMapCanvas,
				mindMapRecentDays: this.settings.mindMapRecentDays,
				ownerName: this.settings.ownerName,
				threadMinRecordings: this.settings.threadMinRecordings,
				maxThreads: this.settings.maxThreads,
				threadIgnoreTerms: this.settings.threadIgnoreTerms,
			};
			const syncOptions = { ...options, noteIndex: this.noteIndex, signal: this.abort.signal };
			const result =
				this.settings.layout === "structured"
					? await runStructuredSync(
							this.app,
							{
								...shared,
								projectAliases: this.settings.projectAliases,
								projectIgnore: this.settings.projectIgnore,
								peopleHide: this.settings.peopleHide,
								peopleMinMeetings: this.settings.peopleMinMeetings,
							},
							{ ...syncOptions, state: this.structuredState },
						)
					: await runVaultSync(this.app, shared, syncOptions);
			if (this.settings.layout === "structured") await this.saveData(this.storedData());
			await this.persistNoteIndex();
			this.renderStatus(result.ok ? "synced" : "failed", new Date());
		} catch {
			this.renderStatus("failed");
		} finally {
			this.syncing = false;
		}
	}

	async testConnection(): Promise<void> {
		const apiKey = this.resolveApiKey();
		if (!apiKey) {
			new Notice(MISSING_API_KEY_MESSAGE);
			return;
		}
		const message = await probePocketConnection(apiKey, this.abort.signal);
		new Notice(message);
	}

	async rebuildBasesView(): Promise<void> {
		if (!this.settings.enableBasesView) {
			new Notice("Enable the Bases view in settings, then run this command again.");
			return;
		}
		if (this.settings.layout === "structured") {
			const root = normalizePath(this.settings.folder.trim() || DEFAULT_SETTINGS.folder);
			const errors = await writeStructuredBasesViews(this.app, root);
			new Notice(errors[0] ? `HeyPocket Bases view failed: ${errors[0]}` : "HeyPocket Bases views updated.");
			return;
		}
		const hubViews = this.settings.enableMindMap && this.settings.mindMapGraphLinks;
		const errors = await writeBasesView(this.app, this.settings.folder, true, hubViews);
		new Notice(errors[0] ? `HeyPocket Bases view failed: ${errors[0]}` : "HeyPocket Bases view updated.");
	}

	async rebuildActionItems(): Promise<void> {
		if (!this.settings.enableActionItemsRollup) {
			new Notice("Enable the action items rollup in settings, then run this command again.");
			return;
		}
		if (this.settings.layout === "structured") {
			// The structured rollup is rebuilt at the end of every sync from the meeting notes.
			await this.sync({ force: false, reason: "manual" });
			return;
		}
		const errors = await writeActionItemsRollup(this.app, this.settings.actionItemsRollupPath, true, this.settings.folder);
		new Notice(errors[0] ? `HeyPocket action items failed: ${errors[0]}` : "HeyPocket action items updated.");
	}

	async rebuildMindMap(): Promise<void> {
		if (this.settings.layout !== "classic") {
			new Notice("The mind map is part of the classic layout. Structured notes build series, project, and people notes on every sync.");
			return;
		}
		if (!this.settings.enableMindMap) {
			new Notice("HeyPocket Mind Map is off. Turn it on in settings, then try again.");
			return;
		}
		if (!this.settings.mindMapGraphLinks && !this.settings.mindMapCanvas) {
			new Notice("Turn on graph links or the canvas under HeyPocket Mind Map.");
			return;
		}
		const result = await applyMindMap(this.app, this.settings, []);
		const firstError = result.errors[0];
		if (firstError) {
			new Notice(`HeyPocket Mind Map could not finish: ${firstError}`);
			return;
		}
		const parts: string[] = [];
		if (result.hubsCreated > 0) parts.push(`created ${result.hubsCreated} notes`);
		if (result.hubsRetired > 0) parts.push(`retired ${result.hubsRetired} old notes`);
		if (result.canvasWritten) parts.push("updated the canvas");
		new Notice(parts.length > 0 ? `HeyPocket Mind Map rebuilt: ${parts.join(", ")}.` : "HeyPocket Mind Map rebuilt.");
	}

	/** Preview the switch to structured notes, and run it only when you confirm. */
	openMigration(): void {
		const apiKey = this.resolveApiKey();
		if (!apiKey) {
			new Notice(MISSING_API_KEY_MESSAGE);
			return;
		}
		if (this.syncing) {
			new Notice("HeyPocket sync is running. Try again when it finishes.");
			return;
		}
		new StructuredMigrationModal(
			this.app,
			async () => planStructuredMigration(this.app, this.settings, await listAllRecordings(apiKey, this.abort.signal), this.noteIndex, new Date()),
			(plan) => this.runMigration(plan),
			apiKey,
		).open();
	}

	async rebuildVisualMaps(): Promise<void> {
		if (this.settings.layout !== "structured") {
			new Notice("Visual maps are part of the structured visual workspace. Run sync now to upgrade your vault.");
			return;
		}
		const errors = await rebuildVisualMapsFromVault(this.app, this.settings);
		new Notice(errors[0] ? `HeyPocket visual maps failed: ${errors[0]}` : "HeyPocket visual maps updated.");
	}

	async applyGraphColors(): Promise<void> {
		const configPath = normalizePath(`${this.app.vault.configDir}/graph.json`);
		try {
			let existing: unknown = {};
			if (await this.app.vault.adapter.exists(configPath)) {
				const raw = await this.app.vault.adapter.read(configPath);
				if (raw.trim()) existing = JSON.parse(raw) as unknown;
			}
			const root = normalizePath(this.settings.folder.trim() || DEFAULT_SETTINGS.folder);
			const { config, added, updated } = mergeGraphColorGroups(existing, root);
			await this.app.vault.adapter.write(configPath, JSON.stringify(config, null, 2) + "\n");
			const parts: string[] = [];
			if (added > 0) parts.push(`added ${added}`);
			if (updated > 0) parts.push(`updated ${updated}`);
			new Notice(
				parts.length > 0
					? `HeyPocket Graph colors applied: ${parts.join(", ")} color ${added + updated === 1 ? "group" : "groups"}.`
					: "HeyPocket Graph colors are already up to date.",
			);
		} catch (error) {
			new Notice(`Could not update Graph colors: ${error instanceof Error ? error.message : "unknown error"}`);
		}
	}

	/**
	 * The default action items path is HeyPocket/HeyPocket Action Items.md. When the notes folder is
	 * somewhere else, that default would write the rollup outside it, so the rollup follows the notes
	 * folder instead, and an existing rollup at the old default place moves with it. A path you set
	 * yourself is never changed.
	 */
	private async relocateDefaultRollup(): Promise<void> {
		const root = normalizePath(this.settings.folder.trim() || DEFAULT_SETTINGS.folder);
		const current = normalizePath(this.settings.actionItemsRollupPath.trim() || DEFAULT_SETTINGS.actionItemsRollupPath);
		if (current !== DEFAULT_SETTINGS.actionItemsRollupPath || root === DEFAULT_SETTINGS.folder) return;
		const target = normalizePath(root + "/HeyPocket Action Items.md");
		try {
			const old = this.app.vault.getAbstractFileByPath(current);
			if (old instanceof TFile && !this.app.vault.getAbstractFileByPath(target)) {
				const parent = target.includes("/") ? target.slice(0, target.lastIndexOf("/")) : "";
				if (parent) await ensureFolder(this.app, parent);
				await this.app.vault.rename(old, target);
				const oldParent = this.app.vault.getAbstractFileByPath(DEFAULT_SETTINGS.folder);
				if (oldParent instanceof TFolder && oldParent.children.length === 0) {
					// Only the now-empty default folder is removed. A folder that still holds anything stays.
					await this.app.vault.adapter.rmdir(oldParent.path, false);
				}
			}
			this.settings.actionItemsRollupPath = target;
			await this.saveSettings();
		} catch {
			// Leave the rollup where it is and try again on the next sync.
		}
	}

	/**
	 * Automatically restructure an upgraded classic or 1.5.0 structured vault into the 1.6.0
	 * All data/ + visual workspace layout once. Never breaks saved API keys or deletes user data.
	 */
	async upgradeToVisualWorkspace(apiKey: string, rebuildAfterMove: boolean): Promise<void> {
		if (this.workspaceVersion >= CURRENT_WORKSPACE_VERSION) return;
		const now = new Date();
		const root = normalizePath(this.settings.folder.trim() || DEFAULT_SETTINGS.folder);
		if (this.settings.layout === "classic") {
			let recordings: Awaited<ReturnType<typeof listAllRecordings>> = [];
			if (apiKey.trim()) {
				try {
					recordings = await listAllRecordings(apiKey, this.abort.signal);
				} catch {
					// If the API is temporarily unreachable, skip restructuring on this run so it retries cleanly.
					return;
				}
			}
			const plan = await planStructuredMigration(this.app, this.settings, recordings, this.noteIndex, now);
			const result = await applyStructuredMigration(this.app, plan, this.noteIndex);
			this.settings.layout = "structured";
			this.settings.enableBasesView = true;
			this.settings.enableActionItemsRollup = true;
			this.workspaceVersion = CURRENT_WORKSPACE_VERSION;
			this.structuredState = { ...emptyStructuredState(), migrationPending: true };
			await this.saveSettings();
			if (result.moved > 0 || result.archived > 0) migrationNotice(result);
			if (rebuildAfterMove && apiKey.trim()) {
				await this.sync({ force: false, reason: "startup" });
			}
			return;
		}

		// Existing 1.5.0 structured vault: move raw folders into All data/ and archive HeyPocket Meetings.base.
		const plan = planVisualWorkspaceUpgrade(this.app, this.settings, now);
		const result = await applyStructuredMigration(this.app, plan, this.noteIndex);
		this.settings.enableBasesView = true;
		this.settings.enableActionItemsRollup = true;
		this.workspaceVersion = CURRENT_WORKSPACE_VERSION;
		await this.saveSettings();
		if (rebuildAfterMove) {
			await writeStructuredBasesViews(this.app, root);
			await rebuildVisualMapsFromVault(this.app, this.settings);
		}
		if (result.moved > 0 || result.archived > 0) migrationNotice(result);
	}

	/** Move notes, archive the older generated notes, switch the layout, then rewrite every note. */
	async runMigration(plan: MigrationPlan): Promise<void> {
		if (this.syncing || this.settings.layout !== "classic") return;
		const result = await applyStructuredMigration(this.app, plan, this.noteIndex);
		this.settings.layout = "structured";
		this.settings.enableBasesView = true;
		this.settings.enableActionItemsRollup = true;
		this.workspaceVersion = CURRENT_WORKSPACE_VERSION;
		this.structuredState = { ...emptyStructuredState(), migrationPending: true };
		await this.saveSettings();
		migrationNotice(result);
		await this.sync({ force: true, reason: "manual" });
	}

	private async migrateLegacyApiKey(): Promise<void> {
		let next: ReturnType<typeof migrateApiKey>;
		try {
			next = migrateApiKey(this.settings, secretStore(this.app));
		} catch {
			new Notice("HeyPocket could not move the API key into secret storage. It remains in plugin data.");
			return;
		}
		if (!next) return;
		this.settings.apiKeySecretName = next.apiKeySecretName;
		this.settings.apiKey = next.apiKey;
		await this.saveSettings();
	}

	private scheduleAutoSync(): void {
		if (this.autoSyncId !== null) {
			window.clearInterval(this.autoSyncId);
			this.autoSyncId = null;
		}
		const minutes = this.settings.autoSyncIntervalMinutes;
		if (!minutes || minutes <= 0) return;
		this.autoSyncId = window.setInterval(() => {
			void this.sync({ force: false, reason: "interval" });
		}, minutes * 60_000);
		this.registerInterval(this.autoSyncId);
	}

	private mountStatusBar(): void {
		this.statusItem = this.addStatusBarItem();
		this.statusItem.addClass("heypocket-status");
		this.statusItem.setAttr("aria-label", "Sync HeyPocket");
		this.renderStatus("idle");
		this.registerDomEvent(this.statusItem, "click", () => {
			void this.sync({ force: false, reason: "manual" });
		});
	}

	private renderStatus(kind: SyncStatusKind, at?: Date): void {
		this.statusItem?.setText(formatStatusBar(kind, at));
	}
}

function nonNegativeInt(value: unknown, fallback: number): number {
	const parsed = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(parsed) || parsed < 0) return fallback;
	return Math.floor(parsed);
}

function settingString(value: unknown, fallback: string): string {
	return typeof value === "string" ? value : fallback;
}

function nonEmptyString(value: unknown, fallback: string): string {
	if (typeof value !== "string") return fallback;
	const trimmed = value.trim();
	return trimmed || fallback;
}

function positiveInt(value: unknown, fallback: number): number {
	const parsed = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(parsed) || parsed < 1) return fallback;
	return Math.floor(parsed);
}

function normalizeMindMapFolder(value: unknown): string {
	if (typeof value !== "string") return DEFAULT_MIND_MAP_FOLDER;
	const normalized = normalizePath(value.trim());
	return normalized || DEFAULT_MIND_MAP_FOLDER;
}

function readStructuredState(value: unknown): StructuredSyncState {
	const state = emptyStructuredState();
	if (!value || typeof value !== "object") return state;
	const raw = value as Record<string, unknown>;
	if (typeof raw["lastSyncAt"] === "string") state.lastSyncAt = raw["lastSyncAt"];
	if (typeof raw["rangeKey"] === "string") state.rangeKey = raw["rangeKey"];
	if (raw["migrationPending"] === true) state.migrationPending = true;
	const ids = raw["emptyIds"];
	if (ids && typeof ids === "object") {
		for (const [id, updated] of Object.entries(ids as Record<string, unknown>)) {
			if (typeof updated === "string") state.emptyIds[id] = updated;
		}
	}
	return state;
}
