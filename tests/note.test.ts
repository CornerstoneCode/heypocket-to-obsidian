import { describe, expect, it } from "vitest";
import {
	demoteSummaryHeadings,
	extractActionItems,
	extractSummaryMarkdown,
	extractTranscript,
	formatActionItem,
	renderManagedBlock,
	renderNewNote,
	selectSummarization,
	type ActionItem,
	type Recording,
} from "../src/core";
import { teamStandupRecording } from "./fixtures";

const optionsOff = { includeTranscript: false, includeActionItems: true };
const withTranscript = { includeTranscript: true, includeActionItems: true };

describe("recording to note mapping", () => {
	it("writes frontmatter and the summary from the newest completed summarization", () => {
		const note = renderNewNote(teamStandupRecording(), optionsOff);
		expect(note).toContain('title: "Team Standup"');
		expect(note).toContain('date: "2026-02-17"');
		expect(note).toContain("duration: 1800");
		expect(note).toContain('  - "heypocket"');
		expect(note).toContain('  - "meeting"');
		expect(note).toContain('  - "product"');
		expect(note).toContain('heypocket_id: "rec_abc123"');
		expect(note).toContain('heypocket_updated: "2026-02-18T12:00:05.000Z"');
		expect(note).toContain("source: heypocket");
		expect(note).toContain("## Summary");
		expect(note).toContain("\n### Key Decisions\n");
		expect(note).not.toMatch(/^## Key Decisions$/m);
		expect(note).toContain("Ship the notes plugin.");
		expect(note).not.toContain("Older summary that should lose.");
		expect(note).not.toContain("## Transcript");
	});

	it("renders action items as tasks", () => {
		const note = renderNewNote(teamStandupRecording(), optionsOff);
		expect(note).toContain("## Action items");
		expect(note).toContain("- [ ] Ship v2 by Friday (due 2026-02-20)");
		expect(note).toContain("- [x] Send the recap");
		expect(note).toContain("- [ ] Draft the spec (IN_PROGRESS)");
	});

	it("omits action items when the toggle is off", () => {
		const note = renderManagedBlock(teamStandupRecording(), {
			includeTranscript: false,
			includeActionItems: false,
		});
		expect(note).not.toContain("## Action items");
		expect(note).not.toContain("Ship v2 by Friday");
	});

	it("includes the transcript only when asked", () => {
		const note = renderNewNote(teamStandupRecording(), withTranscript);
		expect(note).toContain("## Transcript");
		expect(note).toContain("**Alice:** Let's go over this week's priorities.");
		expect(note).toContain("**Speaker 2:** Sounds good.");
	});

	it("falls back to bullet points when markdown is empty", () => {
		const recording = teamStandupRecording({
			summarizations: {
				sum_456: {
					processingStatus: "completed",
					updatedAt: "2026-02-18T12:00:05.000Z",
					v2: {
						summary: { markdown: "  ", bulletPoints: ["Ship v2 by Friday", "Review design docs"] },
					},
				},
			},
		});
		expect(extractSummaryMarkdown(recording)).toBe("- Ship v2 by Friday\n- Review design docs");
	});

	it("prefers a completed package over a newer unfinished one", () => {
		const recording = teamStandupRecording({
			summarizations: {
				done: {
					processingStatus: "completed",
					updatedAt: "2026-02-18T10:00:00.000Z",
					v2: { summary: { markdown: "Finished notes." } },
				},
				pending: {
					processingStatus: "processing",
					updatedAt: "2026-02-18T12:00:00.000Z",
					v2: { summary: { markdown: "Still working." } },
				},
			},
		});
		expect(selectSummarization(recording)?.v2?.summary?.markdown).toBe("Finished notes.");
	});

	it("uses an unfinished package when nothing is completed", () => {
		const recording = teamStandupRecording({
			summarizations: {
				pending: {
					processingStatus: "processing",
					updatedAt: "2026-02-18T12:00:00.000Z",
					v2: { summary: { markdown: "Partial notes." } },
				},
			},
		});
		expect(extractSummaryMarkdown(recording)).toBe("Partial notes.");
	});

	it("says when no summary is available", () => {
		const recording = teamStandupRecording({ summarizations: null });
		expect(extractSummaryMarkdown(recording)).toBe("No summary is available yet.");
	});

	it("escapes managed-block markers that appear inside summary text", () => {
		const recording = teamStandupRecording({
			summarizations: {
				sum_456: {
					processingStatus: "completed",
					v2: { summary: { markdown: "Hello <!-- heypocket:end --> world" } },
				},
			},
		});
		const note = renderNewNote(recording, optionsOff);
		expect(note).toContain("Hello <!-- heypocket:end (escaped) --> world");
		expect(note.match(/<!-- heypocket:end -->/g)).toHaveLength(1);
	});

	it("checks an item when either completion flag is set", () => {
		expect(formatActionItem({ title: "Call back", status: "TODO", is_completed: true })).toBe("- [x] Call back");
		expect(formatActionItem({ title: "Wait", status: "CANCELLED" })).toBe("- [ ] Wait (CANCELLED)");
	});

	it("uses the summary title when the recording title is missing", () => {
		const recording: Recording = teamStandupRecording({ title: "  " });
		const note = renderNewNote(recording, optionsOff);
		expect(note).toContain('title: "Team Standup"');
	});
});

function recordingWithActionItems(
	actionItems: NonNullable<NonNullable<NonNullable<Recording["summarizations"]>[string]["v2"]>["actionItems"]>,
): Recording {
	return teamStandupRecording({
		summarizations: {
			current: {
				processingStatus: "completed",
				updatedAt: "2026-02-18T12:00:05.000Z",
				v2: {
					summary: { markdown: "Notes." },
					actionItems,
				},
			},
		},
	});
}

describe("action items from the live and legacy shapes", () => {
	it("renders live actions from label, including assignee and due date", () => {
		const recording = recordingWithActionItems({
			version: "2",
			actions: [
				{
					id: "act_1",
					label: "Send the brief",
					context: "Follow up after the call",
					assignee: "Dana",
					dueDate: "2026-03-01",
					priority: "high",
					status: "TODO",
					type: "task",
					isCompleted: false,
					is_completed: false,
					globalActionItemId: "gai_1",
					payload: { reminder: { enabled: true } },
				},
				{
					id: "act_2",
					label: "File the notes",
					assignee: "Sam",
					dueDate: "2026-03-02T18:00:00.000Z",
					status: "DONE",
					isCompleted: true,
				},
				{
					label: "  Call\nDana  ",
					assignee: "  ",
					dueDate: null,
					status: "TODO",
					isCompleted: false,
				},
				{ label: "   ", title: "", status: "TODO" },
			],
		});
		const note = renderManagedBlock(recording, optionsOff);
		expect(extractActionItems(recording).map((item) => item.label?.trim())).toEqual([
			"Send the brief",
			"File the notes",
			"Call\nDana",
		]);
		expect(note).toContain("- [ ] Send the brief (Dana, due 2026-03-01)");
		expect(note).toContain("- [x] File the notes (Sam, due 2026-03-02)");
		expect(note).toContain("- [ ] Call Dana");
		expect(note).not.toContain("Follow up after the call");
		expect(note).not.toContain("high");
	});

	it("prefers label over title and checks every completion signal", () => {
		const item = (fields: ActionItem) => formatActionItem(fields);
		expect(item({ label: "Live label", title: "Old title", status: "TODO" })).toBe("- [ ] Live label");
		expect(item({ label: "  ", title: "From title", status: "TODO" })).toBe("- [ ] From title");
		expect(item({ label: "Call back", status: "TODO", isCompleted: true })).toBe("- [x] Call back");
		expect(item({ label: "Call back", status: "TODO", is_completed: true })).toBe("- [x] Call back");
		expect(item({ label: "Close the loop", status: "done", isCompleted: false })).toBe("- [x] Close the loop");
		expect(item({ label: "Ship it", status: "Completed" })).toBe("- [x] Ship it");
		expect(item({ label: "Still open", status: "TODO", isCompleted: false, is_completed: false })).toBe(
			"- [ ] Still open",
		);
	});

	it("appends assignee and due date without a status that is already a checkbox", () => {
		expect(
			formatActionItem({
				label: "Draft the spec",
				assignee: "Dana",
				dueDate: "2026-02-20",
				status: "IN_PROGRESS",
			}),
		).toBe("- [ ] Draft the spec (Dana, due 2026-02-20, IN_PROGRESS)");
		expect(formatActionItem({ title: "Ping Lee", assignee: "Lee", dueDate: null, status: "TODO" })).toBe(
			"- [ ] Ping Lee (Lee)",
		);
		expect(formatActionItem({ title: "No owner", assignee: "", dueDate: "2026-04-01", status: "TODO" })).toBe(
			"- [ ] No owner (due 2026-04-01)",
		);
	});

	it("renders legacy actionItems titles and nested subtasks", () => {
		const recording = recordingWithActionItems({
			actionItems: [
				{
					id: "task_1",
					title: "Prepare the launch",
					description: "Cover the checklist",
					status: "TODO",
					subtasks: [
						{ id: "sub_1", title: "Write the notes", status: "TODO" },
						{ id: "sub_2", title: "Ask for review", status: "COMPLETED", isCompleted: true },
					],
				},
			],
		});
		const note = renderManagedBlock(recording, optionsOff);
		expect(note).toContain("- [ ] Prepare the launch");
		expect(note).toContain("- [ ] Write the notes");
		expect(note).toContain("- [x] Ask for review");
		expect(note).not.toContain("Cover the checklist");
	});

	it("uses legacy actionItems when the live actions list is empty", () => {
		const recording = recordingWithActionItems({
			actions: [],
			actionItems: [{ title: "Legacy task", status: "TODO" }],
		});
		expect(renderManagedBlock(recording, optionsOff)).toContain("- [ ] Legacy task");
	});

	it("keeps the live actions list when an older actionItems list is also present", () => {
		const recording = recordingWithActionItems({
			actions: [{ label: "Live task", status: "TODO" }],
			actionItems: [{ title: "Legacy task", status: "TODO" }],
		});
		const note = renderManagedBlock(recording, optionsOff);
		expect(note).toContain("- [ ] Live task");
		expect(note).not.toContain("Legacy task");
	});

	it("says there are no action items when v2.actionItems is missing", () => {
		const missing = teamStandupRecording({
			summarizations: {
				current: {
					processingStatus: "completed",
					updatedAt: "2026-02-18T12:00:05.000Z",
					v2: { summary: { markdown: "Only a summary." } },
				},
			},
		});
		const emptyPackage = teamStandupRecording({ summarizations: null });
		expect(extractActionItems(missing)).toEqual([]);
		expect(extractActionItems(emptyPackage)).toEqual([]);
		expect(renderManagedBlock(missing, optionsOff)).toContain("No action items.");
		expect(renderManagedBlock(missing, optionsOff)).not.toContain("- [ ]");
	});
});

describe("transcript speaker labels", () => {
	it("turns raw SPEAKER_00 style labels into Speaker 1, Speaker 2, and so on", () => {
		const recording = teamStandupRecording({
			transcript: {
				segments: [
					{ speaker: "SPEAKER_00", text: "First" },
					{ speaker: "SPEAKER_01", text: "Second" },
					{ speaker: "speaker_09", text: "Tenth" },
					{ speakerName: "SPEAKER_04", text: "From the name field" },
				],
			},
		});
		const transcript = extractTranscript(recording);
		expect(transcript).toContain("**Speaker 1:** First");
		expect(transcript).toContain("**Speaker 2:** Second");
		expect(transcript).toContain("**Speaker 10:** Tenth");
		expect(transcript).toContain("**Speaker 5:** From the name field");
		expect(transcript).not.toContain("SPEAKER_");
	});

	it("keeps real speaker names and custom labels that are not raw speaker ids", () => {
		const recording = teamStandupRecording({
			transcript: {
				segments: [
					{ speakerName: "Alice", speaker: "SPEAKER_00", text: "Named" },
					{ speakerName: "  ", speaker: "SPEAKER_03", text: "Blank name" },
					{ speaker: "Host", text: "Custom" },
					{ speaker: "SPEAKER_A", text: "Not a number" },
					{ speaker: "SPEAKER_00 notes", text: "Not the whole label" },
				],
			},
		});
		const transcript = extractTranscript(recording);
		expect(transcript).toContain("**Alice:** Named");
		expect(transcript).toContain("**Speaker 4:** Blank name");
		expect(transcript).toContain("**Host:** Custom");
		expect(transcript).toContain("**SPEAKER_A:** Not a number");
		expect(transcript).toContain("**SPEAKER_00 notes:** Not the whole label");
	});
});

describe("summary topic headings", () => {
	function withSummary(markdown: string): Recording {
		return {
			id: "rec_h3",
			title: "Heading check",
			summarizations: { s1: { v2: { summary: { markdown } } } },
		};
	}

	it("renders topic headings as H3 under the Summary heading", () => {
		const block = renderManagedBlock(withSummary("## Roadmap\n\nShip it.\n\n## Risks\n\nNone."), optionsOff);
		expect(block).toContain("## Summary\n\n### Roadmap\n\nShip it.\n\n### Risks\n\nNone.");
		expect(block).not.toMatch(/^## (Roadmap|Risks)$/m);
	});

	it("moves H1 and H2 headings down together so nesting is kept", () => {
		expect(demoteSummaryHeadings("# Plan\n\n## Scope\n\n### Detail")).toBe("### Plan\n\n#### Scope\n\n##### Detail");
	});

	it("leaves headings that are already H3 or deeper alone", () => {
		const markdown = "### Done\n\n#### Notes";
		expect(demoteSummaryHeadings(markdown)).toBe(markdown);
	});

	it("caps headings at H6 and ignores hashes in code fences and plain text", () => {
		expect(demoteSummaryHeadings("## A\n\n###### Deep")).toBe("### A\n\n###### Deep");
		const fenced = "## Topic\n\n```\n# not a heading\n```\n\nIssue #5 and #hashtag stay.";
		expect(demoteSummaryHeadings(fenced)).toBe("### Topic\n\n```\n# not a heading\n```\n\nIssue #5 and #hashtag stay.");
	});

	it("applies to the summary used for the mind map as well", () => {
		expect(extractSummaryMarkdown(withSummary("## Budget\n\nTwo quotes."))).toBe("### Budget\n\nTwo quotes.");
	});
});
