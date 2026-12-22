import { describe, expect, it } from "vitest";
import {
	transcriptPathFor,
	checkTasksInNote,
	cleanSummaryMarkdown,
	collectRollupChecks,
	detectStructure,
	mergeOwned,
	normalizeSeriesKey,
	parseLocalParts,
	parseProjectAliases,
	readMeetingRecord,
	recordingDate,
	renderStructuredBlock,
	renderStructuredFrontmatterLines,
	renderStructuredHubBlock,
	renderStructuredNote,
	renderStructuredRollupBlock,
	structuredFileTitle,
	structuredFrontmatterValues,
	structuredMeetingType,
	structuredNotePath,
	meetingTypeLabel,
	STRUCTURED_OWNED_KEYS,
	relinkNote,
	rewriteLink,
	applyLinkFixes,
	type CatalogEntry,
	type MeetingLinks,
	type Recording,
	type StructuredRules,
} from "../src/core";


const CHICAGO = "America/Chicago";

function rules(overrides: Partial<StructuredRules> = {}): StructuredRules {
	return { ownerName: "Maya Lin", peopleMinMeetings: 3, peopleHide: [], projectAliases: [], projectIgnore: [], ...overrides };
}

function entry(id: string, title: string, date: string, speakers: string[] = []): CatalogEntry {
	return { id, title, date, when: `${date} 10:00`, speakers };
}

function recording(overrides: Partial<Recording> = {}): Recording {
	return {
		id: "rec_1",
		title: "Orion go or no go",
		recording_at: "2026-12-08T16:00:00Z",
		updated_at: "2026-12-08T17:00:00Z",
		duration: 2700,
		speakers: { SPEAKER_00: { name: "Maya Lin" }, SPEAKER_01: { name: "Jordan Park" }, SPEAKER_02: { name: "Speaker 3" } },
		summarizations: {
			s1: {
				processingStatus: "completed",
				settings: { themeId: "it_project_team_meeting" },
				v2: {
					summary: {
						markdown: [
							"## Summary",
							"",
							"The team reviewed launch readiness.",
							"",
							"## Attendees",
							"",
							"- Maya Lin",
							"- Jordan Park",
							"",
							"## Decision Log",
							"",
							"- Launch moves to Friday",
							"",
							"## Open Questions",
							"",
							"- Who signs off on the runbook?",
							"",
							"## Risks",
							"",
							"- Vendor delay",
							"- None",
						].join("\n"),
					},
					actionItems: {
						actions: [
							{ label: "Send the runbook", assignee: "SPEAKER_01", dueDate: "2026-12-10" },
							{ label: "Book the war room", assignee: "me", isCompleted: false },
						],
					},
				},
			},
		},
		...overrides,
	};
}

const LINKS: MeetingLinks = {
	attendees: [{ name: "Jordan Park", path: "HeyPocket/People/Jordan Park.md" }, { name: "Speaker 3" }].filter((item) => item.name !== "Speaker 3"),
	series: { name: "Orion go or no go", path: "HeyPocket/Series/Orion go or no go.md" },
	projects: [{ name: "Orion", path: "HeyPocket/Projects/Orion.md" }],
};

describe("local dates", () => {
	it("files an evening meeting under its local date, not the next UTC day", () => {
		const parts = parseLocalParts("2026-12-09T03:30:00Z", CHICAGO);
		expect(parts).toMatchObject({ yyyy: "2026", mm: "12", dd: "08", hh: "21", min: "30", weekday: "Tue" });
	});

	it("reads a timestamp without a zone as written", () => {
		expect(parseLocalParts("2026-12-08T10:00", CHICAGO)).toMatchObject({ dd: "08", hh: "10", min: "00", weekday: "Tue" });
		expect(parseLocalParts("2026-12-08", CHICAGO)).toMatchObject({ dd: "08", hh: "00" });
	});

	it("uses the local date for classic notes too", () => {
		// Tests run in UTC. The same call in Chicago gives the local date.
		expect(recordingDate({ id: "a", recording_at: "2026-12-09T03:30:00Z" })).toBe("2026-12-09");
	});
});

