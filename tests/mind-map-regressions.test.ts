import { beforeEach, describe, expect, it, vi } from "vitest";
import { TFile, TFolder, type App } from "obsidian";
import {
	extractMindMapLinks,
	extractSummaryMarkdown,
	isGeneratedOnlyHub,
	isManagedHubBody,
	mindMapEntryFromNote,
	mindMapEntryFromRecording,
	parseSpeakerAliases,
	planMindMapFiles,
	renderHubNote,
	renderNewNote,
	renderRecordingsBase,
	type CanvasDocument,
	type MindMapEntry,
	type Recording,
} from "../src/core";
import { applyMindMap } from "../src/vault-sync";
import { teamStandupRecording } from "./fixtures";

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
		requestUrl: () => {
			throw new Error("network is not used by mind map regression tests");
		},
	};
});

const folder = "HeyPocket/Mind Map";
function entry(partial: Partial<MindMapEntry> & Pick<MindMapEntry, "id" | "path">): MindMapEntry {
	return {
		title: partial.title ?? partial.id,
		recordedAt: partial.recordedAt,
		people: partial.people ?? [],
		topics: partial.topics ?? [],
		tags: partial.tags ?? [],
		id: partial.id,
		path: partial.path,
	};
}

function summaryRecording(title: string, markdown: string, extras: Partial<Recording> = {}): Recording {
	return teamStandupRecording({
		title,
		tags: [],
		speakers: {},
		transcript: { segments: [] },
		summarizations: {
			sum: {
				processingStatus: "completed",
				updatedAt: "2026-05-04T00:00:00.000Z",
				v2: { summary: { markdown } },
			},
		},
		...extras,
	});
}

describe("hub notes stay out of the recordings base", () => {
	it("omits source from hub frontmatter and requires a recording id in the base", () => {
		for (const kind of ["person", "topic", "tag"] as const) {
			const body = renderHubNote(kind, "Ada Lovelace");
			expect(body).not.toContain("source:");
			expect(body).toContain(`type: heypocket-${kind === "topic" ? "thread" : kind}`);
		}
		const yaml = renderRecordingsBase();
		expect(yaml).toContain('source == "heypocket"');
		expect(yaml).toContain("!heypocket_id.isEmpty()");
		const legacyHub = ["---", "type: heypocket-thread", "source: heypocket", "---", "", "# Old", ""].join("\n");
		expect(legacyHub).toContain('source: heypocket');
		expect(legacyHub).not.toContain("heypocket_id:");
		expect(yaml).toContain("!heypocket_id.isEmpty()");
	});
});

