import { beforeEach, describe, expect, it, vi } from "vitest";

const { requests, responder } = vi.hoisted(() => ({
	requests: [] as string[],
	responder: { fn: (_url: string): unknown => ({ success: true, data: [] }) },
}));

vi.mock("obsidian", () => {
	class File {
		path = "";
		basename = "";
		name = "";
		get extension(): string {
			const dot = this.path.lastIndexOf(".");
			return dot < 0 ? "" : this.path.slice(dot + 1);
		}
	}
	class Folder {
		path = "";
		name = "";
		children: unknown[] = [];
	}
	class Notice {
		constructor(message: string) {
			void message;
		}
	}
	class Modal {
		constructor(public app: unknown) {}
	}
	class Setting {}
	return {
		Notice,
		Modal,
		Setting,
		TFile: File,
		TFolder: Folder,
		requireApiVersion: () => true,
		parseLinktext: (text: string) => {
			const hash = text.indexOf("#");
			return hash === -1 ? { path: text, subpath: "" } : { path: text.slice(0, hash), subpath: text.slice(hash) };
		},
		normalizePath: (path: string) => path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, ""),
		requestUrl: async (request: { url: string }) => {
			requests.push(request.url);
			return { status: 200, headers: {}, text: JSON.stringify(responder.fn(request.url)) };
		},
	};
});

import { NoteIndex, type Recording } from "../src/core";
import { runVaultSync, type VaultSyncSettings } from "../src/vault-sync";
import { emptyStructuredState, runStructuredSync, type StructuredSyncSettings, type StructuredSyncState } from "../src/structured-sync";
import { applyStructuredMigration, planStructuredMigration } from "../src/migration";
import { fakeVault } from "./helpers/fake-vault";

const CHICAGO = "America/Chicago";
const NOW = new Date("2026-12-10T18:00:00Z");

function rec(id: string, title: string, at: string, speakers: string[], extra: { summary?: string; actions?: unknown[]; updated?: string } = {}): Recording {
	const speakerMap: Record<string, { name: string }> = {};
	speakers.forEach((name, index) => (speakerMap[`SPEAKER_0${index}`] = { name }));
	const summary = extra.summary ?? `## Summary\n\n${title} went fine.\n\n## Decision Log\n\n- Keep the plan`;
	return {
		id,
		title,
		recording_at: at,
		updated_at: extra.updated ?? at,
		duration: 1800,
		speakers: speakerMap,
		summarizations: summary || extra.actions
			? {
					s: {
						processingStatus: "completed",
						v2: {
							...(summary ? { summary: { markdown: summary } } : {}),
							actionItems: { actions: (extra.actions ?? []) as never },
						},
					},
				}
			: null,
	};
}

function library(): Recording[] {
	return [
		rec("r01", "Daily Standup", "2026-12-01T15:00:00Z", ["Maya Lin", "Jordan Park", "Speaker 2"], {
			actions: [{ label: "Fix the build", assignee: "SPEAKER_01", dueDate: "2026-12-03" }],
		}),
		rec("r02", "Daily Standup", "2026-12-02T15:00:00Z", ["Maya Lin", "Jordan Park"]),
		rec("r03", "Daily Standup", "2026-12-03T15:00:00Z", ["Maya Lin", "Jordan Park"], {
			actions: [{ label: "Draft the release notes", assignee: "me", dueDate: "2026-12-20" }],
		}),
		rec("r04", "Orion go or no go", "2026-12-04T16:00:00Z", ["Maya Lin", "Ana Ruiz"]),
		rec("r05", "Orion budget check", "2026-12-07T16:00:00Z", ["Maya Lin", "Ana Ruiz"], {
			actions: [{ label: "Send the budget", assignee: "SPEAKER_01" }],
		}),
		rec("r06", "1:1 Jordan / Maya", "2026-12-02T20:00:00Z", ["Maya Lin", "Jordan Park"]),
		rec("r07", "1:1 Jordan / Maya", "2026-12-09T20:00:00Z", ["Maya Lin", "Jordan Park"]),
		rec("r08", "New recording", "2026-12-05T12:00:00Z", [], { summary: "" }),
		rec("r09", "ACME renewal", "2026-12-09T02:00:00Z", ["Maya Lin", "Lee Chen"]),
		rec("r10", "ACME pricing call", "2026-12-10T15:00:00Z", ["Maya Lin", "Lee Chen"]),
	];
}

let data: Recording[] = library();

function serve(): void {
	responder.fn = (url: string) => {
		const detail = /\/public\/recordings\/([^/?]+)/.exec(url);
		if (detail) {
			const found = data.find((item) => item.id === decodeURIComponent(detail[1] ?? ""));
			return { success: true, data: found ?? null };
		}
		const list = data.map((item) => {
			const copy: Recording = { ...item };
			delete copy.summarizations;
			return copy;
		});
		return { success: true, data: list, pagination: { page: 1, total_pages: 1, has_more: false } };
	};
}

