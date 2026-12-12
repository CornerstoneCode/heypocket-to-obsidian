import { describe, expect, it, vi } from "vitest";
import { TFile, TFolder, type App } from "obsidian";
import {
	BASES_FILE_NAME,
	PEOPLE_BASE_FILE_NAME,
	TOPICS_BASE_FILE_NAME,
	buildMindMapCanvas,
	extractSpeakerNames,
	isGeneratedOnlyHub,
	isManagedHubBody,
	mindMapEntryFromNote,
	mindMapEntryFromRecording,
	parseSpeakerAliases,
	planMindMapFiles,
	renderNewNote,
	renderPeopleBase,
	renderTopicsBase,
	summaryTakeaway,
	topicTakeaways,
	type CanvasFileNode,
	type MindMapEntry,
	type Recording,
} from "../src/core";
import { writeBasesView } from "../src/vault-features";

vi.mock("obsidian", () => {
	class File {
		path = "";
	}
	class Folder {
		path = "";
	}
	return {
		TFile: File,
		TFolder: Folder,
		normalizePath: (path: string) => path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, ""),
	};
});

const folder = "HeyPocket/Mind Map";

function entry(partial: Partial<MindMapEntry> & Pick<MindMapEntry, "id" | "path" | "title">): MindMapEntry {
	return { people: [], topics: [], tags: [], ...partial };
}

const entries: MindMapEntry[] = [
	entry({
		id: "rec_1",
		path: "HeyPocket/Roadmap sync.md",
		title: "Roadmap sync",
		recordedAt: "2026-12-01T15:00:00.000Z",
		people: ["Maya Lin", "Jordan Rivera", "Sam Ortiz"],
		topics: ["Product Roadmap", "Budget Review"],
		actionItems: ["Send the budget draft (Maya Lin, due 2026-12-05)", "Book the offsite"],
		takeaway: "The team agreed to ship the beta in January.",
	}),
	entry({
		id: "rec_2",
		path: "HeyPocket/Budget check-in.md",
		title: "Budget check-in",
		recordedAt: "2026-12-03T15:00:00.000Z",
		people: ["Maya Lin", "Jordan Rivera"],
		topics: ["Budget Review"],
		actionItems: ["Jordan to confirm vendor quotes"],
		takeaway: "Vendor quotes are due Friday.",
	}),
	entry({
		id: "rec_3",
		path: "HeyPocket/Hiring plan.md",
		title: "Hiring plan",
		recordedAt: "2026-11-20T15:00:00.000Z",
		people: ["Jordan Rivera"],
		topics: ["Product Roadmap"],
		actionItems: ["Maya to review the job post"],
	}),
	entry({
		id: "rec_4",
		path: "HeyPocket/Undated idea.md",
		title: "Undated idea",
		people: ["Sam Ortiz"],
		topics: ["Product Roadmap"],
		takeaway: "Idea for later.",
	}),
];

function plan(input: MindMapEntry[], aliases = "") {
	return planMindMapFiles({
		entries: input,
		folder,
		graphLinks: true,
		canvas: false,
		maxRecordings: 40,
		existingPaths: [],
		speakerAliases: parseSpeakerAliases(aliases),
	});
}

function hubBody(result: ReturnType<typeof plan>, suffix: string): string {
	const hub = result.hubs.find((item) => item.path.endsWith(suffix));
	expect(hub, suffix).toBeDefined();
	return hub?.body ?? "";
}

function speakerRecording(): Recording {
	return {
		id: "rec_alias",
		title: "Design review",
		recording_at: "2026-12-04T15:00:00.000Z",
		created_at: "2026-12-04T15:00:00.000Z",
		speakers: { SPEAKER_00: { speakerId: "spk_1" }, SPEAKER_01: { speakerId: "spk_2" } },
		transcript: {
			segments: [
				{ speaker: "SPEAKER_00", text: "Let us review the mockups." },
				{ speaker: "SPEAKER_01", text: "Sounds good." },
			],
		},
		summarizations: {
			sum: {
				processingStatus: "completed",
				updatedAt: "2026-12-04T16:00:00.000Z",
				v2: {
					summary: { markdown: "## Mobile Mockups\n\nThe mockups are ready for review. More detail follows." },
					actionItems: {
						actions: [
							{ id: "a1", label: "Share the mockups", assignee: "Maya Lin", dueDate: "2026-12-08T00:00:00.000Z" },
							{ id: "a2", label: "Archive old screens", isCompleted: true },
						],
					},
				},
			},
		},
	};
}

