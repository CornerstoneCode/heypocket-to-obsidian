import { Notice, Plugin } from "obsidian";
import { FALLBACK_SECRET_ID, HeyPocketSettingTab, canUseSecretStorage, readSecret, writeSecret } from "./settings";
import { runVaultSync, type VaultSyncOptions } from "./vault-sync";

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
};

export default class HeyPocketSyncPlugin extends Plugin {
	settings: HeyPocketSettings = { ...DEFAULT_SETTINGS };
	private syncing = false;
	private unloaded = false;
	private autoSyncId: number | null = null;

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
		this.addRibbonIcon("mic", "Sync HeyPocket", () => {
			void this.sync({ force: false, reason: "manual" });
		});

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
		try {
			await runVaultSync(
				this.app,
				{
					apiKey,
					folder: this.settings.folder,
					filenamePattern: this.settings.filenamePattern,
					includeTranscript: this.settings.includeTranscript,
					includeActionItems: this.settings.includeActionItems,
					lookbackDays: this.settings.lookbackDays,
				},
				options,
			);
		} finally {
			this.syncing = false;
		}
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
}

function nonNegativeInt(value: unknown, fallback: number): number {
	const parsed = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(parsed) || parsed < 0) return fallback;
	return Math.floor(parsed);
}