function base(): VaultSyncSettings {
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
		enableBasesView: true,
		enableActionItemsRollup: true,
		actionItemsRollupPath: "HeyPocket/HeyPocket Action Items.md",
		useTasksDueDateFormat: false,
		speakerAliases: "",
		enableMindMap: true,
		mindMapFolder: "HeyPocket/Mind Map",
		mindMapGraphLinks: true,
		mindMapCanvas: true,
		mindMapRecentDays: 90,
		ownerName: "Maya Lin",
		threadMinRecordings: 3,
		maxThreads: 15,
		threadIgnoreTerms: "",
	};
}

function structured(overrides: Partial<StructuredSyncSettings> = {}): StructuredSyncSettings {
	return { ...base(), projectAliases: "", projectIgnore: "", peopleHide: "", peopleMinMeetings: 3, ...overrides };
}

async function sync(vault: ReturnType<typeof fakeVault>, state: StructuredSyncState, force = false, now = NOW, settings = structured()) {
	return runStructuredSync(vault.app(), settings, { force, reason: "manual", now, state, timeZone: CHICAGO, noteIndex: new NoteIndex() });
}

function meetingNotes(vault: ReturnType<typeof fakeVault>): string[] {
	return [...vault.files.keys()].filter((path) => /^heypocket_id:/m.test(vault.files.get(path) ?? "")).sort();
}

beforeEach(() => {
	requests.length = 0;
	data = library();
	serve();
});

describe("structured sync", () => {
	it("writes one note per meeting in local time, with series, project, and people notes", async () => {
		const vault = fakeVault();
		const state = emptyStructuredState();
		const result = await sync(vault, state);
		expect(result.errors).toEqual([]);
		expect(result.created).toBe(9);
		const notes = meetingNotes(vault);
		expect(notes).toContain("HeyPocket/All data/Meetings/2026/2026-12/2026-12-08 2000 ACME renewal.md");
		expect(notes).toContain("HeyPocket/All data/Meetings/2026/2026-12/2026-12-02 1400 1-1 Jordan and Maya.md");
		expect(notes.some((path) => path.includes("New recording"))).toBe(false);
		expect(state.emptyIds["r08"]).toBe("2026-12-05T12:00:00Z");
		const files = [...vault.files.keys()];
		expect(files).toContain("HeyPocket/All data/Series/Daily Standup.md");
		expect(files).toContain("HeyPocket/All data/Series/1-1 Jordan and Maya.md");
		expect(files).toContain("HeyPocket/All data/Projects/Orion.md");
		expect(files).toContain("HeyPocket/All data/Projects/ACME.md");
		expect(files).toContain("HeyPocket/All data/People/Jordan Park.md");
		expect(files.filter((path) => path.startsWith("HeyPocket/All data/People/"))).toEqual(["HeyPocket/All data/People/Jordan Park.md"]);
		expect(files).toContain("HeyPocket/HeyPocket Action Items.md");
		expect(files).toContain("HeyPocket/All data/HeyPocket Recordings.base");
		expect(files).toContain("HeyPocket/HeyPocket Threads.base");
		expect(files).toContain("HeyPocket/All data/HeyPocket People.base");
		expect(files).toContain("HeyPocket/HeyPocket Relationship Map.canvas");
		expect(files).toContain("HeyPocket/HeyPocket Overview Tree.canvas");
		expect(files.some((path) => path.includes("Mind Map"))).toBe(false);
		const rollup = vault.files.get("HeyPocket/HeyPocket Action Items.md") ?? "";
		expect(rollup).toContain("## Overdue (1)");
		expect(rollup).toContain("Fix the build (Jordan Park)");
		expect(rollup).toContain("## Mine (1)");
		expect(rollup).toContain("Draft the release notes (Maya Lin)");
	});

	it("changes nothing on a second sync and does not fetch an unchanged empty recording again", async () => {
		const vault = fakeVault();
		const state = emptyStructuredState();
		await sync(vault, state);
		const before = new Map(vault.files);
		vault.writes.length = 0;
		requests.length = 0;
		const again = await sync(vault, state, false, new Date("2026-12-10T19:00:00Z"));
		expect(again.created + again.updated).toBe(0);
		expect(vault.writes.map((w) => w.op + " " + w.path)).toEqual([]);
		expect(new Map(vault.files)).toEqual(before);
		expect(requests.filter((url) => /\/public\/recordings\/r\d+/.test(url))).toEqual([]);
		// Incremental: the list starts a week before the last sync.
		expect(requests[0]).toContain("start_date=2026-12-03");
	});

	it("keeps your notes and checked items, and checks an item checked in the rollup", async () => {
		const vault = fakeVault();
		const state = emptyStructuredState();
		await sync(vault, state);
		const path = "HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 0900 Daily Standup.md";
		vault.files.set(path, (vault.files.get(path) ?? "").replace("## My notes\n", "## My notes\n\nAsk about the build server.\n"));
		const rollupPath = "HeyPocket/HeyPocket Action Items.md";
		vault.files.set(rollupPath, (vault.files.get(rollupPath) ?? "").replace("- [ ] Fix the build", "- [x] Fix the build"));
		await sync(vault, state, true);
		const first = vault.files.get("HeyPocket/All data/Meetings/2026/2026-12/2026-12-01 0900 Daily Standup.md") ?? "";
		expect(first).toContain("- [x] Fix the build (Jordan Park)");
		expect(vault.files.get(path)).toContain("Ask about the build server.");
		expect(vault.files.get(rollupPath)).not.toContain("Fix the build");
		await sync(vault, state, true);
		expect(vault.files.get("HeyPocket/All data/Meetings/2026/2026-12/2026-12-01 0900 Daily Standup.md")).toContain("- [x] Fix the build");
		expect(meetingNotes(vault)).toHaveLength(9);
	});

	it("adds a series link to older notes when a title repeats later", async () => {
		data = library().filter((item) => item.id !== "r10");
		const vault = fakeVault();
		const state = emptyStructuredState();
		await sync(vault, state);
		const acme = "HeyPocket/All data/Meetings/2026/2026-12/2026-12-08 2000 ACME renewal.md";
		expect(vault.files.get(acme)).not.toContain("projects:");
		data = library();
		await sync(vault, state, false, new Date("2026-12-10T19:00:00Z"));
		expect(vault.files.get(acme)).toContain('  - "[[HeyPocket/All data/Projects/ACME|ACME]]"');
		expect(vault.files.get(acme)).toContain("Project: [[HeyPocket/All data/Projects/ACME|ACME]].");
	});
});

