import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => {
	class File {
		path = "";
		basename = "";
		name = "";
		get extension(): string {
			const dot = this.path.lastIndexOf(".");
			return dot < 0 ? "" : this.path.slice(dot + 1);
		}
	}
	class Folder {
		path = "";
		name = "";
		children: unknown[] = [];
	}
	class Notice {
		constructor(message: string) {
			void message;
		}
	}
	class Modal {
		constructor(public app: unknown) {}
	}
	class Setting {}
	return {
		Notice,
		Modal,
		Setting,
		TFile: File,
		TFolder: Folder,
		requireApiVersion: () => true,
		parseLinktext: (text: string) => {
			const hash = text.indexOf("#");
			return hash === -1 ? { path: text, subpath: "" } : { path: text.slice(0, hash), subpath: text.slice(hash) };
		},
		normalizePath: (path: string) => path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, ""),
	};
});

import {
	MAX_MAP_PEOPLE,
	MAX_MAP_PROJECTS,
	MAX_MAP_SERIES,
	NoteIndex,
	buildHeyPocketGraphColorGroups,
	buildOverviewTreeCanvas,
	buildRelationshipMapCanvas,
	computeStructuredHubMeta,
	mergeGraphColorGroups,
	renderOverviewTreeCanvas,
	renderRelationshipMapCanvas,
	renderStructuredHubBlock,
	renderStructuredHubNote,
	renderStructuredPeopleBase,
	renderStructuredThreadsBase,
	updateStructuredHubNote,
	type Detection,
	type MeetingRecord,
} from "../src/core";
import { applyStructuredMigration, planVisualWorkspaceUpgrade } from "../src/migration";
import { fakeVault } from "./helpers/fake-vault";

function sampleMeetings(): { meetings: MeetingRecord[]; detection: Detection } {
	const meetings: MeetingRecord[] = [
		{
			path: "HeyPocket/All data/Meetings/2026/2026-12/2026-12-01 0900 Daily Standup.md",
			id: "m1",
			title: "Daily Standup",
			date: "2026-12-01",
			when: "2026-12-01 09:00",
			attendees: ["Maya Lin", "Alex Rivera", "Samira Patel"],
			series: "Daily Standup",
			projects: [],
			tasks: [{ label: "Check CI", owner: "Alex Rivera", due: "2026-12-02", done: false }],
			decisions: [],
		},
		{
			path: "HeyPocket/All data/Meetings/2026/2026-12/2026-12-02 0900 Daily Standup.md",
			id: "m2",
			title: "Daily Standup",
			date: "2026-12-02",
			when: "2026-12-02 09:00",
			attendees: ["Maya Lin", "Alex Rivera", "Samira Patel"],
			series: "Daily Standup",
			projects: [],
			tasks: [],
			decisions: [],
		},
		{
			path: "HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff.md",
			id: "m3",
			title: "Orion kickoff",
			date: "2026-12-03",
			when: "2026-12-03 10:00",
			attendees: ["Maya Lin", "Samira Patel"],
			projects: ["Orion"],
			tasks: [{ label: "Finalize launch checklist", owner: "Samira Patel", due: "2026-12-05", done: false }],
			decisions: ["Ship beta on Dec 12"],
		},
		{
			path: "HeyPocket/All data/Meetings/2026/2026-12/2026-12-04 1000 Orion design review.md",
			id: "m4",
			title: "Orion design review",
			date: "2026-12-04",
			when: "2026-12-04 10:00",
			attendees: ["Maya Lin", "Alex Rivera", "Samira Patel"],
			projects: ["Orion"],
			tasks: [],
			decisions: ["Keep dark palette"],
		},
		{
			path: "HeyPocket/All data/Meetings/2026/2026-12/2026-12-05 1100 Kestrel API review.md",
			id: "m5",
			title: "Kestrel API review",
			date: "2026-12-05",
			when: "2026-12-05 11:00",
			attendees: ["Maya Lin", "Samira Patel"],
			projects: ["Kestrel"],
			tasks: [{ label: "Publish API schema", owner: "Samira Patel", due: "", done: false }],
			decisions: ["Use cursor pagination"],
		},
		{
			path: "HeyPocket/All data/Meetings/2026/2026-12/2026-12-06 1100 Kestrel incident review.md",
			id: "m6",
			title: "Kestrel incident review",
			date: "2026-12-06",
			when: "2026-12-06 11:00",
			attendees: ["Maya Lin", "Samira Patel"],
			projects: ["Kestrel"],
			tasks: [],
			decisions: [],
		},
	];
	const detection: Detection = {
		seriesById: new Map([
			["m1", "Daily Standup"],
			["m2", "Daily Standup"],
		]),
		projectsById: new Map([
			["m3", ["Orion"]],
			["m4", ["Orion"]],
			["m5", ["Kestrel"]],
			["m6", ["Kestrel"]],
		]),
		people: new Set(["Alex Rivera", "Samira Patel"]),
	};
	return { meetings, detection };
}

