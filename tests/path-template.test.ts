import { describe, expect, it } from "vitest";
import { filenamePatternToTemplate, planSync, renderNotePathTemplate } from "../src/core";
import { teamStandupRecording } from "./fixtures";

describe("note path template", () => {
	it("renders date, title, and nested folders", () => {
		expect(
			renderNotePathTemplate("HeyPocket", "{{year}}/{{month}}/{{date}} {{title}}", {
				title: "Team Standup",
				iso: "2026-02-17T15:02:00.000Z",
				id: "rec_abc123",
			}),
		).toBe("HeyPocket/2026/02/2026-02-17 Team Standup.md");
	});

	it("sanitizes the title before it can create a folder", () => {
		expect(
			renderNotePathTemplate("Notes", "{{date}} {{title}}", {
				title: "A/B: test",
				iso: "2026-02-17T15:02:00.000Z",
				id: "rec_1",
			}),
		).toBe("Notes/2026-02-17 A B test.md");
	});

	it("drops parent segments and uses the id token", () => {
		expect(
			renderNotePathTemplate("../Vault", "{{id}}", {
				title: "Ignored",
				iso: "2026-02-17T00:00:00.000Z",
				id: "rec/abc",
			}),
		).toBe("Vault/rec abc.md");
	});

	it("uses the template when planning a new note", () => {
		const plan = planSync({
			recordings: [teamStandupRecording()],
			existing: [],
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			notePathTemplate: "{{year}}/{{id}}",
			force: false,
		});
		expect(plan.creates.map((item) => item.path)).toEqual(["HeyPocket/2026/rec_abc123.md"]);
	});

	it("migrates the older filename pattern", () => {
		expect(filenamePatternToTemplate("YYYY-MM-DD Title")).toBe("{{date}} {{title}}");
		expect(filenamePatternToTemplate("YYYY/MM/DD HH-mm Title")).toBe(
			"{{year}}/{{month}}/{{day}} {{hour}}-{{minute}} {{title}}",
		);
	});
});
