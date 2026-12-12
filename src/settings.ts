import {
	PluginSettingTab,
	SecretComponent,
	Setting,
	normalizePath,
	requireApiVersion,
	type App,
	type SettingDefinitionItem,
	type TextAreaComponent,
} from "obsidian";
import {
	DEFAULT_MIND_MAP_FOLDER,
	NOTE_TEMPLATE_PLACEHOLDERS,
	STARTER_NOTE_TEMPLATE,
	SYNC_DATE_RANGES,
	SYNC_DATE_RANGE_LABELS,
	isSyncDateRange,
	normalizeSinceDate,
} from "./core";
import type HeyPocketSyncPlugin from "./main";

const FALLBACK_SECRET_ID = "heypocket-api-key";

export const NOTE_TEMPLATE_HELP = `Leave this empty to keep the built-in layout. Placeholders: ${NOTE_TEMPLATE_PLACEHOLDERS.map((name) => `{{${name}}}`).join(", ")}. Keep an ## Action items heading above {{action_items}} so the rollup note finds open tasks. Tasks you check off stay checked on the next sync. Run resync all so existing notes pick up a change.`;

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
				apply: (setting) => {
					this.applyApiKey(setting);
					setting.addButton((button) =>
						button.setButtonText("Test connection").onClick(() => {
							void this.plugin.testConnection();
						}),
					);
				},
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
				id: "note-path-template",
				name: "Note path template",
				desc: "Path inside the notes folder for new notes. Tokens: {{year}}, {{month}}, {{day}}, {{date}}, {{title}}, and {{id}}. Slashes add folders, for example {{year}}/{{month}}/{{date}} {{title}}.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("{{year}}/{{month}}/{{date}} {{title}}")
							.setValue(this.plugin.settings.notePathTemplate)
							.onChange(async (value) => {
								this.plugin.settings.notePathTemplate = value;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "include-tags",
				name: "Include tags",
				desc: "Comma-separated Pocket tags. When this is set, only recordings with one of these tags sync. Leave it empty to sync every tag.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Meeting, product")
							.setValue(this.plugin.settings.includeTags)
							.onChange(async (value) => {
								this.plugin.settings.includeTags = value;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "exclude-tags",
				name: "Exclude tags",
				desc: "Comma-separated Pocket tags to skip. A recording with one of these tags does not sync, even if it also matches include tags.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("private")
							.setValue(this.plugin.settings.excludeTags)
							.onChange(async (value) => {
								this.plugin.settings.excludeTags = value;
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
				id: "date-range",
				name: "Date range",
				desc: "Which recordings to import, by recording date in UTC. Choose all time for a full backfill, or a shorter range to keep a large history out of the vault. Notes already in the vault are left as they are when they fall outside the range.",
				apply: (setting) => {
					setting.addDropdown((dropdown) => {
						for (const range of SYNC_DATE_RANGES) dropdown.addOption(range, SYNC_DATE_RANGE_LABELS[range]);
						dropdown.setValue(this.plugin.settings.dateRange).onChange(async (value) => {
							if (!isSyncDateRange(value)) return;
							this.plugin.settings.dateRange = value;
							await this.plugin.saveSettings();
						});
					});
				},
			},
			{
				id: "lookback-days",
				name: "How far back (days)",
				desc: "Used when the date range is a custom number of days. Fetch recordings on or after this many UTC days ago. Use 0 for all history.",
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
				id: "since-date",
				name: "Since date",
				desc: "Used when the date range is since a date. Import recordings on or after this UTC day, written as YYYY-MM-DD.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("2026-01-01")
							.setValue(this.plugin.settings.sinceDate)
							.onChange(async (value) => {
								const trimmed = value.trim();
								const normalized = normalizeSinceDate(trimmed);
								if (trimmed && !normalized) return;
								this.plugin.settings.sinceDate = normalized;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "min-duration",
				name: "Minimum duration (seconds)",
				desc: "Leave out recordings shorter than this, such as a few seconds recorded by accident in a pocket. Use 0 to sync every recording. The sync summary reports how many were left out.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("0")
							.setValue(String(this.plugin.settings.minDurationSeconds))
							.onChange(async (value) => {
								const parsed = parseNonNegativeInt(value);
								if (parsed === null) return;
								this.plugin.settings.minDurationSeconds = parsed;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "note-template-section",
				name: "Note template",
				desc: "Optional layout for the body of each recording note. Frontmatter is always written for you.",
				apply: (setting) => {
					setting.setHeading();
				},
			},
			{
				id: "note-template",
				name: "Custom note template",
				desc: NOTE_TEMPLATE_HELP,
				apply: (setting) => {
					setting.settingEl.addClass("heypocket-setting-wide");
					const holder: { area?: TextAreaComponent } = {};
					setting.addTextArea((text) => {
						holder.area = text;
						text.setPlaceholder(STARTER_NOTE_TEMPLATE)
							.setValue(this.plugin.settings.noteTemplate)
							.onChange(async (value) => {
								this.plugin.settings.noteTemplate = value;
								await this.plugin.saveSettings();
							});
						text.inputEl.rows = 10;
						text.inputEl.addClass("heypocket-template-input");
					});
					setting.addButton((button) =>
						button.setButtonText("Use starter template").onClick(async () => {
							this.plugin.settings.noteTemplate = STARTER_NOTE_TEMPLATE;
							holder.area?.setValue(STARTER_NOTE_TEMPLATE);
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "daily-notes",
				name: "Daily Notes",
				desc: "Optional links from a daily note back to the recordings from that day.",
				apply: (setting) => {
					setting.setHeading();
				},
			},
			{
				id: "link-daily-notes",
				name: "Link recordings in Daily Notes",
				desc: "After a sync, add a link under the heading in that recording's daily note. A link that is already there is left as it is.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.linkDailyNotes).onChange(async (value) => {
							this.plugin.settings.linkDailyNotes = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "daily-notes-heading",
				name: "Daily Notes heading",
				desc: "Heading that receives the links. The default is ## Conversations.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("e.g. ## Conversations")
							.setValue(this.plugin.settings.dailyNotesHeading)
							.onChange(async (value) => {
								this.plugin.settings.dailyNotesHeading = value;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "daily-notes-folder",
				name: "Daily Notes folder",
				desc: "Optional folder for daily notes. Leave it blank to use the core Daily Notes folder and format. If those are unavailable, notes go in the vault root as YYYY-MM-DD.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("Daily Notes")
							.setValue(this.plugin.settings.dailyNotesFolder)
							.onChange(async (value) => {
								this.plugin.settings.dailyNotesFolder = value.trim();
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "action-items",
				name: "Action items",
				desc: "One note that lists open tasks from synced recordings.",
				apply: (setting) => {
					setting.setHeading();
				},
			},
			{
				id: "action-items-rollup",
				name: "Maintain action items rollup note",
				desc: "Rewrite the rollup on each sync. Open tasks are grouped by recording, newest first, with a link back to the note.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.enableActionItemsRollup).onChange(async (value) => {
							this.plugin.settings.enableActionItemsRollup = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "action-items-rollup-path",
				name: "Action items rollup path",
				desc: "Vault path of the rollup note. It is replaced when the rollup is rebuilt.",
				apply: (setting) => {
					setting.addText((text) =>
						text
							.setPlaceholder("e.g. HeyPocket/HeyPocket Action Items.md")
							.setValue(this.plugin.settings.actionItemsRollupPath)
							.onChange(async (value) => {
								this.plugin.settings.actionItemsRollupPath = value;
								await this.plugin.saveSettings();
							}),
					);
				},
			},
			{
				id: "tasks-due-date",
				name: "Use Obsidian Tasks due-date format",
				desc: "Write a due date as a calendar emoji and YYYY-MM-DD, which Obsidian Tasks can read. Otherwise the due date stays in parentheses.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.useTasksDueDateFormat).onChange(async (value) => {
							this.plugin.settings.useTasksDueDateFormat = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "speakers",
				name: "Speakers",
				desc: "Map a Pocket speaker to a note that already exists in the vault.",
				apply: (setting) => {
					setting.setHeading();
				},
			},
			{
				id: "speaker-aliases",
				name: "Speaker aliases",
				desc: "One mapping per line: Pocket name, an equals sign, then the vault note. The transcript links to that note. A mind map link uses it too, instead of a new note under HeyPocket/Mind Map/People.",
				apply: (setting) => {
					setting.settingEl.addClass("heypocket-setting-wide");
					setting.addTextArea((text) => {
						text.setPlaceholder("e.g. Mike G = People/Mike Gotfryd")
							.setValue(this.plugin.settings.speakerAliases)
							.onChange(async (value) => {
								this.plugin.settings.speakerAliases = value;
								await this.plugin.saveSettings();
							});
						text.inputEl.rows = 5;
					});
				},
			},
			{
				id: "bases",
				name: "Bases",
				desc: "A table of synced recordings.",
				apply: (setting) => {
					setting.setHeading();
				},
			},
			{
				id: "enable-bases-view",
				name: "Generate Obsidian Bases view",
				desc: "Write HeyPocket Recordings.base in the notes folder. It lists recordings with a heypocket id, and it leaves mind map hubs out. Turn this off to leave an existing base file alone.",
				apply: (setting) => {
					setting.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.enableBasesView).onChange(async (value) => {
							this.plugin.settings.enableBasesView = value;
							await this.plugin.saveSettings();
						}),
					);
				},
			},
			{
				id: "sync-now",
				name: "Sync now",
				desc: "Fetch recordings in the date range and update notes whose Pocket timestamp changed.",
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
				desc: "Rewrite managed blocks for every recording in the date range, even when the timestamp is unchanged. Notes whose content would not change are not written again.",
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
				desc: "Write the canvas file in the mind map folder after each sync. Sync and rebuild write it again only when the map changes, so keep a copy if you rearrange it.",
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
