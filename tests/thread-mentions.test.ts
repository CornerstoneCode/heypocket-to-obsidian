import { describe, expect, it } from "vitest";
import { buildLinkContext, extractThreadCandidates, linksForNote, selectThreads, type MindMapEntry } from "../src/core";

function entry(id: string, title: string, topics: string[], extra: Partial<MindMapEntry> = {}): MindMapEntry {
	return { id, path: "HeyPocket/" + id + ".md", title, people: [], topics, tags: [], ...extra };
}

describe("sentence-opening mentions", () => {
	it("keeps a name that opens a sentence out of the candidates but returns it as a mention", () => {
		const result = extractThreadCandidates("Weekly sync", "Orion beta prep is on track. The team reviewed the Kestrel roadmap.");
		expect(result.terms).toEqual(["Kestrel"]);
		expect(result.mentions).toContain("Orion");
	});

	it("links a meeting to a thread through a mention, but a mention never starts a thread", () => {
		const entries = [
			entry("a", "Kickoff", ["Orion"]),
			entry("b", "Review", ["Orion"]),
			entry("c", "Status", ["Orion"]),
			entry("d", "Weekly sync", [], { mentions: ["Orion", "Cursor"] }),
			entry("e", "Retro", [], { mentions: ["Cursor"] }),
			entry("f", "Retro 2", [], { mentions: ["Cursor"] }),
		];
		const { context, entries: resolved } = buildLinkContext(entries, { threadRules: { minRecordings: 3, maxThreads: 15, ignoreTerms: [] } });
		expect(context.threads.ordered).toEqual(["Orion"]);
		expect(resolved.find((item) => item.id === "d")?.topics).toEqual(["Orion"]);
		expect(linksForNote({ people: [], topics: [], tags: [], mentions: ["Orion"] }, context).topics).toEqual(["Orion"]);
	});
});

describe("background names and meeting titles", () => {
	const many = (count: number, term: string, title: (index: number) => string) =>
		Array.from({ length: count }, (_, index) => ({ id: term + index, title: title(index), topics: [term] }));

	it("treats a name in most meetings as background unless meetings are named after it", () => {
		const filler = Array.from({ length: 4 }, (_, index) => ({ id: "x" + index, title: "Other " + index, topics: [] as string[] }));
		const company = [...many(8, "Acme", (index) => "Weekly " + index), ...filler];
		expect(selectThreads(company, { minRecordings: 3, maxThreads: 15, ignoreTerms: [] }).ordered).toEqual([]);
		const project = [...many(8, "Orion", (index) => (index < 2 ? "Orion review " + index : "Weekly " + index)), ...filler];
		expect(selectThreads(project, { minRecordings: 3, maxThreads: 15, ignoreTerms: [] }).ordered).toEqual(["Orion"]);
	});

	it("does not treat a name as a person when meetings are named after it", () => {
		const sources = [
			{ id: "1", title: "Nimbus discovery call", topics: ["Nimbus"], personHints: ["nimbus"] },
			{ id: "2", title: "Nimbus pilot scoping", topics: ["Nimbus"], personHints: ["nimbus"] },
			{ id: "3", title: "Pilot kickoff", topics: ["Nimbus"] },
		];
		expect(selectThreads(sources, { minRecordings: 3, maxThreads: 15, ignoreTerms: [] }).ordered).toEqual(["Nimbus"]);
		const person = sources.map((source) => ({ ...source, title: "Weekly" }));
		expect(selectThreads(person, { minRecordings: 3, maxThreads: 15, ignoreTerms: [] }).ordered).toEqual([]);
	});
});
