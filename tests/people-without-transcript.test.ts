import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";

const { requests, responder } = vi.hoisted(() => ({
	requests: [] as string[],
	responder: { fn: (_url: string): unknown => ({ success: true, data: [] }) },
}));

vi.mock("obsidian", () => {
	class File {
		path = "";
		get extension(): string {
			const dot = this.path.lastIndexOf(".");
			return dot < 0 ? "" : this.path.slice(dot + 1);
		}
	}
	class Folder {
		path = "";
		children: unknown[] = [];
	}
	class Notice {
		constructor(message: string) {
			void message;
		}
	}
	return {
		Notice,
		TFile: File,
		TFolder: Folder,
		requireApiVersion: () => true,
		normalizePath: (path: string) => path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, ""),
		requestUrl: async (request: { url: string }) => {
			requests.push(request.url);
			return { status: 200, headers: {}, text: JSON.stringify(responder.fn(request.url)) };
		},
	};
});

import { TFile, TFolder } from "obsidian";
import { mindMapEntryFromNote, needsTranscriptDetail, readNoteIdentity, type CanvasDocument, type Recording } from "../src/core";
import { applyMindMap, runVaultSync, type VaultSyncSettings } from "../src/vault-sync";
import { teamStandupRecording } from "./fixtures";

const files = new Map<string, string>();

function fileObject(path: string): TFile {
	const file = new TFile();
	file.path = path;
	return file;
}

function fakeApp(): App {
	const folderTree = (): Map<string, TFolder> => {
		const folders = new Map<string, TFolder>();
		const folderAt = (path: string): TFolder => {
			const known = folders.get(path);
			if (known) return known;
			const created = new TFolder();
			created.path = path;
			folders.set(path, created);
			if (path !== "") folderAt(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "").children.push(created);
			return created;
		};
		folderAt("");
		for (const path of files.keys()) {
			folderAt(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "").children.push(fileObject(path));
		}
		return folders;
	};
	return {
		vault: {
			getRoot: () => folderTree().get("") as TFolder,
			getMarkdownFiles: () => [...files.keys()].filter((path) => path.endsWith(".md")).map(fileObject),
			getFiles: () => [...files.keys()].map(fileObject),
			getAbstractFileByPath: (path: string) => (files.has(path) ? fileObject(path) : folderTree().get(path) ?? null),
			read: async (file: { path: string }) => files.get(file.path) ?? "",
			cachedRead: async (file: { path: string }) => files.get(file.path) ?? "",
			create: async (path: string, data: string) => {
				files.set(path, data);
				return fileObject(path);
			},
			modify: async (file: { path: string }, data: string) => {
				files.set(file.path, data);
			},
			process: async (file: { path: string }, fn: (data: string) => string) => {
				const next = fn(files.get(file.path) ?? "");
				files.set(file.path, next);
				return next;
			},
			createFolder: async () => {},
		},
		metadataCache: {
			getFileCache: (file: { path: string }) => {
				const identity = readNoteIdentity(files.get(file.path) ?? "");
				return identity ? { frontmatter: { heypocket_id: identity.heypocketId } } : {};
			},
		},
	} as unknown as App;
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
		enableMindMap: true,
		mindMapFolder: "HeyPocket/Mind Map",
		mindMapGraphLinks: true,
		mindMapCanvas: true,
		mindMapMaxRecordings: 40,
		...overrides,
	};
}

/**
 * Serves recordings the way Pocket does. The speaker list and the transcript are part of the
 * detail response only when include_transcript=true.
 */
