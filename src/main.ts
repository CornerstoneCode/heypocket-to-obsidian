import { Notice, Plugin, TFile, debounce, normalizePath } from "obsidian";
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
} from "./core";
import { HeyPocketSettingTab, secretStore } from "./settings";
import { applyMindMap, openPersonFocusMap, probePocketConnection, runVaultSync, type VaultSyncOptions } from "./vault-sync";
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
}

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
};

export default class HeyPocketSyncPlugin extends Plugin {
	settings: HeyPocketSettings = { ...DEFAULT_SETTINGS };
	/** Where each recording note was last seen. Saved with the settings, never read from the whole vault. */
	private noteIndex = new NoteIndex();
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
				if (!file || file.extension !== "md" || !this.settings.enableMindMap) return false;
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
		const data = (await this.loadData()) as (Partial<HeyPocketSettings> & { noteIndex?: unknown }) | null;
		this.noteIndex = new NoteIndex(data?.noteIndex);
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data ?? {});
		delete (this.settings as { noteIndex?: unknown }).noteIndex;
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
		// New installs get the mind map, Graph View links, and Bases views on. A vault that already
		// has saved settings keeps exactly what it had: a value it never saved stays off.
		const freshInstall = data === null || data === undefined;
		this.settings.enableBasesView = freshInstall ? DEFAULT_SETTINGS.enableBasesView : data.enableBasesView === true;
		this.settings.enableActionItemsRollup = this.settings.enableActionItemsRollup === true;
		this.settings.useTasksDueDateFormat = this.settings.useTasksDueDateFormat === true;
		if (data && typeof data.notePathTemplate === "string") {
			this.settings.notePathTemplate = data.notePathTemplate.trim() || DEFAULT_SETTINGS.notePathTemplate;
		} else {
			const pattern =
				data && typeof data.filenamePattern === "string" ? data.filenamePattern : DEFAULT_SETTINGS.filenamePattern;
			this.settings.notePathTemplate = filenamePatternToTemplate(pattern);
		}
		this.settings.enableMindMap = freshInstall ? DEFAULT_SETTINGS.enableMindMap : data.enableMindMap === true;
		this.settings.mindMapGraphLinks = this.settings.mindMapGraphLinks !== false;
		this.settings.mindMapCanvas = this.settings.mindMapCanvas !== false;
		this.settings.mindMapFolder = normalizeMindMapFolder(this.settings.mindMapFolder);
		this.settings.mindMapRecentDays = positiveInt(this.settings.mindMapRecentDays, DEFAULT_SETTINGS.mindMapRecentDays);
		this.settings.ownerName = settingString(this.settings.ownerName, "").replace(/\s+/g, " ").trim();
		this.settings.threadMinRecordings = Math.max(2, positiveInt(this.settings.threadMinRecordings, DEFAULT_SETTINGS.threadMinRecordings));
		this.settings.maxThreads = positiveInt(this.settings.maxThreads, DEFAULT_SETTINGS.maxThreads);
		this.settings.threadIgnoreTerms = settingString(this.settings.threadIgnoreTerms, "");
		delete (this.settings as { mindMapMaxRecordings?: unknown }).mindMapMaxRecordings;
	}

	async saveSettings(): Promise<void> {
		const stored = this.storedData();
		this.settings.apiKey = stored.apiKey;
		await this.saveData(stored);
		this.noteIndex.markSaved();
		this.scheduleAutoSync();
	}

	private storedData(): HeyPocketSettings & { noteIndex: Record<string, string> } {
		return {
			...this.settings,
			apiKey: this.settings.apiKeySecretName.trim() ? "" : this.settings.apiKey,
			noteIndex: this.noteIndex.toJSON(),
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
			const result = await runVaultSync(
				this.app,
				{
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
				},
				{ ...options, noteIndex: this.noteIndex, signal: this.abort.signal },
			);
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
		const hubViews = this.settings.enableMindMap && this.settings.mindMapGraphLinks;
		const errors = await writeBasesView(this.app, this.settings.folder, true, hubViews);
		new Notice(errors[0] ? `HeyPocket Bases view failed: ${errors[0]}` : "HeyPocket Bases view updated.");
	}

	async rebuildActionItems(): Promise<void> {
		if (!this.settings.enableActionItemsRollup) {
			new Notice("Enable the action items rollup in settings, then run this command again.");
			return;
		}
		const errors = await writeActionItemsRollup(this.app, this.settings.actionItemsRollupPath, true, this.settings.folder);
		new Notice(errors[0] ? `HeyPocket action items failed: ${errors[0]}` : "HeyPocket action items updated.");
	}

	async rebuildMindMap(): Promise<void> {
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
