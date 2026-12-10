import { describe, expect, it } from "vitest";
import { mergeNote, renderNewNote } from "../src/core";
import { teamStandupRecording } from "./fixtures";

const options = { includeTranscript: false, includeActionItems: true };

describe("managed block merge", () => {
	it("replaces the managed block and owned keys without touching the rest", () => {
		const existing = [
			"---",
			"aliases:",
			'  - "Standup: weekly"',
			"cssclasses: [keep]",
			'title: "Old title"',
			'date: "2020-01-01"',
			"duration: 1",
			"tags:",
			'  - "heypocket"',
			'  - "personal"',
			'heypocket_id: "rec_abc123"',
			'heypocket_updated: "2020-01-01T00:00:00.000Z"',
			"source: heypocket",
			"---",
			"",
			"Notes before.",
			"",
			"<!-- heypocket:start -->",
			"## Summary",
			"",
			"Old summary",
			"<!-- heypocket:end -->",
			"",
			"Notes after.",
			"- [ ] My own task",
			"",
		].join("\n");

		const merged = mergeNote(existing, teamStandupRecording(), options);

		expect(merged).toContain('aliases:\n  - "Standup: weekly"');
		expect(merged).toContain("cssclasses: [keep]");
		expect(merged).toContain("Notes before.");
		expect(merged).toContain("Notes after.\n- [ ] My own task");
		expect(merged).not.toContain("Old summary");
		expect(merged).not.toContain("Old title");
		expect(merged).toContain("Ship the notes plugin.");
		expect(merged).toContain('  - "personal"');
		expect(merged).toContain('  - "meeting"');
		expect(merged).toContain('heypocket_updated: "2026-02-18T12:00:05.000Z"');
		expect(merged.match(/<!-- heypocket:start -->/g)).toHaveLength(1);
		expect(merged.match(/<!-- heypocket:end -->/g)).toHaveLength(1);

		const start = merged.indexOf("<!-- heypocket:start -->");
		const end = merged.indexOf("<!-- heypocket:end -->");
		expect(merged.slice(0, start)).toContain("Notes before.");
		expect(merged.slice(end)).toContain("Notes after.");
	});

	it("inserts a managed block when the note does not have one", () => {
		const existing = ['---', 'aliases:', '  - "Keep me"', "---", "My own note.", ""].join("\n");
		const merged = mergeNote(existing, teamStandupRecording(), options);
		expect(merged).toContain('aliases:\n  - "Keep me"');
		expect(merged).toContain("My own note.");
		expect(merged.indexOf("<!-- heypocket:start -->")).toBeLessThan(merged.indexOf("My own note."));
	});

	it("is stable when the same recording is merged twice", () => {
		const recording = teamStandupRecording();
		const created = renderNewNote(recording, options);
		const once = mergeNote(created, recording, options);
		const twice = mergeNote(once, recording, options);
		expect(once).toBe(created);
		expect(twice).toBe(once);
	});

	it("preserves CRLF outside the managed block", () => {
		const existing = "---\r\naliases:\r\n  - Keep\r\n---\r\n\r\nBefore\r\n\r\n<!-- heypocket:start -->\r\nOld\r\n<!-- heypocket:end -->\r\n\r\nAfter\r\n";
		const merged = mergeNote(existing, teamStandupRecording(), options);
		expect(merged).toContain("aliases:\r\n  - Keep");
		expect(merged).toContain("\r\n\r\nBefore\r\n\r\n");
		expect(merged).toContain("\r\n\r\nAfter\r\n");
		expect(merged).toContain("Ship the notes plugin.");
	});
});
