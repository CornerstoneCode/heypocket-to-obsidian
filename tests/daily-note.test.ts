import { describe, expect, it } from "vitest";
import {
	appendDailyNoteLink,
	dailyNoteFilePath,
	formatDailyNoteName,
	normalizeDailyHeading,
	resolveDailyNoteLocation,
} from "../src/core";

const heading = "## Conversations";
const note = "HeyPocket/2026-02-17 Team Standup.md";
const title = "Team Standup";

describe("daily note location", () => {
	it("uses the vault root and YYYY-MM-DD when nothing else is configured", () => {
		expect(resolveDailyNoteLocation({ folderOverride: "" })).toEqual({ folder: "", format: "YYYY-MM-DD" });
		expect(dailyNoteFilePath("2026-02-17", "", "YYYY-MM-DD")).toBe("2026-02-17.md");
	});

	it("prefers the folder override and still uses the core plugin format", () => {
		expect(
			resolveDailyNoteLocation({
				folderOverride: "Journal",
				coreFolder: "Daily",
				coreFormat: "YYYY/MM/DD",
			}),
		).toEqual({ folder: "Journal", format: "YYYY/MM/DD" });
		expect(dailyNoteFilePath("2026-02-17", "Journal", "YYYY/MM/DD")).toBe("Journal/2026/02/17.md");
	});

	it("reads the core folder when the override is blank", () => {
		const location = resolveDailyNoteLocation({
			folderOverride: "  ",
			coreFolder: "Daily Notes",
			coreFormat: "YYYY-MM-DD",
		});
		expect(location).toEqual({ folder: "Daily Notes", format: "YYYY-MM-DD" });
		expect(dailyNoteFilePath("2026-02-17", location.folder, location.format)).toBe("Daily Notes/2026-02-17.md");
	});

	it("renders month and weekday tokens", () => {
		expect(formatDailyNoteName("2026-02-17", "YYYY-MMMM-DD dddd")).toBe("2026-February-17 Tuesday");
	});
});

describe("daily note links", () => {
	it("creates the heading and one link in an empty note", () => {
		const next = appendDailyNoteLink("", heading, note, title);
		expect(next).toBe("## Conversations\n\n- [[HeyPocket/2026-02-17 Team Standup|Team Standup]]\n");
	});

	it("appends under the heading without copying the link", () => {
		const first = appendDailyNoteLink("User thought.\n", heading, note, title);
		const second = appendDailyNoteLink(first, heading, note, title);
		expect(second).toBe(first);
		expect(second.match(/\[\[HeyPocket\/2026-02-17 Team Standup\|Team Standup\]\]/g)).toHaveLength(1);
		expect(second.startsWith("User thought.")).toBe(true);
	});

	it("does not add a second link when the note is already linked somewhere else", () => {
		const content = "See [[HeyPocket/2026-02-17 Team Standup|Standup]] in the morning.\n";
		expect(appendDailyNoteLink(content, heading, note, title)).toBe(content);
	});

	it("adds a new recording under the heading and leaves the next section alone", () => {
		const content = ["## Conversations", "", "- [[HeyPocket/Old|Old]]", "", "## Plans", "", "Keep this.", ""].join(
			"\n",
		);
		const next = appendDailyNoteLink(content, heading, note, title);
		expect(next).toContain("- [[HeyPocket/Old|Old]]\n- [[HeyPocket/2026-02-17 Team Standup|Team Standup]]");
		expect(next).toContain("## Plans\n\nKeep this.");
		expect(next.indexOf("Team Standup")).toBeLessThan(next.indexOf("## Plans"));
	});

	it("keeps Windows newlines", () => {
		const content = "## Conversations\r\n\r\n- [[Other/Note|Other]]\r\n";
		const next = appendDailyNoteLink(content, heading, note, title);
		expect(next).toContain("\r\n- [[HeyPocket/2026-02-17 Team Standup|Team Standup]]\r\n");
		expect(next.replaceAll("\r\n", "")).not.toContain("\n");
	});

	it("accepts a heading written without hashes", () => {
		expect(normalizeDailyHeading("Conversations")).toBe("## Conversations");
		const next = appendDailyNoteLink("", "Conversations", note, title);
		expect(next.startsWith("## Conversations\n")).toBe(true);
	});
});
