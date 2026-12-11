import { PluginSettingTab, SecretComponent, Setting, normalizePath, requireApiVersion, type App, type SettingDefinitionItem } from "obsidian";
import { DEFAULT_MIND_MAP_FOLDER } from "./core";
import type HeyPocketSyncPlugin from "./main";

const FALLBACK_SECRET_ID = "heypocket-api-key";

const FILENAME_DESC =
	"Used for new notes. Tokens: YYYY, MM, DD, HH, mm, and Title. HH and mm are UTC. Illegal file name characters are removed.";
const FILENAME_PLACEHOLDER = "YYYY-MM-DD Title";

interface SettingRow {
	id: string;
	name: string;
	desc: string;
	heading?: boolean;
	apply: (setting: Setting) => void;
}

export function canUseSecretStorage(app: App): boolean {
	if (requireApiVersion("1.11.4")) {
		const storage = app.secretStorage;
		return Boolean(storage && typeof storage.getSecret === "function" && typeof storage.setSecret === "function");
	}
	return false;
}

export function readSecret(app: App, id: string): string | null {
	if (requireApiVersion("1.11.4")) {
		const storage = app.secretStorage;
		if (storage && typeof storage.getSecret === "function") {
			const value = storage.getSecret(id);
			return typeof value === "string" ? value : null;
		}
	}
	return null;
}

export function writeSecret(app: App, id: string, secret: string): void {
	if (requireApiVersion("1.11.4")) {
		const storage = app.secretStorage;
		if (storage && typeof storage.setSecret === "function") {
			storage.setSecret(id, secret);
		}
	}
}

export function hasSecretComponent(): boolean {
	return typeof SecretComponent === "function";
}

export class HeyPocketSettingTab extends PluginSettingTab {
	plugin: HeyPocketSyncPlugin;

	constructor(app: App, plugin: HeyPocketSyncPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/** Used by Obsidian 1.13 and later, including settings search. */
	getSettingDefinitions(): SettingDefinitionItem[] {
		return this.rows().map((row) => {
			if (row.heading) {
				return {
					id: row.id,
					name: row.name,
					render: (setting: Setting) => {
						setting.setName("HeyPocket Mind Map").setHeading();
					},
				};
			}
			return {
				id: row.id,
				name: row.name,
				desc: row.desc,
				render: (setting: Setting) => {
					row.apply(setting);
				},
			};
		});
	}

	/**
	 * Fallback for Obsidian versions before 1.13, which do not call getSettingDefinitions.
	 * A non-empty getSettingDefinitions() result replaces this method on newer versions.
	 */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		for (const row of this.rows()) {
			if (row.heading) {
				new Setting(containerEl).setName("HeyPocket Mind Map").setHeading();
				continue;
			}
			const setting = new Setting(containerEl).setName(row.name).setDesc(row.desc);
			row.apply(setting);
		}
	}

