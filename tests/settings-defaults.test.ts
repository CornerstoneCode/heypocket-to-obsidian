import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App, PluginManifest, SettingDefinitionItem } from "obsidian";

const { notices, intervals, commands, createdSettings, statusText, vaultHandlers, savedData } = vi.hoisted(() => ({
	// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- the hoisted generic infers a narrower type without it
	vaultHandlers: {} as Record<string, ((...args: unknown[]) => void) | undefined>,
	savedData: [] as unknown[],
	notices: [] as string[],
	intervals: [] as { fn: () => void; ms: number }[],
	commands: [] as { id: string; name: string }[],
	createdSettings: [] as { name: string; desc: string; heading: boolean }[],
	statusText: [] as string[],
}));

vi.mock("obsidian", () => {
	class Control {
		setPlaceholder(): this {
			return this;
		}

		setValue(): this {
			return this;
		}

		onChange(): this {
			return this;
		}

		setButtonText(): this {
			return this;
		}

		setCta(): this {
			return this;
		}

		onClick(): this {
			return this;
		}

		addOption(): this {
			return this;
		}

		inputEl: { type?: string; rows?: number; addClass: () => void } = { addClass: () => {} };
	}

	class FakeEl {
		children: FakeEl[] = [];
		open = false;
		text = "";
		cls = "";
		constructor(info?: { text?: string; cls?: string }) {
			this.text = info?.text ?? "";
			this.cls = info?.cls ?? "";
		}
		createEl(_tag: string, info?: { text?: string; cls?: string }): FakeEl {
			const child = new FakeEl(info);
			this.children.push(child);
			return child;
		}
		createDiv(info?: { text?: string; cls?: string }): FakeEl {
			return this.createEl("div", info);
		}
		createSpan(info?: { text?: string; cls?: string }): FakeEl {
			return this.createEl("span", info);
		}
		addClass(): void {}
		toggleClass(): void {}
		addEventListener(): void {}
		empty(): void {
			this.children = [];
		}
	}

	class Setting {
		name = "";
		desc = "";
		heading = false;
		settingEl = new FakeEl();

		constructor() {
			createdSettings.push(this);
		}

		setName(name: string): this {
			this.name = name;
			return this;
		}

		setDesc(desc: string): this {
			this.desc = desc;
			return this;
		}

		setHeading(): this {
			this.heading = true;
			return this;
		}

		addText(): Control {
			return new Control();
		}

		addToggle(): Control {
			return new Control();
		}

		addButton(): Control {
			return new Control();
		}

		addTextArea(): Control {
			return new Control();
		}

		addDropdown(): Control {
			return new Control();
		}

		addComponent(): Control {
			return new Control();
		}
	}

	class Notice {
		constructor(message: string) {
			notices.push(message);
		}
	}

	class Plugin {
		app: unknown;
		manifest: unknown;

		constructor(app: unknown, manifest: unknown) {
			this.app = app;
			this.manifest = manifest;
		}

		async loadData(): Promise<unknown> {
			return null;
		}

		async saveData(data: unknown): Promise<void> {
			savedData.push(data);
		}

		registerEvent(): void {}

		addSettingTab(): void {}

		addCommand(command: { id: string; name: string }): void {
			commands.push(command);
		}

		addRibbonIcon(): HTMLElement {
			return {} as HTMLElement;
		}

		addStatusBarItem(): HTMLElement {
			const el = {
				addClass() {
					return el;
				},
				setAttr() {
					return el;
				},
				setText(value: string) {
					statusText.push(value);
				},
				addEventListener() {},
			};
			return el as unknown as HTMLElement;
		}

		registerDomEvent(): void {}

		registerInterval(id: number): number {
			return id;
		}
	}

	class PluginSettingTab {
		app: unknown;
		containerEl = new FakeEl();

		constructor(app: unknown) {
			this.app = app;
		}
	}

	class SecretComponent {}

	class TFile {
		path = "";
		extension = "md";
	}

	class TFolder {}

	return {
		Notice,
		Plugin,
		PluginSettingTab,
		Modal: class {
			constructor(public app: unknown) {}
		},
		SecretComponent,
		Setting,
		TFile,
		TFolder,
		FakeEl,
		debounce: (fn: () => void) => fn,
		requireApiVersion: () => false,
		normalizePath: (path: string) => {
			const parts: string[] = [];
			for (const part of path.replace(/\\/g, "/").split("/")) {
				if (!part || part === ".") continue;
				if (part === "..") {
					parts.pop();
					continue;
				}
				parts.push(part);
			}
			return parts.join("/");
		},
		requestUrl: () => {
			throw new Error("network is not used by settings tests");
		},
	};
});