describe("file names and paths", () => {
	it("keeps 1:1 readable and turns slashes and colons into words and dashes", () => {
		expect(structuredFileTitle("1:1 Jordan / Maya")).toBe("1-1 Jordan and Maya");
		expect(structuredFileTitle("Orion: go or no go")).toBe("Orion - go or no go");
		expect(structuredFileTitle("Q4 | Budget?")).toBe("Q4 - Budget");
	});

	it("builds Meetings/YYYY/YYYY-MM/YYYY-MM-DD HHmm Title.md in local time", () => {
		const parts = parseLocalParts("2026-12-01T03:15:00Z", CHICAGO);
		expect(structuredNotePath("HeyPocket", "1:1 Maya", parts)).toBe("HeyPocket/All data/Meetings/2026/2026-11/2026-11-30 2115 1-1 Maya.md");
		expect(structuredNotePath("HeyPocket", "Notes", undefined)).toBe("HeyPocket/All data/Meetings/Undated/Notes.md");
	});
});

describe("meeting type", () => {
	it("reads the title first and fixes one on one", () => {
		expect(structuredMeetingType("1:1 Maya", "it_technical_meeting")).toBe("One on one");
		expect(structuredMeetingType("Daily Standup", undefined)).toBe("Standup");
		expect(structuredMeetingType("Orion review", "one_on_one")).toBe("One on one");
		expect(meetingTypeLabel("one_on_one")).toBe("One on one");
		expect(meetingTypeLabel("it_project_team_meeting")).toBe("Project team meeting");
		expect(meetingTypeLabel("sales_pipeline_review")).toBe("Pipeline review");
	});
});

describe("series", () => {
	it("groups the same title on different dates and ignores dates in the title", () => {
		expect(normalizeSeriesKey("Daily Standup 12/8")).toBe(normalizeSeriesKey("Daily standup - Dec 9"));
		expect(normalizeSeriesKey("New recording")).toBe("");
		expect(normalizeSeriesKey("Recording 12")).toBe("");
	});

	it("needs two distinct dates", () => {
		const one = detectStructure([entry("a", "Budget review", "2026-12-01"), entry("b", "Budget review", "2026-12-01")], rules());
		expect(one.seriesById.size).toBe(0);
		const two = detectStructure([entry("a", "Budget review", "2026-12-01"), entry("b", "Budget review 12/2", "2026-12-02")], rules());
		expect(two.seriesById.get("a")).toBe("Budget review");
		expect(two.seriesById.get("b")).toBe("Budget review");
	});
});

describe("projects", () => {
	const meetings = [
		entry("a", "Orion go or no go", "2026-12-01"),
		entry("b", "Orion budget check", "2026-12-03"),
		entry("c", "Weekly Budget Review", "2026-12-02"),
		entry("d", "Weekly Budget Review", "2026-12-09"),
		entry("e", "Sync with Jordan Park", "2026-12-04", ["Jordan Park"]),
		entry("f", "Catch up with Jordan Park", "2026-12-05", ["Jordan Park"]),
		entry("g", "ACME renewal", "2026-12-06"),
		entry("h", "ACME pricing call", "2026-12-08"),
		entry("i", "Lunch", "2026-12-08"),
		entry("k", "Vantage Health intro call", "2026-12-03"),
		entry("l", "Vantage Health demo", "2026-12-10"),
		entry("m", "Lunch and learn: GraphQL", "2026-12-03"),
	];

	it("finds names that recur in titles on two or more dates and nothing else", () => {
		const found = detectStructure(meetings, rules());
		const names = new Set([...found.projectsById.values()].flat());
		expect([...names].sort()).toEqual(["ACME", "Orion", "Vantage Health"]);
		expect(found.projectsById.get("a")).toEqual(["Orion"]);
		expect(found.projectsById.has("c")).toBe(false);
		expect(found.projectsById.has("e")).toBe(false);
	});

	it("applies aliases and the ignore list", () => {
		const found = detectStructure(
			[...meetings, entry("j", "Harbor walkthrough", "2026-12-09")],
			rules({ projectAliases: parseProjectAliases("Harbor = Blue Harbor rebuild"), projectIgnore: ["ACME"] }),
		);
		expect(found.projectsById.get("j")).toEqual(["Blue Harbor rebuild"]);
		expect(found.projectsById.has("g")).toBe(false);
	});

	it("gives the same answer for the same meetings in any order", () => {
		const a = detectStructure(meetings, rules());
		const b = detectStructure([...meetings].reverse(), rules());
		expect([...b.projectsById].sort()).toEqual([...a.projectsById].sort());
		expect([...b.seriesById].sort()).toEqual([...a.seriesById].sort());
	});
});

