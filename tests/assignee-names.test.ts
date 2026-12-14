import { describe, expect, it } from "vitest";
import { buildLinkContext, buildPeopleContext, resolvePersonName, withActionAssignee, type MindMapEntry } from "../src/core";

const entries: MindMapEntry[] = [
	{ id: "a", path: "HeyPocket/a.md", title: "a", people: ["Maya Lin", "Jordan Brooks"], topics: [], tags: [] },
	{ id: "b", path: "HeyPocket/b.md", title: "b", people: ["Maya", "Jordan Brooks"], topics: [], tags: [], actionItems: ["Document the field mapping (Maya, due 2026-11-19)"] },
];

describe("action item assignee names", () => {
	const people = buildPeopleContext(entries, "Jordan Brooks");

	it("turns a first name into the one full name and keeps you", () => {
		expect(resolvePersonName("Maya", people)).toBe("Maya Lin");
		expect(resolvePersonName("Jordan", people)).toBe("Jordan Brooks");
		expect(resolvePersonName("Jordan Brooks", people)).toBe("Jordan Brooks");
		expect(resolvePersonName("Sam", people)).toBe("Sam");
	});

	it("rewrites only the assignee in the trailing parentheses", () => {
		expect(withActionAssignee("Ask Maya (Maya, due 2026-11-19)", "Maya", "Maya Lin")).toBe("Ask Maya (Maya Lin, due 2026-11-19)");
		expect(withActionAssignee("Ship it (Maya) \u{1F4C5} 2026-11-19", "Maya", "Maya Lin")).toBe("Ship it (Maya Lin) \u{1F4C5} 2026-11-19");
		expect(withActionAssignee("Ship it (due 2026-11-19)", "Maya", "Maya Lin")).toBe("Ship it (due 2026-11-19)");
	});

	it("uses the full name in the entries the hubs read", () => {
		const { entries: resolved } = buildLinkContext(entries, { ownerName: "Jordan Brooks" });
		expect(resolved.find((entry) => entry.id === "b")?.actionItems).toEqual(["Document the field mapping (Maya Lin, due 2026-11-19)"]);
	});
});