describe("speaker aliases feed People hubs", () => {
	const aliases = parseSpeakerAliases("Speaker 1 = People/Maya Lin");

	it("turns an aliased generic speaker into a named person and skips unaliased placeholders", () => {
		expect(extractSpeakerNames(speakerRecording(), aliases)).toEqual(["Maya Lin"]);
		expect(extractSpeakerNames(speakerRecording())).toEqual([]);
	});

	it("links the recording, the hub, and the canvas to People/Maya Lin", () => {
		const note = renderNewNote(speakerRecording(), {
			includeTranscript: true,
			includeActionItems: true,
			speakerAliases: aliases,
			mindMap: { folder, graphLinks: true },
		});
		expect(note).toContain("**[[People/Maya Lin]]:** Let us review the mockups.");
		expect(note).toContain("**Speaker 2:** Sounds good.");
		expect(note).toContain("People: [[People/Maya Lin|Maya Lin]]");

		const scanned = mindMapEntryFromNote("HeyPocket/Design review.md", note, aliases);
		expect(scanned?.people).toEqual(["Maya Lin"]);
		const fresh = mindMapEntryFromRecording(speakerRecording(), "HeyPocket/Design review.md", { speakerAliases: aliases });
		expect(fresh.people).toEqual(["Maya Lin"]);

		const result = plan(scanned ? [scanned] : [], "Speaker 1 = People/Maya Lin");
		const people = result.hubs.filter((hub) => hub.path.includes("/People/")).map((hub) => hub.path);
		expect(people).toEqual([]);
		expect(result.profileNotes.map((hub) => hub.path)).toEqual(["People/Maya Lin.md"]);
		const maya = result.profileNotes[0]?.body ?? "";
		expect(maya).toContain("<!-- heypocket:person-hub:start -->");
		expect(maya).toContain("open_action_items: 1");
		expect(maya).toContain("[[HeyPocket/Mind Map/Topics/Mobile Mockups|Mobile Mockups]] (1 recording)");
		expect(maya).toContain(
			"- Share the mockups (Maya Lin, due 2026-12-08) (source: [[HeyPocket/Design review|Design review]], 2026-12-04)",
		);
		expect(maya).not.toContain("Archive old screens");

		const canvas = buildMindMapCanvas(scanned ? [scanned] : [], {
			folder,
			maxRecordings: 40,
			hubFiles: true,
			speakerAliases: aliases,
		});
		const files = canvas.nodes.filter((node): node is CanvasFileNode => node.type === "file").map((node) => node.file);
		expect(files).toContain("People/Maya Lin.md");
		expect(files).not.toContain("HeyPocket/Mind Map/People/Maya Lin.md");
	});

	it("picks up an alias added after the note was written, without a resync", () => {
		const note = renderNewNote(speakerRecording(), {
			includeTranscript: true,
			includeActionItems: false,
			mindMap: { folder, graphLinks: true },
		});
		expect(note).toContain("**Speaker 1:** Let us review the mockups.");
		expect(mindMapEntryFromNote("HeyPocket/Design review.md", note)?.people).toEqual([]);
		expect(mindMapEntryFromNote("HeyPocket/Design review.md", note, aliases)?.people).toEqual(["Maya Lin"]);
	});

	it("keeps a generated hub when the alias is a bare name, not a note path", () => {
		const bare = parseSpeakerAliases("Speaker 1 = Maya Lin");
		const fresh = mindMapEntryFromRecording(speakerRecording(), "HeyPocket/Design review.md", { speakerAliases: bare });
		const result = plan([fresh], "Speaker 1 = Maya Lin");
		const maya = hubBody(result, "/People/Maya Lin.md");
		expect(result.profileNotes).toEqual([]);
		expect(isGeneratedOnlyHub(maya)).toBe(true);
	});
});

