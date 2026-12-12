import { describe, expect, it } from "vitest";
import { BASES_FILE_NAME, DURATION_FORMULA, UPDATED_FORMULA, joinVaultPath, renderRecordingsBase } from "../src/core";

describe("Obsidian Bases view", () => {
	it("filters on source and lists the recording properties", () => {
		const yaml = renderRecordingsBase();
		expect(yaml).toContain('source == "heypocket"');
		expect(yaml).toContain("!heypocket_id.isEmpty()");
		expect(yaml).toContain("name: All Recordings");
		expect(yaml).toContain("name: Recordings with Tags");
		expect(yaml).toContain("property: date");
		expect(yaml).toContain("direction: DESC");
		for (const column of ["file.name", "date", "formula.duration_label", "tags", "formula.updated_label"]) {
			expect(yaml).toContain(`- ${column}`);
		}
		expect(yaml).toContain("note.date:\n    displayName: Date");
		expect(yaml).toContain("formula.duration_label:\n    displayName: Duration");
		expect(yaml).toContain("note.tags:\n    displayName: Tags");
		expect(yaml).toContain("formula.updated_label:\n    displayName: Updated");
		expect(yaml).toContain("file.name:\n    displayName: Name");
		expect(yaml).not.toMatch(/^ {2}date:/m);
		expect(yaml).not.toMatch(/^ {2}duration:/m);
		expect(yaml).not.toMatch(/^ {2}tags:/m);
		expect(yaml).not.toMatch(/^ {2}heypocket_updated:/m);
		expect(yaml).toContain('list(tags).filter(value != "heypocket").length > 0');
		expect(yaml.trimEnd().endsWith("direction: DESC")).toBe(true);
	});

	it("shows duration and updated through formulas", () => {
		const yaml = renderRecordingsBase();
		expect(yaml).toContain("formulas:\n  duration_label: '" + DURATION_FORMULA + "'\n  updated_label: '" + UPDATED_FORMULA + "'\nproperties:");
		expect(yaml).toContain("formula.duration_label:\n    displayName: Duration");
		expect(yaml).toContain("formula.updated_label:\n    displayName: Updated");
		expect(yaml.split("      - formula.duration_label").length - 1).toBe(2);
		expect(yaml.split("      - formula.updated_label").length - 1).toBe(2);
		expect(yaml).not.toMatch(/^ {6}- duration$/m);
		expect(yaml).not.toMatch(/^ {6}- heypocket_updated$/m);
	});

	it("keeps the formulas to documented Bases syntax inside single quoted YAML", () => {
		for (const formula of [DURATION_FORMULA, UPDATED_FORMULA]) {
			expect(formula).not.toContain("'");
			expect(formula).not.toMatch(/[\u2013\u2014]/);
			expect(formula.split("(").length).toBe(formula.split(")").length);
		}
		expect(DURATION_FORMULA).toContain('duration.floor().toString() + "s"');
		expect(DURATION_FORMULA).toContain('(duration / 60).floor().toString() + "m"');
		expect(DURATION_FORMULA).toContain("(duration % 3600)");
		expect(UPDATED_FORMULA).toContain("heypocket_updated.slice(0, 10)");
	});

	it("places the base file in the notes folder", () => {
		expect(joinVaultPath("HeyPocket", BASES_FILE_NAME)).toBe("HeyPocket/HeyPocket Recordings.base");
		expect(joinVaultPath("../HeyPocket", BASES_FILE_NAME)).toBe("HeyPocket/HeyPocket Recordings.base");
	});
});
