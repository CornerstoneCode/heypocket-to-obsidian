import { describe, expect, it } from "vitest";
import {
	STARTER_NOTE_TEMPLATE,
	actionItemOwners,
	formatSyncSummary,
	isGeneratedOnlyHub,
	mergeFrontmatterProperties,
	parseSpeakerAliases,
	planMindMapFiles,
	refreshHubFile,
	renderHubNote,
	renderNewNote,
	renderPeopleBase,
	renderThreadsBase,
	splitActionItem,
	templateWarnings,
	type MindMapEntry,
	type MindMapFilePlan,
	type Recording,
} from "../src/core";

const folder = "HeyPocket/Mind Map";

function entry(partial: Partial<MindMapEntry> & Pick<MindMapEntry, "id" | "path" | "title">): MindMapEntry {
	return { people: [], topics: [], tags: [], ...partial };
}

function plan(entries: MindMapEntry[], aliases = "", existingPaths: string[] = []): MindMapFilePlan {
	return planMindMapFiles({
		threadRules: { minRecordings: 1, maxThreads: 50, ignoreTerms: [] },
		entries,
		folder,
		graphLinks: true,
		canvas: false,
		existingPaths,
		speakerAliases: parseSpeakerAliases(aliases),
	});
}

function hub(result: MindMapFilePlan, name: string): string {
	const found = result.hubs.find((item) => item.path === `${folder}/People/${name}.md`);
	expect(found, name).toBeDefined();
	return found?.body ?? "";
}

function assignedSection(body: string): string {
	const start = body.indexOf("### Assigned or mentioned");
	if (start === -1) return "";
	const end = body.indexOf("### Unassigned, from shared recordings", start);
	return body.slice(start, end === -1 ? undefined : end);
}

describe("person hub action items: Mark Chen, Maya Lin, Maya Patel, Will Park, Jordan Rivera", () => {
	const entries = [
		entry({
			id: "rec_kickoff",
			path: "HeyPocket/Kickoff.md",
			title: "Kickoff",
			recordedAt: "2026-12-01T15:00:00.000Z",
			people: ["Maya Lin", "Maya Patel", "Will Park", "Jordan Rivera"],
			topics: ["Vendor Selection"],
			actionItems: [
				"Maya to book the room",
				"Will review the budget",
				"Prepare the vendor list (Jordan Rivera, due 2026-12-05)",
				"Send Will Park the deck",
			],
		}),
		entry({
			id: "rec_milestone",
			path: "HeyPocket/Milestone review.md",
			title: "Milestone review",
			recordedAt: "2026-12-02T15:00:00.000Z",
			people: ["Maya Lin", "Jordan Rivera"],
			topics: ["Release Plan"],
			actionItems: ["Mark the milestone complete"],
		}),
		entry({
			id: "rec_standup",
			path: "HeyPocket/Standup.md",
			title: "Standup",
			recordedAt: "2026-12-03T15:00:00.000Z",
			people: ["Mark Chen", "Will Park"],
			topics: ["Release Plan"],
			actionItems: ["Update the risk log (Mark Chen)"],
		}),
	];
	const result = plan(entries);

	it("never gives Mark Chen an item from a meeting he was not in, even when it starts with Mark", () => {
		const mark = hub(result, "Mark Chen");
		expect(mark).not.toContain("Mark the milestone complete");
		expect(mark).toContain("- Update the risk log (Mark Chen) (source: [[HeyPocket/Standup|Standup]], 2026-12-03)");
		expect(mark).toContain("open_action_items: 1");
	});

	it("does not assign Maya to book the room to Maya Lin or Maya Patel", () => {
		const lin = hub(result, "Maya Lin");
		expect(assignedSection(lin)).not.toContain("Maya to book the room");
		expect(lin).toContain("open_action_items: 0");
		// Maya Patel was in one meeting and owns nothing, so she is listed by name without a hub.
		expect(result.hubs.map((item) => item.path)).not.toContain(`${folder}/People/Maya Patel.md`);
		expect(lin).toContain("### Unassigned, from shared recordings");
		expect(lin).toContain("They are not counted above.");
	});

	it("matches Will Park by full name only, never by the verb will", () => {
		const will = hub(result, "Will Park");
		expect(assignedSection(will)).toContain("Send Will Park the deck");
		expect(assignedSection(will)).not.toContain("Will review the budget");
		expect(will).toContain("open_action_items: 1");
	});

	it("uses Pocket's assignee and keeps the open_action_items count to true personal items", () => {
		const jordan = hub(result, "Jordan Rivera");
		expect(assignedSection(jordan)).toContain("Prepare the vendor list (Jordan Rivera, due 2026-12-05)");
		expect(jordan).toContain("open_action_items: 1");
		expect(jordan).toContain("- Mark the milestone complete (source: [[HeyPocket/Milestone review|Milestone review]], 2026-12-02)");
		expect(jordan).not.toContain("Send Will Park the deck");
		expect(jordan).not.toContain("Update the risk log");
	});

	it("parses the rendered assignee and ignores due dates and statuses", () => {
		expect(splitActionItem("Prepare the vendor list (Jordan Rivera, due 2026-12-05)")).toEqual({
			title: "Prepare the vendor list",
			assignee: "Jordan Rivera",
		});
		expect(splitActionItem("Ship it (due 2026-12-05)")).toEqual({ title: "Ship it" });
		expect(splitActionItem("Ship it (BLOCKED)")).toEqual({ title: "Ship it" });
		expect(splitActionItem("Ship it (Maya Lin) \u{1F4C5} 2026-12-05")).toEqual({ title: "Ship it", assignee: "Maya Lin" });
		expect(actionItemOwners("Maya to book the room", ["Maya Lin", "Maya Patel"]).owners.size).toBe(0);
		const aliased = parseSpeakerAliases("Maya L = People/Maya Lin");
		expect([...actionItemOwners("Ask Maya L about the room", ["Maya Lin", "Maya Patel"], aliased).owners]).toEqual(["maya lin"]);
		expect([...actionItemOwners("Book the room (Maya L)", ["Maya Lin", "Maya Patel"], aliased).owners]).toEqual(["maya lin"]);
	});
});

