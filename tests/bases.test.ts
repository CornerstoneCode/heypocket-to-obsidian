import { describe, expect, it } from "vitest";
import { BASES_FILE_NAME, joinVaultPath, renderRecordingsBase } from "../src/core";

describe("Obsidian Bases view", () => {
	it("filters on source and lists the recording properties", () => {
		const yaml = renderRecordingsBase();
		expect(yaml).toContain('source == "heypocket"');
		expect(yaml).toContain("!heypocket_id.isEmpty()");
		expect(yaml).toContain("name: All Recordings");
		expect(yaml).toContain("name: Recordings with Tags");
		expect(yaml).toContain("property: date");
		expect(yaml).toContain("direction: DESC");
		for (const column of ["file.name", "date", "duration", "tags", "heypocket_updated"]) {
			expect(yaml).toContain(`- ${column}`);
		}
		expect(yaml).toContain("note.date:\n    displayName: Date");
		expect(yaml).toContain("note.duration:\n    displayName: Duration");
		expect(yaml).toContain("note.tags:\n    displayName: Tags");
		expect(yaml).toContain("note.heypocket_updated:\n    displayName: Updated");
		expect(yaml).toContain("file.name:\n    displayName: Name");
		expect(yaml).not.toMatch(/^ {2}date:/m);
		expect(yaml).not.toMatch(/^ {2}duration:/m);
		expect(yaml).not.toMatch(/^ {2}tags:/m);
		expect(yaml).not.toMatch(/^ {2}heypocket_updated:/m);
		expect(yaml).toContain('list(tags).filter(value != "heypocket").length > 0');
		expect(yaml.trimEnd().endsWith("direction: DESC")).toBe(true);
	});

	it("places the base file in the notes folder", () => {
		expect(joinVaultPath("HeyPocket", BASES_FILE_NAME)).toBe("HeyPocket/HeyPocket Recordings.base");
		expect(joinVaultPath("../HeyPocket", BASES_FILE_NAME)).toBe("HeyPocket/HeyPocket Recordings.base");
	});
});
