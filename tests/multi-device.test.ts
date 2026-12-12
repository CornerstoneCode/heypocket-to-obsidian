import { describe, expect, it } from "vitest";
import {
	applyCompletedTasks,
	collectCompletedTasks,
	mergeNote,
	noteNeedsWrite,
	planSync,
	readNoteIdentity,
	renderNewNote,
	type NoteRenderOptions,
} from "../src/core";
import { teamStandupRecording } from "./fixtures";

const options: NoteRenderOptions = { includeTranscript: true, includeActionItems: true };

describe("note identity from file text", () => {
	it("reads quoted, plain, and single-quoted ids with LF or CRLF", () => {
		expect(readNoteIdentity('---\ntitle: "x"\nheypocket_id: "rec_1"\nheypocket_updated: "2026-01-01T00:00:00Z"\n---\nBody')).toEqual({
			heypocketId: "rec_1",
			heypocketUpdated: "2026-01-01T00:00:00Z",
		});
		expect(readNoteIdentity("---\r\nheypocket_id: rec_2\r\n---\r\n")).toEqual({ heypocketId: "rec_2", heypocketUpdated: null });
		expect(readNoteIdentity("---\nheypocket_id: 'rec_3'\n---\n")?.heypocketId).toBe("rec_3");
	});

	it("returns null for notes without frontmatter or without an id", () => {
		expect(readNoteIdentity("# Just a note")).toBeNull();
		expect(readNoteIdentity('---\nheypocket_id: ""\n---\n')).toBeNull();
		expect(readNoteIdentity("---\ntitle: x\n---\nheypocket_id: rec_9")).toBeNull();
	});

	it("matches the id a freshly rendered note carries", () => {
		const note = renderNewNote(teamStandupRecording(), options);
		expect(readNoteIdentity(note)).toEqual({ heypocketId: "rec_abc123", heypocketUpdated: "2026-02-18T12:00:05.000Z" });
	});
});

describe("completed tasks survive a sync", () => {
	it("collects checked tasks with spacing collapsed", () => {
		const done = collectCompletedTasks("- [x] One\n- [X]   Two  words\n- [ ] Open\n* [x] Star");
		expect([...done].sort()).toEqual(["One", "Star", "Two words"]);
	});

	it("checks matching open tasks and leaves the rest alone", () => {
		const block = "- [ ] One\n- [ ] Open\n  - [ ] Two words\nText - [ ] not a task";
		expect(applyCompletedTasks(block, new Set(["One", "Two words"]))).toBe(
			"- [x] One\n- [ ] Open\n  - [x] Two words\nText - [ ] not a task",
		);
		expect(applyCompletedTasks(block, new Set())).toBe(block);
	});

	it("keeps a task the user checked in Obsidian after Pocket still reports it open", () => {
		const recording = teamStandupRecording();
		const note = renderNewNote(recording, options).replace("- [ ] Draft the spec", "- [x] Draft the spec");
		const merged = mergeNote(note, recording, { ...options });
		expect(merged).toContain("- [x] Draft the spec (IN_PROGRESS)");
		expect(merged).toContain("- [ ] Ship v2 by Friday (due 2026-02-20)");
	});

	it("does not carry a checked task from outside the managed block into it", () => {
		const recording = teamStandupRecording();
		const note = `${renderNewNote(recording, options)}\n- [x] Ship v2 by Friday (due 2026-02-20)\n`;
		expect(mergeNote(note, recording, options)).toContain("- [ ] Ship v2 by Friday (due 2026-02-20)");
	});
});

describe("safe writes across devices", () => {
	it("reports no write for identical content", () => {
		expect(noteNeedsWrite("a", "a")).toBe(false);
		expect(noteNeedsWrite("a", "a\n")).toBe(true);
	});

	it("renders the same bytes for the same recording on every device", () => {
		const recording = teamStandupRecording();
		expect(renderNewNote(recording, options)).toBe(renderNewNote(structuredClone(recording), options));
	});

	it("is idempotent, so a repeat sync on another device writes nothing", () => {
		const recording = teamStandupRecording();
		const note = renderNewNote(recording, options);
		const merged = mergeNote(note, recording, options);
		expect(merged).toBe(note);
		expect(noteNeedsWrite(note, merged)).toBe(false);
		const crlf = note.replace(/\n/g, "\r\n");
		expect(mergeNote(crlf, recording, options)).toBe(crlf);
	});

	it("plans the same path for a new recording on two devices", () => {
		const input = {
			recordings: [teamStandupRecording()],
			existing: [],
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			notePathTemplate: "{{year}}/{{date}} {{title}}",
			force: false,
		};
		const deviceA = planSync(input).creates.map((item) => item.path);
		const deviceB = planSync(structuredClone(input)).creates.map((item) => item.path);
		expect(deviceA).toEqual(["HeyPocket/2026/2026-02-17 Team Standup.md"]);
		expect(deviceB).toEqual(deviceA);
	});

	it("updates the note a peer device created instead of planning a second copy", () => {
		const plan = planSync({
			recordings: [teamStandupRecording({ updated_at: "2026-02-19T00:00:00.000Z" })],
			existing: [{ path: "HeyPocket/2026-02-17 Team Standup.md", heypocketId: "rec_abc123", heypocketUpdated: "2026-02-18T12:00:05.000Z" }],
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			force: false,
		});
		expect(plan.creates).toEqual([]);
		expect(plan.updates.map((item) => item.path)).toEqual(["HeyPocket/2026-02-17 Team Standup.md"]);
	});
});