describe("managed hub blocks", () => {
	const entries = [
		entry({
			id: "rec_1",
			path: "HeyPocket/Design review.md",
			title: "Design review",
			recordedAt: "2026-12-04T15:00:00.000Z",
			people: ["Maya Lin", "Jordan Rivera"],
			topics: ["Mobile Mockups"],
			actionItems: ["Share the mockups (Maya Lin, due 2026-12-08)"],
		}),
	];
	const more = [
		...entries,
		entry({
			id: "rec_2",
			path: "HeyPocket/Follow up.md",
			title: "Follow up",
			recordedAt: "2026-12-06T15:00:00.000Z",
			people: ["Maya Lin"],
			topics: ["Mobile Mockups"],
		}),
	];

	it("writes the hub inside the alias note and never creates a second Maya Lin note", () => {
		const result = plan(entries, "Speaker 1 = People/Maya Lin");
		expect(result.hubs.map((item) => item.path)).not.toContain(`${folder}/People/Maya Lin.md`);
		expect(result.profileNotes.map((item) => item.path)).toEqual(["People/Maya Lin.md"]);
		const profile = result.profileNotes[0];
		expect(profile?.body.startsWith("---\nheypocket_hub: person\nrecording_count: 1\n")).toBe(true);
		expect(profile?.body).toContain("<!-- heypocket:person-hub:start -->");
		expect(profile?.body).toContain("<!-- heypocket:person-hub:end -->");
		const thread = result.hubs.find((item) => item.path === `${folder}/Threads/Mobile Mockups.md`)?.body ?? "";
		expect(thread).toContain("[[People/Maya Lin|Maya Lin]] (1 meeting)");
	});

	it("preserves every line you wrote and your own properties in the alias note", () => {
		const result = plan(entries, "Speaker 1 = People/Maya Lin");
		const profile = result.profileNotes[0];
		if (!profile) throw new Error("missing profile note");
		const mine = ["---", "aliases:", "  - Maya", "role: Design lead", "recording_count: 99", "---", "# Maya Lin", "", "My own notes about Maya.", ""].join("\n");
		const first = refreshHubFile(mine, profile, { userNote: true });
		expect(first).not.toBeNull();
		expect(first).toContain("aliases:\n  - Maya\nrole: Design lead\nheypocket_hub: person\nrecording_count: 1\n");
		expect(first).not.toContain("recording_count: 99");
		expect(first).toContain("# Maya Lin\n\nMy own notes about Maya.\n\n<!-- heypocket:person-hub:start -->");
		expect(refreshHubFile(first ?? "", profile, { userNote: true })).toBeNull();

		const edited = `${first ?? ""}\nMore notes below the block.\n`;
		const later = plan(more, "Speaker 1 = People/Maya Lin").profileNotes[0];
		if (!later) throw new Error("missing later profile note");
		const second = refreshHubFile(edited, later, { userNote: true }) ?? "";
		expect(second).toContain("recording_count: 2");
		expect(second).toContain("My own notes about Maya.");
		expect(second).toContain("More notes below the block.");
		expect(second).toContain("role: Design lead");
		expect(second.match(/heypocket:person-hub:start/g)).toHaveLength(1);
	});

	it("keeps refreshing a generated hub after you add your own notes outside the markers", () => {
		const generated = hub(plan(entries), "Maya Lin");
		expect(isGeneratedOnlyHub(generated)).toBe(true);
		const withNotes = `${generated}\n## My notes\n\nMaya prefers async reviews.\n`;
		expect(isGeneratedOnlyHub(withNotes)).toBe(false);
		const refresh = plan(more, "", [`${folder}/People/Maya Lin.md`]).hubRefreshes.find((item) => item.path.endsWith("/Maya Lin.md"));
		if (!refresh) throw new Error("missing refresh");
		const next = refreshHubFile(withNotes, refresh, { userNote: false }) ?? "";
		expect(next).toContain("recording_count: 2");
		expect(next).toContain("Mobile Mockups|Mobile Mockups]] (2 meetings)");
		expect(next).toContain("## My notes\n\nMaya prefers async reviews.");
	});

	it("upgrades an untouched 1.2.x hub in place and leaves an edited 1.2.x hub alone", () => {
		const refresh = plan(entries, "", [`${folder}/People/Maya Lin.md`]).hubRefreshes.find((item) => item.path.endsWith("/Maya Lin.md"));
		if (!refresh) throw new Error("missing refresh");
		const legacy = ["---", "type: heypocket-person", "---", "", "# Maya Lin", "", "Recordings that name this person link here.", ""].join("\n");
		expect(refreshHubFile(legacy, refresh, { userNote: false })).toBe(refresh.body);
		const edited = `${legacy}\nMaya owns the rollout.\n`;
		expect(refreshHubFile(edited, refresh, { userNote: false })).toBeNull();
	});

	it("retires an older generated hub once an alias moves the person into your own note", () => {
		const result = plan(entries, "Speaker 1 = People/Maya Lin", [`${folder}/People/Maya Lin.md`]);
		expect(result.retiredHubs).toEqual([`${folder}/People/Maya Lin.md`]);
		expect(isGeneratedOnlyHub(renderHubNote("person", "Maya Lin"))).toBe(true);
		expect(isGeneratedOnlyHub(`${renderHubNote("person", "Maya Lin")}\nNotes I wrote.\n`)).toBe(false);
		expect(isGeneratedOnlyHub(renderHubNote("person", "Maya Lin").replace("type: heypocket-person\n", "type: heypocket-person\nrole: Lead\n"))).toBe(false);
	});

	it("merges plugin properties without touching other keys", () => {
		expect(mergeFrontmatterProperties("# Title\n", ["heypocket_hub: person"])).toBe("---\nheypocket_hub: person\n---\n# Title\n");
		expect(mergeFrontmatterProperties("---\ntags:\n- people\ntop_threads:\n  - \"old\"\n---\nBody\n", ["top_threads: []"])).toBe(
			"---\ntags:\n- people\ntop_threads: []\n---\nBody\n",
		);
	});

	it("finds aliased and generated people in the People base, and threads in the Threads base", () => {
		const people = renderPeopleBase();
		expect(people).toContain("    - or:\n        - 'type == \"heypocket-person\"'\n        - 'heypocket_hub == \"person\"'");
		expect(renderThreadsBase()).toContain("'heypocket_hub == \"thread\"'");
	});
});