describe("visual workspace canvases", () => {
	it("builds a grouped Relationship Map with colored groups, shared-people bridges, and honest counts", () => {
		const { meetings, detection } = sampleMeetings();
		const doc = buildRelationshipMapCanvas({
			root: "HeyPocket",
			meetings,
			detection,
			aliases: [],
			ownerName: "Maya Lin",
		});
		const groups = doc.nodes.filter((n) => n.type === "group");
		expect(groups.map((g) => g.label)).toEqual(["PROJECTS AND CUSTOMERS", "KEY PEOPLE", "RECURRING SERIES"]);
		expect(groups.map((g) => g.color)).toEqual(["4", "6", "3"]);

		// Horizontal bridge between Kestrel and Orion shows shared key person Samira
		const bridge = doc.edges.find((e) => e.id.startsWith("bridge-"));
		expect(bridge?.label).toBe("Samira");
		expect(bridge?.fromSide).toBe("right");
		expect(bridge?.toSide).toBe("left");

		// Directional arrows from Key People carry honest meeting counts
		const arrows = doc.edges.filter((e) => e.toEnd === "arrow");
		expect(arrows.length).toBeGreaterThanOrEqual(2);
		expect(arrows.some((e) => e.label === "2 standups" || e.label === "2 meetings")).toBe(true);

		const json = renderRelationshipMapCanvas({
			root: "HeyPocket",
			meetings,
			detection,
			aliases: [],
			ownerName: "Maya Lin",
		});
		expect(json).not.toMatch(/[\u2014\u2013]/);
		expect(() => { JSON.parse(json); }).not.toThrow();
	});

	it("builds a top-down Overview Tree with curved edges and zero overlapping cards", () => {
		const { meetings, detection } = sampleMeetings();
		const doc = buildOverviewTreeCanvas({
			root: "HeyPocket",
			meetings,
			detection,
			aliases: [],
			ownerName: "Maya Lin",
		});
		const rootNode = doc.nodes.find((n) => n.id === "root");
		expect(rootNode?.text).toContain("6 transcripts");
		expect(rootNode?.text).toContain("Dec 1 to Dec 6");

		const branchEdges = doc.edges.filter((e) => e.fromNode === "root");
		expect(branchEdges).toHaveLength(3);
		expect(branchEdges.every((e) => e.fromSide === "bottom" && e.toSide === "top")).toBe(true);

		const leafEdges = doc.edges.filter((e) => e.fromNode !== "root");
		expect(leafEdges.every((e) => e.fromSide === "left" && e.toSide === "left")).toBe(true);

		// Verify no two text nodes overlap
		const textNodes = doc.nodes.filter((n) => n.type === "text");
		for (let i = 0; i < textNodes.length; i++) {
			for (let j = i + 1; j < textNodes.length; j++) {
				const a = textNodes[i]!;
				const b = textNodes[j]!;
				const overlaps = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
				expect(overlaps).toBe(false);
			}
		}

		const json = renderOverviewTreeCanvas({
			root: "HeyPocket",
			meetings,
			detection,
			aliases: [],
			ownerName: "Maya Lin",
		});
		expect(json).not.toMatch(/[\u2014\u2013]/);
	});

	it("caps cards cleanly for 200+ recording vaults", () => {
		const meetings: MeetingRecord[] = [];
		const projectsById = new Map<string, string[]>();
		const seriesById = new Map<string, string>();
		const people = new Set<string>();
		for (let i = 1; i <= 12; i++) people.add(`Person ${i}`);
		for (let i = 1; i <= 20; i++) {
			const proj = `Project ${(i % 10) + 1}`;
			const ser = `Series ${(i % 10) + 1}`;
			const id = `r${i}`;
			meetings.push({
				path: `HeyPocket/All data/Meetings/2026/2026-12/2026-12-01 0900 ${proj}.md`,
				id,
				title: proj,
				date: "2026-12-01",
				when: "2026-12-01 09:00",
				attendees: [...people],
				series: ser,
				projects: [proj],
				tasks: [],
				decisions: [],
			});
			projectsById.set(id, [proj]);
			seriesById.set(id, ser);
		}
		const detection: Detection = { projectsById, seriesById, people };
		const rel = buildRelationshipMapCanvas({ root: "HeyPocket", meetings, detection, aliases: [], ownerName: "" });
		expect(rel.nodes.filter((n) => n.id.startsWith("proj-"))).toHaveLength(MAX_MAP_PROJECTS);
		expect(rel.nodes.filter((n) => n.id.startsWith("ppl-"))).toHaveLength(MAX_MAP_PEOPLE);
		expect(rel.nodes.filter((n) => n.id.startsWith("ser-"))).toHaveLength(MAX_MAP_SERIES);
	});
});

