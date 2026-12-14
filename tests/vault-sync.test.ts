import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
			const out = responder.fn(request.url) as { __http?: { status: number; headers?: Record<string, string>; body?: unknown } } | null;
			if (out && typeof out === "object" && out.__http) {
				return { status: out.__http.status, headers: out.__http.headers ?? {}, text: JSON.stringify(out.__http.body ?? {}) };
			}
			return { status: 200, headers: {}, text: JSON.stringify(out) };
		},
	};
});

import { TFile, TFolder } from "obsidian";
import { NoteIndex, readNoteIdentity, renderNewNote, type Recording } from "../src/core";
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
	const fileObj = (path: string): TFile => Object.assign(Object.create(TFile.prototype) as TFile, { path, extension: path.split(".").pop() ?? "" });
	// A folder node lists its children the way Obsidian does, so the folder walk finds notes.
	const folderObj = (path: string): TFolder => {
		const prefix = path === "" ? "" : path + "/";
		const direct = new Set<string>();
		const subfolders = new Set<string>();
		for (const key of files.keys()) {
			if (!key.startsWith(prefix)) continue;
			const rest = key.slice(prefix.length);
			const slash = rest.indexOf("/");
			if (slash === -1) direct.add(key);
			else subfolders.add(prefix + rest.slice(0, slash));
		}
		return Object.assign(Object.create(TFolder.prototype) as TFolder, {
			path,
			children: [...[...direct].map(fileObj), ...[...subfolders].map(folderObj)],
		});
	};
	const vault = {
		getRoot: () => folderObj(""),
		getAbstractFileByPath: (path: string) => {
			if (files.has(path)) return fileObj(path);
			if (folders.has(path) || [...files.keys()].some((key) => key.startsWith(path + "/"))) return folderObj(path);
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
		mindMapRecentDays: 90,
		ownerName: "Jordan Lee",
		threadMinRecordings: 1,
		maxThreads: 50,
		threadIgnoreTerms: "",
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

describe("runVaultSync moved notes without a vault listing", () => {
	const homePath = "HeyPocket/2026-02-17 Team Standup.md";
	const movedPath = "Archive/Standup.md";

	function move(vault: FakeVault, from: string, to: string): void {
		vault.files.set(to, vault.files.get(from) ?? "");
		vault.files.delete(from);
	}

	it("keeps updating a note that was moved out of the folder, found through the saved path", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		const noteIndex = new NoteIndex();
		await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now, noteIndex });
		expect(noteIndex.get("rec_abc123")).toBe(homePath);

		move(vault, homePath, movedPath);
		noteIndex.rename(homePath, movedPath);
		const result = await runVaultSync(vault.app, settings(), { force: true, reason: "manual", now, noteIndex });
		expect(result.ok).toBe(true);
		expect(result.created).toBe(0);
		expect([...vault.files.keys()]).toEqual([movedPath]);
		expect(noteIndex.get("rec_abc123")).toBe(movedPath);
	});

	it("never creates a second note across repeated runs after a move", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		const noteIndex = new NoteIndex();
		await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now, noteIndex });
		move(vault, homePath, movedPath);
		noteIndex.rename(homePath, movedPath);
		for (let run = 0; run < 3; run += 1) {
			const result = await runVaultSync(vault.app, settings(), { force: run === 1, reason: "manual", now, noteIndex });
			expect(result.ok).toBe(true);
			expect(result.created).toBe(0);
		}
		expect([...vault.files.keys()]).toEqual([movedPath]);
		expect(notices.filter((message) => message.includes("duplicate"))).toEqual([]);
	});

	it("survives a restart because the index is plain saved data", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		const first = new NoteIndex();
		await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now, noteIndex: first });
		move(vault, homePath, movedPath);
		first.rename(homePath, movedPath);
		const restored = new NoteIndex(JSON.parse(JSON.stringify(first.toJSON())));
		const result = await runVaultSync(vault.app, settings(), { force: true, reason: "manual", now, noteIndex: restored });
		expect(result.created).toBe(0);
		expect([...vault.files.keys()]).toEqual([movedPath]);
	});

	it("drops an entry whose file is gone and creates the note again", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		const noteIndex = new NoteIndex({ rec_abc123: "Archive/deleted.md" });
		const result = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now, noteIndex });
		expect(result.created).toBe(1);
		expect([...vault.files.keys()]).toEqual([homePath]);
		expect(noteIndex.get("rec_abc123")).toBe(homePath);
	});

	it("does not trust an entry whose file now carries a different recording id", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		const other = renderNewNote(teamStandupRecording({ id: "rec_other", title: "Other call" }), {
			includeTranscript: false,
			includeActionItems: true,
		});
		vault.files.set("Archive/Reused.md", other);
		const noteIndex = new NoteIndex({ rec_abc123: "Archive/Reused.md" });
		const result = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now, noteIndex });
		expect(result.created).toBe(1);
		expect(vault.files.get("Archive/Reused.md")).toBe(other);
		expect(noteIndex.get("rec_abc123")).toBe(homePath);
	});

	it("does not trust an entry whose file has no recording id at all", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		vault.files.set("Archive/Plain.md", "# Just a note\n");
		const noteIndex = new NoteIndex({ rec_abc123: "Archive/Plain.md" });
		const result = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now, noteIndex });
		expect(result.created).toBe(1);
		expect(vault.files.get("Archive/Plain.md")).toBe("# Just a note\n");
	});

	it("reads the moved note's id directly when Obsidian has not indexed it yet", async () => {
		const recording = teamStandupRecording();
		serve([recording]);
		const vault = fakeVault();
		vault.files.set(movedPath, renderNewNote(recording, { includeTranscript: false, includeActionItems: true }));
		vault.uncached.add(movedPath);
		const noteIndex = new NoteIndex({ rec_abc123: movedPath });
		const result = await runVaultSync(vault.app, settings(), { force: true, reason: "manual", now, noteIndex });
		expect(result.created).toBe(0);
		expect([...vault.files.keys()]).toEqual([movedPath]);
	});

	it("runs with no index passed in and never lists the vault", async () => {
		serve([teamStandupRecording()]);
		const vault = fakeVault();
		const vaultApi = vault.app.vault as unknown as Record<string, unknown>;
		expect(vaultApi["getMarkdownFiles"]).toBeUndefined();
		expect(vaultApi["getFiles"]).toBeUndefined();
		const result = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		expect(result.ok).toBe(true);
		expect(result.created).toBe(1);
	});
});

