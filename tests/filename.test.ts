import { describe, expect, it } from "vitest";
import { allocatePath, notePath, renderFilename, sanitizeFilename } from "../src/core";

describe("filename sanitization", () => {
	it("removes characters that are illegal in file names", () => {
		expect(sanitizeFilename('Q1 / Plan: "beta"')).toBe("Q1 Plan beta");
		expect(sanitizeFilename("a<b>c|d?e*f")).toBe("a b c d e f");
		expect(sanitizeFilename("hello.")).toBe("hello");
		expect(sanitizeFilename("   ")).toBe("Untitled");
		expect(sanitizeFilename("...")).toBe("Untitled");
	});

	it("avoids Windows reserved device names", () => {
		expect(sanitizeFilename("CON")).toBe("_CON");
		expect(sanitizeFilename("com1")).toBe("_com1");
		expect(sanitizeFilename("nul")).toBe("_nul");
		expect(sanitizeFilename("Note.com1")).toBe("Note.com1");
	});

	it("caps very long names", () => {
		expect(sanitizeFilename("a".repeat(200))).toHaveLength(120);
	});

	it("renders the default pattern from the UTC recording timestamp", () => {
		expect(
			renderFilename("YYYY-MM-DD Title", {
				title: "Roadmap",
				iso: "2026-02-17T15:02:00.000Z",
			}),
		).toBe("2026-02-17 Roadmap");
		expect(
			renderFilename("YYYY-MM-DD HH-mm Title", {
				title: "A/B: test",
				iso: "2026-02-17T15:02:00.000Z",
			}),
		).toBe("2026-02-17 15-02 A B test");
	});

	it("keeps the folder inside the vault", () => {
		expect(notePath("HeyPocket", "2026-02-17 Roadmap")).toBe("HeyPocket/2026-02-17 Roadmap.md");
		expect(notePath("../HeyPocket", "Note")).toBe("HeyPocket/Note.md");
		expect(notePath("HeyPocket\\Work", "Note")).toBe("HeyPocket/Work/Note.md");
		expect(notePath("HeyPocket/../Other", "Note")).toBe("HeyPocket/Other/Note.md");
	});

	it("adds a suffix when the path is already taken", () => {
		const path = allocatePath("HeyPocket", "2026-02-17 Roadmap", "rec_abc123", (candidate) =>
			candidate === "HeyPocket/2026-02-17 Roadmap.md",
		);
		expect(path).toBe("HeyPocket/2026-02-17 Roadmap-rec_abc123.md");
	});
});