describe("structured Threads base and hub metadata", () => {
	it("labels recording_count as Transcripts and includes All Threads, Recent Threads, and Key People views", () => {
		const base = renderStructuredThreadsBase("HeyPocket");
		expect(base).toContain("displayName: Transcripts");
		expect(base).toContain("name: All Threads");
		expect(base).toContain("name: Recent Threads");
		expect(base).toContain("name: Key People");
		expect(base).toContain('file.inFolder("HeyPocket/All data")');

		const peopleBase = renderStructuredPeopleBase("HeyPocket");
		expect(peopleBase).toContain("displayName: Transcripts");
		expect(peopleBase).toContain("name: All People");
	});

	it("writes Bases frontmatter on hubs and preserves user properties and notes on update", () => {
		const { meetings } = sampleMeetings();
		const orionMeetings = meetings.filter((m) => m.projects.includes("Orion"));
		const meta = computeStructuredHubMeta("project", "Orion", orionMeetings, "Maya Lin");
		expect(meta.recordingCount).toBe(2);
		expect(meta.lastMeeting).toBe("2026-12-04");
		expect(meta.keyPeople).toEqual(["Samira Patel", "Alex Rivera"]);
		expect(meta.openActionItems).toBe(1);
		expect(meta.threadKind).toBe("Project");

		const block = renderStructuredHubBlock("project", "Orion", orionMeetings);
		const initial = renderStructuredHubNote("project", block, meta);
		const withUserEdits = initial.replace("source: heypocket", "source: heypocket\ncustom_owner: Mike") + "\nMy custom notes.\n";
		const updated = updateStructuredHubNote(withUserEdits, block, { ...meta, recordingCount: 3 });
		expect(updated).toContain("custom_owner: Mike");
		expect(updated).toContain("recording_count: 3");
		expect(updated).toContain("My custom notes.");
	});
});

describe("opt-in Graph View color groups", () => {
	it("merges HeyPocket color groups without overwriting existing user groups or settings", () => {
		const existing = {
			search: "-tag:#archive",
			repelStrength: 15,
			colorGroups: [{ query: "tag:#work", color: { a: 1, rgb: 123456 } }],
		};
		const first = mergeGraphColorGroups(existing, "HeyPocket");
		expect(first.added).toBe(5);
		expect(first.updated).toBe(0);
		expect(first.config["search"]).toBe("-tag:#archive");
		expect(first.config["repelStrength"]).toBe(15);
		const groups = first.config["colorGroups"] as { query: string; color: { a: number; rgb: number } }[];
		expect(groups).toHaveLength(6);
		expect(groups[0]).toEqual({ query: "tag:#work", color: { a: 1, rgb: 123456 } });
		expect(groups.map((g) => g.query)).toContain('path:"HeyPocket/All data/Projects"');
		expect(groups.map((g) => g.query)).toContain('file:"HeyPocket Action Items"');

		// Running a second time is a no-op
		const second = mergeGraphColorGroups(first.config, "HeyPocket");
		expect(second.added).toBe(0);
		expect(second.updated).toBe(0);
		expect(buildHeyPocketGraphColorGroups("Notes/HP")[0]?.query).toBe('path:"Notes/HP/All data/Projects"');
	});
});