describe("people", () => {
	it("needs a named speaker in at least three meetings, never you, never a generic label", () => {
		const list = [
			entry("a", "One", "2026-12-01", ["Jordan Park", "Maya Lin", "Speaker 2"]),
			entry("b", "Two", "2026-12-02", ["Jordan Park", "Maya Lin", "Speaker 2", "Ana Ruiz"]),
			entry("c", "Three", "2026-12-03", ["Jordan Park", "Maya Lin", "Speaker 2", "Ana Ruiz"]),
		];
		expect([...detectStructure(list, rules()).people]).toEqual(["Jordan Park"]);
		expect([...detectStructure(list, rules({ peopleHide: ["jordan park"] })).people]).toEqual([]);
		expect([...detectStructure(list, rules({ peopleMinMeetings: 2 })).people].sort()).toEqual(["Ana Ruiz", "Jordan Park"]);
	});
});

describe("summary clean-up", () => {
	it("drops generic headings, attendee lists, sections shown elsewhere, and None lines", () => {
		const text = cleanSummaryMarkdown(
			["## Summary", "", "Reviewed launch.", "", "## Attendees", "- Maya", "", "## Decision Log", "- Ship Friday", "", "## Risks", "- Vendor delay", "- None"].join("\n"),
			"Orion go or no go",
			true,
		);
		expect(text).toBe(["Reviewed launch.", "", "### Risks", "- Vendor delay"].join("\n"));
	});
});

