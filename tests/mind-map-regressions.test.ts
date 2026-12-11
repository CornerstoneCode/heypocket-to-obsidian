import { beforeEach, describe, expect, it, vi } from "vitest";
import { TFile, type App } from "obsidian";
import {
	MIND_MAP_COLORS,
	buildMindMapCanvas,
	canonicalTopicName,
	extractMindMapLinks,
	extractSummaryMarkdown,
	extractTopics,
	hubNotePath,
	mindMapEntryFromNote,
	parseSpeakerAliases,
	planMindMapFiles,
	renderConnectionsSection,
	renderHubNote,
	renderNewNote,
	renderRecordingsBase,
	serializeMindMapCanvas,
	shouldWriteCanvas,
	type CanvasDocument,
	type CanvasFileNode,
	type MindMapEntry,
	type Recording,
} from "../src/core";
import { applyMindMap } from "../src/vault-sync";
import { teamStandupRecording } from "./fixtures";

vi.mock("obsidian", () => {
	class File {
		path = "";
	}

	class Folder {}

	class Notice {
		constructor(message: string) {
			void message;
		}
	}

	return {
		Notice,
		TFile: File,
		TFolder: Folder,
		normalizePath: (path: string) => path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, ""),
		requestUrl: () => {
			throw new Error("network is not used by mind map regression tests");
		},
	};
});

const folder = "HeyPocket/Mind Map";
const canvasOptions = { folder, maxRecordings: 40, hubFiles: true as const };

function overlaps(
	a: { x: number; y: number; width: number; height: number },
	b: { x: number; y: number; width: number; height: number },
): boolean {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function assertNoOverlap(canvas: CanvasDocument): void {
	for (let i = 0; i < canvas.nodes.length; i++) {
		for (let j = i + 1; j < canvas.nodes.length; j++) {
			const left = canvas.nodes[i];
			const right = canvas.nodes[j];
			if (!left || !right) continue;
			expect(overlaps(left, right), `${left.id} overlaps ${right.id}`).toBe(false);
		}
	}
}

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
			expect(body).toContain(`type: heypocket-${kind}`);
		}
		const yaml = renderRecordingsBase();
		expect(yaml).toContain('source == "heypocket"');
		expect(yaml).toContain("!heypocket_id.isEmpty()");
		const legacyHub = ["---", "type: heypocket-topic", "source: heypocket", "---", "", "# Old", ""].join("\n");
		expect(legacyHub).toContain('source: heypocket');
		expect(legacyHub).not.toContain("heypocket_id:");
		expect(yaml).toContain("!heypocket_id.isEmpty()");
	});
});

describe("speaker alias round trip", () => {
	const aliases = parseSpeakerAliases("Jane = People/Jane Doe");

	it("keeps the alias target through a vault scan and does not create a people hub", () => {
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
		expect(note).toContain("[[People/Jane Doe|Jane Doe]]");
		expect(note).not.toContain("HeyPocket/Mind Map/People");

		const freshPeople = extractMindMapLinks(recording, extractSummaryMarkdown(recording), "Alias check").people;
		expect(freshPeople).toEqual(["Jane"]);
		const scanned = mindMapEntryFromNote("HeyPocket/Alias check.md", note, aliases);
		expect(scanned?.people).toEqual(["Jane"]);

		const planInput = {
			folder,
			graphLinks: true,
			canvas: true,
			maxRecordings: 40,
			existingPaths: [] as string[],
			speakerAliases: aliases,
		};
		const freshPlan = planMindMapFiles({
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
			...planInput,
			entries: scanned ? [scanned] : [],
		});
		expect(freshPlan.hubs.some((hub) => hub.path.includes("/People/"))).toBe(false);
		expect(scannedPlan.hubs.some((hub) => hub.path.includes("/People/"))).toBe(false);
		expect(scannedPlan.canvasBody).toBe(freshPlan.canvasBody);
		const canvas = JSON.parse(freshPlan.canvasBody ?? "{}") as CanvasDocument;
		const person = canvas.nodes.find((node): node is CanvasFileNode => node.type === "file" && node.color === MIND_MAP_COLORS.person);
		expect(person?.file).toBe("People/Jane Doe.md");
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
		expect(scanned?.people).toEqual(["Jane"]);
		const plan = planMindMapFiles({
			entries: scanned ? [scanned] : [],
			folder,
			graphLinks: true,
			canvas: true,
			maxRecordings: 40,
			existingPaths: [],
			speakerAliases: cased,
		});
		expect(plan.hubs.map((hub) => hub.path)).not.toContain("HeyPocket/Mind Map/People/Jane Doe.md");
		expect(plan.hubs.map((hub) => hub.path)).not.toContain("HeyPocket/Mind Map/People/Jane.md");
		const canvas = JSON.parse(plan.canvasBody ?? "{}") as CanvasDocument;
		const person = canvas.nodes.find((node): node is CanvasFileNode => node.type === "file" && node.color === MIND_MAP_COLORS.person);
		expect(person?.file).toBe("people/jane doe.md");
	});
});