import { TFile } from "obsidian";
import HeyPocketSyncPlugin, { DEFAULT_SETTINGS } from "../src/main";
import { HeyPocketSettingTab } from "../src/settings";

const manifest = {
	id: "heypocket-sync",
	name: "HeyPocket Sync",
	version: "1.0.0",
	minAppVersion: "1.5.0",
	description: "Sync HeyPocket recordings into notes.",
	author: "Mike Gotfryd",
} as PluginManifest;

function createPlugin(data: unknown): {
	plugin: HeyPocketSyncPlugin;
	layoutCallbacks: Array<() => void>;
} {
	const layoutCallbacks: Array<() => void> = [];
	const app = {
		workspace: {
			onLayoutReady(callback: () => void) {
				layoutCallbacks.push(callback);
			},
		},
		vault: {
			on(name: string, handler: (...args: unknown[]) => void) {
				vaultHandlers[name] = handler;
				return { name };
			},
		},
		metadataCache: {
			getFileCache: (file: { path: string }) =>
				file.path.startsWith("Archive/") ? { frontmatter: { heypocket_id: "rec_moved" } } : null,
		},
	};
	const plugin = new HeyPocketSyncPlugin(app as unknown as App, manifest);
	plugin.loadData = async () => data;
	return { plugin, layoutCallbacks };
}

/** Every setting definition, including those inside groups and the Advanced page. */
function flatten(items: readonly SettingDefinitionItem[]): SettingDefinitionItem[] {
	return items.flatMap((entry) => {
		const nested = "items" in entry && Array.isArray(entry.items) ? flatten(entry.items as SettingDefinitionItem[]) : [];
		return [entry, ...nested];
	});
}

function description(items: SettingDefinitionItem[], id: string): string {
	const item = flatten(items).find((entry) => "id" in entry && entry.id === id);
	if (!item || !("desc" in item) || typeof item.desc !== "string") {
		throw new Error(`missing description for ${id}`);
	}
	return item.desc;
}

beforeEach(() => {
	notices.length = 0;
	intervals.length = 0;
	statusText.length = 0;
	commands.length = 0;
	createdSettings.length = 0;
	vi.stubGlobal("window", {
		setInterval: (fn: () => void, ms: number) => {
			intervals.push({ fn, ms });
			return intervals.length;
		},
		clearInterval: () => {},
	});
});

describe("default sync settings", () => {
	it("turns startup sync on and repeats every 30 minutes for a new install", () => {
		expect(DEFAULT_SETTINGS.syncOnStartup).toBe(true);
		expect(DEFAULT_SETTINGS.autoSyncIntervalMinutes).toBe(30);
	});

	it("uses those defaults when saved data omits them", async () => {
		const { plugin } = createPlugin({ folder: "Archive" });
		await plugin.loadSettings();
		expect(plugin.settings.syncOnStartup).toBe(true);
		expect(plugin.settings.autoSyncIntervalMinutes).toBe(30);
		expect(plugin.settings.folder).toBe("Archive");
	});

	it("keeps a saved startup opt-out and a saved interval of 0", async () => {
		const { plugin } = createPlugin({
			syncOnStartup: false,
			autoSyncIntervalMinutes: 0,
			folder: "Archive",
			includeTranscript: true,
		});
		await plugin.loadSettings();
		expect(plugin.settings.syncOnStartup).toBe(false);
		expect(plugin.settings.autoSyncIntervalMinutes).toBe(0);
		expect(plugin.settings.folder).toBe("Archive");
		expect(plugin.settings.includeTranscript).toBe(true);
	});

	it("keeps an explicit startup choice and a custom interval", async () => {
		const { plugin } = createPlugin({ syncOnStartup: true, autoSyncIntervalMinutes: 15 });
		await plugin.loadSettings();
		expect(plugin.settings.syncOnStartup).toBe(true);
		expect(plugin.settings.autoSyncIntervalMinutes).toBe(15);
	});

	it("replaces an invalid interval with the default", async () => {
		const { plugin } = createPlugin({ autoSyncIntervalMinutes: -1 });
		await plugin.loadSettings();
		expect(plugin.settings.autoSyncIntervalMinutes).toBe(30);
	});

	it("does not write settings back to disk while loading", async () => {
		const { plugin } = createPlugin({ syncOnStartup: false, autoSyncIntervalMinutes: 0 });
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue(undefined);
		await plugin.loadSettings();
		expect(saveData).not.toHaveBeenCalled();
		expect(plugin.settings.syncOnStartup).toBe(false);
		expect(plugin.settings.autoSyncIntervalMinutes).toBe(0);
	});
});