describe("meeting note", () => {
	it("puts decisions and action items before the summary and uses local time", () => {
		const note = renderStructuredNote(recording(), LINKS, {
			ownerName: "Maya Lin",
			speakerAliases: [],
			includeActionItems: true,
			timeZone: CHICAGO,
		});
		expect(note).toContain('date: "2026-12-08T10:00"');
		expect(note).toContain("duration_min: 45");
		expect(note).toContain('meeting_type: "Project team meeting"');
		expect(note).toContain('  - "[[HeyPocket/People/Jordan Park|Jordan Park]]"');
		expect(note).toContain("**Tue 2026-12-08, 10:00, 45 min.** Series: [[HeyPocket/Series/Orion go or no go|Orion go or no go]]. Project: [[HeyPocket/Projects/Orion|Orion]].");
		expect(note).toContain("With [[HeyPocket/People/Jordan Park|Jordan Park]].");
		const order = ["## Decisions", "## Action items", "## Open questions", "## Summary", "## My notes"].map((heading) => note.indexOf(heading));
		expect(order.every((value, index) => value > 0 && (index === 0 || value > (order[index - 1] ?? 0)))).toBe(true);
		expect(note).toContain("- [ ] Send the runbook (Jordan Park) \u{1F4C5} 2026-12-10");
		expect(note).toContain("- [ ] Book the war room (Maya Lin)");
		expect(note).not.toContain("Attendees");
		expect(note).not.toContain("Connections");
		expect(note).not.toContain("Speaker 3");
	});

	it("keeps your text, your properties, and checked items on every rewrite, and never churns", () => {
		const options = { ownerName: "Maya Lin", speakerAliases: [], includeActionItems: true, timeZone: CHICAGO };
		const first = renderStructuredNote(recording(), LINKS, options);
		const edited = first
			.replace("- [ ] Send the runbook", "- [x] Send the runbook")
			.replace("source: heypocket", "source: heypocket\nstatus: reviewed")
			.replace("## My notes\n", "## My notes\n\nCall the vendor first.\n");
		const merge = (content: string) =>
			mergeOwned(
				content,
				STRUCTURED_OWNED_KEYS,
				(tags) => renderStructuredFrontmatterLines(structuredFrontmatterValues(recording(), LINKS, tags, CHICAGO)),
				renderStructuredBlock(recording(), LINKS, options),
			);
		const once = merge(edited);
		expect(once).toContain("- [x] Send the runbook");
		expect(once).toContain("status: reviewed");
		expect(once).toContain("Call the vendor first.");
		expect(merge(once)).toBe(once);
		expect(relinkNote(once, LINKS)).toBe(once);
	});

	it("relinks a note when its people or series change, and only the links", () => {
		const options = { ownerName: "Maya Lin", speakerAliases: [], includeActionItems: true, timeZone: CHICAGO };
		const note = renderStructuredNote(recording(), LINKS, options);
		const next = relinkNote(note, { attendees: [{ name: "Jordan Park" }], projects: [] });
		expect(next).not.toContain("[[HeyPocket/Series/");
		expect(next).not.toContain("projects:");
		expect(next).toContain("With Jordan Park.");
		expect(next).toContain("## Decisions");
		expect(relinkNote(next, { attendees: [{ name: "Jordan Park" }], projects: [] })).toBe(next);
	});

	it("turns a classic note into a structured one and keeps what you wrote below it", () => {
		const classic = [
			"---",
			'title: "Orion go or no go"',
			'date: "2026-12-08"',
			"duration: 2700",
			'meeting_type: "Project team meeting"',
			"tags:",
			'  - "heypocket"',
			'  - "launch"',
			'heypocket_id: "rec_1"',
			'heypocket_updated: "2026-12-08T17:00:00Z"',
			"source: heypocket",
			"reviewed: true",
			"---",
			"<!-- heypocket:start -->",
			"## Summary",
			"",
			"Old summary",
			"",
			"## Action items",
			"",
			"- [x] Send the runbook (Jordan Park, due 2026-12-10)",
			"",
			"## Connections",
			"",
			"- People: [[HeyPocket/Mind Map/People/Jordan Park|Jordan Park]]",
			"<!-- heypocket:end -->",
			"",
			"My own notes stay.",
			"",
		].join("\n");
		const options = { ownerName: "Maya Lin", speakerAliases: [], includeActionItems: true, timeZone: CHICAGO };
		const next = mergeOwned(
			classic,
			STRUCTURED_OWNED_KEYS,
			(tags) => renderStructuredFrontmatterLines(structuredFrontmatterValues(recording(), LINKS, tags, CHICAGO)),
			renderStructuredBlock(recording(), LINKS, options),
		);
		expect(next).toContain("- [x] Send the runbook (Jordan Park) \u{1F4C5} 2026-12-10");
		expect(next).toContain("My own notes stay.");
		expect(next).toContain("reviewed: true");
		expect(next).toContain('  - "launch"');
		expect(next).not.toContain("Connections");
		expect(next).not.toContain("duration: 2700");
		expect(readMeetingRecord("x.md", next)?.series).toBe("Orion go or no go");
	});
});