	private rows(): SettingRow[] {
		return [
			{
				id: "api-key",
				name: "API key",
				desc: apiKeyDescription(this.app),
				apply: (setting) => this.applyApiKey(setting),
			},
			{
				id: "folder",
				name: "Folder",
				desc: "Vault folder for new notes. Renamed or moved notes stay where they are and are updated in place.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("HeyPocket")
							.setValue(this.plugin.settings.folder)
							.onChange(async (value) => {
								this.plugin.settings.folder = value.trim();
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "filename-pattern",
				name: "Filename pattern",
				desc: FILENAME_DESC,
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder(FILENAME_PLACEHOLDER)
							.setValue(this.plugin.settings.filenamePattern)
							.onChange(async (value) => {
								this.plugin.settings.filenamePattern = value;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "sync-on-startup",
				name: "Sync on startup",
				desc: "Run a sync after the workspace is ready.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.syncOnStartup).onChange(async (value) => {
							this.plugin.settings.syncOnStartup = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "auto-sync-interval",
				name: "Auto-sync interval (minutes)",
				desc: "Minutes between syncs. Defaults to 30. Use 0 to turn auto-sync off.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("30")
							.setValue(String(this.plugin.settings.autoSyncIntervalMinutes))
							.onChange(async (value) => {
								const parsed = parseNonNegativeInt(value);
								if (parsed === null) return;
								this.plugin.settings.autoSyncIntervalMinutes = parsed;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "include-transcript",
				name: "Include transcript",
				desc: "Add a transcript section inside the managed block. After changing this, run resync all so existing notes pick it up.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.includeTranscript).onChange(async (value) => {
							this.plugin.settings.includeTranscript = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "include-action-items",
				name: "Include action items",
				desc: "Add action items as checklist tasks inside the managed block. After changing this, run resync all so existing notes pick it up.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.includeActionItems).onChange(async (value) => {
							this.plugin.settings.includeActionItems = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "lookback-days",
				name: "How far back (days)",
				desc: "Fetch recordings on or after this many UTC days ago. Use 0 for all history. Pocket filters the list by recording date, so this window applies on every sync. Notes already in the vault are left as they are when they fall outside the window.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("30")
							.setValue(String(this.plugin.settings.lookbackDays))
							.onChange(async (value) => {
								const parsed = parseNonNegativeInt(value);
								if (parsed === null) return;
								this.plugin.settings.lookbackDays = parsed;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "sync-now",
				name: "Sync now",
				desc: "Fetch recordings in the lookback window and update notes whose Pocket timestamp changed.",
				apply: (setting) => {
					setting.addButton((button) =>
						button.setButtonText("Sync now").setCta().onClick(() => {
							void this.plugin.sync({ force: false, reason: "manual" });
						}),
					);
				},
			},
			{
				id: "resync-all",
				name: "Resync all",
				desc: "Rewrite managed blocks for every recording in the lookback window, even when the timestamp is unchanged.",
				apply: (setting) => {
					setting.addButton((button) =>
						button.setButtonText("Resync all").onClick(() => {
							void this.plugin.sync({ force: true, reason: "manual" });
						}),
					);
				},
			},
			{
				id: "mind-map-heading",
				name: "HeyPocket Mind Map",
				desc: "",
				heading: true,
				apply: (setting) => {
					setting.setHeading();
				},
			},
			{
				id: "enable-mind-map",
				name: "Enable HeyPocket Mind Map",
				desc: "Link people, tags, and topics from your recordings, and optionally write a canvas. Off until you turn it on, so existing notes stay unchanged.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.enableMindMap).onChange(async (value) => {
							this.plugin.settings.enableMindMap = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "mind-map-folder",
				name: "Mind map folder",
				desc: "Folder for people, topic, and tag notes, and for the canvas file.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder(DEFAULT_MIND_MAP_FOLDER)
							.setValue(this.plugin.settings.mindMapFolder)
							.onChange(async (value) => {
								const normalized = normalizePath(value.trim());
								this.plugin.settings.mindMapFolder = normalized || DEFAULT_MIND_MAP_FOLDER;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "mind-map-graph-links",
				name: "Add Graph View links to notes",
				desc: "Add a connections section with wikilinks inside each recording note. Run resync all so existing notes pick it up.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.mindMapGraphLinks).onChange(async (value) => {
							this.plugin.settings.mindMapGraphLinks = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "mind-map-canvas",
				name: "Generate Obsidian Canvas",
				desc: "Write the canvas file in the mind map folder after each sync. Sync and rebuild replace that file, so keep a copy if you rearrange it.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.mindMapCanvas).onChange(async (value) => {
							this.plugin.settings.mindMapCanvas = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "mind-map-max-recordings",
				name: "Canvas max recordings",
				desc: "How many of the most recent recordings to place on the canvas. Defaults to 40.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("40")
							.setValue(String(this.plugin.settings.mindMapMaxRecordings))
							.onChange(async (value) => {
								const parsed = parsePositiveInt(value);
								if (parsed === null) return;
								this.plugin.settings.mindMapMaxRecordings = parsed;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
		];
	}

	private applyApiKey(setting: Setting): void {
		if (requireApiVersion("1.11.4") && canUseSecretStorage(this.app) && hasSecretComponent()) {
			setting.addComponent((element) =>
				new SecretComponent(this.app, element)
					.setValue(this.plugin.settings.apiKeySecretName)
					.onChange(async (value) => {
						this.plugin.settings.apiKeySecretName = (value ?? "").trim();
						this.plugin.settings.apiKey = "";
						await this.plugin.saveSettings();
					}),
			);
			return;
		}

		if (requireApiVersion("1.11.4") && canUseSecretStorage(this.app)) {
			setting.addText((text) => {
				text.inputEl.type = "password";
				text.setPlaceholder("API key").onChange(async (value) => {
					const trimmed = value.trim();
					if (!trimmed) return;
					writeSecret(this.app, FALLBACK_SECRET_ID, trimmed);
					this.plugin.settings.apiKeySecretName = FALLBACK_SECRET_ID;
					this.plugin.settings.apiKey = "";
					await this.plugin.saveSettings();
				});
			});
			return;
		}

		setting.addText((text) => {
			text.inputEl.type = "password";
			text
				.setPlaceholder("API key")
				.setValue(this.plugin.settings.apiKey)
				.onChange(async (value) => {
					this.plugin.settings.apiKey = value.trim();
					await this.plugin.saveSettings();
				});
		});
	}
}

function apiKeyDescription(app: App): string {
	if (requireApiVersion("1.11.4") && canUseSecretStorage(app) && hasSecretComponent()) {
		return "Stored in Obsidian secret storage, not in data.json. Create a key in the Pocket app under settings, developer, API keys.";
	}
	if (requireApiVersion("1.11.4") && canUseSecretStorage(app)) {
		return `Stored in Obsidian secret storage as ${FALLBACK_SECRET_ID}. It is not written to data.json. Leave the field blank to keep the saved key.`;
	}
	return "This Obsidian version has no secret storage, so the key is saved in plaintext in this plugin's data.json. Obsidian 1.11.4 and later can store it as a secret.";
}

function parseNonNegativeInt(value: string): number | null {
	if (value.trim() === "") return null;
	if (!/^\d+$/.test(value.trim())) return null;
	const parsed = Number(value);
	if (!Number.isFinite(parsed) || parsed < 0) return null;
	return Math.floor(parsed);
}

function parsePositiveInt(value: string): number | null {
	const parsed = parseNonNegativeInt(value);
	if (parsed === null || parsed < 1) return null;
	return parsed;
}

export { FALLBACK_SECRET_ID };
