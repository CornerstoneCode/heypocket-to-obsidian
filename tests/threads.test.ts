import { describe, expect, it } from "vitest";
import {
	DEFAULT_THREAD_RULES,
	applyThreadSelection,
	extractThreadCandidates,
	normalizeThreadRules,
	parseIgnoreTerms,
	selectThreads,
	threadKey,
	type ThreadSource,
} from "../src/core";

function source(id: string, topics: string[], recordedAt = "2026-11-01", personHints: string[] = []): ThreadSource {
	return { id, topics, recordedAt, personHints };
}

describe("thread candidates", () => {
	it("takes capitalized names, acronyms, and CamelCase from the summary body", () => {
		const summary = [
			"## Project Updates",
			"",
			"- The team reviewed the Orion rollout with the Northwind CRM group.",
			"- Next step is the HelioSync migration before the QBR.",
			"### Decision Log",
			"- Orion waits for the Kestrel API cutover.",
		].join("\n");
		const { terms } = extractThreadCandidates("Weekly sync", summary);
		expect(terms).toContain("Orion");
		expect(terms).toContain("HelioSync");
		expect(terms.some((term) => term.startsWith("Northwind"))).toBe(true);
		expect(terms.some((term) => term.startsWith("Kestrel"))).toBe(true);
		for (const label of ["Project Updates", "Decision Log", "Weekly", "Next", "The"]) expect(terms).not.toContain(label);
	});

	it("skips sentence starters and generic words", () => {
		const { terms } = extractThreadCandidates("Notes", "Overall the meeting went well. Action items were reviewed. Everyone agreed.");
		expect(terms).toEqual([]);
	});

	it("keeps only distinctive names from the title", () => {
		const { terms } = extractThreadCandidates("HelioSync Weekly Planning", "Short summary.");
		expect(terms).toContain("HelioSync");
		expect(terms).not.toContain("Weekly");
		expect(terms).not.toContain("Planning");
	});

	it("flags a single name used like a person as a person hint, not a thread", () => {
		const { terms, personHints } = extractThreadCandidates("Sync", "Ask Priya to send the deck. Then ping Priya about the budget.");
		expect(terms).not.toContain("Priya");
		expect(personHints).toContain("priya");
	});

	it("normalizes keys for case, possessives, and plurals", () => {
		expect(threadKey("Orion's")).toBe(threadKey("orion"));
		expect(threadKey("APIs")).toBe(threadKey("API"));
		expect(threadKey("Kestrel Integrations")).toBe(threadKey("kestrel integration"));
	});
});

describe("thread selection", () => {
	const sources = [
		source("r1", ["Orion", "Kestrel"], "2026-11-01"),
		source("r2", ["Orion", "Kestrel"], "2026-11-03"),
		source("r3", ["Orion", "Atlas"], "2026-11-05"),
		source("r4", ["Kestrel", "Atlas"], "2026-11-07"),
		source("r5", ["Atlas", "Nimbus"], "2026-11-09"),
	];

	it("keeps names that recur in enough meetings, ranked by meetings then recency", () => {
		const selection = selectThreads(sources, { minRecordings: 3, maxThreads: 15, ignoreTerms: [] });
		expect(selection.ordered).toEqual(["Atlas", "Kestrel", "Orion"]);
		expect(applyThreadSelection(["Nimbus", "Orion"], selection)).toEqual(["Orion"]);
	});

	it("caps the number of threads and honors ignore terms", () => {
		const capped = selectThreads(sources, { minRecordings: 1, maxThreads: 2, ignoreTerms: [] });
		expect(capped.ordered).toHaveLength(2);
		const ignored = selectThreads(sources, { minRecordings: 3, maxThreads: 15, ignoreTerms: parseIgnoreTerms("atlas, Kestrel\nnothing") });
		expect(ignored.ordered).toEqual(["Orion"]);
	});

	it("never names a thread after a person", () => {
		const selection = selectThreads(sources, { minRecordings: 3, maxThreads: 15, ignoreTerms: [] }, ["Kestrel Lane"]);
		expect(selection.ordered).not.toContain("Kestrel");
	});

	it("drops a name that most meetings use as a person", () => {
		const hinted = [
			source("h1", ["Rowan"], "2026-11-01", []),
			source("h2", [], "2026-11-02", ["Rowan"]),
			source("h3", [], "2026-11-03", ["Rowan"]),
			source("h4", ["Rowan"], "2026-11-04", []),
			source("h5", ["Rowan"], "2026-11-05", []),
		];
		expect(selectThreads(hinted, { minRecordings: 3, maxThreads: 15, ignoreTerms: [] }).ordered).toEqual([]);
	});

	it("leaves out a name that appears in almost every meeting of a large vault", () => {
		const many = Array.from({ length: 12 }, (_, index) => source(`s${index}`, index < 10 ? ["Acme", "Orion"] : ["Acme"]));
		const selection = selectThreads(many, { minRecordings: 3, maxThreads: 15, ignoreTerms: [] });
		expect(selection.ordered).not.toContain("Acme");
	});

	it("folds a longer name into the shorter name it contains", () => {
		const folded = selectThreads(
			[source("a", ["Orion", "Orion Rollout"]), source("b", ["Orion", "Orion Rollout"]), source("c", ["Orion"])],
			{ minRecordings: 2, maxThreads: 15, ignoreTerms: [] },
		);
		expect(folded.ordered).toEqual(["Orion"]);
		expect(applyThreadSelection(["Orion Rollout"], folded)).toEqual(["Orion"]);
	});

	it("is deterministic regardless of input order", () => {
		const forward = selectThreads(sources, DEFAULT_THREAD_RULES);
		const backward = selectThreads([...sources].reverse(), DEFAULT_THREAD_RULES);
		expect(backward.ordered).toEqual(forward.ordered);
	});

	it("normalizes rule values from settings", () => {
		expect(normalizeThreadRules({ minRecordings: 0, maxThreads: -2 })).toEqual(DEFAULT_THREAD_RULES);
		expect(normalizeThreadRules({ minRecordings: 4.7, maxThreads: 9, ignoreTerms: ["x"] })).toEqual({ minRecordings: 4, maxThreads: 9, ignoreTerms: ["x"] });
	});
});
