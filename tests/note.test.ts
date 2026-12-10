import { describe, expect, it } from "vitest";
import {
	extractSummaryMarkdown,
	formatActionItem,
	renderManagedBlock,
	renderNewNote,
	selectSummarization,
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
		expect(note).toContain("## Key Decisions");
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
		expect(note).toContain("**SPEAKER_01:** Sounds good.");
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
