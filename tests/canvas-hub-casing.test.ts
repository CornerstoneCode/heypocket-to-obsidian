import { describe, expect, it } from "vitest";
import {
	buildMindMapCanvas,
	mindMapEntryFromRecording,
	planMindMapFiles,
	type CanvasDocument,
	type CanvasFileNode,
	type MindMapEntry,
	type Recording,
} from "../src/core";
import { teamStandupRecording } from "./fixtures";

const folder = "HeyPocket/Mind Map";

function entry(partial: Partial<MindMapEntry> & Pick<MindMapEntry, "id" | "path">): MindMapEntry {
	return { title: partial.id, recordedAt: "2026-05-01", people: [], topics: [], tags: [], ...partial };
}

function plan(entries: MindMapEntry[], existingPaths: string[] = []) {
	return planMindMapFiles({ entries, folder, graphLinks: true, canvas: true, maxRecordings: 40, existingPaths });
}

function canvasOf(result: ReturnType<typeof plan>): CanvasDocument {
	return JSON.parse(result.canvasBody ?? "{}") as CanvasDocument;
}

/** Hub files the plan creates or refreshes, with the exact casing it uses. */
function hubPaths(result: ReturnType<typeof plan>): Set<string> {
	return new Set([...result.hubs, ...result.hubRefreshes, ...result.profileNotes].map((hub) => hub.path));
}

function hubFileNodes(canvas: CanvasDocument, recordingPaths: string[]): string[] {
	return canvas.nodes
		.filter((node): node is CanvasFileNode => node.type === "file" && !recordingPaths.includes(node.file))
		.map((node) => node.file);
}

describe("Canvas file nodes match the planned hub files exactly", () => {
	const recordingPaths = ["HeyPocket/A.md", "HeyPocket/B.md"];
	const entries = (): MindMapEntry[] => [
		entry({
			id: "a",
			path: "HeyPocket/A.md",
			recordedAt: "2026-05-02",
			people: ["jane doe", "Pat"],
			topics: ["XYZ Plan", "Api Performance"],
			tags: ["Work"],
		}),
		entry({
			id: "b",
			path: "HeyPocket/B.md",
			recordedAt: "2026-05-01",
			people: ["Jane Doe", "pat"],
			topics: ["Xyz Plan", "API Performance"],
			tags: ["work"],
		}),
	];

	it("uses one spelling per hub in both entry orders, and every node names a planned file", () => {
		for (const ordered of [entries(), [...entries()].reverse()]) {
			const result = plan(ordered);
			const planned = hubPaths(result);
			const nodes = hubFileNodes(canvasOf(result), recordingPaths);
			expect(nodes.length).toBe(5);
			for (const file of nodes) expect(planned.has(file)).toBe(true);
			expect(new Set(nodes).size).toBe(nodes.length);
		}
	});

	it("plans and draws the same files whichever recording comes first", () => {
		const forward = plan(entries());
		const backward = plan([...entries()].reverse());
		expect([...hubPaths(forward)].sort()).toEqual([...hubPaths(backward)].sort());
		expect(forward.canvasBody).toBe(backward.canvasBody);
		expect(forward.hubs.length).toBe(5);
	});

	it("creates one hub for API Performance and Api Performance", () => {
		const result = plan([
			entry({ id: "a", path: "HeyPocket/A.md", topics: ["API Performance"] }),
			entry({ id: "b", path: "HeyPocket/B.md", topics: ["Api Performance"] }),
		]);
		expect(result.hubs.map((hub) => hub.path)).toEqual(["HeyPocket/Mind Map/Topics/API Performance.md"]);
		const nodes = hubFileNodes(canvasOf(result), recordingPaths);
		expect(nodes).toEqual(["HeyPocket/Mind Map/Topics/API Performance.md"]);
	});

	it("follows the casing of a hub that already exists in the vault", () => {
		const existing = ["HeyPocket/Mind Map/Topics/Xyz Plan.md", "HeyPocket/Mind Map/Tags/work.md"];
		const result = plan(entries(), existing);
		expect(result.hubs.map((hub) => hub.path)).not.toContain("HeyPocket/Mind Map/Topics/XYZ Plan.md");
		expect(result.hubRefreshes.map((hub) => hub.path)).toContain("HeyPocket/Mind Map/Topics/Xyz Plan.md");
		const nodes = hubFileNodes(canvasOf(result), recordingPaths);
		expect(nodes).toContain("HeyPocket/Mind Map/Topics/Xyz Plan.md");
		expect(nodes).toContain("HeyPocket/Mind Map/Tags/work.md");
		expect(nodes).not.toContain("HeyPocket/Mind Map/Topics/XYZ Plan.md");
		expect(nodes).not.toContain("HeyPocket/Mind Map/Tags/Work.md");
	});

	it("draws nodes for headings that two real summaries cased differently", () => {
		const summary = (markdown: string): Recording["summarizations"] => ({
			sum: { processingStatus: "completed", updatedAt: "2026-05-04T00:00:00.000Z", v2: { summary: { markdown } } },
		});
		const first: Recording = teamStandupRecording({ id: "rec_1", tags: [{ name: "Ops" }], summarizations: summary("## GDPR Review\n\nDone.") });
		const second: Recording = teamStandupRecording({ id: "rec_2", tags: [{ name: "ops" }], summarizations: summary("## Gdpr review\n\nDone.") });
		const built = [first, second].map((recording, index) =>
			mindMapEntryFromRecording(recording, `HeyPocket/R${index}.md`, { includeActionItems: false }),
		);
		for (const ordered of [built, [...built].reverse()]) {
			const result = plan(ordered);
			const planned = hubPaths(result);
			for (const file of hubFileNodes(canvasOf(result), ["HeyPocket/R0.md", "HeyPocket/R1.md"])) {
				expect(planned.has(file)).toBe(true);
			}
		}
	});

	it("keeps text nodes readable when hub files are off", () => {
		const canvas = buildMindMapCanvas(entries(), { folder, maxRecordings: 40, hubFiles: false });
		expect(canvas.nodes.filter((node) => node.type === "text").length).toBeGreaterThan(0);
		expect(canvas.nodes.filter((node): node is CanvasFileNode => node.type === "file").map((node) => node.file).sort()).toEqual(recordingPaths);
	});
});