describe("startup and interval sync", () => {
	it("waits until the workspace layout is ready before the startup sync", async () => {
		const { plugin, layoutCallbacks } = createPlugin(null);
		const sync = vi.spyOn(plugin, "sync").mockResolvedValue(undefined);
		await plugin.onload();
		expect(sync).not.toHaveBeenCalled();
		expect(layoutCallbacks).toHaveLength(1);
		layoutCallbacks[0]?.();
		expect(sync).toHaveBeenCalledTimes(1);
		expect(sync).toHaveBeenCalledWith({ force: false, reason: "startup" });
	});

	it("does not schedule a startup sync when the saved setting is off", async () => {
		const { plugin, layoutCallbacks } = createPlugin({ syncOnStartup: false });
		const sync = vi.spyOn(plugin, "sync").mockResolvedValue(undefined);
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue(undefined);
		await plugin.onload();
		expect(layoutCallbacks).toHaveLength(0);
		expect(sync).not.toHaveBeenCalled();
		expect(saveData).not.toHaveBeenCalled();
		expect(plugin.settings.syncOnStartup).toBe(false);
	});

	it("schedules the default 30 minute interval without syncing immediately", async () => {
		const { plugin } = createPlugin(null);
		const sync = vi.spyOn(plugin, "sync").mockResolvedValue(undefined);
		await plugin.onload();
		expect(sync).not.toHaveBeenCalled();
		expect(intervals).toHaveLength(1);
		expect(intervals[0]?.ms).toBe(30 * 60_000);
		intervals[0]?.fn();
		expect(sync).toHaveBeenCalledTimes(1);
		expect(sync).toHaveBeenCalledWith({ force: false, reason: "interval" });
	});

	it("does not schedule auto sync when the saved interval is 0", async () => {
		const { plugin } = createPlugin({ autoSyncIntervalMinutes: 0, syncOnStartup: false });
		const sync = vi.spyOn(plugin, "sync").mockResolvedValue(undefined);
		await plugin.onload();
		expect(intervals).toEqual([]);
		expect(sync).not.toHaveBeenCalled();
	});

	it("stays quiet when a startup or interval sync has no API key", async () => {
		const { plugin } = createPlugin(null);
		await plugin.sync({ force: false, reason: "startup" });
		await plugin.sync({ force: false, reason: "interval" });
		expect(notices).toEqual([]);
	});

	it("asks for an API key when a manual sync has none", async () => {
		const { plugin } = createPlugin(null);
		await plugin.sync({ force: false, reason: "manual" });
		expect(notices).toEqual(["Add your HeyPocket API key in HeyPocket Sync settings, under Quick setup."]);
	});

	it("does not start a startup sync after the plugin unloads", async () => {
		const { plugin, layoutCallbacks } = createPlugin(null);
		const sync = vi.spyOn(plugin, "sync").mockResolvedValue(undefined);
		await plugin.onload();
		plugin.onunload();
		layoutCallbacks[0]?.();
		expect(sync).not.toHaveBeenCalled();
	});

	it("clears the auto-sync interval when the plugin unloads", async () => {
		const cleared: number[] = [];
		vi.stubGlobal("window", {
			setInterval: (fn: () => void, ms: number) => {
				intervals.push({ fn, ms });
				return intervals.length;
			},
			clearInterval: (id: number) => {
				cleared.push(id);
			},
		});
		const { plugin } = createPlugin({ syncOnStartup: false });
		await plugin.onload();
		expect(intervals).toHaveLength(1);
		plugin.onunload();
		expect(cleared).toEqual([1]);
	});
});