function servePocket(recordings: Recording[]): void {
	responder.fn = (url: string) => {
		const detail = /\/public\/recordings\/([^?]+)\?(.*)$/.exec(url);
		if (detail) {
			const id = decodeURIComponent(detail[1] ?? "");
			const withTranscript = new URLSearchParams(detail[2] ?? "").get("include_transcript") === "true";
			const found = recordings.find((item) => item.id === id);
			if (!found) return { success: true, data: null };
			if (withTranscript) return { success: true, data: found };
			const { speakers, transcript, ...rest } = found;
			void speakers;
			void transcript;
			return { success: true, data: rest };
		}
		const { speakers, transcript, ...first } = recordings[0] ?? teamStandupRecording();
		void speakers;
		void transcript;
		return { success: true, data: recordings.map((item) => ({ ...first, id: item.id, title: item.title, recording_at: item.recording_at, updated_at: item.updated_at, duration: item.duration })), pagination: { page: 1, total_pages: 1 } };
	};
}

function twoRecordings(): Recording[] {
	const standup = teamStandupRecording();
	const review = teamStandupRecording({
		id: "rec_review",
		title: "Design Review",
		recording_at: "2026-02-18T15:00:00.000Z",
		updated_at: "2026-02-19T12:00:05.000Z",
		speakers: { SPEAKER_00: { name: "Bob", speakerId: "spk_bob" }, SPEAKER_01: { name: "Alice", speakerId: "spk_abc123" } },
		transcript: {
			segments: [
				{ speaker: "SPEAKER_00", speakerName: "Bob", text: "Here is the design.", start: 0, end: 2 },
				{ speaker: "SPEAKER_01", speakerName: "Alice", text: "Looks good.", start: 2, end: 3 },
			],
		},
	});
	return [standup, review];
}

const now = new Date("2026-03-01T12:00:00.000Z");
const hubFiles = (): string[] => [...files.keys()].filter((path) => path.startsWith("HeyPocket/Mind Map/People/")).sort();
const detailRequests = (): string[] => requests.filter((url) => /\/public\/recordings\/rec_/.test(url));

beforeEach(() => {
	files.clear();
	requests.length = 0;
});

describe("needsTranscriptDetail", () => {
	const base = { includeTranscript: false, enableMindMap: false, mindMapGraphLinks: false };

	it("stays off when nothing needs speakers or a transcript", () => {
		expect(needsTranscriptDetail(base)).toBe(false);
		expect(needsTranscriptDetail({ ...base, template: "# {{title}}\n\n{{summary}}" })).toBe(false);
	});

	it("turns on for the transcript setting, the mind map, graph links, or template placeholders", () => {
		expect(needsTranscriptDetail({ ...base, includeTranscript: true })).toBe(true);
		expect(needsTranscriptDetail({ ...base, enableMindMap: true })).toBe(true);
		expect(needsTranscriptDetail({ ...base, mindMapGraphLinks: true })).toBe(true);
		expect(needsTranscriptDetail({ ...base, template: "People: {{ people }}" })).toBe(true);
		expect(needsTranscriptDetail({ ...base, template: "{{transcript}}" })).toBe(true);
	});
});