describe("speaker alias round trip", () => {
	const aliases = parseSpeakerAliases("Jane = People/Jane Doe");

	it("maps an aliased speaker into the alias note through a vault scan, with no second hub", () => {
		const recording = summaryRecording("Alias check", "## Shipping plan\n\nNothing else here.", {
			id: "rec_alias",
			recording_at: "2026-05-04T09:00:00.000Z",
			created_at: "2026-05-04T09:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Jane" } },
			transcript: { segments: [{ speakerName: "Jane", text: "Hello from Jane." }] },
		});
		const note = renderNewNote(recording, {
			includeTranscript: true,
			includeActionItems: false,
			speakerAliases: aliases,
			mindMap: { folder, graphLinks: true },
		});
		expect(note).toContain("**[[People/Jane Doe]]:** Hello from Jane.");
		expect(note).toContain("People: [[People/Jane Doe|Jane Doe]]");
		expect(note).not.toContain("HeyPocket/Mind Map/People/Jane");

		const freshPeople = extractMindMapLinks(recording, extractSummaryMarkdown(recording), "Alias check", aliases).people;
		expect(freshPeople).toEqual(["Jane Doe"]);
		const scanned = mindMapEntryFromNote("HeyPocket/Alias check.md", note, aliases);
		expect(scanned?.people).toEqual(["Jane Doe"]);

		const planInput = {
			folder,
			graphLinks: true,
			canvas: true,
			existingPaths: [] as string[],
			speakerAliases: aliases,
		};
		const freshPlan = planMindMapFiles({
			threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
			...planInput,
			entries: [
				{
					id: recording.id,
					path: "HeyPocket/Alias check.md",
					title: "Alias check",
					recordedAt: recording.recording_at,
					people: freshPeople,
					topics: extractMindMapLinks(recording, extractSummaryMarkdown(recording), "Alias check").topics,
					tags: [],
				},
			],
		});
		const scannedPlan = planMindMapFiles({
			threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
			...planInput,
			entries: scanned ? [scanned] : [],
		});
		const peopleHubs = (plan: typeof freshPlan) => plan.hubs.filter((hub) => hub.path.includes("/People/")).map((hub) => hub.path);
		expect(peopleHubs(freshPlan)).toEqual([]);
		expect(peopleHubs(scannedPlan)).toEqual([]);
		expect(freshPlan.profileNotes.map((hub) => hub.path)).toEqual(["People/Jane Doe.md"]);
		const hub = freshPlan.profileNotes[0];
		expect(hub?.body).toContain("<!-- heypocket:person-hub:start -->");
		expect(hub?.body).toContain("heypocket_hub: person");
		expect(hub?.body).not.toContain("type: heypocket-person");
		expect(scannedPlan.profileNotes[0]?.body).toBe(hub?.body);
		expect(freshPlan.canvasBody).not.toContain("HeyPocket/Mind Map/People/Jane");
	});

	it("matches an alias target case-insensitively with or without .md", () => {
		const cased = parseSpeakerAliases("Jane = people/jane doe.md");
		const note = [
			"---",
			"heypocket_id: rec_case",
			"title: Case",
			"date: 2026-05-04",
			"source: heypocket",
			"---",
			"",
			"<!-- heypocket:start -->",
			"## Connections",
			"",
			"People: [[People/Jane Doe.md|Jane Doe]]",
			"<!-- heypocket:end -->",
			"",
		].join("\n");
		const scanned = mindMapEntryFromNote("HeyPocket/Case.md", note, cased);
		expect(scanned?.people).toEqual(["jane doe"]);
		const plan = planMindMapFiles({
			threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
			entries: scanned ? [scanned] : [],
			folder,
			graphLinks: true,
			canvas: true,
			existingPaths: [],
			speakerAliases: cased,
		});
		expect(plan.profileNotes.map((hub) => hub.path)).toEqual(["people/jane doe.md"]);
		expect(plan.hubs.filter((hub) => hub.path.includes("/People/"))).toEqual([]);
	});
});





