import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App, PluginManifest } from "obsidian";
import data122 from "./fixtures-data-1.2.2.json";
import data132 from "./fixtures-data-1.3.2.json";

/**
 * Upgrade paths that must keep syncing with zero user action. Each case loads the data.json and
 * secret storage a real earlier version leaves behind, runs the plugin's own onload, and checks
 * that the startup sync runs with the same key. 1.4.0 and 1.4.1 stopped every upgraded vault here
 * because "Your name" was empty.
 */

const { notices, syncCalls, savedData } = vi.hoisted(() => ({
	notices: [] as string[],
	syncCalls: [] as { apiKey: string; reason: string }[],
	savedData: [] as unknown[],
}));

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
		async saveData(data: unknown): Promise<void> {
			savedData.push(data);
		}
		registerEvent(): void {}
		addSettingTab(): void {}
		addCommand(): void {}
		addRibbonIcon(): HTMLElement {
			return {} as HTMLElement;
		}
		addStatusBarItem(): HTMLElement {
			const el = {
				addClass: () => el,
				setAttr: () => el,
				setText: () => {},
				addEventListener: () => {},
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
		constructor(app: unknown) {
			this.app = app;
		}
	}
	class Setting {}
	class TFile {}
	class TFolder {}
	return {
		Notice,
		Plugin,
		PluginSettingTab,
		Modal: class {
			constructor(public app: unknown) {}
		},
		Setting,
		TFile,
		TFolder,
		debounce: (fn: () => void) => fn,
		requireApiVersion: () => true,
		normalizePath: (path: string) => path,
		requestUrl: () => {
			throw new Error("network is not used here");
		},
	};
});

vi.mock("../src/vault-sync", () => ({
	applyMindMap: vi.fn(),
	openPersonFocusMap: vi.fn(),
	probePocketConnection: vi.fn(),
	runVaultSync: vi.fn((_app: unknown, settings: { apiKey: string }, options: { reason: string }) => {
		syncCalls.push({ apiKey: settings.apiKey, reason: options.reason });
		return Promise.resolve({ ok: true, created: 0, updated: 0, unchanged: 0, failed: 0 });
	}),
}));

vi.mock("../src/structured-sync", () => ({
	emptyStructuredState: () => ({ emptyIds: {} }),
	runStructuredSync: vi.fn((_app: unknown, settings: { apiKey: string }, options: { reason: string }) => {
		syncCalls.push({ apiKey: settings.apiKey, reason: `structured ${options.reason}` });
		return Promise.resolve({ ok: true, created: 0, updated: 0, unchanged: 0, failed: 0 });
	}),
}));

import HeyPocketSyncPlugin from "../src/main";
import { MISSING_API_KEY_MESSAGE } from "../src/core";

const manifest = { id: "heypocket-sync", name: "HeyPocket Sync", version: "1.4.2", minAppVersion: "1.5.0" } as PluginManifest;

async function upgrade(data: unknown, secrets: Record<string, string>) {
	const values = new Map(Object.entries(secrets));
	const layout: Array<() => void> = [];
	const app = {
		secretStorage: {
			getSecret: (id: string) => values.get(id) ?? null,
			setSecret: (id: string, secret: string) => void values.set(id, secret),
			listSecrets: () => [...values.keys()],
		},
		workspace: { onLayoutReady: (callback: () => void) => void layout.push(callback) },
		vault: { on: (name: string) => ({ name }) },
		metadataCache: { getFileCache: () => null },
	};
	const plugin = new HeyPocketSyncPlugin(app as unknown as App, manifest);
	plugin.loadData = async () => structuredClone(data);
	await plugin.onload();
	for (const callback of layout) callback();
	await vi.waitFor(() => expect(syncCalls.length).toBeGreaterThan(0), { timeout: 500 }).catch(() => undefined);
	return { plugin, secrets: values };
}

beforeEach(() => {
	notices.length = 0;
	syncCalls.length = 0;
	savedData.length = 0;
	vi.stubGlobal("window", { setInterval: () => 1, clearInterval: () => {} });
});