describe("deterministic canvas", () => {
	it("matches a fresh sync and a vault rebuild byte for byte, including reversed link order", () => {
		const aliases = parseSpeakerAliases("Jane = People/Jane Doe");
		const morning = summaryRecording("Morning note", ["## Zebra Habitat", "", "Alpha review is the alpha review."].join("\n"), {
			id: "rec_a",
			title: "Morning note",
			recording_at: "2026-05-04T08:00:00.000Z",
			created_at: "2026-05-04T08:00:00.000Z",
			updated_at: "2026-05-04T08:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Jane" }, SPEAKER_01: { name: "Zoe" } },
			transcript: {
				segments: [
					{ speakerName: "Zoe", text: "Morning Zoe." },
					{ speakerName: "Jane", text: "Morning Jane." },
				],
			},
			tags: [{ name: "ops" }],
		});
		const evening = summaryRecording("Evening note", ["## Alpha Review", "", "Zebra habitat is the zebra habitat."].join("\n"), {
			id: "rec_b",
			title: "Evening note",
			recording_at: "2026-05-04T20:00:00.000Z",
			created_at: "2026-05-04T20:00:00.000Z",
			updated_at: "2026-05-04T20:00:00.000Z",
			speakers: { SPEAKER_00: { name: "Jane" }, SPEAKER_01: { name: "Zoe" } },
			transcript: {
				segments: [
					{ speakerName: "Jane", text: "Evening Jane." },
					{ speakerName: "Zoe", text: "Evening Zoe." },
				],
			},
			tags: [{ name: "ops" }],
		});
		const options = { ...canvasOptions, speakerAliases: aliases };
		const renderOptions = {
			includeTranscript: true,
			includeActionItems: false,
			speakerAliases: aliases,
			mindMap: { folder, graphLinks: true },
		};
		const fresh = [morning, evening].map((recording) => {
			const title = recording.title ?? "";
			const links = extractMindMapLinks(recording, extractSummaryMarkdown(recording), title);
			return entry({
				id: recording.id,
				path: `HeyPocket/${title}.md`,
				title,
				recordedAt: recording.recording_at,
				...links,
			});
		});
		const scanned = [evening, morning].map((recording) => {
			const title = recording.title ?? "";
			const note = renderNewNote(recording, renderOptions);
			const parsed = mindMapEntryFromNote(`HeyPocket/${title}.md`, note, aliases);
			expect(parsed).not.toBeNull();
			return parsed as MindMapEntry;
		});
		const reversed = scanned.map((item) => ({
			...item,
			people: [...item.people].reverse(),
			topics: [...item.topics].reverse(),
			tags: [...item.tags].reverse(),
		}));
		const freshCanvas = serializeMindMapCanvas(buildMindMapCanvas(fresh, options));
		const scannedCanvas = serializeMindMapCanvas(buildMindMapCanvas(scanned, options));
		const reversedCanvas = serializeMindMapCanvas(buildMindMapCanvas(reversed, options));
		expect(scannedCanvas).toBe(freshCanvas);
		expect(reversedCanvas).toBe(freshCanvas);
		expect(shouldWriteCanvas(freshCanvas, scannedCanvas)).toBe(false);
		expect(shouldWriteCanvas(null, freshCanvas)).toBe(true);
		expect(shouldWriteCanvas(`${freshCanvas}\n`, freshCanvas)).toBe(true);
	});
});

