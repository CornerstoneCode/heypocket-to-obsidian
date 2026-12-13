import { describe, expect, it } from "vitest";
import { NoteIndex } from "../src/core";

describe("NoteIndex", () => {
	it("round trips through plain data and ignores junk", () => {
		const index = new NoteIndex();
		index.set("rec_a", "HeyPocket/a.md");
		index.set(" rec_b ", "Archive/b.md");
		const copy = new NoteIndex(JSON.parse(JSON.stringify(index.toJSON())));
		expect(copy.toJSON()).toEqual({ rec_a: "HeyPocket/a.md", rec_b: "Archive/b.md" });
		for (const junk of [null, undefined, "text", 5, ["x"], { "": "a.md", rec_n: 4, rec_e: "" }]) {
			expect(new NoteIndex(junk).size).toBe(0);
		}
	});

	it("follows a renamed or moved file", () => {
		const index = new NoteIndex({ rec_a: "HeyPocket/a.md", rec_b: "HeyPocket/b.md" });
		index.markSaved();
		index.rename("HeyPocket/a.md", "Archive/a.md");
		expect(index.get("rec_a")).toBe("Archive/a.md");
		expect(index.get("rec_b")).toBe("HeyPocket/b.md");
		expect(index.needsSave).toBe(true);
	});

	it("follows a renamed folder and does not touch a folder with a similar prefix", () => {
		const index = new NoteIndex({ rec_a: "HeyPocket/2026/a.md", rec_b: "HeyPocket Old/b.md" });
		index.rename("HeyPocket", "Voice");
		expect(index.get("rec_a")).toBe("Voice/2026/a.md");
		expect(index.get("rec_b")).toBe("HeyPocket Old/b.md");
	});

	it("drops entries for a deleted file or folder", () => {
		const index = new NoteIndex({ rec_a: "HeyPocket/a.md", rec_b: "HeyPocket/sub/b.md", rec_c: "Other/c.md" });
		index.removePath("HeyPocket/a.md");
		expect(index.get("rec_a")).toBeUndefined();
		index.removePath("HeyPocket");
		expect(index.get("rec_b")).toBeUndefined();
		expect(index.get("rec_c")).toBe("Other/c.md");
	});

	it("only asks to be saved when something changed", () => {
		const index = new NoteIndex({ rec_a: "HeyPocket/a.md" });
		expect(index.needsSave).toBe(false);
		index.set("rec_a", "HeyPocket/a.md");
		index.rename("Nowhere", "Elsewhere");
		index.removePath("Nowhere");
		index.delete("rec_missing");
		expect(index.needsSave).toBe(false);
		index.set("rec_b", "HeyPocket/b.md");
		expect(index.needsSave).toBe(true);
		index.markSaved();
		expect(index.needsSave).toBe(false);
	});
});
