import {
	PluginSettingTab,
	Setting,
	normalizePath,
	requireApiVersion,
	type App,
	type SettingDefinitionItem,
	type TextAreaComponent,
} from "obsidian";
import {
	API_KEY_SECRET_ID,
	DEFAULT_MAX_THREADS,
	DEFAULT_MIND_MAP_FOLDER,
	DEFAULT_OVERVIEW_DAYS,
	DEFAULT_THREAD_MIN_RECORDINGS,
	DEFAULT_PEOPLE_MIN_MEETINGS,
	apiKeyPlaceholder,
	apiKeyState,
	linkExistingSecret,
	saveApiKeyInput,
	type SecretStore,
	NOTE_TEMPLATE_PLACEHOLDERS,
	STARTER_NOTE_TEMPLATE,
	SYNC_DATE_RANGES,
	SYNC_DATE_RANGE_LABELS,
	isSyncDateRange,
	normalizeSinceDate,
	templateWarnings,
} from "./core";
import type HeyPocketSyncPlugin from "./main";

const FALLBACK_SECRET_ID = API_KEY_SECRET_ID;

export const NOTE_TEMPLATE_HELP = `Leave this empty to keep the built-in layout. Placeholders: ${NOTE_TEMPLATE_PLACEHOLDERS.map((name) => `{{${name}}}`).join(", ")}. Keep an ## Action items heading above {{action_items}} so the rollup note and person hubs find open tasks. The starter template leaves out the transcript, so it never turns transcripts on. Add a ## Transcript heading with {{transcript}} to include one. Tasks you check off stay checked on the next sync. Run resync all so existing notes pick up a change.`;

interface SettingRow {
	id: string;
	name: string;
	desc: string;
	/** Hidden while this returns false, for example when the parent toggle is off. */
	visible?: () => boolean;
	apply: (setting: Setting) => void;
}

interface SettingSection {
	id: string;
	heading: string;
	/** Power-user options live on the Advanced page, closed by default. */
	advanced?: boolean;
	rows: SettingRow[];
}

export const ADVANCED_PAGE_DESCRIPTION =
	"Custom note template, sync filters and tags, threads, an existing API key secret, speaker aliases, and file naming.";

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

/** Obsidian secret storage, or null on versions before 1.11.4. */
export function secretStore(app: App): SecretStore | null {
	if (!canUseSecretStorage(app)) return null;
	return {
		getSecret: (id) => readSecret(app, id),
		setSecret: (id, secret) => writeSecret(app, id, secret),
	};
}

export class HeyPocketSettingTab extends PluginSettingTab {
	plugin: HeyPocketSyncPlugin;
	private advancedOpen = false;

	constructor(app: App, plugin: HeyPocketSyncPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/**
	 * Used by Obsidian 1.13 and later, including settings search. Quick setup and the main
	 * features come first. Dependent options hide while their parent is off, and power-user
	 * options sit on an Advanced page that stays closed until you open it.
	 */
	getSettingDefinitions(): SettingDefinitionItem[] {
		const sections = this.sections();
		const group = (section: SettingSection): SettingDefinitionItem => ({
			type: "group",
			id: section.id,
			heading: section.heading,
			items: section.rows.map((row) => ({
				id: row.id,
				name: row.name,
				desc: row.desc,
				...(row.visible ? { visible: row.visible } : {}),
				render: (setting: Setting) => {
					row.apply(setting);
				},
			})),
		});
		return [
			...sections.filter((section) => !section.advanced).map(group),
			{
				type: "page",
				id: "advanced",
				name: "Advanced",
				desc: ADVANCED_PAGE_DESCRIPTION,
				items: sections.filter((section) => section.advanced).map(group),
			},
		];
	}

	/**
	 * Fallback for Obsidian versions before 1.13, which do not call getSettingDefinitions.
	 * Advanced options sit in a collapsible section that is closed by default.
	 */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const sections = this.sections();
		for (const section of sections.filter((item) => !item.advanced)) this.renderSection(containerEl, section);
		const details = containerEl.createEl("details", { cls: "heypocket-advanced" });
		details.open = this.advancedOpen;
		details.addEventListener("toggle", () => {
			this.advancedOpen = details.open;
		});
		const summary = details.createEl("summary", { cls: "heypocket-advanced-summary" });
		summary.createSpan({ cls: "heypocket-advanced-title", text: "Advanced" });
		summary.createSpan({ cls: "heypocket-advanced-desc", text: ADVANCED_PAGE_DESCRIPTION });
		const body = details.createDiv({ cls: "heypocket-advanced-body" });
		for (const section of sections.filter((item) => item.advanced)) this.renderSection(body, section);
	}