describe("settings copy", () => {
	it("describes startup sync as waiting for the workspace and states the 30 minute default", () => {
		const { plugin } = createPlugin(null);
		const tab = new HeyPocketSettingTab(plugin.app, plugin);
		const items = tab.getSettingDefinitions();
		expect(description(items, "sync-on-startup")).toBe("Run a sync after the workspace is ready.");
		expect(description(items, "auto-sync-interval")).toBe(
			"Minutes between syncs. Defaults to 30. Use 0 to turn auto-sync off.",
		);
	});

	it("keeps the 1.2.0 options off, and keeps Bases off for an install that saved settings before 1.3.0", async () => {
		expect(DEFAULT_SETTINGS.linkDailyNotes).toBe(false);
		expect(DEFAULT_SETTINGS.enableBasesView).toBe(true);
		expect(DEFAULT_SETTINGS.enableActionItemsRollup).toBe(false);
		expect(DEFAULT_SETTINGS.useTasksDueDateFormat).toBe(false);
		expect(DEFAULT_SETTINGS.notePathTemplate).toBe("{{date}} {{title}}");
		expect(DEFAULT_SETTINGS.dailyNotesHeading).toBe("## Conversations");
		expect(DEFAULT_SETTINGS.actionItemsRollupPath).toBe("HeyPocket/HeyPocket Action Items.md");
		expect(DEFAULT_SETTINGS.includeTags).toBe("");
		expect(DEFAULT_SETTINGS.excludeTags).toBe("");
		expect(DEFAULT_SETTINGS.speakerAliases).toBe("");

		const { plugin } = createPlugin({ folder: "Archive" });
		await plugin.loadSettings();
		expect(plugin.settings.linkDailyNotes).toBe(false);
		expect(plugin.settings.enableBasesView).toBe(false);
		expect(plugin.settings.enableActionItemsRollup).toBe(false);
		expect(plugin.settings.useTasksDueDateFormat).toBe(false);
		expect(plugin.settings.notePathTemplate).toBe("{{date}} {{title}}");
		expect(plugin.settings.dailyNotesHeading).toBe("## Conversations");
		expect(plugin.settings.folder).toBe("Archive");
	});

	it("migrates a saved filename pattern when the note path template is missing", async () => {
		const { plugin } = createPlugin({ filenamePattern: "YYYY/MM/Title" });
		await plugin.loadSettings();
		expect(plugin.settings.notePathTemplate).toBe("{{year}}/{{month}}/{{title}}");
		expect(plugin.settings.filenamePattern).toBe("YYYY/MM/Title");
	});

	it("keeps a saved note path template and saved opt-ins", async () => {
		const { plugin } = createPlugin({
			filenamePattern: "YYYY-MM-DD Title",
			notePathTemplate: "{{id}}",
			linkDailyNotes: true,
			enableBasesView: true,
			enableActionItemsRollup: false,
			useTasksDueDateFormat: true,
			includeTags: "meeting",
			excludeTags: "private",
			speakerAliases: "Mike G = People/Mike Gotfryd",
			dailyNotesHeading: "### Talks",
			dailyNotesFolder: "Journal",
			actionItemsRollupPath: "Tasks/Open.md",
		});
		await plugin.loadSettings();
		expect(plugin.settings.notePathTemplate).toBe("{{id}}");
		expect(plugin.settings.linkDailyNotes).toBe(true);
		expect(plugin.settings.enableBasesView).toBe(true);
		expect(plugin.settings.enableActionItemsRollup).toBe(false);
		expect(plugin.settings.useTasksDueDateFormat).toBe(true);
		expect(plugin.settings.includeTags).toBe("meeting");
		expect(plugin.settings.excludeTags).toBe("private");
		expect(plugin.settings.speakerAliases).toBe("Mike G = People/Mike Gotfryd");
		expect(plugin.settings.dailyNotesHeading).toBe("### Talks");
		expect(plugin.settings.dailyNotesFolder).toBe("Journal");
		expect(plugin.settings.actionItemsRollupPath).toBe("Tasks/Open.md");
	});

	it("shows HeyPocket in the status bar before the first sync", async () => {
		const { plugin } = createPlugin({ syncOnStartup: false, autoSyncIntervalMinutes: 0 });
		await plugin.onload();
		expect(statusText.at(-1)).toBe("HeyPocket");
	});

	it("registers Rebuild HeyPocket Mind Map", async () => {
		const { plugin } = createPlugin({ syncOnStartup: false, autoSyncIntervalMinutes: 0 });
		await plugin.onload();
		expect(commands).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ id: "rebuild-mind-map", name: "Rebuild HeyPocket Mind Map" }),
			]),
		);
	});

	it("leads with quick setup and features, and keeps power-user options on a closed Advanced page", () => {
		const { plugin } = createPlugin(null);
		plugin.settings.layout = "classic";
		const tab = new HeyPocketSettingTab(plugin.app, plugin);
		const items = tab.getSettingDefinitions();
		const headings = items.map((item) => ("heading" in item ? item.heading : "name" in item ? item.name : ""));
		expect(headings).toEqual(["Quick setup", "Note layout", "Features", "Schedule and date range", "Advanced"]);
		const ids = (item: SettingDefinitionItem | undefined) =>
			item && "items" in item && Array.isArray(item.items) ? item.items.map((child) => ("id" in child ? child.id : "")) : [];
		expect(ids(items[0])).toEqual(["api-key", "owner-name", "folder", "sync-now"]);
		const advanced = items[4];
		expect(advanced && "type" in advanced ? advanced.type : "").toBe("page");
		const advancedGroups = advanced && "items" in advanced && Array.isArray(advanced.items) ? advanced.items : [];
		expect(advancedGroups.map((item) => ("heading" in item ? item.heading : ""))).toEqual([
			"Custom note template",
			"Sync filters and tags",
			"Threads",
			"API key secret",
			"Speaker aliases",
			"File naming",
		]);
		expect(description(items, "mind-map-folder")).toContain("Folder for people, thread, and tag notes, the Decisions note, and the canvas files.");
		expect(description(items, "mind-map-recent-days")).toContain("Defaults to 90.");
		expect(description(items, "owner-name")).toContain("Sync works without it.");
		expect(description(items, "owner-name")).not.toContain("Required.");
	});

	it("hides dependent options while their parent is off and shows one date input at a time", () => {
		const { plugin } = createPlugin(null);
		plugin.settings = { ...DEFAULT_SETTINGS, layout: "classic" };
		const tab = new HeyPocketSettingTab(plugin.app, plugin);
		const all = flatten(tab.getSettingDefinitions());
		const visible = (id: string): boolean => {
			const item = all.find((entry) => "id" in entry && entry.id === id);
			if (!item || !("visible" in item) || item.visible === undefined) return true;
			return typeof item.visible === "function" ? item.visible() : item.visible;
		};
		for (const id of ["mind-map-folder", "mind-map-graph-links", "mind-map-canvas", "mind-map-recent-days"]) {
			expect(visible(id), id).toBe(true);
		}
		expect(visible("daily-notes-heading")).toBe(false);
		expect(visible("daily-notes-folder")).toBe(false);
		expect(visible("action-items-rollup-path")).toBe(false);
		expect(visible("lookback-days")).toBe(false);
		expect(visible("since-date")).toBe(false);

		plugin.settings.enableMindMap = false;
		plugin.settings.linkDailyNotes = true;
		plugin.settings.enableActionItemsRollup = true;
		plugin.settings.dateRange = "custom_days";
		for (const id of ["mind-map-folder", "mind-map-graph-links", "mind-map-canvas", "mind-map-recent-days"]) {
			expect(visible(id), id).toBe(false);
		}
		expect(visible("daily-notes-heading")).toBe(true);
		expect(visible("daily-notes-folder")).toBe(true);
		expect(visible("action-items-rollup-path")).toBe(true);
		expect(visible("lookback-days")).toBe(true);
		expect(visible("since-date")).toBe(false);

		plugin.settings.dateRange = "since_date";
		expect(visible("lookback-days")).toBe(false);
		expect(visible("since-date")).toBe(true);

		plugin.settings.enableMindMap = true;
		plugin.settings.mindMapCanvas = false;
		expect(visible("mind-map-recent-days")).toBe(false);
	});

	it("renders the pre-1.13 fallback with headings, hidden dependents, and a closed Advanced section", () => {
		const { plugin } = createPlugin(null);
		plugin.settings = { ...DEFAULT_SETTINGS, layout: "classic" };
		const tab = new HeyPocketSettingTab(plugin.app, plugin);
		tab.display();
		const headings = createdSettings.filter((setting) => setting.heading).map((setting) => setting.name);
		expect(headings).toEqual([
			"Quick setup",
			"Note layout",
			"Features",
			"Schedule and date range",
			"Custom note template",
			"Sync filters and tags",
			"Threads",
			"API key secret",
			"Speaker aliases",
			"File naming",
		]);
		const names = createdSettings.map((setting) => setting.name);
		expect(names).toContain("People and threads");
		expect(names).toContain("Your name");
		expect(names).not.toContain("Daily Notes heading");
		expect(names).not.toContain("Since date");
		const container = tab.containerEl as unknown as { children: Array<{ cls: string; open: boolean }> };
		const details = container.children.find((child) => child.cls === "heypocket-advanced");
		expect(details?.open).toBe(false);
	});

	it("states the new defaults in the readme and previews", () => {
		const readme = readFileSync("README.md", "utf8");
		expect(readme).toContain("| Sync on startup | on | Sync once after the workspace is ready. |");
		expect(readme).toContain("| Auto-sync interval (minutes) | `30` | `0` turns the timer off. |");
		expect(readme).toContain("| People and threads | off | Classic layout only.");
		expect(readme).toContain("| Note layout | Structured notes |");
		expect(readme).toContain("| Your name | empty | Recommended, never required.");
		expect(readme).toContain("| Generate Obsidian Bases views | on |");
		expect(readme).toContain("The structured layout is on for new installs.");
		expect(readme).toContain("<details>\n<summary>All settings and defaults</summary>");

		const preview = readFileSync("docs/preview/readme.html", "utf8");
		expect(preview).toContain(
			"<td>Sync on startup</td>\n<td>on</td>\n<td>Sync once after the workspace is ready.</td>",
		);
		expect(preview).toContain(
			"<td>Auto-sync interval (minutes)</td>\n<td><code>30</code></td>\n<td><code>0</code> turns the timer off.</td>",
		);

		const settingsPreview = readFileSync("docs/preview/settings.html", "utf8");
		expect(settingsPreview).toContain("Run a sync after the workspace is ready.");
		expect(settingsPreview).toContain('aria-checked="true" aria-label="Sync on startup"');
		expect(settingsPreview).toContain("Minutes between syncs. Defaults to 30. Use 0 to turn auto-sync off.");
		expect(settingsPreview).toContain('value="30" aria-label="Auto-sync interval"');
		expect(settingsPreview).toContain('<div class="name">Structured notes</div>');
		expect(settingsPreview).toContain('aria-checked="true" aria-label="Maintain action items rollup note"');
		expect(settingsPreview).not.toContain("People and threads");
		expect(settingsPreview).toContain('aria-label="Your name"');
	});
});