describe("switching a classic vault", () => {
	it("moves notes by id, archives the older generated notes, and keeps every edit", async () => {
		const vault = fakeVault();
		const classic = await runVaultSync(vault.app(), base(), { force: false, reason: "manual", now: NOW, noteIndex: new NoteIndex() });
		expect(classic.errors).toEqual([]);
		const classicNotes = meetingNotes(vault);
		expect(classicNotes.length).toBe(10);
		expect([...vault.files.keys()].some((path) => path.startsWith("HeyPocket/Mind Map/"))).toBe(true);
		const edited = classicNotes.find((path) => path.includes("Orion go or no go")) ?? "";
		vault.files.set(edited, (vault.files.get(edited) ?? "") + "\nMy own Orion notes.\n");
		const standup = classicNotes.find((path) => (vault.files.get(path) ?? "").includes("Fix the build")) ?? "";
		vault.files.set(standup, (vault.files.get(standup) ?? "").replace("- [ ] Fix the build", "- [x] Fix the build"));

		const orionClassic = classicNotes.find((path) => path.includes("Orion go or no go")) ?? "";
		const orionName = orionClassic.split("/").pop()?.replace(/\.md$/, "") ?? "";
		vault.files.set("Notes/Plan.md", `See [[${orionName}]] and [[${orionClassic.replace(/\.md$/, "")}#Summary|the summary]].\n`);
		const noteIndex = new NoteIndex();
		const plan = await planStructuredMigration(vault.app(), base(), data, noteIndex, NOW, CHICAGO);
		expect(plan.moves).toHaveLength(10);
		expect(plan.archive.map((item) => item.from)).toContain("HeyPocket/Mind Map");
		const applied = await applyStructuredMigration(vault.app(), plan);
		expect(applied.errors).toEqual([]);
		const state: StructuredSyncState = { ...emptyStructuredState(), migrationPending: true };
		const result = await sync(vault, state, true);
		expect(result.errors).toEqual([]);
		expect(state.migrationPending).toBeUndefined();

		const notes = meetingNotes(vault);
		expect(notes).toHaveLength(10);
		expect(notes.every((path) => path.startsWith("HeyPocket/All data/Meetings/"))).toBe(true);
		const ids = notes.map((path) => /^heypocket_id: "(.+)"$/m.exec(vault.files.get(path) ?? "")?.[1]);
		expect(new Set(ids).size).toBe(10);
		const orion = notes.find((path) => path.includes("Orion go or no go")) ?? "";
		expect(vault.files.get(orion)).toContain("My own Orion notes.");
		expect(vault.files.get(orion)).not.toContain("Connections");
		const fixed = notes.find((path) => (vault.files.get(path) ?? "").includes("Fix the build")) ?? "";
		expect(vault.files.get(fixed)).toContain("- [x] Fix the build");
		const files = [...vault.files.keys()];
		expect(files.some((path) => path.startsWith("HeyPocket/Mind Map/"))).toBe(false);
		expect(files.some((path) => path.startsWith("HeyPocket/All data/Archive/Classic layout 2026-12-10/Mind Map/"))).toBe(true);
		expect(vault.trashed).toEqual([]);
		const plan2 = vault.files.get("Notes/Plan.md") ?? "";
		const target = orion.replace(/\.md$/, "");
		expect(plan2).toBe(`See [[${target}|${orionName}]] and [[${target}#Summary|the summary]].\n`);
		expect(vault.writes.some((write) => write.op === "rename" && write.path.startsWith("HeyPocket/Mind Map ->"))).toBe(true);
		// The empty recording already had a classic note. It is kept and rewritten, never dropped.
		expect(notes.some((path) => path.includes("New recording"))).toBe(true);
	});
});
