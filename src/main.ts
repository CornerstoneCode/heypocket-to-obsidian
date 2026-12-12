import { Notice, Plugin, normalizePath } from "obsidian";
import {
	DEFAULT_MIND_MAP_FOLDER,
	DEFAULT_MIND_MAP_MAX_RECORDINGS,
	dateRangeFromLookbackDays,
	filenamePatternToTemplate,
	isSyncDateRange,
	normalizeSinceDate,
	type SyncDateRange,
	formatStatusBar,
	type SyncStatusKind,
} from "./core";
import { FALLBACK_SECRET_ID, HeyPocketSettingTab, canUseSecretStorage, readSecret, writeSecret } from "./settings";
import { applyMindMap, probePocketConnection, runVaultSync, type VaultSyncOptions } from "./vault-sync";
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
	/** Off by default so existing vaults stay unchanged until the user opts in. */
	enableMindMap: boolean;
	mindMapFolder: string;
	mindMapGraphLinks: boolean;
	mindMapCanvas: boolean;
	mindMapMaxRecordings: number;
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
	mindMapMaxRecordings: DEFAULT_MIND_MAP_MAX_RECORDINGS,
};

export default class HeyPocketSyncPlugin extends Plugin {
	settings: HeyPocketSettings = { ...DEFAULT_SETTINGS };
	private syncing = false;
	private unloaded = false;
	private autoSyncId: number | null = null;
	private statusItem: HTMLElement | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();
		await this.migrateLegacyApiKey();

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
		this.addRibbonIcon("mic", "Sync HeyPocket", () => {
			void this.sync({ force: false, reason: "manual" });
		});
		this.mountStatusBar();

		this.scheduleAutoSync();
		if (this.settings.syncOnStartup) {
			this.app.workspace.onLayoutReady(() => {
				if (this.unloaded) return;
				void this.sync({ force: false, reason: "startup" });
			});
		}
	}

	onunload(): void {
		this.unloaded = true;
		if (this.autoSyncId !== null) {
			window.clearInterval(this.autoSyncId);
			this.autoSyncId = null;
		}
	}

	async loadSettings(): Promise<void> {
		const data = (await this.loadData()) as Partial<HeyPocketSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data ?? {});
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
		this.settings.mindMapMaxRecordings = positiveInt(
			this.settings.mindMapMaxRecordings,
			DEFAULT_SETTINGS.mindMapMaxRecordings,
		);
	}

	async saveSettings(): Promise<void> {
		const stored: HeyPocketSettings = {
			...this.settings,
			apiKey: this.settings.apiKeySecretName.trim() ? "" : this.settings.apiKey,
		};
		this.settings.apiKey = stored.apiKey;
		await this.saveData(stored);
		this.scheduleAutoSync();
	}

	resolveApiKey(): string {
		const name = this.settings.apiKeySecretName.trim();
		if (name) {
			const secret = readSecret(this.app, name);
			if (secret?.trim()) return secret.trim();
		}
		return this.settings.apiKey.trim();
	}

	async sync(options: VaultSyncOptions): Promise<void> {
		if (this.syncing) {
			if (options.reason === "manual") new Notice("HeyPocket sync is already running.");
			return;
		}
		const apiKey = this.resolveApiKey();
		if (!apiKey) {
			if (options.reason === "manual") new Notice("Add a HeyPocket API key in plugin settings.");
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
					mindMapMaxRecordings: this.settings.mindMapMaxRecordings,
				},
				options,
			);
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
			new Notice("Add a HeyPocket API key in plugin settings.");
			return;
		}
		const message = await probePocketConnection(apiKey);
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
		if (result.hubsCreated > 0) parts.push(`created ${result.hubsCreated} hub notes`);
		if (result.canvasWritten) parts.push("updated the canvas");
		new Notice(parts.length > 0 ? `HeyPocket Mind Map rebuilt: ${parts.join(", ")}.` : "HeyPocket Mind Map rebuilt.");
	}

	private async migrateLegacyApiKey(): Promise<void> {
		const legacy = this.settings.apiKey.trim();
		if (!legacy || !canUseSecretStorage(this.app)) return;
		const name = this.settings.apiKeySecretName.trim() || FALLBACK_SECRET_ID;
		try {
			const current = readSecret(this.app, name);
			if (!current?.trim()) writeSecret(this.app, name, legacy);
		} catch {
			new Notice("HeyPocket could not move the API key into secret storage. It remains in plugin data.");
			return;
		}
		this.settings.apiKeySecretName = name;
		this.settings.apiKey = "";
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