	private renderSection(parent: HTMLElement, section: SettingSection): void {
		new Setting(parent).setName(section.heading).setHeading();
		for (const row of section.rows) {
			if (row.visible && !row.visible()) continue;
			const setting = new Setting(parent).setName(row.name).setDesc(row.desc);
			row.apply(setting);
		}
	}

	/** Show or hide dependent options after a parent toggle or the date range changes. */
	private refreshVisibility(): void {
		if (requireApiVersion("1.13.0")) {
			this.refreshDomState();
			return;
		}
		this.display();
	}

	/**
	 * Sections for the current layout. Options that only the classic layout uses are hidden on the
	 * structured layout, and the structured options are hidden on the classic one.
	 */
	private sections(): SettingSection[] {
		const s = this.plugin.settings;
		const structured = s.layout === "structured";
		const sections = this.allSections().map((section) => ({
			...section,
			rows: section.rows
				.filter((row) => (structured ? !CLASSIC_ONLY_ROWS.has(row.id) : !STRUCTURED_ONLY_ROWS.has(row.id)))
				.map((row) => {
					const desc = structured ? STRUCTURED_DESCRIPTIONS[row.id] : undefined;
					return desc ? { ...row, desc } : row;
				}),
		}));
		return sections.filter((section) => section.rows.length > 0);
	}