describe("richer person hubs", () => {
	const result = plan(entries);
	const maya = hubBody(result, "/People/Maya Lin.md");
	const jordan = hubBody(result, "/People/Jordan Rivera.md");

	it("writes Bases properties in the frontmatter", () => {
		expect(maya.startsWith([
			"---",
			"type: heypocket-person",
			"heypocket_hub: person",
			"recording_count: 2",
			'last_meeting: "2026-12-03"',
			"top_topics:",
			'  - "[[HeyPocket/Mind Map/Topics/Budget Review|Budget Review]]"',
			'  - "[[HeyPocket/Mind Map/Topics/Product Roadmap|Product Roadmap]]"',
			"collaborators:",
			'  - "[[HeyPocket/Mind Map/People/Jordan Rivera|Jordan Rivera]]"',
			'  - "[[HeyPocket/Mind Map/People/Sam Ortiz|Sam Ortiz]]"',
			"open_action_items: 1",
			"---",
		].join("\n"))).toBe(true);
	});

	it("lists frequent collaborators by co-occurrence count", () => {
		expect(maya).toContain([
			"## Frequent collaborators",
			"",
			"- [[HeyPocket/Mind Map/People/Jordan Rivera|Jordan Rivera]] (2 meetings)",
			"- [[HeyPocket/Mind Map/People/Sam Ortiz|Sam Ortiz]] (1 meeting)",
		].join("\n"));
		expect(jordan).toContain("- [[HeyPocket/Mind Map/People/Maya Lin|Maya Lin]] (2 meetings)");
	});

	it("separates assigned items from items in shared recordings, newest first, with sources", () => {
		expect(maya).toContain([
			"## Open action items",
			"",
			"### Assigned or mentioned",
			"",
			"- Send the budget draft (Maya Lin, due 2026-12-05) (source: [[HeyPocket/Roadmap sync|Roadmap sync]], 2026-12-01)",
			"",
			"### Unassigned, from shared recordings",
			"",
			"Open items with no owner from recordings this person joined. They are not counted above.",
			"",
			"- Jordan to confirm vendor quotes (source: [[HeyPocket/Budget check-in|Budget check-in]], 2026-12-03)",
			"- Book the offsite (source: [[HeyPocket/Roadmap sync|Roadmap sync]], 2026-12-01)",
		].join("\n"));
		// A first name alone never assigns an item, and a person never gets items from a recording they missed.
		expect(maya).not.toContain("Maya to review the job post");
		expect(jordan).not.toContain("### Assigned or mentioned");
		expect(jordan).toContain("open_action_items: 0");
		const sam = hubBody(result, "/People/Sam Ortiz.md");
		expect(sam).not.toContain("Jordan to confirm vendor quotes");
		expect(sam).not.toContain("### Assigned or mentioned");
	});

	it("keeps a clean heading hierarchy with no dashes other than list markers", () => {
		const headings = maya.split("\n").filter((line) => line.startsWith("#"));
		expect(headings).toEqual([
			"# Maya Lin",
			"## Topics",
			"## Frequent collaborators",
			"## Open action items",
			"### Assigned or mentioned",
			"### Unassigned, from shared recordings",
		]);
		for (const body of result.hubs.map((hub) => hub.body)) {
			expect(body).not.toMatch(/[\u2013\u2014]/);
		}
	});
});

describe("topic hub timelines", () => {
	const result = plan(entries);
	const roadmap = hubBody(result, "/Topics/Product Roadmap.md");

	it("lists recent meetings newest first with people and a takeaway", () => {
		expect(roadmap).toContain([
			"## Timeline of recent meetings",
			"",
			"- 2026-12-01: [[HeyPocket/Roadmap sync|Roadmap sync]] with Maya Lin, Jordan Rivera, and Sam Ortiz. The team agreed to ship the beta in January.",
			"- 2026-11-20: [[HeyPocket/Hiring plan|Hiring plan]] with Jordan Rivera.",
			"- Undated: [[HeyPocket/Undated idea|Undated idea]] with Sam Ortiz. Idea for later.",
		].join("\n"));
	});

	it("writes topic properties for Bases", () => {
		expect(roadmap.startsWith([
			"---",
			"type: heypocket-topic",
			"heypocket_hub: topic",
			"recording_count: 3",
			'last_meeting: "2026-12-01"',
			"key_people:",
			'  - "[[HeyPocket/Mind Map/People/Jordan Rivera|Jordan Rivera]]"',
			'  - "[[HeyPocket/Mind Map/People/Sam Ortiz|Sam Ortiz]]"',
			'  - "[[HeyPocket/Mind Map/People/Maya Lin|Maya Lin]]"',
			"---",
		].join("\n"))).toBe(true);
		const budget = hubBody(result, "/Topics/Budget Review.md");
		expect(budget).toContain("- 2026-12-03: [[HeyPocket/Budget check-in|Budget check-in]] with Maya Lin and Jordan Rivera. Vendor quotes are due Friday.");
	});
});

