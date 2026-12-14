import { describe, expect, it } from "vitest";
import {
	applyCompletedTasks,
	buildLinkContext,
	buildOverviewCanvas,
	buildPeopleContext,
	buildPersonFocusCanvas,
	extractDecisions,
	extractNoteOpenQuestions,
	extractOpenQuestions,
	isDecisionsNote,
	meetingTypeLabel,
	mergeNote,
	planMindMapFiles,
	renderActionItemsRollup,
	renderNewNote,
	replaceConnectionsSection,
	resolveActionAssignee,
	resolvePeople,
	serializeMindMapCanvas,
	type CanvasDocument,
	type MindMapEntry,
	type Recording,
} from "../src/core";

const folder = "HeyPocket/Mind Map";
const rules = { minRecordings: 2, maxThreads: 15, ignoreTerms: [] };

function entry(partial: Partial<MindMapEntry> & Pick<MindMapEntry, "id">): MindMapEntry {
	return { path: `HeyPocket/${partial.id}.md`, title: partial.id, people: [], topics: [], tags: [], ...partial };
}

describe("people resolution", () => {
	const all = [
		entry({ id: "a", people: ["Maya Lin", "Jordan Lee", "Sam"] }),
		entry({ id: "b", people: ["Maya", "Jordan", "Speaker 2", "Other"] }),
		entry({ id: "c", people: ["Sam Ortiz", "Sam Patel"] }),
	];
	const context = buildPeopleContext(all, "Jordan Lee");

	it("leaves you out and drops generic labels", () => {
		expect(resolvePeople(["Jordan Lee", "Maya Lin", "Speaker 2", "Other", "Pocket"], context)).toEqual(["Maya Lin"]);
	});

	it("maps a first name to the full name in the same meeting, then to you, then to the one person in the vault", () => {
		expect(resolvePeople(["Maya", "Maya Lin"], context)).toEqual(["Maya Lin"]);
		expect(resolvePeople(["Jordan", "Maya"], context)).toEqual(["Maya Lin"]);
	});

	it("keeps an ambiguous first name as it is", () => {
		expect(resolvePeople(["Sam"], context)).toEqual(["Sam"]);
	});

	it("links only people who come back or own an open item", () => {
		const { context: link } = buildLinkContext(
			[
				entry({ id: "1", people: ["Maya Lin", "Ravi Shah"] }),
				entry({ id: "2", people: ["Maya Lin", "Ana Ruiz"], actionItems: ["Send the brief (Ana Ruiz)"] }),
			],
			{ ownerName: "Jordan Lee", threadRules: rules },
		);
		expect([...link.linkedPeople].sort()).toEqual(["ana ruiz", "maya lin"]);
	});
});

describe("action item assignees", () => {
	const recording: Pick<Recording, "speakers"> = { speakers: { SPEAKER_01: { name: "Ana Ruiz" }, SPEAKER_02: { name: "Speaker 3" } } };

	it("turns me into your name, a speaker label into the speaker, and drops placeholders", () => {
		expect(resolveActionAssignee("me", recording, "Jordan Lee")).toBe("Jordan Lee");
		expect(resolveActionAssignee("SPEAKER_01", recording, "Jordan Lee")).toBe("Ana Ruiz");
		expect(resolveActionAssignee("SPEAKER_02", recording, "Jordan Lee")).toBe("");
		expect(resolveActionAssignee("SPEAKER_09", recording, "Jordan Lee")).toBe("");
		expect(resolveActionAssignee("Other", recording, "Jordan Lee")).toBe("");
		expect(resolveActionAssignee("Maya Lin", recording, "Jordan Lee")).toBe("Maya Lin");
	});

	it("keeps a task checked when only its assignee label changes", () => {
		const block = "- [ ] Send the brief (Jordan Lee, due 2026-12-05)\n- [ ] Book the room";
		const done = new Set(["Send the brief (me, due 2026-12-05)"]);
		expect(applyCompletedTasks(block, done)).toBe("- [x] Send the brief (Jordan Lee, due 2026-12-05)\n- [ ] Book the room");
	});
});