describe("topic cap and compact canvas", () => {
	it("keeps at most five topics and prefers headings over later recurring phrases", () => {
		const headings = Array.from({ length: 8 }, (_, index) => `## Heading topic ${index + 1}`);
		const markdown = [
			...headings,
			"",
			"budget review budget review",
			"launch timeline launch timeline",
			"staffing plan staffing plan",
		].join("\n");
		const topics = extractTopics("Weekly", markdown);
		expect(topics).toHaveLength(5);
		expect(topics).toEqual([
			"Heading Topic 1",
			"Heading Topic 2",
			"Heading Topic 3",
			"Heading Topic 4",
			"Heading Topic 5",
		]);
		expect(topics).not.toContain("Budget Review");
	});

	it("fills remaining topic slots with recurring phrases when headings are few", () => {
		const markdown = [
			"## Shipping plan",
			"## Roadmap",
			"budget review budget review",
			"launch timeline launch timeline",
			"staffing plan staffing plan",
			"vendor list vendor list",
		].join("\n");
		expect(extractTopics("Weekly", markdown)).toEqual([
			"Shipping Plan",
			"Roadmap",
			"Budget Review",
			"Launch Timeline",
			"Staffing Plan",
		]);
	});

	it("lays shared hubs out first in a multi-column grid with no overlaps", () => {
		const entries: MindMapEntry[] = [];
		for (let index = 0; index < 19; index++) {
			const day = String((index % 28) + 1).padStart(2, "0");
			entries.push(
				entry({
					id: `rec_${String(index).padStart(2, "0")}`,
					path: `HeyPocket/Note ${index}.md`,
					title: `Note ${index}`,
					recordedAt: `2026-03-${day}`,
					people: index % 2 === 0 ? ["Ada", `Person ${index}`] : [`Person ${index}`],
					topics: ["Shared", `Alpha ${index}`, `Beta ${index}`, `Gamma ${index}`, `Delta ${index}`],
					tags: index % 3 === 0 ? ["launch", "ops"] : ["ops"],
				}),
			);
		}
		const canvas = buildMindMapCanvas(entries, canvasOptions);
		assertNoOverlap(canvas);
		const topics = canvas.nodes.filter((node): node is CanvasFileNode => node.type === "file" && node.color === MIND_MAP_COLORS.topic);
		const people = canvas.nodes.filter((node): node is CanvasFileNode => node.type === "file" && node.color === MIND_MAP_COLORS.person);
		expect(topics.length).toBeGreaterThan(20);
		expect(new Set(topics.map((node) => node.x)).size).toBeGreaterThan(1);
		const shared = topics.find((node) => node.file.endsWith("/Topics/Shared.md"));
		expect(shared).toBeTruthy();
		expect(shared?.y).toBe(Math.min(...topics.map((node) => node.y)));
		expect(shared?.x).toBe(Math.min(...topics.filter((node) => node.y === shared?.y).map((node) => node.x)));
		const ada = people.find((node) => node.file.endsWith("/People/Ada.md"));
		expect(ada?.y).toBe(Math.min(...people.map((node) => node.y)));
		const topicBottom = Math.max(...topics.map((node) => node.y + node.height));
		const singleColumnBottom = topics.length * (96 + 36);
		expect(topicBottom).toBeLessThan(singleColumnBottom / 2);
		const xs = topics.map((node) => node.x);
		const ys = topics.map((node) => node.y);
		expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0);
		expect(Math.max(...ys)).toBeLessThan(4000);
	});
});