	private allSections(): SettingSection[] {
		const s = this.plugin.settings;
		const save = async () => {
			await this.plugin.saveSettings();
		};
		return [
			{
				id: "quick-setup",
				heading: "Quick setup",
				rows: [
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
						id: "owner-name",
						name: "Your name",
						desc: `Recommended. Your name as HeyPocket shows it when you speak, for example Maya Lin. Your own meetings then link to the people you met instead of a note for you, and items HeyPocket assigns to "me" are assigned to you. Sync works without it.`,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("e.g. Maya Lin")
									.setValue(s.ownerName)
									.onChange(async (value) => {
										s.ownerName = value.replace(/\s+/g, " ").trim();
										await save();
									}),
							);
						},
					},
					{
						id: "folder",
						name: "Notes folder",
						desc: "Vault folder for new notes. Renamed or moved notes stay where they are and are updated in place, even after you change this folder. The action items rollup and the mind map read only this folder.",
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("HeyPocket")
									.setValue(s.folder)
									.onChange(async (value) => {
										s.folder = value.trim();
										await save();
									}),
							);
						},
					},
					{
						id: "sync-now",
						name: "Sync now",
						desc: "Fetch recordings in the date range and update notes whose Pocket timestamp changed. Resync all rewrites every note in the range, and skips notes whose content would not change.",
						apply: (setting) => {
							setting.addButton((button) =>
								button.setButtonText("Sync now").setCta().onClick(() => {
									void this.plugin.sync({ force: false, reason: "manual" });
								}),
							);
							setting.addButton((button) =>
								button.setButtonText("Resync all").onClick(() => {
									void this.plugin.sync({ force: true, reason: "manual" });
								}),
							);
						},
					},
				],
			},
			{
				id: "layout",
				heading: "Note layout",
				rows: [
					{
						id: "layout-structured",
						name: "Visual workspace",
						desc: "Top-level views keep HeyPocket Threads, Action Items, Relationship Map, and Overview Tree front and center. Raw meeting notes, transcripts, hubs, and Recordings tables stay tucked inside All data/.",
						apply: () => {},
					},
					{
						id: "rebuild-visual-maps",
						name: "Visual maps",
						desc: "Rebuild HeyPocket Relationship Map.canvas and HeyPocket Overview Tree.canvas from your synced meeting notes.",
						apply: (setting) => {
							setting.addButton((button) =>
								button.setButtonText("Rebuild visual maps").onClick(() => {
									void this.plugin.rebuildVisualMaps();
								}),
							);
						},
					},
					{
						id: "apply-graph-colors",
						name: "Obsidian Graph View colors",
						desc: "Merge HeyPocket color groups (Projects green, Series yellow, People purple, Meetings grey, Action Items blue) into Graph View without touching your existing color groups. Optional Graph filter to hide raw meetings: -path:\"HeyPocket/All data/Meetings\".",
						apply: (setting) => {
							setting.addButton((button) =>
								button.setButtonText("Apply HeyPocket graph colors").onClick(() => {
									void this.plugin.applyGraphColors();
								}),
							);
						},
					},
					{
						id: "layout-classic",
						name: "Switch to structured notes",
						desc: "This vault uses the classic layout. Preview the switch first: notes move by recording id with links kept, older generated notes go to an archive folder, and nothing is deleted.",
						apply: (setting) => {
							setting.addButton((button) =>
								button.setButtonText("Preview switch").onClick(() => {
									this.plugin.openMigration();
								}),
							);
						},
					},
				],
			},
			{
				id: "features",
				heading: "Features",
				rows: [
					{
						id: "enable-mind-map",
						name: "People and threads",
						desc: "Notes for the people you meet and the threads that recur across meetings, with open action items, decisions, and timelines, plus a Decisions note and an overview canvas. On for new installs.",
						apply: (setting) => {
							setting.addToggle((toggle) =>
								toggle.setValue(s.enableMindMap).onChange(async (value) => {
									s.enableMindMap = value;
									await save();
									this.refreshVisibility();
								}),
							);
						},
					},
					{
						id: "mind-map-graph-links",
						name: "Add Graph View links to notes",
						desc: "Add a connections section with wikilinks inside each recording note, and write person and thread notes. Existing notes update on the next sync.",
						visible: () => s.enableMindMap,
						apply: (setting) => {
							setting.addToggle((toggle) =>
								toggle.setValue(s.mindMapGraphLinks).onChange(async (value) => {
									s.mindMapGraphLinks = value;
									await save();
								}),
							);
						},
					},
					{
						id: "mind-map-canvas",
						name: "Overview canvas",
						desc: "Write an overview canvas in the mind map folder: your top threads as columns, each with its most recent meetings and the key decision or open item. It is rewritten only when the overview changes, so keep a copy if you rearrange it.",
						visible: () => s.enableMindMap,
						apply: (setting) => {
							setting.addToggle((toggle) =>
								toggle.setValue(s.mindMapCanvas).onChange(async (value) => {
									s.mindMapCanvas = value;
									await save();
									this.refreshVisibility();
								}),
							);
						},
					},
					{
						id: "mind-map-recent-days",
						name: "Overview window in days",
						desc: `The overview canvas shows threads from meetings in this many days before your newest recording. Older meetings stay in each thread note. Defaults to ${DEFAULT_OVERVIEW_DAYS}.`,
						visible: () => s.enableMindMap && s.mindMapCanvas,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder(String(DEFAULT_OVERVIEW_DAYS))
									.setValue(String(s.mindMapRecentDays))
									.onChange(async (value) => {
										const parsed = parsePositiveInt(value);
										if (parsed === null) return;
										s.mindMapRecentDays = parsed;
										await save();
									}),
							);
						},
					},
					{
						id: "mind-map-folder",
						name: "Mind map folder",
						desc: "Folder for people, thread, and tag notes, the Decisions note, and the canvas files. A person you map to your own note with a speaker alias keeps the hub in that note instead.",
						visible: () => s.enableMindMap,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder(DEFAULT_MIND_MAP_FOLDER)
									.setValue(s.mindMapFolder)
									.onChange(async (value) => {
										const normalized = normalizePath(value.trim());
										s.mindMapFolder = normalized || DEFAULT_MIND_MAP_FOLDER;
										await save();
									}),
							);
						},
					},
					{
						id: "enable-bases-view",
						name: "Generate Obsidian Bases views",
						desc: "Write HeyPocket Recordings.base in the notes folder. With the mind map on, HeyPocket People.base and HeyPocket Threads.base are written next to it. Turn this off to leave existing base files alone.",
						apply: (setting) => {
							setting.addToggle((toggle) =>
								toggle.setValue(s.enableBasesView).onChange(async (value) => {
									s.enableBasesView = value;
									await save();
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
								toggle.setValue(s.includeActionItems).onChange(async (value) => {
									s.includeActionItems = value;
									await save();
								}),
							);
						},
					},
					{
						id: "include-transcript",
						name: "Include transcript",
						desc: "Add a transcript section inside the managed block. Off by default to keep notes short. After changing this, run resync all so existing notes pick it up.",
						apply: (setting) => {
							setting.addToggle((toggle) =>
								toggle.setValue(s.includeTranscript).onChange(async (value) => {
									s.includeTranscript = value;
									await save();
								}),
							);
						},
					},
					{
						id: "action-items-rollup",
						name: "Maintain action items rollup note",
						desc: "Rewrite the rollup on each sync. Open tasks are grouped by recording, newest first, with a link back to the note.",
						apply: (setting) => {
							setting.addToggle((toggle) =>
								toggle.setValue(s.enableActionItemsRollup).onChange(async (value) => {
									s.enableActionItemsRollup = value;
									await save();
									this.refreshVisibility();
								}),
							);
						},
					},
					{
						id: "action-items-rollup-path",
						name: "Action items rollup path",
						desc: "Vault path of the rollup note. It is replaced when the rollup is rebuilt.",
						visible: () => s.enableActionItemsRollup,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("e.g. HeyPocket/HeyPocket Action Items.md")
									.setValue(s.actionItemsRollupPath)
									.onChange(async (value) => {
										s.actionItemsRollupPath = value;
										await save();
									}),
							);
						},
					},
					{
						id: "link-daily-notes",
						name: "Link recordings in Daily Notes",
						desc: "After a sync, add a link under the heading in that recording's daily note. A link that is already there is left as it is.",
						apply: (setting) => {
							setting.addToggle((toggle) =>
								toggle.setValue(s.linkDailyNotes).onChange(async (value) => {
									s.linkDailyNotes = value;
									await save();
									this.refreshVisibility();
								}),
							);
						},
					},
					{
						id: "daily-notes-heading",
						name: "Daily Notes heading",
						desc: "Heading that receives the links. The default is ## Conversations.",
						visible: () => s.linkDailyNotes,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("e.g. ## Conversations")
									.setValue(s.dailyNotesHeading)
									.onChange(async (value) => {
										s.dailyNotesHeading = value;
										await save();
									}),
							);
						},
					},
					{
						id: "daily-notes-folder",
						name: "Daily Notes folder",
						desc: "Optional folder for daily notes. Leave it blank to use the core Daily Notes folder and format. If those are unavailable, notes go in the vault root as YYYY-MM-DD.",
						visible: () => s.linkDailyNotes,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("Daily Notes")
									.setValue(s.dailyNotesFolder)
									.onChange(async (value) => {
										s.dailyNotesFolder = value.trim();
										await save();
									}),
							);
						},
					},
				],
			},
			{
				id: "schedule",
				heading: "Schedule and date range",
				rows: [
					{
						id: "sync-on-startup",
						name: "Sync on startup",
						desc: "Run a sync after the workspace is ready.",
						apply: (setting) => {
							setting.addToggle((toggle) =>
								toggle.setValue(s.syncOnStartup).onChange(async (value) => {
									s.syncOnStartup = value;
									await save();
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
									.setValue(String(s.autoSyncIntervalMinutes))
									.onChange(async (value) => {
										const parsed = parseNonNegativeInt(value);
										if (parsed === null) return;
										s.autoSyncIntervalMinutes = parsed;
										await save();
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
								dropdown.setValue(s.dateRange).onChange(async (value) => {
									if (!isSyncDateRange(value)) return;
									s.dateRange = value;
									await save();
									this.refreshVisibility();
								});
							});
						},
					},
					{
						id: "lookback-days",
						name: "Custom days",
						desc: "Import recordings on or after this many UTC days ago. Use 0 for all history.",
						visible: () => s.dateRange === "custom_days",
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("30")
									.setValue(String(s.lookbackDays))
									.onChange(async (value) => {
										const parsed = parseNonNegativeInt(value);
										if (parsed === null) return;
										s.lookbackDays = parsed;
										await save();
									}),
							);
						},
					},
					{
						id: "since-date",
						name: "Since date",
						desc: "Import recordings on or after this UTC day, written as YYYY-MM-DD.",
						visible: () => s.dateRange === "since_date",
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("2026-01-01")
									.setValue(s.sinceDate)
									.onChange(async (value) => {
										const trimmed = value.trim();
										const normalized = normalizeSinceDate(trimmed);
										if (trimmed && !normalized) return;
										s.sinceDate = normalized;
										await save();
									}),
							);
						},
					},
				],
			},
			{
				id: "note-template-section",
				heading: "Custom note template",
				advanced: true,
				rows: [
					{
						id: "note-template",
						name: "Custom note template",
						desc: NOTE_TEMPLATE_HELP,
						apply: (setting) => {
							setting.settingEl.addClass("heypocket-setting-wide");
							const warning = setting.settingEl.createDiv({ cls: "heypocket-template-warning", attr: { "aria-live": "polite" } });
							const showWarnings = (value: string) => {
								const warnings = templateWarnings(value);
								warning.empty();
								for (const message of warnings) warning.createDiv({ text: message });
								warning.toggleClass("heypocket-hidden", warnings.length === 0);
							};
							const holder: { area?: TextAreaComponent } = {};
							setting.addTextArea((text) => {
								holder.area = text;
								text.setPlaceholder(STARTER_NOTE_TEMPLATE)
									.setValue(s.noteTemplate)
									.onChange(async (value) => {
										s.noteTemplate = value;
										showWarnings(value);
										await save();
									});
								text.inputEl.rows = 10;
								text.inputEl.addClass("heypocket-template-input");
							});
							setting.addButton((button) =>
								button.setButtonText("Use starter template").onClick(async () => {
									s.noteTemplate = STARTER_NOTE_TEMPLATE;
									holder.area?.setValue(STARTER_NOTE_TEMPLATE);
									showWarnings(STARTER_NOTE_TEMPLATE);
									await save();
								}),
							);
							showWarnings(s.noteTemplate);
						},
					},
				],
			},
			{
				id: "filters",
				heading: "Sync filters and tags",
				advanced: true,
				rows: [
					{
						id: "min-duration",
						name: "Minimum duration (seconds)",
						desc: "Leave out recordings shorter than this, such as a few seconds recorded by accident in a pocket. Use 0 to sync every recording. The sync summary reports how many were left out.",
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("0")
									.setValue(String(s.minDurationSeconds))
									.onChange(async (value) => {
										const parsed = parseNonNegativeInt(value);
										if (parsed === null) return;
										s.minDurationSeconds = parsed;
										await save();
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
									.setValue(s.includeTags)
									.onChange(async (value) => {
										s.includeTags = value;
										await save();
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
									.setValue(s.excludeTags)
									.onChange(async (value) => {
										s.excludeTags = value;
										await save();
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
								toggle.setValue(s.useTasksDueDateFormat).onChange(async (value) => {
									s.useTasksDueDateFormat = value;
									await save();
								}),
							);
						},
					},
				],
			},
			{
				id: "threads",
				heading: "Threads",
				advanced: true,
				rows: [
					{
						id: "thread-min-recordings",
						name: "Meetings per thread",
						desc: `A name becomes a thread when at least this many meetings mention it. Defaults to ${DEFAULT_THREAD_MIN_RECORDINGS}.`,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder(String(DEFAULT_THREAD_MIN_RECORDINGS))
									.setValue(String(s.threadMinRecordings))
									.onChange(async (value) => {
										const parsed = parsePositiveInt(value);
										if (parsed === null) return;
										s.threadMinRecordings = parsed;
										await save();
									}),
							);
						},
					},
					{
						id: "thread-max",
						name: "Maximum threads",
						desc: `At most this many thread notes, ranked by how many meetings mention them. Defaults to ${DEFAULT_MAX_THREADS}.`,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder(String(DEFAULT_MAX_THREADS))
									.setValue(String(s.maxThreads))
									.onChange(async (value) => {
										const parsed = parsePositiveInt(value);
										if (parsed === null) return;
										s.maxThreads = parsed;
										await save();
									}),
							);
						},
					},
					{
						id: "thread-ignore-terms",
						name: "Ignore terms",
						desc: "Names that should never become threads, one per line or separated by commas. Use it for your company name or a word every meeting mentions.",
						apply: (setting) => {
							setting.settingEl.addClass("heypocket-setting-wide");
							setting.addTextArea((text) => {
								text.setPlaceholder("e.g. Acme")
									.setValue(s.threadIgnoreTerms)
									.onChange(async (value) => {
										s.threadIgnoreTerms = value;
										await save();
									});
								text.inputEl.rows = 3;
							});
						},
					},
				],
			},
			{
				id: "api-key-secret",
				heading: "API key secret",
				advanced: true,
				rows: [
					{
						id: "api-key-link",
						name: "Use an existing secret",
						desc: `Link a secret you already saved in Obsidian instead of pasting the key in Quick setup. Pasting a key there saves it as ${API_KEY_SECRET_ID} and switches back to it.`,
						visible: () => canUseSecretStorage(this.app),
						apply: (setting) => {
							if (!requireApiVersion("1.11.4") || !canUseSecretStorage(this.app)) return;
							const names = new Set<string>();
							if (requireApiVersion("1.11.4")) {
								for (const name of this.app.secretStorage.listSecrets()) names.add(name);
							}
							const linked = s.apiKeySecretName.trim();
							if (linked) names.add(linked);
							setting.addDropdown((dropdown) => {
								dropdown.addOption("", "None");
								for (const name of [...names].sort()) dropdown.addOption(name, name);
								dropdown.setValue(linked).onChange(async (value) => {
									const next = linkExistingSecret(value, s);
									s.apiKeySecretName = next.apiKeySecretName;
									s.apiKey = next.apiKey;
									await save();
								});
							});
						},
					},
				],
			},
			{
				id: "speakers",
				heading: "Speaker aliases",
				advanced: true,
				rows: [
					{
						id: "speaker-aliases",
						name: "Speaker aliases",
						desc: "One mapping per line: Pocket name, an equals sign, then a vault note. The transcript links to that note, and with the mind map on, that note becomes the person hub. The plugin keeps its section between HeyPocket markers inside the note and leaves the rest of the note as you wrote it.",
						apply: (setting) => {
							setting.settingEl.addClass("heypocket-setting-wide");
							setting.addTextArea((text) => {
								text.setPlaceholder("e.g. Speaker 1 = People/Maya Lin")
									.setValue(s.speakerAliases)
									.onChange(async (value) => {
										s.speakerAliases = value;
										await save();
									});
								text.inputEl.rows = 5;
							});
						},
					},
				],
			},
			{
				id: "structured-groups",
				heading: "Projects and people",
				advanced: true,
				rows: [
					{
						id: "people-min-meetings",
						name: "Meetings before a people note",
						desc: `A named speaker gets a people note after this many meetings with you. Generic labels such as Speaker 1 never do. Defaults to ${DEFAULT_PEOPLE_MIN_MEETINGS}.`,
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder(String(DEFAULT_PEOPLE_MIN_MEETINGS))
									.setValue(String(s.peopleMinMeetings))
									.onChange(async (value) => {
										const parsed = parsePositiveInt(value);
										if (parsed === null) return;
										s.peopleMinMeetings = parsed;
										await save();
									}),
							);
						},
					},
					{
						id: "people-hide",
						name: "No people note for",
						desc: "Names that never get a people note, one per line. They still show in the meeting note.",
						apply: (setting) => {
							setting.addTextArea((text) =>
								text
									.setPlaceholder("Front desk")
									.setValue(s.peopleHide)
									.onChange(async (value) => {
										s.peopleHide = value;
										await save();
									}),
							);
						},
					},
					{
						id: "project-aliases",
						name: "Project names",
						desc: "Optional. Projects are found in meeting titles on their own. Add a line such as Harbor = Blue Harbor rebuild to file every meeting whose title says Harbor under that project.",
						apply: (setting) => {
							setting.addTextArea((text) =>
								text
									.setPlaceholder("Title text = project name")
									.setValue(s.projectAliases)
									.onChange(async (value) => {
										s.projectAliases = value;
										await save();
									}),
							);
						},
					},
					{
						id: "project-ignore",
						name: "Never a project",
						desc: "Words or names in meeting titles that should never become a project, one per line.",
						apply: (setting) => {
							setting.addTextArea((text) =>
								text
									.setPlaceholder("Lunch")
									.setValue(s.projectIgnore)
									.onChange(async (value) => {
										s.projectIgnore = value;
										await save();
									}),
							);
						},
					},
				],
			},
			{
				id: "file-naming",
				heading: "File naming",
				advanced: true,
				rows: [
					{
						id: "note-path-template",
						name: "Note path template",
						desc: "Path inside the notes folder for new notes. Tokens: {{year}}, {{month}}, {{day}}, {{date}}, {{title}}, and {{id}}. Slashes add folders, for example {{year}}/{{month}}/{{date}} {{title}}.",
						apply: (setting) => {
							setting.addText((text) =>
								text
									.setPlaceholder("{{year}}/{{month}}/{{date}} {{title}}")
									.setValue(s.notePathTemplate)
									.onChange(async (value) => {
										s.notePathTemplate = value;
										await save();
									}),
							);
						},
					},
				],
			},
		];
	}

	/**
	 * One password field. Pasting a key saves it in Obsidian secret storage under heypocket-api-key,
	 * with no ID prompt. The field never shows the saved key, only whether one is saved.
	 */
	private applyApiKey(setting: Setting): void {
		const s = this.plugin.settings;
		setting.addText((text) => {
			text.inputEl.type = "password";
			text.inputEl.autocomplete = "off";
			text.setPlaceholder(apiKeyPlaceholder(apiKeyState(s, secretStore(this.app)), s.apiKeySecretName))
				.setValue("")
				.onChange(async (value) => {
					const next = saveApiKeyInput(value, s, secretStore(this.app));
					s.apiKeySecretName = next.apiKeySecretName;
					s.apiKey = next.apiKey;
					await this.plugin.saveSettings();
				});
		});
	}
}