describe("1.4.0 power-user settings", () => {
	it("keeps templates and the duration filter off, and keeps the 30 day window for a new install", async () => {
		expect(DEFAULT_SETTINGS.noteTemplate).toBe("");
		expect(DEFAULT_SETTINGS.minDurationSeconds).toBe(0);
		expect(DEFAULT_SETTINGS.dateRange).toBe("last_30_days");
		expect(DEFAULT_SETTINGS.sinceDate).toBe("");

		const { plugin } = createPlugin(null);
		await plugin.loadSettings();
		expect(plugin.settings.noteTemplate).toBe("");
		expect(plugin.settings.minDurationSeconds).toBe(0);
		expect(plugin.settings.dateRange).toBe("last_30_days");
	});

	it("derives the date range from a saved 1.2.x lookback value", async () => {
		const cases: Array<[number, string]> = [
			[0, "all"],
			[7, "last_7_days"],
			[30, "last_30_days"],
			[90, "last_90_days"],
			[45, "custom_days"],
		];
		for (const [lookbackDays, expected] of cases) {
			const { plugin } = createPlugin({ lookbackDays });
			await plugin.loadSettings();
			expect(plugin.settings.dateRange, String(lookbackDays)).toBe(expected);
			expect(plugin.settings.lookbackDays).toBe(lookbackDays);
		}
	});

	it("keeps saved 1.4.0 values and cleans invalid ones", async () => {
		const { plugin } = createPlugin({
			dateRange: "since_date",
			sinceDate: "2026-03-01",
			minDurationSeconds: 20,
			noteTemplate: "# {{title}}",
			lookbackDays: 30,
		});
		await plugin.loadSettings();
		expect(plugin.settings.dateRange).toBe("since_date");
		expect(plugin.settings.sinceDate).toBe("2026-03-01");
		expect(plugin.settings.minDurationSeconds).toBe(20);
		expect(plugin.settings.noteTemplate).toBe("# {{title}}");

		const bad = createPlugin({ dateRange: "forever", sinceDate: "2026-02-30", minDurationSeconds: -5, noteTemplate: 7 });
		await bad.plugin.loadSettings();
		expect(bad.plugin.settings.dateRange).toBe("last_30_days");
		expect(bad.plugin.settings.sinceDate).toBe("");
		expect(bad.plugin.settings.minDurationSeconds).toBe(0);
		expect(bad.plugin.settings.noteTemplate).toBe("");
	});

	it("explains every template placeholder and the new filters in settings", () => {
		const { plugin } = createPlugin(null);
		plugin.settings.layout = "classic";
		const tab = new HeyPocketSettingTab(plugin.app, plugin);
		const items = tab.getSettingDefinitions();
		const help = description(items, "note-template");
		for (const name of ["title", "date", "duration", "summary", "action_items", "people", "topics", "tags", "transcript"]) {
			expect(help).toContain(`{{${name}}}`);
		}
		expect(help).toContain("Leave this empty to keep the built-in layout.");
		expect(description(items, "min-duration")).toContain("Use 0 to sync every recording.");
		expect(description(items, "date-range")).toContain("all time");
		expect(description(items, "since-date")).toContain("YYYY-MM-DD");
		tab.display();
	});

	it("documents the new settings in the readme", () => {
		const readme = readFileSync("README.md", "utf8");
		expect(readme).toContain("| Date range | Last 30 days |");
		expect(readme).toContain("| Since date | empty |");
		expect(readme).toContain("| Minimum duration (seconds) | `0` |");
		expect(readme).toContain("| Custom note template | empty |");
		expect(readme).toContain("## Custom note templates");
		expect(readme).toContain("## Multi-device sync");
	});
});