describe("people and topic correlation", () => {
	it("lists topics on a person hub and people on a topic hub, with recording counts", () => {
		const plan = planMindMapFiles({
			threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
			entries: [
				entry({ id: "rec_1", path: "HeyPocket/One.md", people: ["Alice", "Bob"], topics: ["API Gateway", "Billing Plan"] }),
				entry({ id: "rec_2", path: "HeyPocket/Two.md", people: ["Alice"], topics: ["API Gateway"] }),
				entry({ id: "rec_3", path: "HeyPocket/Three.md", people: ["Bob"], topics: ["Billing Plan"] }),
			],
			folder,
			graphLinks: true,
			canvas: false,
			existingPaths: [],
		});
		const alice = plan.hubs.find((hub) => hub.path.endsWith("/People/Alice.md"));
		const topic = plan.hubs.find((hub) => hub.path.endsWith("/Threads/API Gateway.md"));
		expect(alice?.body).toContain("type: heypocket-person");
		expect(alice?.body).not.toContain("source:");
		expect(alice?.body).toContain("## Threads");
		expect(alice?.body).toContain("[[HeyPocket/Mind Map/Threads/API Gateway|API Gateway]] (2 meetings)");
		expect(alice?.body).toContain("[[HeyPocket/Mind Map/Threads/Billing Plan|Billing Plan]] (1 meeting)");
		expect(alice?.body.indexOf("API Gateway")).toBeLessThan(alice?.body.indexOf("Billing Plan") ?? 0);
		expect(topic?.body).toContain("## People");
		expect(topic?.body).toContain("[[HeyPocket/Mind Map/People/Alice|Alice]] (2 meetings)");
		expect(topic?.body).toContain("[[HeyPocket/Mind Map/People/Bob|Bob]] (1 meeting)");
		expect(topic?.body).not.toContain("source:");
		expect(isGeneratedOnlyHub(alice?.body ?? "")).toBe(true);
		expect(isGeneratedOnlyHub(topic?.body ?? "")).toBe(true);
		const again = planMindMapFiles({
			threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
			entries: [
				entry({ id: "rec_1", path: "HeyPocket/One.md", people: ["Bob", "Alice"], topics: ["Billing Plan", "API Gateway"] }),
				entry({ id: "rec_2", path: "HeyPocket/Two.md", people: ["Alice"], topics: ["API Gateway"] }),
				entry({ id: "rec_3", path: "HeyPocket/Three.md", people: ["Bob"], topics: ["Billing Plan"] }),
			],
			folder,
			graphLinks: true,
			canvas: false,
			existingPaths: [],
		});
		expect(again.hubs.find((hub) => hub.path.endsWith("/People/Alice.md"))?.body).toBe(alice?.body);
	});

	it("links an aliased person from the topic hub to the alias note", () => {
		const aliases = parseSpeakerAliases("Jane = People/Jane Doe");
		const plan = planMindMapFiles({
			threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
			entries: [entry({ id: "rec_1", path: "HeyPocket/One.md", people: ["Jane"], topics: ["API Gateway"] })],
			folder,
			graphLinks: true,
			canvas: false,
			existingPaths: [],
			speakerAliases: aliases,
		});
		expect(plan.hubs.filter((hub) => hub.path.includes("/People/"))).toEqual([]);
		expect(plan.profileNotes.map((hub) => hub.path)).toEqual(["People/Jane Doe.md"]);
		const topic = plan.hubs.find((hub) => hub.path.endsWith("/Threads/API Gateway.md"));
		expect(topic?.body).toContain("[[People/Jane Doe|Jane Doe]] (1 meeting)");
	});

	it("treats a generated hub as managed and leaves a note with extra writing alone", () => {
		const legacy = ["---", "type: heypocket-person", "---", "", "# Alice", "", "Recordings that name this person link here.", ""].join("\n");
		expect(isManagedHubBody(legacy)).toBe(true);
		const edited = `${legacy}\nAlice owns the rollout.\n`;
		expect(isManagedHubBody(edited)).toBe(false);
		expect(isManagedHubBody(renderHubNote("tag", "ops"))).toBe(true);
	});
});


function vaultFile(path: string): TFile {
	const file = new TFile();
	Object.defineProperty(file, "path", { value: path });
	return file;
}