function templateRecording(): Recording {
	return {
		id: "rec_template",
		title: "Launch sync",
		recording_at: "2026-12-04T15:00:00.000Z",
		created_at: "2026-12-04T15:00:00.000Z",
		speakers: { SPEAKER_00: { name: "Maya Lin" } },
		transcript: { segments: [{ speakerName: "Maya Lin", text: "Pricing is settled." }] },
		summarizations: {
			sum: {
				processingStatus: "completed",
				updatedAt: "2026-12-04T16:00:00.000Z",
				v2: {
					summary: {
						markdown: "## Launch Plan\n\nWe ship Atlas in March.\n\n### Pricing Tiers\n\nThree tiers for the Nimbus bundle.\n\n#### Deep Detail Notes\n\nDetail.",
					},
					actionItems: { actions: [{ id: "a1", label: "Draft the brief", assignee: "Maya Lin" }] },
				},
			},
		},
	};
}

describe("custom template safety", () => {
	it("keeps the transcript out of the starter template so it never turns transcripts on", () => {
		expect(STARTER_NOTE_TEMPLATE).not.toContain("{{transcript}}");
		expect(STARTER_NOTE_TEMPLATE).toContain("## Action items\n\n{{action_items}}");
		expect(templateWarnings(STARTER_NOTE_TEMPLATE)).toEqual([]);
		const note = renderNewNote(templateRecording(), { includeTranscript: false, includeActionItems: true, template: STARTER_NOTE_TEMPLATE });
		expect(note).not.toContain("Pricing is settled.");
	});

	it("warns when the Action items heading or placeholder is missing", () => {
		expect(templateWarnings("")).toEqual([]);
		const missingBoth = templateWarnings("# {{title}}\n\n{{summary}}");
		expect(missingBoth).toHaveLength(1);
		expect(missingBoth[0]).toContain('"## Action items" and {{action_items}}');
		expect(missingBoth[0]).toContain("Action Items rollup and person hubs");
		expect(templateWarnings("## Tasks\n\n{{action_items}}")[0]).toContain('missing "## Action items".');
		expect(templateWarnings("## Action items\n\n{{actions}}")).toEqual([
			expect.stringContaining("{{action_items}}"),
			"Unknown placeholders are left as typed: {{actions}}.",
		]);
	});

	it("fills {{topics}} with exactly the threads in the Connections section", () => {
		const note = renderNewNote(templateRecording(), {
			includeTranscript: false,
			includeActionItems: true,
			mindMap: { folder, graphLinks: true },
			template: "T: {{topics}}\n\n## Action items\n\n{{action_items}}",
		});
		const names = (line: string | undefined) =>
			[...(line ?? "").matchAll(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g)].map((match) => match[2] ?? match[1]?.split("/").pop() ?? "");
		const fromTemplate = names(/^T: (.*)$/m.exec(note)?.[1]);
		const fromConnections = names(/^Threads: (.*)$/m.exec(note)?.[1]);
		expect(fromTemplate.length).toBeGreaterThan(0);
		expect(fromTemplate).toEqual(fromConnections);
		expect(fromTemplate).toEqual(["Atlas", "Nimbus"]);
	});
});

describe("sync completion notice", () => {
	const base = { created: 0, updated: 0, skipped: 0, skippedShort: 0, skippedOutOfRange: 0, minDurationSeconds: 0, duplicates: 0, errors: 0 };

	it("says how many recordings synced and how many were skipped", () => {
		expect(formatSyncSummary({ ...base, created: 12, skipped: 3 })).toBe("HeyPocket Sync: synced 12 recordings (12 new, 3 unchanged).");
		expect(formatSyncSummary({ ...base, created: 1 })).toBe("HeyPocket Sync: synced 1 recording (1 new).");
		expect(formatSyncSummary({ ...base, skipped: 7 })).toBe("HeyPocket Sync: everything is up to date (7 unchanged).");
		expect(formatSyncSummary({ ...base, updated: 2, skippedShort: 1, minDurationSeconds: 30, errors: 1 })).toBe(
			"HeyPocket Sync: synced 2 recordings (2 updated, 1 shorter than 30s left out, 1 error).",
		);
	});
});