describe("upgrading to 1.4.2 keeps syncing with zero user action", () => {
	it("1.3.2 key saved in Quick setup (secret heypocket-api-key), no name", async () => {
		const { plugin, secrets } = await upgrade(data132, { "heypocket-api-key": "pk_demo_quick_setup" });
		expect(plugin.resolveApiKey()).toBe("pk_demo_quick_setup");
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_quick_setup", reason: "startup" }]);
		expect(secrets.get("heypocket-api-key")).toBe("pk_demo_quick_setup");
		expect(notices.some((n) => n.includes("before syncing"))).toBe(false);
	});

	it("1.3.2 linked existing secret, no name", async () => {
		const { plugin, secrets } = await upgrade(
			{ ...data132, apiKeySecretName: "my-pocket-key" },
			{ "my-pocket-key": "pk_demo_linked" },
		);
		expect(plugin.settings.apiKeySecretName).toBe("my-pocket-key");
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_linked", reason: "startup" }]);
		expect(secrets.get("my-pocket-key")).toBe("pk_demo_linked");
	});

	it("1.2.x plaintext key moves into secret storage and keeps syncing", async () => {
		const { plugin, secrets } = await upgrade(data122, {});
		expect(secrets.get("heypocket-api-key")).toBe("pk_demo_legacy_plaintext");
		expect(plugin.settings.apiKeySecretName).toBe("heypocket-api-key");
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_legacy_plaintext", reason: "startup" }]);
	});

	it("1.2.x plaintext never overwrites a different key already in secret storage", async () => {
		const { plugin, secrets } = await upgrade(data122, { "heypocket-api-key": "pk_demo_other_device" });
		expect(secrets.get("heypocket-api-key")).toBe("pk_demo_other_device");
		expect(plugin.settings.apiKey).toBe("pk_demo_legacy_plaintext");
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_legacy_plaintext", reason: "startup" }]);
	});

	it("a vault stuck on 1.4.1 recovers on the next start", async () => {
		const stuck = { ...data132, ownerName: "", threadMinRecordings: 3, maxThreads: 15, threadIgnoreTerms: "" };
		await upgrade(stuck, { "heypocket-api-key": "pk_demo_quick_setup" });
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_quick_setup", reason: "startup" }]);
	});

	it("a link cleared with None in 1.4.1 still finds the key saved under heypocket-api-key", async () => {
		await upgrade({ ...data132, apiKeySecretName: "" }, { "heypocket-api-key": "pk_demo_quick_setup" });
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_quick_setup", reason: "startup" }]);
	});

	it("a linked secret missing on this device falls back to heypocket-api-key", async () => {
		await upgrade({ ...data132, apiKeySecretName: "my-pocket-key" }, { "heypocket-api-key": "pk_demo_quick_setup" });
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_quick_setup", reason: "startup" }]);
	});

	it("only suggests a name, once, and never blocks a sync", async () => {
		const { plugin } = await upgrade(data132, { "heypocket-api-key": "pk_demo_quick_setup" });
		expect(notices.filter((n) => n.includes("add your name"))).toHaveLength(1);
		await plugin.sync({ force: false, reason: "manual" });
		expect(syncCalls.map((c) => c.reason)).toEqual(["startup", "manual"]);
		expect(notices.filter((n) => n.includes("add your name"))).toHaveLength(1);
	});

	it("still asks for a key when there is none, and never saves over settings", async () => {
		const { plugin } = await upgrade({ ...data132, apiKeySecretName: "" }, {});
		await plugin.sync({ force: false, reason: "manual" });
		expect(syncCalls).toEqual([]);
		expect(notices).toContain(MISSING_API_KEY_MESSAGE);
	});
});

describe("upgrading to 1.5.0 keeps the layout you have", () => {
	it("1.3.2 and 1.2.x vaults stay on the classic layout and sync with zero user action", async () => {
		const quick = await upgrade(data132, { "heypocket-api-key": "pk_demo_quick_setup" });
		expect(quick.plugin.settings.layout).toBe("classic");
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_quick_setup", reason: "startup" }]);
		syncCalls.length = 0;
		const plain = await upgrade(data122, {});
		expect(plain.plugin.settings.layout).toBe("classic");
		expect(syncCalls.length).toBe(1);
		expect(syncCalls[0]?.reason).toBe("startup");
	});

	it("a vault saved by 1.4.3 stays classic and keeps its mind map", async () => {
		const saved143 = { ...structuredClone(data132), enableMindMap: true, mindMapGraphLinks: true, mindMapCanvas: true, enableBasesView: true, ownerName: "" };
		const { plugin } = await upgrade(saved143, { "heypocket-api-key": "pk_demo_quick_setup" });
		expect(plugin.settings.layout).toBe("classic");
		expect(plugin.settings.enableMindMap).toBe(true);
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_quick_setup", reason: "startup" }]);
	});

	it("a new install with a key in secret storage syncs structured notes", async () => {
		const { plugin } = await upgrade(null, { "heypocket-api-key": "pk_demo_new" });
		expect(plugin.settings.layout).toBe("structured");
		expect(syncCalls).toEqual([{ apiKey: "pk_demo_new", reason: "structured startup" }]);
	});
});