describe("runVaultSync rate limits and outages", () => {
	const standup = (id: string, title: string) => teamStandupRecording({ id, title, recording_at: "2026-02-17T15:02:00.000Z" });
	const three = [standup("rec_a", "Alpha"), standup("rec_b", "Bravo"), standup("rec_c", "Charlie")];
	const limit = (headers: Record<string, string> = {}) => ({
		__http: { status: 429, headers, body: { success: false, error: "slow down", error_code: "rate_limited" } },
	});

	/** Serves the list and each recording, except that the answer for one id can be overridden per request. */
	function serveWith(override: (id: string, count: number) => unknown): void {
		const seen = new Map<string, number>();
		responder.fn = (url: string) => {
			const detail = /\/public\/recordings\/([^?]+)/.exec(url);
			if (!detail) return { success: true, data: three, pagination: { page: 1, total_pages: 1 } };
			const id = decodeURIComponent(detail[1] ?? "");
			const count = (seen.get(id) ?? 0) + 1;
			seen.set(id, count);
			return override(id, count) ?? { success: true, data: three.find((item) => item.id === id) ?? null };
		};
	}

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(now);
		vi.stubGlobal("window", globalThis);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("waits out a 429 in the middle of a sync, tells you once, and writes every note", async () => {
		serveWith((id, count) => (id === "rec_b" && count === 1 ? limit({ "Retry-After": "20" }) : null));
		const vault = fakeVault();
		const pending = runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		await vi.advanceTimersByTimeAsync(20_000);
		const result = await pending;
		expect(result.ok).toBe(true);
		expect(result.created).toBe(3);
		expect(vault.files.size).toBe(3);
		expect(notices).toContain("HeyPocket asked us to slow down, resuming in 20s.");
		expect(requests.filter((url) => url.includes("rec_b"))).toHaveLength(2);
	});

	it("keeps the notes it has when the limit outlasts the wait budget, and the next sync finishes without duplicates", async () => {
		serveWith((id) => (id === "rec_b" ? limit({ "Retry-After": "3000" }) : null));
		const vault = fakeVault();
		const first = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		expect(first.created).toBe(1);
		expect(first.ok).toBe(false);
		expect(first.errors).toHaveLength(1);
		expect(first.errors[0]).toContain("still asking us to slow down");
		expect(first.errors[0]).toContain("2 recordings are waiting for the next sync.");
		expect([...vault.files.keys()]).toEqual(["HeyPocket/2026-02-17 Alpha.md"]);
		expect(requests.filter((url) => url.includes("rec_c"))).toHaveLength(0);

		serveWith(() => null);
		requests.length = 0;
		const second = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		expect(second.ok).toBe(true);
		expect(second.created).toBe(2);
		expect([...vault.files.keys()].sort()).toEqual([
			"HeyPocket/2026-02-17 Alpha.md",
			"HeyPocket/2026-02-17 Bravo.md",
			"HeyPocket/2026-02-17 Charlie.md",
		]);
		expect(requests.some((url) => url.includes("rec_a"))).toBe(false);
		expect(vault.writes.filter((write) => write.includes("Alpha"))).toHaveLength(1);
	});

	it("waits much longer for a background sync before it stops", async () => {
		serveWith((id, count) => (id === "rec_b" && count <= 10 ? limit({ "Retry-After": "120" }) : null));
		const vault = fakeVault();
		const pending = runVaultSync(vault.app, settings(), { force: false, reason: "interval", now });
		await vi.advanceTimersByTimeAsync(20 * 60_000);
		const result = await pending;
		expect(result.ok).toBe(true);
		expect(result.created).toBe(3);
		expect(notices.filter((message) => message.includes("slow down"))).toHaveLength(1);
	});

	it("stops without writing or a failure notice when the plugin unloads during a wait", async () => {
		serveWith((id) => (id === "rec_b" ? limit({ "Retry-After": "120" }) : null));
		const vault = fakeVault();
		const controller = new AbortController();
		const pending = runVaultSync(vault.app, settings(), { force: false, reason: "manual", now, signal: controller.signal });
		await vi.advanceTimersByTimeAsync(10_000);
		controller.abort();
		const result = await pending;
		expect(result).toMatchObject({ ok: false, created: 0, errors: [] });
		expect(vault.files.size).toBe(0);
		expect(notices.some((message) => message.includes("failed") || message.includes("error"))).toBe(false);
		expect(vi.getTimerCount()).toBe(0);

		serveWith(() => null);
		const again = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		expect(again.created).toBe(3);
	});

	it("stops at the first 401 instead of asking again for every recording", async () => {
		serveWith(() => ({ __http: { status: 401, body: { success: false, error: "Unauthorized" } } }));
		const vault = fakeVault();
		const result = await runVaultSync(vault.app, settings(), { force: false, reason: "manual", now });
		expect(requests.filter((url) => url.includes("/public/recordings/"))).toHaveLength(1);
		expect(result.errors).toEqual(["Unauthorized"]);
		expect(vault.files.size).toBe(0);
	});

	it("reports a persistent outage on the list request in one calm notice", async () => {
		responder.fn = () => ({ __http: { status: 503, headers: { "Retry-After": "3000" }, body: {} } });
		const result = await runVaultSync(fakeVault().app, settings(), { force: false, reason: "manual", now });
		expect(result.ok).toBe(false);
		expect(notices).toEqual(["HeyPocket sync failed: HeyPocket is temporarily unavailable. Try again in a few minutes."]);
		expect(requests).toHaveLength(1);
	});
});
