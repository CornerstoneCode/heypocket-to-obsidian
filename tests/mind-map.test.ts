import { describe, expect, it } from "vitest";
import {
	extractMindMapLinks,
	extractSpeakerNames,
	hubNotePath,
	isGenericSpeakerName,
	mergeMindMapEntries,
	mergeNote,
	mindMapEntryFromNote,
	planMindMapFiles,
	renderConnectionsSection,
	renderHubNote,
	renderNewNote,
	type CanvasDocument,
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

	it("finds named things in the summary body, not template headings", () => {
		const markdown = [
			"## Project Updates",
			"",
			"The team reviewed the Orion rollout and the Kestrel API migration.",
			"### Decision Log",
			"- Orion ships after the Kestrel API cutover.",
		].join("\n");
		const recording = summaryRecording("Weekly sync", markdown);
		const topics = extractMindMapLinks(recording, markdown).topics;
		expect(topics).toContain("Orion");
		expect(topics.some((topic) => topic.startsWith("Kestrel"))).toBe(true);
		expect(topics).not.toContain("Project Updates");
		expect(topics).not.toContain("Decision Log");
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
			"Tags: [[HeyPocket/Mind Map/Tags/meeting|meeting]], [[HeyPocket/Mind Map/Tags/product|product]]",
		);
		expect(block).not.toContain("Topics:");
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
		expect(renderHubNote("topic", "Key Decisions")).toContain("type: heypocket-thread");
		expect(renderHubNote("tag", "meeting")).toContain("type: heypocket-tag");
		expect(hubNotePath("HeyPocket/Mind Map/", "person", "Alice")).toBe("HeyPocket/Mind Map/People/Alice.md");
		expect(hubNotePath("HeyPocket\\Mind Map", "topic", "Key Decisions")).toBe(
			"HeyPocket/Mind Map/Threads/Key Decisions.md",
		);

		const plan = planMindMapFiles({
			threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
			entries: [
				entry({
					id: "rec_1",
					path: "HeyPocket/Note.md",
					people: ["Alice"],
					topics: ["Key Decisions"],
					tags: ["meeting"],
				}),
				entry({ id: "rec_2", path: "HeyPocket/Other.md", people: ["Alice"] }),
			],
			folder: "HeyPocket/Mind Map",
			graphLinks: true,
			canvas: false,
			existingPaths: ["heypocket/mind map/people/alice.md"],
		});
		expect(plan.hubs.map((hub) => hub.path)).not.toContain("HeyPocket/Mind Map/People/Alice.md");
		expect(plan.hubs.map((hub) => hub.path)).toEqual([
			"HeyPocket/Mind Map/Tags/meeting.md",
			"HeyPocket/Mind Map/Threads/Key Decisions.md",
		]);
		expect(plan.canvasPath).toBeNull();
		const topic = plan.hubs.find((hub) => hub.path.endsWith("Key Decisions.md"));
		expect(topic?.body).toContain("type: heypocket-thread");
		expect(topic?.body).not.toContain("source:");
		expect(topic?.body).toContain("[[HeyPocket/Mind Map/People/Alice|Alice]] (1 meeting)");
		expect(plan.hubRefreshes.map((hub) => hub.path)).toEqual(["heypocket/mind map/people/alice.md"]);
		expect(plan.hubRefreshes[0]?.body).toContain("[[HeyPocket/Mind Map/Threads/Key Decisions|Key Decisions]] (1 meeting)");
	});

	it("creates no hub notes when graph links are off", () => {
		const plan = planMindMapFiles({
			threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
			entries: [entry({ id: "rec_1", path: "HeyPocket/Note.md", people: ["Alice"], topics: ["Planning"] })],
			folder: "HeyPocket/Mind Map",
			graphLinks: false,
			canvas: true,
			existingPaths: [],
		});
		expect(plan.hubs).toEqual([]);
		const canvas = JSON.parse(plan.canvasBody ?? "{}") as CanvasDocument;
		const topic = canvas.nodes.find((node) => node.type === "text" && node.text.startsWith("## Planning"));
		expect(topic?.type).toBe("text");
		expect(canvas.nodes.some((node) => node.type === "file")).toBe(false);
		expect(JSON.stringify(canvas)).not.toContain("[[HeyPocket/Mind Map/Threads/");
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
		});
	});

	it("reads summary, tags, and transcript when connections are absent", () => {
		const note = renderNewNote(teamStandupRecording(), {
			includeTranscript: true,
			includeActionItems: true,
		});
		const parsed = mindMapEntryFromNote("HeyPocket/Note.md", note);
		expect(parsed?.topics).not.toContain("Key Decisions");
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