describe("decisions, open questions, and meeting type", () => {
	const summary = [
		"## Overview",
		"",
		"The Orion launch moved to March.",
		"",
		"### Decision Log",
		"",
		"- Ship Orion behind a flag.",
		"- Keep the Kestrel API on v2.",
		"",
		"### Open Questions",
		"",
		"- Who owns the migration runbook?",
		"",
		"**Key Decisions:**",
		"- None",
	].join("\n");

	it("reads decisions and open questions from their sections", () => {
		expect(extractDecisions(summary)).toEqual(["Ship Orion behind a flag.", "Keep the Kestrel API on v2."]);
		expect(extractOpenQuestions(summary)).toEqual(["Who owns the migration runbook?"]);
		expect(extractDecisions("No sections here.")).toEqual([]);
	});

	it("labels the meeting template and leaves auto detect empty", () => {
		expect(meetingTypeLabel("it_technical_meeting")).toBe("Technical meeting");
		expect(meetingTypeLabel("sales_discovery_call")).toBe("Sales discovery call");
		expect(meetingTypeLabel("auto_detect")).toBe("");
		expect(meetingTypeLabel("hr_performance_review")).toBe("Performance review");
	});

	it("writes meeting_type to the note frontmatter and adds open questions to the rollup", () => {
		const recording: Recording = {
			id: "rec_q",
			title: "Orion review",
			recording_at: "2026-11-10T15:00:00.000Z",
			summarizations: { s: { processingStatus: "completed", settings: { themeId: "it_project_team_meeting" }, v2: { summary: { markdown: summary } } } },
		};
		const note = renderNewNote(recording, { includeTranscript: false, includeActionItems: true });
		expect(note).toContain('meeting_type: "Project team meeting"');
		expect(mergeNote(note, recording, { includeTranscript: false, includeActionItems: true })).toBe(note);
		expect(extractNoteOpenQuestions(note)).toEqual(["Who owns the migration runbook?"]);
		const rollup = renderActionItemsRollup([{ path: "HeyPocket/Orion review.md", title: "Orion review", date: "2026-11-10", openItems: [], openQuestions: ["Who owns the migration runbook?"] }]);
		expect(rollup).toContain("Open questions:\n\n- Who owns the migration runbook?");
	});
});

const meetings: MindMapEntry[] = [
	entry({ id: "m1", title: "Orion kickoff", recordedAt: "2026-11-02T15:00:00.000Z", people: ["Maya Lin", "Ana Ruiz"], topics: ["Orion", "Kestrel"], decisions: ["Ship Orion behind a flag."], meetingType: "Project team meeting" }),
	entry({ id: "m2", title: "Kestrel API review", recordedAt: "2026-11-04T15:00:00.000Z", people: ["Maya Lin"], topics: ["Kestrel"], openQuestions: ["Who owns the runbook?"] }),
	entry({ id: "m3", title: "Orion status", recordedAt: "2026-11-06T15:00:00.000Z", people: ["Maya Lin", "Ana Ruiz"], topics: ["Orion", "Kestrel"], actionItems: ["Send the Orion brief (Maya Lin)"] }),
	entry({ id: "m4", title: "Nimbus intro", recordedAt: "2026-11-07T15:00:00.000Z", people: ["Ravi Shah"], topics: ["Nimbus"] }),
];

describe("overview canvas", () => {
	const plan = () => planMindMapFiles({ entries: meetings, folder, graphLinks: true, canvas: true, existingPaths: [], ownerName: "Jordan Lee", threadRules: rules });

	it("is valid JSON Canvas with one column per thread and no overlapping cards", () => {
		const canvas = JSON.parse(plan().canvasBody ?? "{}") as CanvasDocument;
		const ids = new Set(canvas.nodes.map((node) => node.id));
		expect(ids.size).toBe(canvas.nodes.length);
		const groups = canvas.nodes.filter((node) => node.type === "group").map((node) => (node.type === "group" ? node.label : ""));
		expect(groups.sort()).toEqual(["Kestrel", "Orion"]);
		for (const edge of canvas.edges) {
			expect(ids.has(edge.fromNode)).toBe(true);
			expect(ids.has(edge.toNode)).toBe(true);
		}
		const cards = canvas.nodes.filter((node) => node.type !== "group");
		for (const a of cards) {
			expect(Number.isInteger(a.x) && Number.isInteger(a.y)).toBe(true);
			for (const b of cards) {
				if (a === b) continue;
				const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
				expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
			}
		}
		expect(cards.every((node) => node.width >= 380)).toBe(true);
	});

	it("shows the key decision or open question on each meeting card", () => {
		const body = plan().canvasBody ?? "";
		expect(body).toContain("Decision: Ship Orion behind a flag.");
		expect(body).toContain("Open question: Who owns the runbook?");
		expect(body).toContain("Project team meeting");
		expect(body).toContain("[[HeyPocket/Mind Map/Threads/Orion|Orion]]");
	});

	it("is byte for byte the same in any entry order", () => {
		const forward = plan().canvasBody;
		const backward = planMindMapFiles({ entries: [...meetings].reverse(), folder, graphLinks: true, canvas: true, existingPaths: [], ownerName: "Jordan Lee", threadRules: rules }).canvasBody;
		expect(backward).toBe(forward);
	});

	it("falls back to the latest meetings when there are no threads yet", () => {
		const { context, entries } = buildLinkContext(meetings.slice(3), { threadRules: rules });
		const canvas = buildOverviewCanvas(entries, context, { folder, hubFiles: true, recentDays: 90, minRecordings: 2 });
		const text = serializeMindMapCanvas(canvas);
		expect(text).toContain("No threads yet.");
		expect(text).toContain("Latest meetings");
	});
});