describe("People without a transcript in the note", () => {
	it("asks Pocket for speakers when the mind map is on, even with Include transcript off", async () => {
		servePocket(twoRecordings());
		const result = await runVaultSync(fakeApp(), settings(), { force: false, reason: "manual", now });
		expect(result.ok).toBe(true);
		expect(detailRequests()).toHaveLength(2);
		for (const url of detailRequests()) expect(url).toContain("include_transcript=true");
	});

	it("asks Pocket for speakers when graph links are on without the mind map toggle", async () => {
		servePocket(twoRecordings());
		await runVaultSync(fakeApp(), settings({ enableMindMap: false, mindMapGraphLinks: true }), { force: false, reason: "manual", now });
		for (const url of detailRequests()) expect(url).toContain("include_transcript=true");
	});

	it("asks Pocket for speakers when a custom template uses people", async () => {
		servePocket(twoRecordings());
		await runVaultSync(
			fakeApp(),
			settings({ enableMindMap: false, mindMapGraphLinks: false, noteTemplate: "# {{title}}\n\nWith {{people}}\n\n{{summary}}" }),
			{ force: false, reason: "manual", now },
		);
		for (const url of detailRequests()) expect(url).toContain("include_transcript=true");
		const note = files.get("HeyPocket/2026-02-17 Team Standup.md") ?? "";
		expect(note).toContain("With Alice");
		expect(note).not.toContain("## Transcript");
	});

	it("keeps the lighter request when nothing needs speakers", async () => {
		servePocket(twoRecordings());
		await runVaultSync(fakeApp(), settings({ enableMindMap: false, mindMapGraphLinks: false }), { force: false, reason: "manual", now });
		for (const url of detailRequests()) expect(url).toContain("include_transcript=false");
	});

	it("leaves the Transcript section out but keeps People links and hubs", async () => {
		servePocket(twoRecordings());
		await runVaultSync(fakeApp(), settings(), { force: false, reason: "manual", now });
		const notePaths = [...files.keys()].filter((path) => path.startsWith("HeyPocket/20"));
		expect(notePaths).toHaveLength(2);
		for (const path of notePaths) {
			const note = files.get(path) ?? "";
			expect(note).not.toContain("## Transcript");
			expect(note).not.toContain("Let's go over this week's priorities.");
			expect(note).toContain("## Connections");
		}
		expect(files.get("HeyPocket/2026-02-17 Team Standup.md")).toContain("People: [[HeyPocket/Mind Map/People/Alice|Alice]]");
		expect(files.get("HeyPocket/2026-02-18 Design Review.md")).toMatch(/People: .*\[\[HeyPocket\/Mind Map\/People\/Bob\|Bob\]\]/);
		expect(hubFiles()).toEqual(["HeyPocket/Mind Map/People/Alice.md", "HeyPocket/Mind Map/People/Bob.md"]);
	});

	it("reads People back from a note written without a transcript", async () => {
		servePocket(twoRecordings());
		await runVaultSync(fakeApp(), settings(), { force: false, reason: "manual", now });
		const content = files.get("HeyPocket/2026-02-18 Design Review.md") ?? "";
		expect(content).not.toContain("## Transcript");
		const entry = mindMapEntryFromNote("HeyPocket/2026-02-18 Design Review.md", content);
		expect([...(entry?.people ?? [])].sort()).toEqual(["Alice", "Bob"]);
	});

	it("keeps the same People hubs and canvas after Rebuild HeyPocket Mind Map", async () => {
		servePocket(twoRecordings());
		await runVaultSync(fakeApp(), settings(), { force: false, reason: "manual", now });
		const before = hubFiles();
		const canvasBefore = files.get("HeyPocket/Mind Map/HeyPocket Mind Map.canvas") ?? "";
		expect(before).toHaveLength(2);
		expect(canvasBefore).not.toBe("");
		// Rebuild reads the notes only. None of them holds a transcript.
		const rebuilt = await applyMindMap(fakeApp(), settings(), []);
		expect(rebuilt.errors).toEqual([]);
		expect(rebuilt.hubsCreated).toBe(0);
		expect(rebuilt.canvasWritten).toBe(false);
		expect(hubFiles()).toEqual(before);
		expect(files.get("HeyPocket/Mind Map/HeyPocket Mind Map.canvas")).toBe(canvasBefore);
		const canvas = JSON.parse(canvasBefore) as CanvasDocument;
		const personNodes = canvas.nodes.filter((node) => node.type === "file" && node.file.includes("/People/"));
		expect(personNodes).toHaveLength(2);
	});

	it("still writes the Transcript section when Include transcript is on", async () => {
		servePocket(twoRecordings());
		await runVaultSync(fakeApp(), settings({ includeTranscript: true }), { force: false, reason: "manual", now });
		expect(files.get("HeyPocket/2026-02-17 Team Standup.md")).toContain("## Transcript");
		expect(hubFiles()).toEqual(["HeyPocket/Mind Map/People/Alice.md", "HeyPocket/Mind Map/People/Bob.md"]);
	});
});