describe("1.5.0 structured -> 1.6.0 visual workspace upgrade", () => {
	it("moves top-level Meetings, Series, Projects, People into All data/, archives Meetings.base, and rewrites links", async () => {
		const vault = fakeVault({
			"HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff.md":
				"---\nheypocket_id: m3\nprojects:\n  - \"[[HeyPocket/Projects/Orion|Orion]]\"\n---\n<!-- heypocket:start -->\nProject: [[HeyPocket/Projects/Orion|Orion]]\n<!-- heypocket:end -->\n## My notes\n\nUser note preserved.\n",
			"HeyPocket/Projects/Orion.md":
				"---\nheypocket_hub: project\nsource: heypocket\n---\n[[HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff|Orion kickoff]]\n",
			"HeyPocket/HeyPocket Meetings.base": "views: []\n",
			"HeyPocket/HeyPocket Action Items.md":
				"- [x] Done item [[HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff|Orion kickoff 2026-12-03]]\n",
			"Journal/2026-12-03.md": "See [[HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff|Orion kickoff]].\n",
		});
		const index = new NoteIndex({ m3: "HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff.md" });
		const plan = planVisualWorkspaceUpgrade(vault.app(), { folder: "HeyPocket" }, new Date("2026-12-22T12:00:00Z"), "America/Chicago");
		const result = await applyStructuredMigration(vault.app(), plan, index);
		expect(result.errors).toEqual([]);
		expect(vault.files.has("HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff.md")).toBe(true);
		expect(vault.files.has("HeyPocket/All data/Projects/Orion.md")).toBe(true);
		expect(vault.files.has("HeyPocket/All data/Archive/Previous layout 2026-12-22/HeyPocket Meetings.base")).toBe(true);
		expect(vault.files.has("HeyPocket/HeyPocket Meetings.base")).toBe(false);
		expect(vault.files.get("HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff.md")).toContain("User note preserved.");
		expect(vault.files.get("Journal/2026-12-03.md")).toContain("[[HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff|Orion kickoff]]");
		expect(vault.files.get("HeyPocket/HeyPocket Action Items.md")).toContain("- [x] Done item [[HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff|Orion kickoff 2026-12-03]]");
		expect(index.get("m3")).toBe("HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff.md");
	});
});

