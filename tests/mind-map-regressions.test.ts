import { beforeEach, describe, expect, it, vi } from "vitest";
import { TFile, TFolder, type App } from "obsidian";
import {
	MIND_MAP_COLORS,
	buildMindMapCanvas,
	canonicalTopicName,
	extractMindMapLinks,
	extractSummaryMarkdown,
	extractTopics,
	hubNotePath,
	isGeneratedOnlyHub,
	isManagedHubBody,
	mindMapEntryFromNote,
	mindMapEntryFromRecording,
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
	type CanvasGroupNode,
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
			if ((left.type === "group") !== (right.type === "group")) continue;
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
		const peopleHubs = (plan: typeof freshPlan) => plan.hubs.filter((hub) => hub.path.includes("/People/")).map((hub) => hub.path);
		expect(peopleHubs(freshPlan)).toEqual([]);
		expect(peopleHubs(scannedPlan)).toEqual([]);
		expect(freshPlan.profileNotes.map((hub) => hub.path)).toEqual(["People/Jane Doe.md"]);
		const hub = freshPlan.profileNotes[0];
		expect(hub?.body).toContain("<!-- heypocket:person-hub:start -->");
		expect(hub?.body).toContain("heypocket_hub: person");
		expect(hub?.body).not.toContain("type: heypocket-person");
		expect(scannedPlan.profileNotes[0]?.body).toBe(hub?.body);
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
		expect(scanned?.people).toEqual(["jane doe"]);
		const plan = planMindMapFiles({
			entries: scanned ? [scanned] : [],
			folder,
			graphLinks: true,
			canvas: true,
			maxRecordings: 40,
			existingPaths: [],
			speakerAliases: cased,
		});
		expect(plan.profileNotes.map((hub) => hub.path)).toEqual(["people/jane doe.md"]);
		expect(plan.hubs.filter((hub) => hub.path.includes("/People/"))).toEqual([]);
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

	it("keeps people, recordings, and topics in separate columns with room between cards", () => {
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
		const recordings = canvas.nodes.filter((node): node is CanvasFileNode => node.type === "file" && node.color === MIND_MAP_COLORS.recording);
		const tags = canvas.nodes.filter((node): node is CanvasFileNode => node.type === "file" && node.color === MIND_MAP_COLORS.tag);
		expect(topics.length).toBeGreaterThan(20);
		expect(new Set(topics.map((node) => node.x)).size).toBe(1);
		expect(new Set(people.map((node) => node.x)).size).toBe(1);
		expect(new Set(recordings.map((node) => node.x)).size).toBe(1);
		expect(new Set(tags.map((node) => node.x)).size).toBe(1);
		const peopleX = people[0]?.x ?? 0;
		const recordingX = recordings[0]?.x ?? 0;
		const topicX = topics[0]?.x ?? 0;
		expect(peopleX).toBeLessThan(recordingX);
		expect(recordingX).toBeLessThan(topicX);
		expect(Math.min(...tags.map((node) => node.y))).toBeGreaterThan(Math.max(...recordings.map((node) => node.y + node.height)));
		for (const column of [people, recordings, topics, tags]) {
			const sorted = [...column].sort((a, b) => a.y - b.y);
			for (let index = 1; index < sorted.length; index++) {
				const previous = sorted[index - 1];
				const current = sorted[index];
				if (!previous || !current) continue;
				expect(current.y - (previous.y + previous.height)).toBeGreaterThanOrEqual(60);
			}
		}
		const groups = canvas.nodes.filter((node): node is CanvasGroupNode => node.type === "group");
		expect(groups.map((node) => node.label).sort()).toEqual(["People", "Recordings", "Tags", "Topics"]);
		const first = serializeMindMapCanvas(canvas);
		expect(serializeMindMapCanvas(buildMindMapCanvas([...entries].reverse(), canvasOptions))).toBe(first);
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

	it("keeps acronyms in topic names, including plurals and slash forms", () => {
		expect(canonicalTopicName("API Gateway")).toBe("API Gateway");
		expect(canonicalTopicName("api gateway")).toBe("API Gateway");
		expect(canonicalTopicName("Api Gateway")).toBe("API Gateway");
		expect(canonicalTopicName("Q1 Planning")).toBe("Q1 Planning");
		expect(canonicalTopicName("q2 roadmap")).toBe("Q2 Roadmap");
		expect(canonicalTopicName("Q3 Review")).toBe("Q3 Review");
		expect(canonicalTopicName("q4 close")).toBe("Q4 Close");
		expect(canonicalTopicName("B2B Sales")).toBe("B2B Sales");
		expect(canonicalTopicName("b2b growth")).toBe("B2B Growth");
		expect(canonicalTopicName("CI/CD Pipeline")).toBe("CI/CD Pipeline");
		expect(canonicalTopicName("ci/cd pipeline")).toBe("CI/CD Pipeline");
		expect(canonicalTopicName("UI/UX Review")).toBe("UI/UX Review");
		expect(canonicalTopicName("ui/ux review")).toBe("UI/UX Review");
		expect(canonicalTopicName("APIs")).toBe("APIs");
		expect(canonicalTopicName("apis")).toBe("APIs");
		expect(canonicalTopicName("KPIs")).toBe("KPIs");
		expect(canonicalTopicName("kpis")).toBe("KPIs");
		expect(canonicalTopicName("OKRs")).toBe("OKRs");
		expect(canonicalTopicName("okrs")).toBe("OKRs");
		expect(canonicalTopicName("PRs")).toBe("PRs");
		expect(canonicalTopicName("prs")).toBe("PRs");
		expect(canonicalTopicName("SDKs")).toBe("SDKs");
		expect(canonicalTopicName("sdks")).toBe("SDKs");
		expect(canonicalTopicName("NASA Budget")).toBe("NASA Budget");
		expect(canonicalTopicName("iOS Release")).toBe("iOS Release");
		expect(canonicalTopicName("SaaS Pricing")).toBe("SaaS Pricing");
		expect(extractTopics("Notes", "## API Gateway\n\nShip the gateway.")).toEqual(["API Gateway"]);
		expect(extractTopics("Notes", "## CI/CD Pipeline\n\nKeep the pipeline.")).toEqual(["CI/CD Pipeline"]);
		const links = renderConnectionsSection({ people: [], tags: [], topics: ["api gateway"] }, folder);
		expect(links).toContain("[[HeyPocket/Mind Map/Topics/API Gateway|API Gateway]]");
	});
});

describe("fallback topics", () => {
	it("does not add a single word that is already inside a multi-word topic", () => {
		const markdown = ["## API Gateway", "", "The gateway is the gateway for every client."].join("\n");
		expect(extractTopics("Platform", markdown)).toEqual(["API Gateway"]);
	});

	it("drops generic single-word fallbacks", () => {
		const markdown = [
			"## Roadmap",
			"",
			"The first first pass sets the rate rate.",
			"Launch launch follows the update update.",
			"Review review covers notes notes and the meeting meeting.",
			"Call call with the team team about the work work and the plan plan.",
			"Items items need details details in the overview overview.",
			"Summary summary stays general general.",
			"Budget budget is the budget for tokens tokens.",
		].join("\n");
		const topics = extractTopics("Weekly", markdown);
		expect(topics).toContain("Roadmap");
		expect(topics).toContain("Budget");
		for (const noisy of ["First", "Rate", "Launch", "Update", "Review", "Notes", "Meeting", "Call", "Team", "Work", "Plan", "Items", "Details", "Overview", "Summary", "General"]) {
			expect(topics).not.toContain(noisy);
		}
	});

	it("does not pad with weak single words when two multi-word topics are already present", () => {
		const markdown = [
			"## API Gateway",
			"## Billing Plan",
			"",
			"Tokens tokens show up in the tokens discussion.",
			"First first, then the rate rate, then launch launch.",
			"Gateway gateway is mentioned again.",
		].join("\n");
		expect(extractTopics("Platform", markdown)).toEqual(["API Gateway", "Billing Plan"]);
	});

	it("still fills from a repeated phrase when only one strong topic exists", () => {
		const markdown = [
			"## API Gateway",
			"",
			"Widget catalog is the widget catalog.",
			"Gateway gateway comes up again.",
		].join("\n");
		expect(extractTopics("Platform", markdown)).toEqual(["API Gateway", "Widget Catalog"]);
	});
});

describe("people and topic correlation", () => {
	it("lists topics on a person hub and people on a topic hub, with recording counts", () => {
		const plan = planMindMapFiles({
			entries: [
				entry({ id: "rec_1", path: "HeyPocket/One.md", people: ["Alice", "Bob"], topics: ["API Gateway", "Billing Plan"] }),
				entry({ id: "rec_2", path: "HeyPocket/Two.md", people: ["Alice"], topics: ["API Gateway"] }),
				entry({ id: "rec_3", path: "HeyPocket/Three.md", people: ["Bob"], topics: ["Billing Plan"] }),
			],
			folder,
			graphLinks: true,
			canvas: false,
			maxRecordings: 40,
			existingPaths: [],
		});
		const alice = plan.hubs.find((hub) => hub.path.endsWith("/People/Alice.md"));
		const topic = plan.hubs.find((hub) => hub.path.endsWith("/Topics/API Gateway.md"));
		expect(alice?.body).toContain("type: heypocket-person");
		expect(alice?.body).not.toContain("source:");
		expect(alice?.body).toContain("## Topics");
		expect(alice?.body).toContain("[[HeyPocket/Mind Map/Topics/API Gateway|API Gateway]] (2 recordings)");
		expect(alice?.body).toContain("[[HeyPocket/Mind Map/Topics/Billing Plan|Billing Plan]] (1 recording)");
		expect(alice?.body.indexOf("API Gateway")).toBeLessThan(alice?.body.indexOf("Billing Plan") ?? 0);
		expect(topic?.body).toContain("## People");
		expect(topic?.body).toContain("[[HeyPocket/Mind Map/People/Alice|Alice]] (2 recordings)");
		expect(topic?.body).toContain("[[HeyPocket/Mind Map/People/Bob|Bob]] (1 recording)");
		expect(topic?.body).not.toContain("source:");
		expect(isGeneratedOnlyHub(alice?.body ?? "")).toBe(true);
		expect(isGeneratedOnlyHub(topic?.body ?? "")).toBe(true);
		const again = planMindMapFiles({
			entries: [
				entry({ id: "rec_1", path: "HeyPocket/One.md", people: ["Bob", "Alice"], topics: ["Billing Plan", "API Gateway"] }),
				entry({ id: "rec_2", path: "HeyPocket/Two.md", people: ["Alice"], topics: ["API Gateway"] }),
				entry({ id: "rec_3", path: "HeyPocket/Three.md", people: ["Bob"], topics: ["Billing Plan"] }),
			],
			folder,
			graphLinks: true,
			canvas: false,
			maxRecordings: 40,
			existingPaths: [],
		});
		expect(again.hubs.find((hub) => hub.path.endsWith("/People/Alice.md"))?.body).toBe(alice?.body);
	});

	it("links an aliased person from the topic hub to the alias note", () => {
		const aliases = parseSpeakerAliases("Jane = People/Jane Doe");
		const plan = planMindMapFiles({
			entries: [entry({ id: "rec_1", path: "HeyPocket/One.md", people: ["Jane"], topics: ["API Gateway"] })],
			folder,
			graphLinks: true,
			canvas: false,
			maxRecordings: 40,
			existingPaths: [],
			speakerAliases: aliases,
		});
		expect(plan.hubs.filter((hub) => hub.path.includes("/People/"))).toEqual([]);
		expect(plan.profileNotes.map((hub) => hub.path)).toEqual(["People/Jane Doe.md"]);
		const topic = plan.hubs.find((hub) => hub.path.endsWith("/Topics/API Gateway.md"));
		expect(topic?.body).toContain("[[People/Jane Doe|Jane Doe]] (1 recording)");
	});

	it("treats a generated hub as managed and leaves a note with extra writing alone", () => {
		const legacy = ["---", "type: heypocket-person", "---", "", "# Alice", "", "Recordings that name this person link here.", ""].join("\n");
		expect(isManagedHubBody(legacy)).toBe(true);
		const edited = `${legacy}\nAlice owns the rollout.\n`;
		expect(isManagedHubBody(edited)).toBe(false);
		expect(isManagedHubBody(renderHubNote("tag", "ops"))).toBe(true);
	});
});

describe("barycenter columns", () => {
	it("places a person and a topic near the recording they share", () => {
		const canvas = buildMindMapCanvas(
			[
				entry({
					id: "rec_top",
					path: "HeyPocket/Top.md",
					recordedAt: "2026-05-02",
					people: ["Top Person"],
					topics: ["Top Topic"],
				}),
				entry({
					id: "rec_bottom",
					path: "HeyPocket/Bottom.md",
					recordedAt: "2026-05-01",
					people: ["Bottom Person"],
					topics: ["Bottom Topic"],
					tags: ["ops"],
				}),
			],
			canvasOptions,
		);
		const files = canvas.nodes.filter((node): node is CanvasFileNode => node.type === "file");
		const topPerson = files.find((node) => node.file.endsWith("/People/Top Person.md"));
		const bottomPerson = files.find((node) => node.file.endsWith("/People/Bottom Person.md"));
		const topTopic = files.find((node) => node.file.endsWith("/Topics/Top Topic.md"));
		const bottomTopic = files.find((node) => node.file.endsWith("/Topics/Bottom Topic.md"));
		const topRecording = files.find((node) => node.file === "HeyPocket/Top.md");
		const bottomRecording = files.find((node) => node.file === "HeyPocket/Bottom.md");
		const tag = files.find((node) => node.file.endsWith("/Tags/ops.md"));
		expect(topPerson).toBeTruthy();
		expect(bottomPerson).toBeTruthy();
		expect(topTopic).toBeTruthy();
		expect(bottomTopic).toBeTruthy();
		expect(topRecording).toBeTruthy();
		expect(bottomRecording).toBeTruthy();
		expect(tag).toBeTruthy();
		if (!topPerson || !bottomPerson || !topTopic || !bottomTopic || !topRecording || !bottomRecording || !tag) return;
		expect(topPerson.y).toBeLessThan(bottomPerson.y);
		expect(topTopic.y).toBeLessThan(bottomTopic.y);
		expect(Math.abs((topRecording.y + topRecording.height / 2) - (topPerson.y + topPerson.height / 2))).toBeLessThanOrEqual(1);
		expect(Math.abs((bottomRecording.y + bottomRecording.height / 2) - (bottomTopic.y + bottomTopic.height / 2))).toBeLessThanOrEqual(1);
		expect(topPerson.x).toBeLessThan(topRecording.x);
		expect(topRecording.x).toBeLessThan(topTopic.x);
		const recordingsGroup = canvas.nodes.find((node): node is CanvasGroupNode => node.type === "group" && node.label === "Recordings");
		const tagsGroup = canvas.nodes.find((node): node is CanvasGroupNode => node.type === "group" && node.label === "Tags");
		expect(recordingsGroup).toBeTruthy();
		expect(tagsGroup).toBeTruthy();
		if (!recordingsGroup || !tagsGroup) return;
		expect(tagsGroup.y).toBeGreaterThan(recordingsGroup.y + recordingsGroup.height);
		expect(tag.y).toBeGreaterThan(bottomRecording.y + bottomRecording.height);
		const tagEdge = canvas.edges.find((edge) => edge.toNode === tag?.id);
		expect(tagEdge).toMatchObject({ fromSide: "bottom", toSide: "top" });
		const personEdge = canvas.edges.find((edge) => edge.toNode === topPerson?.id);
		expect(personEdge).toMatchObject({ fromSide: "left", toSide: "right" });
		expect(serializeMindMapCanvas(canvas)).toBe(serializeMindMapCanvas(buildMindMapCanvas(
			[
				entry({
					id: "rec_bottom",
					path: "HeyPocket/Bottom.md",
					recordedAt: "2026-05-01",
					people: ["Bottom Person"],
					topics: ["Bottom Topic"],
					tags: ["ops"],
				}),
				entry({
					id: "rec_top",
					path: "HeyPocket/Top.md",
					recordedAt: "2026-05-02",
					people: ["Top Person"],
					topics: ["Top Topic"],
				}),
			],
			canvasOptions,
		)));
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
			mindMapMaxRecordings: 40,
			speakerAliases: "Jane = People/Jane Doe",
		};
		const result = await applyMindMap(app(), settings, []);
		expect(result.errors).toEqual([]);
		const jane = files.get("People/Jane Doe.md") ?? "";
		expect(jane).toContain("role: Platform lead\nheypocket_hub: person\nrecording_count: 1");
		expect(jane).toContain("# Jane Doe\n\nJane prefers written updates.\n\n<!-- heypocket:person-hub:start -->");
		expect(jane).toContain("[[HeyPocket/Mind Map/People/Ada|Ada]] (1 meeting)");
		expect(trashed).toEqual(["HeyPocket/Mind Map/People/Jane Doe.md"]);
		expect([...files.keys()].filter((path) => path.endsWith("Jane Doe.md"))).toEqual(["People/Jane Doe.md"]);
		expect(files.get("HeyPocket/Mind Map/People/Ada.md")).toContain("[[People/Jane Doe|Jane Doe]] (1 meeting)");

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
			mindMapMaxRecordings: 40,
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
			mindMapMaxRecordings: 40,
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

	it("refreshes a generated person hub and leaves a hub with extra writing alone", async () => {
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
			mindMapMaxRecordings: 40,
			speakerAliases: "",
		};
		const result = await applyMindMap(app(), settings, []);
		expect(result.errors).toEqual([]);
		expect(files.get("HeyPocket/Mind Map/People/Ada.md")).toContain("[[HeyPocket/Mind Map/Topics/API Gateway|API Gateway]] (1 recording)");
		expect(files.get("HeyPocket/Mind Map/People/Bea.md")).toContain("Bea keeps this paragraph.");
		expect(files.get("HeyPocket/Mind Map/People/Bea.md")).not.toContain("## Topics");
		const adaWrites = writes.filter((write) => write.path.endsWith("/People/Ada.md"));
		expect(adaWrites).toEqual([{ op: "modify", path: "HeyPocket/Mind Map/People/Ada.md" }]);
		expect(writes.some((write) => write.path.endsWith("/People/Bea.md"))).toBe(false);

		writes.length = 0;
		const second = await applyMindMap(app(), settings, []);
		expect(second.errors).toEqual([]);
		expect(second.hubsCreated).toBe(0);
		expect(writes.filter((write) => write.path.endsWith("/People/Ada.md"))).toEqual([]);
		expect(files.get("HeyPocket/Mind Map/People/Ada.md")).toContain("## Topics");
	});

	it("reads only notes under the configured HeyPocket folder", async () => {
		const recording = summaryRecording("Voice note", "## Launch Plan\n\nShip it.", {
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
				mindMapMaxRecordings: 40,
				speakerAliases: "",
			},
			[],
		);
		expect(result.errors).toEqual([]);
		expect(reads).toEqual(["Voice/2026/Voice note.md"]);
		expect(files.has("Voice/Mind Map/People/Ada.md")).toBe(true);
		expect(files.has("Voice/Mind Map/Topics/Launch Plan.md")).toBe(true);
	});
});