describe("remembered note paths", () => {
	it("restores saved paths, follows rename and delete events, and saves them with the settings", async () => {
		const { plugin } = createPlugin({ noteIndex: { rec_a: "HeyPocket/a.md", rec_b: "HeyPocket/b.md" } });
		await plugin.onload();
		expect((plugin.settings as unknown as Record<string, unknown>)["noteIndex"]).toBeUndefined();
		savedData.length = 0;

		const renamed = Object.assign(new TFile(), { path: "Archive/a.md" });
		vaultHandlers["rename"]?.(renamed, "HeyPocket/a.md");
		const adopted = Object.assign(new TFile(), { path: "Archive/new.md" });
		vaultHandlers["rename"]?.(adopted, "Inbox/new.md");
		vaultHandlers["delete"]?.({ path: "HeyPocket/b.md" });
		await new Promise((resolve) => setTimeout(resolve, 0));

		const saved = savedData.at(-1) as { noteIndex: Record<string, string>; folder: string };
		expect(saved.noteIndex).toEqual({ rec_a: "Archive/a.md", rec_moved: "Archive/new.md" });
		expect(saved.folder).toBe("HeyPocket");
	});

	it("keeps the saved paths when settings are saved", async () => {
		const { plugin } = createPlugin({ noteIndex: { rec_a: "HeyPocket/a.md" } });
		await plugin.loadSettings();
		savedData.length = 0;
		await plugin.saveSettings();
		expect((savedData.at(-1) as { noteIndex: Record<string, string> }).noteIndex).toEqual({ rec_a: "HeyPocket/a.md" });
	});

	it("starts with an empty index for a new install or unusable saved data", async () => {
		for (const data of [null, { noteIndex: "broken" }, { noteIndex: [1, 2] }]) {
			const { plugin } = createPlugin(data);
			await plugin.loadSettings();
			savedData.length = 0;
			await plugin.saveSettings();
			expect((savedData.at(-1) as { noteIndex: Record<string, string> }).noteIndex).toEqual({});
		}
	});
});