describe("QA fixes: links rewritten from file contents, not only the link index", () => {
	const meeting = "HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff.md";
	const moved = "HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff";
	function structuredVault() {
		return fakeVault({
			[meeting]: "---\nheypocket_id: m3\n---\nKickoff.\n",
			"HeyPocket/Projects/Orion.md": "---\nheypocket_hub: project\n---\n[[HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff|Orion kickoff]]\n",
			"HeyPocket/My Scratchpad.md": "# Scratchpad\n\nMy own note. Link: [[HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff]]\n",
			"HeyPocket/Meetings/My Manual Note.md": "# Manual\n\nHand written. See [[HeyPocket/Projects/Orion|Orion]].\n",
			"External Link Check.md": "Reference to [[HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff|Saved Meeting]].\n",
			"Notes/Short.md": "Short link [[2026-12-03 1000 Orion kickoff]] and markdown [kickoff](HeyPocket/Meetings/2026/2026-12/2026-12-03%201000%20Orion%20kickoff.md).\n",
			"Board.canvas": JSON.stringify({ nodes: [{ id: "a", type: "file", file: meeting, x: 0, y: 0, width: 10, height: 10 }, { id: "b", type: "text", text: "[[HeyPocket/Projects/Orion|Orion]]", x: 0, y: 0, width: 10, height: 10 }], edges: [] }),
			"Unrelated.md": "Nothing to do with [[Some Other Note]].\n",
		});
	}

	it("rewrites a user note inside the sync folder even when the link index is still empty at startup", async () => {
		const vault = structuredVault();
		const app = vault.app();
		// Simulate Obsidian right after launch: the link index has not been built yet.
		Object.defineProperty(app.metadataCache, "resolvedLinks", { get: () => ({}) });
		const plan = planVisualWorkspaceUpgrade(app, { folder: "HeyPocket" }, new Date("2026-12-22T12:00:00Z"), "America/Chicago");
		const result = await applyStructuredMigration(app, plan);
		expect(result.errors).toEqual([]);
		expect(vault.files.get("HeyPocket/My Scratchpad.md")).toContain("[[" + moved + "|2026-12-03 1000 Orion kickoff]]");
		expect(vault.files.get("External Link Check.md")).toContain("[[" + moved + "|Saved Meeting]]");
		expect(vault.files.get("HeyPocket/All data/Projects/Orion.md")).toContain("[[" + moved + "|Orion kickoff]]");
		// The user's manual note moved with its folder, kept its content, and its link follows the hub.
		expect(vault.files.get("HeyPocket/All data/Meetings/My Manual Note.md")).toContain("Hand written. See [[HeyPocket/All data/Projects/Orion|Orion]].");
		expect(vault.files.has("HeyPocket/Meetings/My Manual Note.md")).toBe(false);
		const short = vault.files.get("Notes/Short.md") ?? "";
		expect(short).toContain("[[" + moved + "|2026-12-03 1000 Orion kickoff]]");
		expect(short).toContain("[kickoff](" + encodeURI(moved + ".md") + ")");
		const board = JSON.parse(vault.files.get("Board.canvas") ?? "{}") as { nodes: { file?: string; text?: string }[] };
		expect(board.nodes[0]?.file).toBe(moved + ".md");
		expect(board.nodes[1]?.text).toBe("[[HeyPocket/All data/Projects/Orion|Orion]]");
		expect(vault.files.get("Unrelated.md")).toBe("Nothing to do with [[Some Other Note]].\n");
		expect(vault.trashed).toEqual([]);
	});

	it("rewrites links for a custom root folder", async () => {
		const vault = fakeVault({
			"Work/HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff.md": "---\nheypocket_id: m3\n---\nKickoff.\n",
			"Work/HeyPocket/My Scratchpad.md": "Link: [[Work/HeyPocket/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff]]\n",
		});
		const app = vault.app();
		const plan = planVisualWorkspaceUpgrade(app, { folder: "Work/HeyPocket" }, new Date("2026-12-22T12:00:00Z"), "America/Chicago");
		await applyStructuredMigration(app, plan);
		expect(vault.files.get("Work/HeyPocket/My Scratchpad.md")).toContain("[[Work/HeyPocket/All data/Meetings/2026/2026-12/2026-12-03 1000 Orion kickoff|");
	});

	it("leaves an ambiguous short link alone", async () => {
		const vault = fakeVault({
			[meeting]: "---\nheypocket_id: m3\n---\nKickoff.\n",
			"Other/2026-12-03 1000 Orion kickoff.md": "Another note with the same name.\n",
			"Notes/Ambiguous.md": "[[2026-12-03 1000 Orion kickoff]]\n",
		});
		const app = vault.app();
		app.metadataCache.getFirstLinkpathDest = () => null;
		const plan = planVisualWorkspaceUpgrade(app, { folder: "HeyPocket" }, new Date("2026-12-22T12:00:00Z"), "America/Chicago");
		await applyStructuredMigration(app, plan);
		expect(vault.files.get("Notes/Ambiguous.md")).toBe("[[2026-12-03 1000 Orion kickoff]]\n");
	});
});

describe("QA fixes: Relationship Map series order", () => {
	it("places each series under the key person it connects to so downward arrows do not cross", () => {
		const { meetings, detection } = sampleMeetings();
		const doc = buildRelationshipMapCanvas({ root: "HeyPocket", meetings, detection, aliases: [], ownerName: "Maya Lin" });
		const center = (id: string) => {
			const node = doc.nodes.find((n) => n.id === id);
			return node ? node.x + node.width / 2 : Number.NaN;
		};
		const down = doc.edges.filter((e) => e.id.startsWith("es-"));
		expect(down.length).toBeGreaterThan(0);
		const spans = down.map((e) => [center(e.fromNode), center(e.toNode)] as const);
		for (let i = 0; i < spans.length; i++) {
			for (let j = i + 1; j < spans.length; j++) {
				const a = spans[i]!;
				const b = spans[j]!;
				const crosses = (a[0] - b[0]) * (a[1] - b[1]) < 0;
				expect(crosses).toBe(false);
			}
		}
	});
});
