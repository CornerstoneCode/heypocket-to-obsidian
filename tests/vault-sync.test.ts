import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";

const { notices, requests, responder } = vi.hoisted(() => ({
	notices: [] as string[],
	requests: [] as string[],
	responder: { fn: (_url: string): unknown => ({ success: true, data: [] }) },
}));

vi.mock("obsidian", () => {
	class TAbstractFile {
		constructor(public path: string) {}
	}
	class TFile extends TAbstractFile {}
	class TFolder extends TAbstractFile {}
	class Notice {
		constructor(message: string) {
			notices.push(message);
		}
	}
	return {
		Notice,
		TFile,
		TFolder,
		normalizePath: (path: string) => path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, ""),
		requestUrl: async (request: { url: string }) => {
			requests.push(request.url);
			return { status: 200, headers: {}, text: JSON.stringify(responder.fn(request.url)) };
		},
	};
});

import { TFile, TFolder } from "obsidian";
import { readNoteIdentity, renderNewNote, type Recording } from "../src/core";
import { runVaultSync, type VaultSyncSettings } from "../src/vault-sync";
import { teamStandupRecording } from "./fixtures";

interface FakeVault {
	files: Map<string, string>;
	folders: Set<string>;
	uncached: Set<string>;
	writes: string[];
	app: App;
}

function fakeVault(): FakeVault {
	const files = new Map<string, string>();
	const folders = new Set<string>();
	const uncached = new Set<string>();
	const writes: string[] = [];
	const fileObj = (path: string): TFile => Object.assign(Object.create(TFile.prototype) as TFile, { path });
	const vault = {
		getMarkdownFiles: () => [...files.keys()].filter((path) => path.endsWith(".md")).map(fileObj),
		getFiles: () => [...files.keys()].map(fileObj),
		getAbstractFileByPath: (path: string) => {
			if (files.has(path)) return fileObj(path);
			if (folders.has(path)) return Object.assign(Object.create(TFolder.prototype) as TFolder, { path });
			return null;
		},
		read: async (file: { path: string }) => files.get(file.path) ?? "",
		cachedRead: async (file: { path: string }) => files.get(file.path) ?? "",
		create: async (path: string, data: string) => {
			if (files.has(path)) throw new Error("File already exists.");
			files.set(path, data);
			writes.push(`create ${path}`);
		},
		modify: async (file: { path: string }, data: string) => {
			files.set(file.path, data);
			writes.push(`modify ${file.path}`);
		},
		process: async (file: { path: string }, fn: (data: string) => string) => {
			const next = fn(files.get(file.path) ?? "");
			files.set(file.path, next);
			writes.push(`process ${file.path}`);
			return next;
		},
		createFolder: async (path: string) => {
			folders.add(path);
		},
	};
	const metadataCache = {
		getFileCache: (file: { path: string }) => {
			if (uncached.has(file.path)) return null;
			const identity = readNoteIdentity(files.get(file.path) ?? "");
			if (!identity) return {};
			return {
				frontmatter: {
					heypocket_id: identity.heypocketId,
					...(identity.heypocketUpdated ? { heypocket_updated: identity.heypocketUpdated } : {}),
				},
			};
		},
	};
	return { files, folders, uncached, writes, app: { vault, metadataCache } as unknown as App };
}

function settings(overrides: Partial<VaultSyncSettings> = {}): VaultSyncSettings {
	return {
		apiKey: "pk_test",
		folder: "HeyPocket",
		filenamePattern: "YYYY-MM-DD Title",
		notePathTemplate: "{{date}} {{title}}",
		includeTranscript: false,
		includeActionItems: true,
		lookbackDays: 30,
		dateRange: "all",
		sinceDate: "",
		minDurationSeconds: 0,
		noteTemplate: "",
		includeTags: "",
		excludeTags: "",
		linkDailyNotes: false,
		dailyNotesHeading: "## Conversations",
		dailyNotesFolder: "",
		enableBasesView: false,
		enableActionItemsRollup: false,
		actionItemsRollupPath: "HeyPocket/HeyPocket Action Items.md",
		useTasksDueDateFormat: false,
		speakerAliases: "",
		enableMindMap: false,
		mindMapFolder: "HeyPocket/Mind Map",
		mindMapGraphLinks: true,
		mindMapCanvas: true,
		mindMapMaxRecordings: 40,
		...overrides,
	};
}

function serve(recordings: Recording[]): void {
	responder.fn = (url: string) => {
		const detail = /\/public\/recordings\/([^?]+)/.exec(url);
		if (detail) {
			const id = decodeURIComponent(detail[1] ?? "");
			return { success: true, data: recordings.find((item) => item.id === id) ?? null };
		}
		return { success: true, data: recordings, pagination: { page: 1, total_pages: 1 } };
	};
}

const now = new Date("2026-03-01T12:00:00.000Z");

beforeEach(() => {
	notices.length = 0;
	requests.length = 0;
});