describe("unchanged canvas file", () => {
	const files = new Map<string, string>();
	const writes: { op: "create" | "modify"; path: string }[] = [];
	const reads: string[] = [];
	const trashed: string[] = [];

	function fileId(content: string): string {
		const match = /^heypocket_id:\s*(.+)$/m.exec(content);
		const raw = match?.[1]?.trim() ?? "";
		if (raw.startsWith('"')) {
			try {
				const parsed: unknown = JSON.parse(raw);
				return typeof parsed === "string" ? parsed : "";
			} catch {
				return "";
			}
		}
		return raw;
	}

	function app(): App {
		const objects = new Map<string, TFile>();
		const syncObjects = () => {
			for (const path of files.keys()) {
				if (!objects.has(path)) objects.set(path, vaultFile(path));
			}
		};
		syncObjects();
		const buildFolders = () => {
			syncObjects();
			const folders = new Map<string, TFolder>();
			const folderAt = (path: string): TFolder => {
				const known = folders.get(path);
				if (known) return known;
				const created = new TFolder();
				created.path = path;
				folders.set(path, created);
				if (path !== "") {
					const parent = folderAt(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
					parent.children.push(created);
				}
				return created;
			};
			folderAt("");
			for (const file of objects.values()) {
				folderAt(file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "").children.push(file);
			}
			return folders;
		};
		return {
			vault: {
				getRoot: () => buildFolders().get("") as TFolder,
				getAbstractFileByPath: (path: string) => {
					syncObjects();
					return objects.get(path) ?? buildFolders().get(path) ?? null;
				},
				cachedRead: async (file: TFile) => {
					reads.push(file.path);
					return files.get(file.path) ?? "";
				},
				read: async (file: TFile) => files.get(file.path) ?? "",
				modify: async (file: TFile, data: string) => {
					writes.push({ op: "modify", path: file.path });
					files.set(file.path, data);
				},
				process: async (file: TFile, fn: (data: string) => string) => {
					const next = fn(files.get(file.path) ?? "");
					writes.push({ op: "modify", path: file.path });
					files.set(file.path, next);
					return next;
				},
				create: async (path: string, data: string) => {
					writes.push({ op: "create", path });
					files.set(path, data);
					const created = vaultFile(path);
					objects.set(path, created);
					return created;
				},
				createFolder: async () => {},
			},
			fileManager: {
				trashFile: async (file: TFile) => {
					trashed.push(file.path);
					files.delete(file.path);
					objects.delete(file.path);
					return true;
				},
			},
			metadataCache: {
				getFileCache: (file: TFile) => {
					const id = fileId(files.get(file.path) ?? "");
					return { frontmatter: id ? { heypocket_id: id } : {} };
				},
			},
		} as unknown as App;
	}

	beforeEach(() => {
		files.clear();
		writes.length = 0;
		reads.length = 0;
		trashed.length = 0;
	});

	it("writes an aliased person into your own note, keeps your text, and retires the old generated hub", async () => {
		const recording = summaryRecording("Gateway note", "## API Gateway\n\nShip the gateway.", {
			id: "rec_gateway",
			title: "Gateway note",
			recording_at: "2026-05-04T09:00:00.000Z",
			created_at: "2026-05-04T09:00:00.000Z",
			updated_at: "2026-05-04T09:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Jane" }, SPEAKER_01: { name: "Ada" } },
			transcript: {
				segments: [
					{ speakerName: "Jane", text: "Jane speaking." },
					{ speakerName: "Ada", text: "Ada speaking." },
				],
			},
		});
		const aliases = parseSpeakerAliases("Jane = People/Jane Doe");
		files.set("HeyPocket/Gateway note.md", renderNewNote(recording, {
			includeTranscript: true,
			includeActionItems: false,
			speakerAliases: aliases,
			mindMap: { folder, graphLinks: true },
		}));
		files.set("People/Jane Doe.md", ["---", "role: Platform lead", "---", "# Jane Doe", "", "Jane prefers written updates.", ""].join("\n"));
		files.set("HeyPocket/Mind Map/People/Jane Doe.md", renderHubNote("person", "Jane Doe"));
		const settings = {
			enableMindMap: true,
			mindMapFolder: folder,
			mindMapGraphLinks: true,
			mindMapCanvas: false,
			mindMapRecentDays: 90,
			ownerName: "Jordan Lee",
			threadMinRecordings: 1,
			maxThreads: 50,
			threadIgnoreTerms: "",
			speakerAliases: "Jane = People/Jane Doe",
		};
		const result = await applyMindMap(app(), settings, []);
		expect(result.errors).toEqual([]);
		const jane = files.get("People/Jane Doe.md") ?? "";
		expect(jane).toContain("role: Platform lead\nheypocket_hub: person\nrecording_count: 1");
		expect(jane).toContain("# Jane Doe\n\nJane prefers written updates.\n\n<!-- heypocket:person-hub:start -->");
		// Ada was in one meeting, so she is named in the note but gets no hub of her own.
		expect(jane).not.toContain("[[HeyPocket/Mind Map/People/Ada|Ada]]");
		expect(trashed).toEqual(["HeyPocket/Mind Map/People/Jane Doe.md"]);
		expect([...files.keys()].filter((path) => path.endsWith("Jane Doe.md"))).toEqual(["People/Jane Doe.md"]);
		expect(files.has("HeyPocket/Mind Map/People/Ada.md")).toBe(false);
		expect(files.get("HeyPocket/Gateway note.md")).toContain("People: [[People/Jane Doe|Jane Doe]], Ada");

		writes.length = 0;
		const second = await applyMindMap(app(), settings, []);
		expect(second.errors).toEqual([]);
		expect(writes).toEqual([]);
		expect(files.get("People/Jane Doe.md")).toBe(jane);
	});

	it("creates the alias note with the managed block when it does not exist yet", async () => {
		const recording = summaryRecording("Solo note", "## API Gateway\n\nShip the gateway.", {
			id: "rec_solo",
			title: "Solo note",
			recording_at: "2026-05-04T09:00:00.000Z",
			created_at: "2026-05-04T09:00:00.000Z",
			updated_at: "2026-05-04T09:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Jane" } },
			transcript: { segments: [{ speakerName: "Jane", text: "Jane speaking." }] },
		});
		const aliases = parseSpeakerAliases("Jane = People/Jane Doe");
		files.set("HeyPocket/Solo note.md", renderNewNote(recording, {
			includeTranscript: true,
			includeActionItems: false,
			speakerAliases: aliases,
			mindMap: { folder, graphLinks: true },
		}));
		const result = await applyMindMap(app(), {
			enableMindMap: true,
			mindMapFolder: folder,
			mindMapGraphLinks: true,
			mindMapCanvas: false,
			mindMapRecentDays: 90,
			ownerName: "Jordan Lee",
			threadMinRecordings: 1,
			maxThreads: 50,
			threadIgnoreTerms: "",
			speakerAliases: "Jane = People/Jane Doe",
		}, []);
		expect(result.errors).toEqual([]);
		expect(writes.filter((write) => write.op === "create").map((write) => write.path)).toContain("People/Jane Doe.md");
		expect(files.get("People/Jane Doe.md")).toMatch(/^---\nheypocket_hub: person\n[\s\S]*<!-- heypocket:person-hub:end -->\n$/);
		expect(files.has("HeyPocket/Mind Map/People/Jane Doe.md")).toBe(false);
	});

	it("does not rewrite the canvas when a rebuild sees the same notes", async () => {
		const aliases = parseSpeakerAliases("Jane = People/Jane Doe");
		const morning = summaryRecording("Morning note", ["## Zebra Habitat", "", "Alpha review is the alpha review."].join("\n"), {
			id: "rec_a",
			title: "Morning note",
			recording_at: "2026-05-04T08:00:00.000Z",
			created_at: "2026-05-04T08:00:00.000Z",
			updated_at: "2026-05-04T08:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Jane" } },
			transcript: { segments: [{ speakerName: "Jane", text: "Morning." }] },
			tags: [{ name: "ops" }],
		});
		const evening = summaryRecording("Evening note", ["## Alpha Review", "", "Zebra habitat is the zebra habitat."].join("\n"), {
			id: "rec_b",
			title: "Evening note",
			recording_at: "2026-05-04T20:00:00.000Z",
			created_at: "2026-05-04T20:00:00.000Z",
			updated_at: "2026-05-04T20:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Jane" } },
			transcript: { segments: [{ speakerName: "Jane", text: "Evening." }] },
			tags: [{ name: "ops" }],
		});
		const renderOptions = {
			includeTranscript: true,
			includeActionItems: false,
			speakerAliases: aliases,
			mindMap: { folder, graphLinks: true },
		};
		files.set("HeyPocket/Morning note.md", renderNewNote(morning, renderOptions));
		files.set("HeyPocket/Evening note.md", renderNewNote(evening, renderOptions));
		const fresh = [morning, evening].map((recording) =>
			mindMapEntryFromRecording(recording, `HeyPocket/${recording.title ?? ""}.md`, {
				speakerAliases: aliases,
				includeActionItems: false,
			}),
		);
		const settings = {
			enableMindMap: true,
			mindMapFolder: folder,
			mindMapGraphLinks: true,
			mindMapCanvas: true,
			mindMapRecentDays: 90,
			ownerName: "Jordan Lee",
			threadMinRecordings: 1,
			maxThreads: 50,
			threadIgnoreTerms: "",
			speakerAliases: "Jane = People/Jane Doe",
		};
		const first = await applyMindMap(app(), settings, fresh);
		expect(first.errors).toEqual([]);
		expect(first.canvasWritten).toBe(true);
		expect(writes.filter((write) => write.path.includes("People/")).map((write) => write.path)).toEqual([
			"People/Jane Doe.md",
		]);
		expect(writes.some((write) => write.path.endsWith("People/Jane.md"))).toBe(false);
		const canvasPath = writes.find((write) => write.path.endsWith(".canvas"))?.path ?? "";
		expect(canvasPath).toContain("HeyPocket Mind Map.canvas");
		const canvasBody = files.get(canvasPath) ?? "";
		expect((JSON.parse(canvasBody) as CanvasDocument).nodes.length).toBeGreaterThan(0);

		writes.length = 0;
		const second = await applyMindMap(app(), settings, []);
		expect(second.errors).toEqual([]);
		expect(second.canvasWritten).toBe(false);
		expect(second.hubsCreated).toBe(0);
		expect(writes).toEqual([]);
		expect(files.get(canvasPath)).toBe(canvasBody);
	});

	it("retires an untouched hub for a one-time speaker and leaves a hub with extra writing alone", async () => {
		const recording = summaryRecording("Gateway note", "## API Gateway\n\nShip the gateway.", {
			id: "rec_gateway",
			title: "Gateway note",
			recording_at: "2026-05-04T09:00:00.000Z",
			created_at: "2026-05-04T09:00:00.000Z",
			updated_at: "2026-05-04T09:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Ada" }, SPEAKER_01: { name: "Bea" } },
			transcript: {
				segments: [
					{ speakerName: "Ada", text: "Ada speaking." },
					{ speakerName: "Bea", text: "Bea speaking." },
				],
			},
		});
		const legacy = ["---", "type: heypocket-person", "---", "", "# Ada", "", "Recordings that name this person link here.", ""].join("\n");
		const edited = ["---", "type: heypocket-person", "---", "", "# Bea", "", "Recordings that name this person link here.", "", "Bea keeps this paragraph.", ""].join("\n");
		files.set("HeyPocket/Mind Map/People/Ada.md", legacy);
		files.set("HeyPocket/Mind Map/People/Bea.md", edited);
		files.set("HeyPocket/Gateway note.md", renderNewNote(recording, {
			includeTranscript: true,
			includeActionItems: false,
			mindMap: { folder, graphLinks: true },
		}));
		const settings = {
			enableMindMap: true,
			mindMapFolder: folder,
			mindMapGraphLinks: true,
			mindMapCanvas: false,
			mindMapRecentDays: 90,
			ownerName: "Jordan Lee",
			threadMinRecordings: 1,
			maxThreads: 50,
			threadIgnoreTerms: "",
			speakerAliases: "",
		};
		const result = await applyMindMap(app(), settings, []);
		expect(result.errors).toEqual([]);
		expect(trashed).toEqual(["HeyPocket/Mind Map/People/Ada.md"]);
		expect(result.hubsRetired).toBe(1);
		expect(files.get("HeyPocket/Mind Map/People/Bea.md")).toBe(edited);
		expect(writes.some((write) => write.path.endsWith("/People/Bea.md"))).toBe(false);

		writes.length = 0;
		const second = await applyMindMap(app(), settings, []);
		expect(second.errors).toEqual([]);
		expect(second.hubsCreated).toBe(0);
		expect(second.hubsRetired).toBe(0);
		expect(writes).toEqual([]);
	});

	it("reads only notes under the configured HeyPocket folder", async () => {
		const recording = summaryRecording("Voice note", "## Launch Plan\n\nShip the Atlas launch.", {
			id: "rec_voice",
			title: "Voice note",
			recording_at: "2026-05-04T09:00:00.000Z",
			created_at: "2026-05-04T09:00:00.000Z",
			updated_at: "2026-05-04T09:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Ada" } },
			transcript: { segments: [{ speakerName: "Ada", text: "Ada speaking." }] },
		});
		const body = renderNewNote(recording, {
			includeTranscript: true,
			includeActionItems: false,
			mindMap: { folder: "Voice/Mind Map", graphLinks: true },
		});
		files.set("Voice/2026/Voice note.md", body);
		files.set("Journal/Day.md", "A personal journal entry.");
		files.set("Elsewhere/Other.md", body.replace("rec_voice", "rec_elsewhere"));
		const result = await applyMindMap(
			app(),
			{
				enableMindMap: true,
				folder: "Voice",
				mindMapFolder: "Voice/Mind Map",
				mindMapGraphLinks: true,
				mindMapCanvas: false,
				mindMapRecentDays: 90,
				ownerName: "Jordan Lee",
				threadMinRecordings: 1,
				maxThreads: 50,
				threadIgnoreTerms: "",
				speakerAliases: "",
			},
			[],
		);
		expect(result.errors).toEqual([]);
		expect(reads).toEqual(["Voice/2026/Voice note.md"]);
		expect(files.has("Voice/Mind Map/People/Ada.md")).toBe(false);
		expect(files.has("Voice/Mind Map/Threads/Atlas.md")).toBe(true);
		expect(files.has("Voice/Mind Map/HeyPocket Decisions.md")).toBe(true);
	});
});