describe("person focus map", () => {
	it("puts the person in the middle with shared threads, open items, decisions, and meetings", () => {
		const { entries } = buildLinkContext(meetings, { ownerName: "Jordan Lee", threadRules: rules });
		const canvas = buildPersonFocusCanvas(entries, "Maya Lin", { folder, hubFiles: true });
		expect(canvas).not.toBeNull();
		const text = serializeMindMapCanvas(canvas ?? { nodes: [], edges: [] });
		expect(text).toContain("[[HeyPocket/Mind Map/People/Maya Lin|Maya Lin]]");
		expect(text).toContain("Open items");
		expect(text).toContain("Send the Orion brief");
		expect(text).toContain("Recent decisions");
		expect(text).toContain("Kestrel");
		expect(canvas?.edges.length).toBeGreaterThan(0);
		expect(buildPersonFocusCanvas(entries, "Nobody Here", { folder, hubFiles: true })).toBeNull();
		expect(serializeMindMapCanvas(buildPersonFocusCanvas([...entries].reverse(), "Maya Lin", { folder, hubFiles: true }) ?? { nodes: [], edges: [] })).toBe(text);
	});
});

describe("decisions note and connections", () => {
	it("writes a Decisions note newest first with links to the meeting and its threads", () => {
		const result = planMindMapFiles({ entries: meetings, folder, graphLinks: true, canvas: false, existingPaths: [], ownerName: "Jordan Lee", threadRules: rules });
		expect(result.decisionsPath).toBe("HeyPocket/Mind Map/HeyPocket Decisions.md");
		expect(isDecisionsNote(result.decisionsBody)).toBe(true);
		expect(result.decisionsBody).toContain("## 2026-11-02 [[HeyPocket/m1|Orion kickoff]]");
		expect(result.decisionsBody).toContain("- Ship Orion behind a flag.");
		expect(isDecisionsNote("# My own decisions\n")).toBe(false);
	});

	it("plans a Connections section per note that links only people with hubs", () => {
		const result = planMindMapFiles({ entries: meetings, folder, graphLinks: true, canvas: false, existingPaths: [], ownerName: "Jordan Lee", threadRules: rules });
		const nimbus = result.connections.find((item) => item.path === "HeyPocket/m4.md");
		expect(nimbus?.section).toBe("## Connections\n\nPeople: Ravi Shah");
		const kickoff = result.connections.find((item) => item.path === "HeyPocket/m1.md");
		expect(kickoff?.section).toContain("People: [[HeyPocket/Mind Map/People/Maya Lin|Maya Lin]], [[HeyPocket/Mind Map/People/Ana Ruiz|Ana Ruiz]]");
		expect(kickoff?.section).toContain("Threads: [[HeyPocket/Mind Map/Threads/Kestrel|Kestrel]], [[HeyPocket/Mind Map/Threads/Orion|Orion]]");
	});

	it("replaces the Connections section once and then leaves the note alone", () => {
		const note = ["---", "title: x", "---", "<!-- heypocket:start -->", "## Summary", "", "Text.", "", "## Connections", "", "Topics: [[Old]]", "", "<!-- heypocket:end -->", "", "My notes.", ""].join("\n");
		const next = replaceConnectionsSection(note, "## Connections\n\nThreads: [[New]]") ?? "";
		expect(next).toContain("Text.\n\n## Connections\n\nThreads: [[New]]\n\n<!-- heypocket:end -->\n\nMy notes.");
		expect(replaceConnectionsSection(next, "## Connections\n\nThreads: [[New]]")).toBe(next);
		expect(replaceConnectionsSection(next, "")).toContain("Text.\n\n<!-- heypocket:end -->");
		expect(replaceConnectionsSection("No block.", "x")).toBeNull();
	});
});