describe("runVaultSync filters", () => {
	it("leaves out short recordings, reports the count, and never requests their details", async () => {
		serve([teamStandupRecording(), teamStandupRecording({ id: "rec_short", title: "Pocket bump", duration: 6 })]);
		const vault = fakeVault();
		const result = await runVaultSync(vault.app, settings({ minDurationSeconds: 15 }), { force: false, reason: "manual", now });
		expect(result.ok).toBe(true);
		expect(result.created).toBe(1);
		expect(result.skippedShort).toBe(1);
		expect([...vault.files.keys()]).toEqual(["HeyPocket/2026-02-17 Team Standup.md"]);
		expect(requests.some((url) => url.includes("rec_short"))).toBe(false);
		expect(notices[0]).toBe("HeyPocket Sync: synced 1 recording (1 new, 1 shorter than 15s left out).");
	});

	it("applies the date range to the list request and as a local safety net", async () => {
		serve([teamStandupRecording(), teamStandupRecording({ id: "rec_old", recording_at: "2025-12-01T09:00:00.000Z" })]);
		const vault = fakeVault();
		const result = await runVaultSync(vault.app, settings({ dateRange: "since_date", sinceDate: "2026-02-01" }), {
			force: false,
			reason: "manual",
			now,
		});
		expect(requests[0]).toContain("start_date=2026-02-01");
		expect(result.created).toBe(1);
		expect(result.skippedOutOfRange).toBe(1);
		expect(notices[0]).toContain("1 outside the date range left out");
	});

	it("sends no start date for all time", async () => {
		serve([]);
		await runVaultSync(fakeVault().app, settings({ dateRange: "all" }), { force: false, reason: "manual", now });
		expect(requests[0]).not.toContain("start_date");
		await runVaultSync(fakeVault().app, settings({ dateRange: "last_7_days" }), { force: false, reason: "manual", now });
		expect(requests.at(-1)).toContain("start_date=2026-02-22");
	});
});

describe("runVaultSync templates", () => {
	it("writes the custom template and fetches the transcript when the template uses it", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		await runVaultSync(vault.app, settings({ noteTemplate: "# {{title}}\n\n{{transcript}}" }), {
			force: false,
			reason: "manual",
			now,
		});
		expect(requests.find((url) => url.includes("/rec_abc123"))).toContain("include_transcript=true");
		const note = vault.files.get("HeyPocket/2026-02-17 Team Standup.md") ?? "";
		expect(note).toContain("# Team Standup\n\n**Alice:** Let's go over this week's priorities.");
		expect(note).toContain('heypocket_id: "rec_abc123"');
	});
});

describe("runVaultSync multi-device safety", () => {
	it("does not rewrite a note whose content would not change", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		expect(vault.writes).toEqual(["create HeyPocket/2026-02-17 Team Standup.md"]);
		const result = await runVaultSync(vault.app, settings(), { force: true, reason: "manual", now });
		expect(result.updated).toBe(0);
		expect(result.unchanged).toBe(1);
		expect(vault.writes).toHaveLength(1);
	});

	it("adopts a note another device delivered before Obsidian indexed it", async () => {
		const recording = teamStandupRecording();
		serve([recording]);
		const vault = fakeVault();
		const path = "HeyPocket/2026-02-17 Team Standup.md";
		vault.files.set(path, renderNewNote(recording, { includeTranscript: false, includeActionItems: true }));
		vault.uncached.add(path);
		const result = await runVaultSync(vault.app, settings(), { force: true, reason: "manual", now });
		expect(result.ok).toBe(true);
		expect(result.created).toBe(0);
		expect([...vault.files.keys()]).toEqual([path]);
		expect(vault.writes).toEqual([]);
	});

	it("merges into the same path when a peer writes it during the sync, instead of making a copy", async () => {
		const recording = teamStandupRecording();
		serve([recording]);
		const vault = fakeVault();
		const path = "HeyPocket/2026-02-17 Team Standup.md";
		const peerCopy = `${renderNewNote(recording, { includeTranscript: false, includeActionItems: true })}\nPeer edit.\n`;
		const originalCreate = vault.app.vault.create.bind(vault.app.vault);
		vault.app.vault.create = (async (target: string, data: string) => {
			vault.files.set(target, peerCopy);
			return originalCreate(target, data);
		});
		const result = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		expect(result.ok).toBe(true);
		expect(result.created).toBe(0);
		expect([...vault.files.keys()]).toEqual([path]);
		expect(vault.files.get(path)).toContain("Peer edit.");
	});

	it("does not overwrite an unrelated file that appears at the planned path", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		const path = "HeyPocket/2026-02-17 Team Standup.md";
		const originalCreate = vault.app.vault.create.bind(vault.app.vault);
		vault.app.vault.create = (async (target: string, data: string) => {
			vault.files.set(target, "# Someone else's note\n");
			return originalCreate(target, data);
		});
		const result = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		expect(result.ok).toBe(false);
		expect(vault.files.get(path)).toBe("# Someone else's note\n");
	});
});
