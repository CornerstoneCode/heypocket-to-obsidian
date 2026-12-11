import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App, PluginManifest, SettingDefinitionItem } from "obsidian";

const notices: string[] = [];
const intervals: { fn: () => void; ms: number }[] = [];

vi.mock("obsidian", () => {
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

		async saveData(): Promise<void> {}

		addSettingTab(): void {}

		addCommand(): void {}

		addRibbonIcon(): HTMLElement {
			return {} as HTMLElement;
		}

		registerInterval(id: number): number {
			return id;
		}
	}

	class PluginSettingTab {
		app: unknown;

		constructor(app: unknown) {
			this.app = app;
		}
	}

	class Setting {}

	class SecretComponent {}

	class TFile {}

	class TFolder {}

	return {
		Notice,
		Plugin,
		PluginSettingTab,
		SecretComponent,
		Setting,
		TFile,
		TFolder,
		requireApiVersion: () => false,
		normalizePath: (path: string) => path,
		requestUrl: () => {
			throw new Error("network is not used by settings tests");
		},
	};
});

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
	};
	const plugin = new HeyPocketSyncPlugin(app as unknown as App, manifest);
	plugin.loadData = async () => data;
	return { plugin, layoutCallbacks };
}

function description(items: SettingDefinitionItem[], id: string): string {
	const item = items.find((entry) => "id" in entry && entry.id === id);
	if (!item || !("desc" in item) || typeof item.desc !== "string") {
		throw new Error(`missing description for ${id}`);
	}
	return item.desc;
}

beforeEach(() => {
	notices.length = 0;
	intervals.length = 0;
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
		expect(notices).toEqual(["Add a HeyPocket API key in plugin settings."]);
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

	it("states the new defaults in the readme and llms files", () => {
		const readme = readFileSync("README.md", "utf8");
		expect(readme).toContain("| Sync on startup | on | Sync once after the workspace is ready. |");
		expect(readme).toContain("| Auto-sync interval (minutes) | `30` | `0` turns the timer off. |");

		const sentence =
			"Sync on startup is on by default and runs after the workspace is ready. Auto-sync defaults to 30 minutes. 0 turns that timer off.";
		const full = readFileSync("llms-full.txt", "utf8");
		const docsFull = readFileSync("docs/llms-full.txt", "utf8");
		expect(full).toContain(sentence);
		expect(docsFull).toBe(full);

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
	});
});