describe("topic casing", () => {
	it("canonicalizes mixed case to one Title Case name and one wikilink", () => {
		expect(canonicalTopicName("Open questions")).toBe("Open Questions");
		expect(canonicalTopicName("Open Questions")).toBe("Open Questions");
		expect(canonicalTopicName("OPEN QUESTIONS")).toBe("Open Questions");
		expect(extractTopics("Notes", "## Open questions\n\nDetails.")).toEqual(["Open Questions"]);
		expect(extractTopics("Notes", "## Open Questions\n\nDetails.")).toEqual(["Open Questions"]);
		expect(extractTopics("Notes", "## OPEN QUESTIONS\n\nMore.")).toEqual(["Open Questions"]);
		const fromQuestions = renderConnectionsSection(
			{ people: [], tags: [], topics: ["Open questions"] },
			folder,
		);
		const fromQuestionsUpper = renderConnectionsSection(
			{ people: [], tags: [], topics: ["OPEN QUESTIONS"] },
			folder,
		);
		expect(fromQuestions).toBe(fromQuestionsUpper);
		expect(fromQuestions).toContain("[[HeyPocket/Mind Map/Topics/Open Questions|Open Questions]]");
		expect(hubNotePath(folder, "topic", canonicalTopicName("Open questions"))).toBe(
			"HeyPocket/Mind Map/Topics/Open Questions.md",
		);
		expect(hubNotePath(folder, "topic", canonicalTopicName("Open Questions"))).toBe(
			hubNotePath(folder, "topic", canonicalTopicName("open questions")),
		);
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
		return {
			vault: {
				getMarkdownFiles: () => {
					syncObjects();
					return [...objects.values()].filter((file) => file.path.endsWith(".md"));
				},
				getFiles: () => {
					syncObjects();
					return [...objects.values()];
				},
				getAbstractFileByPath: (path: string) => {
					syncObjects();
					return objects.get(path) ?? null;
				},
				cachedRead: async (file: TFile) => files.get(file.path) ?? "",
				read: async (file: TFile) => files.get(file.path) ?? "",
				modify: async (file: TFile, data: string) => {
					writes.push({ op: "modify", path: file.path });
					files.set(file.path, data);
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
		const fresh = [morning, evening].map((recording) => {
			const title = recording.title ?? "";
			return entry({
				id: recording.id,
				path: `HeyPocket/${title}.md`,
				title,
				recordedAt: recording.recording_at,
				...extractMindMapLinks(recording, extractSummaryMarkdown(recording), title),
			});
		});
		const settings = {
			enableMindMap: true,
			mindMapFolder: folder,
			mindMapGraphLinks: true,
			mindMapCanvas: true,
			mindMapMaxRecordings: 40,
			speakerAliases: "Jane = People/Jane Doe",
		};
		const first = await applyMindMap(app(), settings, fresh);
		expect(first.errors).toEqual([]);
		expect(first.canvasWritten).toBe(true);
		expect(writes.some((write) => write.path.endsWith("People/Jane Doe.md"))).toBe(false);
		expect(writes.some((write) => write.path.endsWith("People/Jane.md"))).toBe(false);
		const canvasPath = writes.find((write) => write.path.endsWith(".canvas"))?.path ?? "";
		expect(canvasPath).toContain("HeyPocket Mind Map.canvas");
		const canvasBody = files.get(canvasPath) ?? "";
		const person = (JSON.parse(canvasBody) as CanvasDocument).nodes.find(
			(node): node is CanvasFileNode => node.type === "file" && node.file.endsWith("People/Jane Doe.md"),
		);
		expect(person?.file).toBe("People/Jane Doe.md");

		writes.length = 0;
		const second = await applyMindMap(app(), settings, []);
		expect(second.errors).toEqual([]);
		expect(second.canvasWritten).toBe(false);
		expect(second.hubsCreated).toBe(0);
		expect(writes).toEqual([]);
		expect(files.get(canvasPath)).toBe(canvasBody);
	});
});
