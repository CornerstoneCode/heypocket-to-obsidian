import { describe, expect, it } from "vitest";
import {
	MIND_MAP_COLORS,
	buildMindMapCanvas,
	extractMindMapLinks,
	extractSpeakerNames,
	extractTopics,
	hubNotePath,
	isGenericSpeakerName,
	mergeMindMapEntries,
	mergeNote,
	mindMapEntryFromNote,
	planMindMapFiles,
	renderConnectionsSection,
	renderHubNote,
	renderNewNote,
	serializeMindMapCanvas,
	type CanvasDocument,
	type CanvasFileNode,
	type CanvasGroupNode,
	type CanvasTextNode,
	type MindMapEntry,
	type Recording,
} from "../src/core";
import { teamStandupRecording } from "./fixtures";

const mindMapOn = {
	includeTranscript: true,
	includeActionItems: true,
	mindMap: { folder: "HeyPocket/Mind Map", graphLinks: true },
};

const mindMapOff = { includeTranscript: false, includeActionItems: true };

function summaryRecording(title: string, markdown: string, extras: Partial<Recording> = {}): Recording {
	return teamStandupRecording({
		title,
		tags: [],
		speakers: {},
		transcript: { segments: [] },
		summarizations: {
			sum: {
				processingStatus: "completed",
				updatedAt: "2026-03-01T00:00:00.000Z",
				v2: { summary: { markdown } },
			},
		},
		...extras,
	});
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

function overlaps(
	a: { x: number; y: number; width: number; height: number },
	b: { x: number; y: number; width: number; height: number },
): boolean {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function isGroup(node: CanvasDocument["nodes"][number]): node is CanvasGroupNode {
	return node.type === "group";
}

function assertCanvas(canvas: CanvasDocument): void {
	expect(Array.isArray(canvas.nodes)).toBe(true);
	expect(Array.isArray(canvas.edges)).toBe(true);
	const ids = new Set<string>();
	for (const node of canvas.nodes) {
		expect(ids.has(node.id)).toBe(false);
		ids.add(node.id);
		expect(node.type === "file" || node.type === "text" || node.type === "group").toBe(true);
		expect(Number.isInteger(node.x)).toBe(true);
		expect(Number.isInteger(node.y)).toBe(true);
		expect(Number.isInteger(node.width)).toBe(true);
		expect(Number.isInteger(node.height)).toBe(true);
		expect(node.x).toBeGreaterThanOrEqual(0);
		expect(node.y).toBeGreaterThanOrEqual(0);
		expect(node.width).toBeGreaterThan(0);
		expect(node.height).toBeGreaterThan(0);
		expect(node.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
		if (node.type === "file") expect(node.file.length).toBeGreaterThan(0);
		if (node.type === "text") expect(node.text.length).toBeGreaterThan(0);
		if (node.type === "group") expect(node.label.length).toBeGreaterThan(0);
	}
	for (let i = 0; i < canvas.nodes.length; i++) {
		for (let j = i + 1; j < canvas.nodes.length; j++) {
			const left = canvas.nodes[i];
			const right = canvas.nodes[j];
			if (!left || !right) continue;
			const leftGroup = isGroup(left);
			const rightGroup = isGroup(right);
			if (leftGroup !== rightGroup) continue;
			expect(overlaps(left, right), `${left.id} overlaps ${right.id}`).toBe(false);
		}
	}
	const edgeIds = new Set<string>();
	for (const edge of canvas.edges) {
		expect(edgeIds.has(edge.id)).toBe(false);
		edgeIds.add(edge.id);
		expect(ids.has(edge.fromNode)).toBe(true);
		expect(ids.has(edge.toNode)).toBe(true);
		expect(edge.fromNode).not.toBe(edge.toNode);
	}
}

describe("speaker names", () => {
	it("skips generic labels and keeps a real name", () => {
		expect(isGenericSpeakerName("SPEAKER_00")).toBe(true);
		expect(isGenericSpeakerName("speaker_01")).toBe(true);
		expect(isGenericSpeakerName("Speaker 1")).toBe(true);
		expect(isGenericSpeakerName("Speaker 12")).toBe(true);
		expect(isGenericSpeakerName("Me")).toBe(true);
		expect(isGenericSpeakerName("me")).toBe(true);
		expect(isGenericSpeakerName("Megan")).toBe(false);
		expect(isGenericSpeakerName("Alice")).toBe(false);
	});

	it("deduplicates names that differ only by case and prefers title case", () => {
		const recording = teamStandupRecording({
			speakers: { SPEAKER_02: { name: "Cara" } },
			transcript: {
				segments: [
					{ speakerName: "alice", text: "One" },
					{ speakerName: "ALICE", text: "Two" },
					{ speakerName: "Alice", text: "Three" },
					{ speakerName: "SPEAKER_00", text: "Skip" },
					{ speakerName: "Speaker 1", text: "Skip" },
					{ speakerName: "Me", text: "Skip" },
					{ speakerName: "Bob", text: "Hi" },
					{ speakerName: "  ", text: "Blank" },
				],
			},
		});
		expect(extractSpeakerNames(recording)).toEqual(["Alice", "Bob", "Cara"]);
	});

	it("keeps a lowercase name when that is the only form", () => {
		const recording = teamStandupRecording({
			speakers: {},
			transcript: { segments: [{ speakerName: "alice", text: "Hi" }] },
		});
		expect(extractSpeakerNames(recording)).toEqual(["alice"]);
	});
});

describe("topics and tags", () => {
	it("uses summary headings and skips boilerplate", () => {
		const markdown = [
			"## Summary",
			"## Action items",
			"### Overview",
			"## KEY TAKEAWAYS",
			"## Transcript",
			"## Next steps",
			"## Shipping plan",
			"### Real topic",
			"#### Too deep",
			"# Not a topic",
		].join("\n");
		expect(extractTopics("Weekly", markdown)).toEqual(["Shipping Plan", "Real Topic"]);
	});

	it("adds recurring phrases from the title and summary", () => {
		const markdown = [
			"## Shipping plan",
			"",
			"The budget review covers the budget review for launch.",
			"Launch timeline is the launch timeline.",
			"### Overview",
			"Once is enough.",
		].join("\n");
		const recording = summaryRecording("Budget Review", markdown);
		expect(extractMindMapLinks(recording, markdown).topics).toEqual([
			"Shipping Plan",
			"Budget Review",
			"Launch Timeline",
		]);
	});

	it("does not turn a one-off word into a topic", () => {
		expect(extractTopics("Team Standup", "## Key Decisions\n\nShip the notes plugin.")).toEqual(["Key Decisions"]);
	});

	it("ignores headings inside fenced code", () => {
		const markdown = ["```", "## Not a topic", "```", "## Actual topic"].join("\n");
		expect(extractTopics("Notes", markdown)).toEqual(["Actual Topic"]);
	});

	it("reads Pocket tags in order and drops empty names", () => {
		const recording = teamStandupRecording({
			tags: [{ name: "meeting" }, { name: "  " }, { name: "Meeting" }, { name: "product" }],
		});
		expect(extractMindMapLinks(recording, "No headings here.").tags).toEqual(["meeting", "product"]);
	});
});

describe("connections section", () => {
	it("writes wikilinks inside the managed block", () => {
		const note = renderNewNote(teamStandupRecording(), mindMapOn);
		const start = note.indexOf("<!-- heypocket:start -->");
		const end = note.indexOf("<!-- heypocket:end -->");
		const block = note.slice(start, end);
		expect(block).toContain("## Connections");
		expect(block).toContain("People: [[HeyPocket/Mind Map/People/Alice|Alice]]");
		expect(block).toContain(
			"Tags: [[HeyPocket/Mind Map/Tags/meeting|meeting]] [[HeyPocket/Mind Map/Tags/product|product]]",
		);
		expect(block).toContain("Topics: [[HeyPocket/Mind Map/Topics/Key Decisions|Key Decisions]]");
		expect(block.indexOf("## Transcript")).toBeLessThan(block.indexOf("## Connections"));
		expect(note.indexOf("My own paragraph")).toBe(-1);
	});

	it("leaves the note clean when mind map links are off", () => {
		const note = renderNewNote(teamStandupRecording(), mindMapOff);
		expect(note).not.toContain("## Connections");
		expect(note).not.toContain("[[HeyPocket/Mind Map/");
	});

	it("omits the section when a recording has nothing to link", () => {
		const recording = summaryRecording("Hello", "A short note.");
		const section = renderConnectionsSection(extractMindMapLinks(recording, "A short note."), "HeyPocket/Mind Map");
		expect(section).toBe("");
		const note = renderNewNote(recording, mindMapOn);
		expect(note).not.toContain("## Connections");
	});

	it("keeps writing outside the managed block and stays stable", () => {
		const recording = teamStandupRecording();
		const created = `${renderNewNote(recording, mindMapOn)}\nMy own paragraph.\n`;
		const merged = mergeNote(created, recording, mindMapOn);
		expect(merged).toContain("My own paragraph.");
		expect(merged.indexOf("<!-- heypocket:end -->")).toBeLessThan(merged.indexOf("My own paragraph."));
		expect(mergeNote(merged, recording, mindMapOn)).toBe(merged);
	});

	it("removes connections when graph links are no longer requested", () => {
		const recording = teamStandupRecording();
		const created = renderNewNote(recording, mindMapOn);
		const merged = mergeNote(created, recording, mindMapOff);
		expect(merged).not.toContain("## Connections");
		expect(merged).toContain("## Summary");
	});
});

describe("hub notes", () => {
	it("writes minimal frontmatter and does not replace an existing note", () => {
		expect(renderHubNote("person", "Alice")).toBe(
			[
				"---",
				"type: heypocket-person",
				"heypocket_hub: person",
				"---",
				"",
				"# Alice",
				"",
				"<!-- heypocket:person-hub:start -->",
				"Recordings that name this person link here.",
				"<!-- heypocket:person-hub:end -->",
				"",
			].join("\n"),
		);
		expect(renderHubNote("person", "Alice")).not.toContain("source:");
		expect(renderHubNote("topic", "Key Decisions")).toContain("type: heypocket-topic");
		expect(renderHubNote("tag", "meeting")).toContain("type: heypocket-tag");
		expect(hubNotePath("HeyPocket/Mind Map/", "person", "Alice")).toBe("HeyPocket/Mind Map/People/Alice.md");
		expect(hubNotePath("HeyPocket\\Mind Map", "topic", "Key Decisions")).toBe(
			"HeyPocket/Mind Map/Topics/Key Decisions.md",
		);

		const plan = planMindMapFiles({
			entries: [
				entry({
					id: "rec_1",
					path: "HeyPocket/Note.md",
					people: ["Alice"],
					topics: ["Key Decisions"],
					tags: ["meeting"],
				}),
			],
			folder: "HeyPocket/Mind Map",
			graphLinks: true,
			canvas: false,
			maxRecordings: 40,
			existingPaths: ["heypocket/mind map/people/alice.md"],
		});
		expect(plan.hubs.map((hub) => hub.path)).not.toContain("HeyPocket/Mind Map/People/Alice.md");
		expect(plan.hubs.map((hub) => hub.path)).toEqual([
			"HeyPocket/Mind Map/Tags/meeting.md",
			"HeyPocket/Mind Map/Topics/Key Decisions.md",
		]);
		expect(plan.canvasPath).toBeNull();
		const topic = plan.hubs.find((hub) => hub.path.endsWith("Key Decisions.md"));
		expect(topic?.body).toContain("type: heypocket-topic");
		expect(topic?.body).not.toContain("source:");
		expect(topic?.body).toContain("[[HeyPocket/Mind Map/People/Alice|Alice]] (1 recording)");
		expect(plan.hubRefreshes.map((hub) => hub.path)).toEqual(["HeyPocket/Mind Map/People/Alice.md"]);
		expect(plan.hubRefreshes[0]?.body).toContain("[[HeyPocket/Mind Map/Topics/Key Decisions|Key Decisions]] (1 recording)");
	});

	it("creates no hub notes when graph links are off", () => {
		const plan = planMindMapFiles({
			entries: [entry({ id: "rec_1", path: "HeyPocket/Note.md", people: ["Alice"], topics: ["Planning"] })],
			folder: "HeyPocket/Mind Map",
			graphLinks: false,
			canvas: true,
			maxRecordings: 40,
			existingPaths: [],
		});
		expect(plan.hubs).toEqual([]);
		const canvas = JSON.parse(plan.canvasBody ?? "{}") as CanvasDocument;
		const topic = canvas.nodes.find((node) => node.type === "text" && node.text === "Planning");
		expect(topic?.type).toBe("text");
		expect(topic && "file" in topic).toBe(false);
	});
});

describe("note parsing", () => {
	it("round-trips links from the connections section", () => {
		const note = renderNewNote(teamStandupRecording(), mindMapOn);
		const parsed = mindMapEntryFromNote("HeyPocket/2026-02-17 Team Standup.md", `${note}\n## My own heading\n`);
		expect(parsed).toMatchObject({
			id: "rec_abc123",
			title: "Team Standup",
			recordedAt: "2026-02-17",
			people: ["Alice"],
			tags: ["meeting", "product"],
			topics: ["Key Decisions"],
		});
	});

	it("reads summary, tags, and transcript when connections are absent", () => {
		const note = renderNewNote(teamStandupRecording(), {
			includeTranscript: true,
			includeActionItems: true,
		});
		const parsed = mindMapEntryFromNote("HeyPocket/Note.md", note);
		expect(parsed?.topics).toEqual(["Key Decisions"]);
		expect(parsed?.tags).toEqual(["meeting", "product"]);
		expect(parsed?.people).toEqual(["Alice"]);
		expect(parsed?.topics).not.toContain("Ship v2 by Friday");
	});

	it("prefers a fresh recording over the scanned note but keeps the vault path", () => {
		const scanned = [
			entry({
				id: "rec_1",
				path: "Archive/Moved.md",
				title: "Old",
				topics: ["Old"],
				recordedAt: "2026-01-01",
			}),
		];
		const fresh = [
			entry({
				id: "rec_1",
				path: "HeyPocket/New.md",
				title: "New",
				people: ["Ada"],
				topics: ["Planning"],
				recordedAt: "2026-04-01",
			}),
			entry({ id: "rec_2", path: "HeyPocket/Other.md", title: "Other" }),
		];
		expect(mergeMindMapEntries(scanned, fresh)).toEqual([
			{ ...fresh[0], path: "Archive/Moved.md" },
			fresh[1],
		]);
	});
});

describe("json canvas", () => {
	const options = { folder: "HeyPocket/Mind Map", maxRecordings: 40, hubFiles: true };

	it("returns an empty canvas for an empty vault", () => {
		const canvas = buildMindMapCanvas([], options);
		expect(canvas).toEqual({ nodes: [], edges: [] });
		expect(JSON.parse(serializeMindMapCanvas(canvas))).toEqual(canvas);
	});

	it("places the newest recordings, colors them, and skips hubs from older notes", () => {
		const entries = [
			entry({
				id: "old",
				path: "HeyPocket/Old.md",
				recordedAt: "2026-01-01",
				topics: ["Ancient"],
				people: ["Pat"],
			}),
			entry({
				id: "new",
				path: "HeyPocket/New.md",
				recordedAt: "2026-03-02T15:00:00.000Z",
				topics: ["Recent"],
				tags: ["launch"],
				people: ["Ada"],
			}),
			entry({
				id: "mid",
				path: "HeyPocket/Mid.md",
				recordedAt: "2026-02-01",
				topics: ["Recent"],
				people: ["Ada"],
			}),
		];
		const canvas = buildMindMapCanvas(entries, { ...options, maxRecordings: 2 });
		assertCanvas(canvas);
		const files = canvas.nodes.filter((node): node is CanvasFileNode => node.type === "file");
		const recordingFiles = files.filter((node) => node.color === "#108474");
		expect(recordingFiles.map((node) => node.file).sort()).toEqual(["HeyPocket/Mid.md", "HeyPocket/New.md"]);
		expect(files.some((node) => node.file.includes("Ancient"))).toBe(false);
		expect(files.some((node) => node.file.endsWith("Topics/Recent.md"))).toBe(true);
		expect(files.some((node) => node.file.endsWith("People/Ada.md"))).toBe(true);
		expect(files.some((node) => node.file.endsWith("People/Pat.md"))).toBe(false);
		const topic = files.find((node) => node.file.endsWith("Topics/Recent.md"));
		const tag = files.find((node) => node.file.endsWith("Tags/launch.md"));
		const person = files.find((node) => node.file.endsWith("People/Ada.md"));
		expect(topic?.color).toBe("#A88BFA");
		expect(tag?.color).toBe("#6FBFB4");
		expect(person?.color).toBe("#5E7480");
		expect(MIND_MAP_COLORS.recording).toBe("#108474");
		const recentEdges = canvas.edges.filter((edge) => edge.fromNode.includes("new") || edge.toNode.includes("recent"));
		expect(canvas.edges.length).toBeGreaterThan(0);
		expect(recentEdges.length).toBeGreaterThan(0);
		const sharedTopicId = topic?.id;
		const linked = canvas.edges.filter((edge) => edge.toNode === sharedTopicId);
		expect(linked).toHaveLength(2);
	});

	it("is deterministic and caps a large vault without overlap", () => {
		const entries: MindMapEntry[] = [];
		for (let index = 0; index < 45; index++) {
			const day = String((index % 28) + 1).padStart(2, "0");
			entries.push(
				entry({
					id: `rec_${index}`,
					path: `HeyPocket/Note ${index}.md`,
					title: `Note ${index}`,
					recordedAt: `2026-03-${day}T${String(index % 24).padStart(2, "0")}:00:00.000Z`,
					people: [`Person ${index}`],
					topics: [`Topic ${index}`],
					tags: [`tag${index}`],
				}),
			);
		}
		const first = serializeMindMapCanvas(buildMindMapCanvas(entries, options));
		const second = serializeMindMapCanvas(buildMindMapCanvas([...entries].reverse(), options));
		expect(second).toBe(first);
		const canvas = JSON.parse(first) as CanvasDocument;
		assertCanvas(canvas);
		const recordings = canvas.nodes.filter((node) => node.type === "file" && node.color === "#108474");
		expect(recordings).toHaveLength(40);
		expect(recordings.some((node) => node.type === "file" && node.file === "HeyPocket/Note 0.md")).toBe(false);
		const textNodes = canvas.nodes.filter((node): node is CanvasTextNode => node.type === "text");
		expect(textNodes).toHaveLength(0);
	});

	it("keeps a recording that has no links", () => {
		const canvas = buildMindMapCanvas(
			[entry({ id: "solo", path: "HeyPocket/Solo.md", recordedAt: "2026-05-01" })],
			options,
		);
		const files = canvas.nodes.filter((node) => node.type === "file");
		expect(files).toHaveLength(1);
		expect(canvas.edges).toEqual([]);
		expect(files[0]).toMatchObject({ type: "file", file: "HeyPocket/Solo.md", color: "#108474" });
		expect(canvas.nodes.filter(isGroup).map((node) => node.label)).toEqual(["Recordings"]);
	});
});