describe("topic hub timelines use the text under each topic heading", () => {
	const summary = [
		"## Q2 Launch",
		"",
		"The beta list is confirmed and the launch brief is approved.",
		"",
		"## Mobile Redesign",
		"",
		"Home and navigation are done. Profile screens are in review.",
	].join("\n");

	it("keys one sentence per heading by topic name", () => {
		expect(topicTakeaways(summary)).toEqual({
			"q2 launch": "The beta list is confirmed and the launch brief is approved.",
			"mobile redesign": "Home and navigation are done.",
		});
		expect(topicTakeaways("No headings here.")).toEqual({});
	});

	it("shows the matching topic line on each topic hub and falls back to the summary line", () => {
		const shared = entry({
			id: "rec_t",
			path: "HeyPocket/Launch check-in.md",
			title: "Launch check-in",
			recordedAt: "2026-12-10T16:00:00.000Z",
			people: ["Maya Lin"],
			topics: ["Q2 Launch", "Mobile Redesign", "Pricing"],
			takeaway: "The beta list is confirmed and the launch brief is approved.",
			topicTakeaways: topicTakeaways(summary),
		});
		const result = plan([shared]);
		expect(hubBody(result, "/Topics/Mobile Redesign.md")).toContain(
			"- 2026-12-10: [[HeyPocket/Launch check-in|Launch check-in]] with Maya Lin. Home and navigation are done.",
		);
		expect(hubBody(result, "/Topics/Q2 Launch.md")).toContain(
			"with Maya Lin. The beta list is confirmed and the launch brief is approved.",
		);
		expect(hubBody(result, "/Topics/Pricing.md")).toContain(
			"with Maya Lin. The beta list is confirmed and the launch brief is approved.",
		);
	});

	it("reads topic lines back from a written note", () => {
		const note = renderNewNote({
			id: "rec_t",
			title: "Launch check-in",
			recording_at: "2026-12-10T16:00:00.000Z",
			summarizations: { s: { v2: { summary: { markdown: summary } } } },
		}, { includeTranscript: false, includeActionItems: true });
		const parsed = mindMapEntryFromNote("HeyPocket/Launch check-in.md", note);
		expect(parsed?.topicTakeaways?.["mobile redesign"]).toBe("Home and navigation are done.");
	});
});

describe("managed hub detection and idempotence", () => {
	const result = plan(entries);

	it("treats every generated hub as generated-only content", () => {
		for (const hub of result.hubs) expect(isGeneratedOnlyHub(hub.body), hub.path).toBe(true);
	});

	it("still recognizes an untouched 1.2.x hub and leaves an edited 1.2.x hub alone", () => {
		const edited = ["---", "type: heypocket-person", "---", "", "# Maya", "", "Recordings that name this person link here.", "", "Maya leads the rollout.", ""].join("\n");
		expect(isManagedHubBody(edited)).toBe(false);
		const legacy = ["---", "type: heypocket-topic", "---", "", "# Billing", "", "Recordings that share this topic link here.", "", "## People", "", "- [[HeyPocket/Mind Map/People/Ada|Ada]] (2 recordings)", ""].join("\n");
		expect(isManagedHubBody(legacy)).toBe(true);
	});

	it("produces the same hubs regardless of entry order or duplicates", () => {
		const shuffled = plan([entries[3], entries[1], entries[0], entries[2], entries[1]].filter((item): item is MindMapEntry => item !== undefined));
		expect(shuffled.hubs).toEqual(result.hubs);
	});

	it("refreshes an existing managed hub with the new sections", () => {
		const refreshed = planMindMapFiles({
			entries,
			folder,
			graphLinks: true,
			canvas: false,
			maxRecordings: 40,
			existingPaths: ["HeyPocket/Mind Map/People/Maya Lin.md"],
		});
		const refresh = refreshed.hubRefreshes.find((hub) => hub.path.endsWith("/People/Maya Lin.md"));
		expect(refresh?.body).toBe(hubBody(result, "/People/Maya Lin.md"));
	});
});