describe("rollup and hubs", () => {
	const note = (path: string, title: string, date: string, tasks: string[]) =>
		readMeetingRecord(
			path,
			["---", `title: "${title}"`, `date: "${date}T09:00"`, 'series: "[[HeyPocket/Series/Standup|Standup]]"', 'heypocket_id: "' + path + '"', "---", "<!-- heypocket:start -->", "## Action items", "", ...tasks, "<!-- heypocket:end -->", ""].join("\n"),
		)!;

	it("lists overdue first, then yours, then others, with plain checkboxes and Tasks dates", () => {
		const meetings = [
			note("HeyPocket/Meetings/a.md", "Standup", "2026-12-01", ["- [ ] Old thing (Jordan Park) \u{1F4C5} 2026-12-02", "- [x] Done thing (Maya Lin)"]),
			note("HeyPocket/Meetings/b.md", "Standup", "2026-12-08", ["- [ ] My thing (Maya Lin) \u{1F4C5} 2026-12-20", "- [ ] Their thing (Ana Ruiz)"]),
		];
		const block = renderStructuredRollupBlock(meetings, { ownerName: "Maya Lin", today: "2026-12-10" });
		expect(block).toContain("## Overdue (1)\n\n- [ ] Old thing (Jordan Park) [[HeyPocket/Meetings/a|Standup 2026-12-01]] \u{1F4C5} 2026-12-02");
		expect(block).toContain("## Mine (1)\n\n- [ ] My thing (Maya Lin) [[HeyPocket/Meetings/b|Standup 2026-12-08]] \u{1F4C5} 2026-12-20");
		expect(block).toContain("## Others (1)\n\n- [ ] Their thing (Ana Ruiz) [[HeyPocket/Meetings/b|Standup 2026-12-08]]");
		expect(block).not.toContain("Done thing");

		const checked = block.replace("- [ ] Their thing", "- [x] Their thing");
		const checks = collectRollupChecks(checked);
		expect([...(checks.get("HeyPocket/Meetings/b.md") ?? [])]).toEqual(["Their thing"]);
		const source = ["<!-- heypocket:start -->", "## Action items", "", "- [ ] Their thing (Ana Ruiz)", "<!-- heypocket:end -->"].join("\n");
		expect(checkTasksInNote(source, checks.get("HeyPocket/Meetings/b.md") ?? new Set())).toContain("- [x] Their thing (Ana Ruiz)");
	});

	it("lists series occurrences oldest first with open follow-ups", () => {
		const meetings = [
			note("HeyPocket/Meetings/b.md", "Standup", "2026-12-08", ["- [ ] Their thing (Ana Ruiz)"]),
			note("HeyPocket/Meetings/a.md", "Standup", "2026-12-01", []),
		];
		const block = renderStructuredHubBlock("series", "Standup", meetings);
		expect(block.indexOf("2026-12-01 09:00")).toBeLessThan(block.indexOf("2026-12-08 09:00"));
		expect(block).toContain("## Open follow-ups\n\n- Their thing, Ana Ruiz. From [[HeyPocket/Meetings/b|2026-12-08]]");
	});
});

describe("link rewriting after a move", () => {
	it("keeps the text you see and the heading you linked", () => {
		expect(rewriteLink("[[2026-12-08 Orion]]", "HeyPocket/Meetings/2026/2026-12/2026-12-08 1000 Orion.md", "")).toBe(
			"[[HeyPocket/Meetings/2026/2026-12/2026-12-08 1000 Orion|2026-12-08 Orion]]",
		);
		expect(rewriteLink("[[HeyPocket/a|Alias]]", "X/b.md", "#Summary")).toBe("[[X/b#Summary|Alias]]");
		expect(rewriteLink("![[HeyPocket/a]]", "X/b.md", "")).toBe("![[X/b]]");
		expect(rewriteLink("[text](HeyPocket/a.md)", "X/b c.md", "")).toBe("[text](X/b%20c.md)");
		expect(rewriteLink("plain", "X/b.md", "")).toBeNull();
	});

	it("skips a link that changed since it was indexed", () => {
		const text = "A [[old]] and [[other]].";
		expect(applyLinkFixes(text, [{ start: 2, end: 9, original: "[[old]]", newPath: "New/old.md", subpath: "" }])).toBe("A [[New/old|old]] and [[other]].");
		expect(applyLinkFixes(text, [{ start: 0, end: 7, original: "[[old]]", newPath: "New/old.md", subpath: "" }])).toBe(text);
	});
});

describe("transcript file name", () => {
	it("mirrors the meetings tree with a transcript suffix", () => {
		expect(transcriptPathFor("HeyPocket", "HeyPocket/Meetings/2026/2026-12/2026-12-08 1000 Orion review.md")).toBe(
			"HeyPocket/All data/Transcripts/2026/2026-12/2026-12-08 1000 Orion review transcript.md",
		);
	});
});