/** Options only the classic layout uses. */
const CLASSIC_ONLY_ROWS = new Set([
	"layout-classic",
	"enable-mind-map",
	"mind-map-graph-links",
	"mind-map-canvas",
	"mind-map-recent-days",
	"mind-map-folder",
	"note-template",
	"thread-min-recordings",
	"thread-max",
	"thread-ignore-terms",
	"note-path-template",
	"tasks-due-date",
]);

/** Options only the structured layout uses. */
const STRUCTURED_ONLY_ROWS = new Set(["layout-structured", "rebuild-visual-maps", "apply-graph-colors", "people-min-meetings", "people-hide", "project-aliases", "project-ignore"]);

const STRUCTURED_DESCRIPTIONS: Record<string, string> = {
	"enable-bases-view": "Write HeyPocket Threads.base at the top level (Threads and Key People views), and tuck the raw Recordings and People tables under All data/. Turn this off to leave base files alone.",
	"include-transcript": "Write each transcript to its own note under All data/Transcripts, linked from the meeting note, so meeting notes stay short. Off by default.",
	"action-items-rollup": "One note with every open action item: overdue first, then yours, then everyone else's. Check an item there and the next sync checks it in its meeting note.",
};

function apiKeyDescription(app: App): string {
	if (canUseSecretStorage(app)) {
		return `Paste the key from the Pocket app under settings, developer, API keys. It is saved in Obsidian secret storage as ${FALLBACK_SECRET_ID}, never in data.json.`;
	}
	return "Paste the key from the Pocket app under settings, developer, API keys. This Obsidian version has no secret storage, so the key is saved in this plugin's data.json. Obsidian 1.11.4 and later keep it in secret storage.";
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