describe("recording entries for hubs", () => {
	it("keeps open action items only and respects the action items setting", () => {
		const fresh = mindMapEntryFromRecording(speakerRecording(), "HeyPocket/Design review.md");
		expect(fresh.actionItems).toEqual(["Share the mockups (Maya Lin, due 2026-12-08)"]);
		expect(fresh.takeaway).toBe("The mockups are ready for review.");
		const off = mindMapEntryFromRecording(speakerRecording(), "HeyPocket/Design review.md", { includeActionItems: false });
		expect(off.actionItems).toBeUndefined();
	});

	it("reads the same open items and takeaway back from the note", () => {
		const note = renderNewNote(speakerRecording(), { includeTranscript: true, includeActionItems: true });
		const scanned = mindMapEntryFromNote("HeyPocket/Design review.md", note);
		const fresh = mindMapEntryFromRecording(speakerRecording(), "HeyPocket/Design review.md");
		expect(scanned?.actionItems).toEqual(fresh.actionItems);
		expect(scanned?.takeaway).toBe(fresh.takeaway);
		const ticked = note.replace("- [ ] Share the mockups", "- [x] Share the mockups");
		expect(mindMapEntryFromNote("HeyPocket/Design review.md", ticked)?.actionItems).toBeUndefined();
	});

	it("summarizes a summary into one plain sentence", () => {
		expect(summaryTakeaway("## Topic\n\n- **Ship** the [beta](https://example.com) in January. Then rest.")).toBe("Ship the beta in January.");
		expect(summaryTakeaway("No summary is available yet.")).toBe("");
		expect(summaryTakeaway(`${"word ".repeat(60)}`).endsWith("...")).toBe(true);
		expect(summaryTakeaway(`${"word ".repeat(60)}`).length).toBeLessThanOrEqual(163);
	});
});

describe("People and Topics bases", () => {
	it("filters person hubs and exposes sortable columns", () => {
		const yaml = renderPeopleBase();
		expect(yaml).toContain("'type == \"heypocket-person\"'");
		for (const column of ["recording_count", "top_topics", "collaborators", "open_action_items", "last_meeting"]) {
			expect(yaml).toContain(`note.${column}:`);
			expect(yaml).toContain(`      - ${column}`);
		}
		expect(yaml).toContain("name: All People");
		expect(yaml).toContain("name: People with Open Action Items");
		expect(yaml).toContain("- 'open_action_items > 0'");
		expect(yaml).toContain("name: Recently Active People");
		expect(yaml).not.toMatch(/[\u2013\u2014]/);
	});

	it("filters topic hubs and exposes sortable columns", () => {
		const yaml = renderTopicsBase();
		expect(yaml).toContain("'type == \"heypocket-topic\"'");
		expect(yaml).toContain("note.key_people:\n    displayName: Key people");
		expect(yaml).toContain("note.last_meeting:\n    displayName: Latest meeting");
		expect(yaml).toContain("name: All Topics");
		expect(yaml).toContain("name: Recent Topics");
		expect(yaml).toContain("property: last_meeting");
	});

	it("writes the hub bases next to the recordings base only when hub views are on", async () => {
		const files = new Map<string, string>();
		const folders = new Set<string>();
		const app = {
			vault: {
				getAbstractFileByPath(path: string) {
					if (files.has(path)) return Object.assign(new TFile(), { path });
					if (folders.has(path)) return Object.assign(new TFolder(), { path });
					return null;
				},
				read: async (file: { path: string }) => files.get(file.path) ?? "",
				modify: async (file: { path: string }, body: string) => {
					files.set(file.path, body);
				},
				create: async (path: string, body: string) => {
					files.set(path, body);
				},
				createFolder: async (path: string) => {
					folders.add(path);
				},
			},
		} as unknown as App;
		expect(await writeBasesView(app, "HeyPocket", true)).toEqual([]);
		expect([...files.keys()]).toEqual([`HeyPocket/${BASES_FILE_NAME}`]);
		expect(await writeBasesView(app, "HeyPocket", true, true)).toEqual([]);
		expect([...files.keys()].sort()).toEqual([
			"HeyPocket/HeyPocket People.base",
			"HeyPocket/HeyPocket Recordings.base",
			"HeyPocket/HeyPocket Topics.base",
		]);
		expect(files.get(`HeyPocket/${PEOPLE_BASE_FILE_NAME}`)).toBe(renderPeopleBase());
		expect(files.get(`HeyPocket/${TOPICS_BASE_FILE_NAME}`)).toBe(renderTopicsBase());
		files.clear();
		expect(await writeBasesView(app, "HeyPocket", false, true)).toEqual([]);
		expect(files.size).toBe(0);
	});
});