describe("1.5.0 note layout", () => {
	it("starts a new install on structured notes with one action items note and no mind map", async () => {
		const { plugin } = createPlugin(null);
		await plugin.loadSettings();
		expect(plugin.settings.layout).toBe("structured");
		expect(plugin.settings.enableActionItemsRollup).toBe(true);
		expect(plugin.settings.enableMindMap).toBe(false);
		expect(plugin.settings.peopleMinMeetings).toBe(3);
	});

	it("keeps every vault that already has settings on the classic layout with what it chose", async () => {
		for (const data of [
			{ folder: "Archive" },
			{ enableMindMap: true, mindMapGraphLinks: true, enableActionItemsRollup: false, apiKeySecretName: "heypocket-api-key" },
			{ apiKey: "pk_saved_plaintext", lookbackDays: 30 },
		]) {
			const { plugin } = createPlugin(data);
			await plugin.loadSettings();
			expect(plugin.settings.layout).toBe("classic");
			expect(plugin.settings.enableActionItemsRollup).toBe(false);
		}
		const { plugin } = createPlugin({ enableMindMap: true });
		await plugin.loadSettings();
		expect(plugin.settings.enableMindMap).toBe(true);
	});

	it("keeps a saved layout and saves the structured sync state apart from the settings", async () => {
		const { plugin } = createPlugin({
			layout: "structured",
			peopleHide: "Front desk",
			peopleMinMeetings: 0,
			structuredState: { lastSyncAt: "2026-12-10T18:00:00.000Z", emptyIds: { rec_empty: "2026-12-05T12:00:00Z", bad: 3 }, migrationPending: true },
		});
		await plugin.loadSettings();
		expect(plugin.settings.layout).toBe("structured");
		expect(plugin.settings.peopleHide).toBe("Front desk");
		expect(plugin.settings.peopleMinMeetings).toBe(3);
		expect((plugin.settings as unknown as Record<string, unknown>)["structuredState"]).toBeUndefined();
		savedData.length = 0;
		await plugin.saveSettings();
		const saved = savedData.at(-1) as { structuredState: Record<string, unknown>; layout: string };
		expect(saved.layout).toBe("structured");
		expect(saved.structuredState).toEqual({
			lastSyncAt: "2026-12-10T18:00:00.000Z",
			emptyIds: { rec_empty: "2026-12-05T12:00:00Z" },
			migrationPending: true,
		});
	});

	it("shows the structured options and hides the classic ones on the structured layout", () => {
		const { plugin } = createPlugin(null);
		plugin.settings = { ...DEFAULT_SETTINGS, layout: "structured" };
		const tab = new HeyPocketSettingTab(plugin.app, plugin);
		const ids = flatten(tab.getSettingDefinitions()).map((item) => ("id" in item ? item.id : ""));
		for (const id of ["layout-structured", "people-min-meetings", "people-hide", "project-aliases", "project-ignore", "action-items-rollup"]) {
			expect(ids, id).toContain(id);
		}
		for (const id of ["layout-classic", "enable-mind-map", "mind-map-canvas", "thread-min-recordings", "note-template", "note-path-template"]) {
			expect(ids, id).not.toContain(id);
		}
		plugin.settings = { ...DEFAULT_SETTINGS, layout: "classic" };
		const classic = flatten(new HeyPocketSettingTab(plugin.app, plugin).getSettingDefinitions()).map((item) => ("id" in item ? item.id : ""));
		expect(classic).toContain("layout-classic");
		expect(classic).not.toContain("people-hide");
	});

	it("registers the switch command only for classic vaults", async () => {
		const { plugin } = createPlugin({ folder: "HeyPocket" });
		await plugin.onload();
		expect(commands.map((command) => command.id)).toContain("switch-to-structured");
	});
});
