import { describe, expect, it } from "vitest";
import {
	PEOPLE_HUB_ROOT,
	extractTranscript,
	parseSpeakerAliases,
	planMindMapFiles,
	renderConnectionsSection,
	resolveSpeaker,
	speakerWikilink,
} from "../src/core";
import { teamStandupRecording } from "./fixtures";

const aliases = parseSpeakerAliases("Mike G = People/Mike Gotfryd\nalice = People/Alice\n# comment\nnot a mapping\n");

describe("speaker aliases", () => {
	it("parses one mapping per line and ignores blanks and comments", () => {
		expect(aliases).toEqual([
			{ pocketName: "Mike G", notePath: "People/Mike Gotfryd" },
			{ pocketName: "alice", notePath: "People/Alice" },
		]);
	});

	it("links a mapped speaker to the vault note and shows that note's name", () => {
		const resolved = resolveSpeaker("mike g", aliases);
		expect(resolved).toEqual({
			displayName: "Mike Gotfryd",
			linkPath: "People/Mike Gotfryd",
			aliased: true,
		});
		expect(speakerWikilink(resolved)).toBe("[[People/Mike Gotfryd]]");
	});

	it("points an unmapped speaker at the people hub", () => {
		const resolved = resolveSpeaker("SPEAKER_01", []);
		expect(resolved.aliased).toBe(false);
		expect(resolved.displayName).toBe("Speaker 2");
		expect(resolved.linkPath).toBe(`${PEOPLE_HUB_ROOT}/Speaker 2`);
		expect(speakerWikilink(resolved)).toBe(`[[${PEOPLE_HUB_ROOT}/Speaker 2]]`);
	});

	it("uses the alias in the transcript and leaves unmapped names as plain text", () => {
		const recording = teamStandupRecording({
			transcript: {
				segments: [
					{ speakerName: "Mike G", speaker: "SPEAKER_00", text: "Hello" },
					{ speaker: "SPEAKER_01", text: "Hi" },
					{ speakerName: "Alice", text: "Named" },
				],
			},
		});
		const transcript = extractTranscript(recording, aliases);
		expect(transcript).toContain("**[[People/Mike Gotfryd]]:** Hello");
		expect(transcript).toContain("**Speaker 2:** Hi");
		expect(transcript).toContain("**[[People/Alice]]:** Named");
		expect(transcript).not.toContain(`${PEOPLE_HUB_ROOT}/Speaker 2`);
	});

	it("makes the alias note the person hub instead of a second note", () => {
		const section = renderConnectionsSection({ people: ["Mike G"], topics: [], tags: [] }, "HeyPocket/Mind Map", aliases);
		expect(section).toContain("[[People/Mike Gotfryd|Mike Gotfryd]]");
		expect(section).not.toContain("People/Mike G|");
		const plan = planMindMapFiles({
			entries: [
				{
					id: "rec_1",
					path: "HeyPocket/Note.md",
					title: "Note",
					people: ["Mike G", "Jordan"],
					topics: [],
					tags: [],
				},
			],
			folder: "HeyPocket/Mind Map",
			graphLinks: true,
			canvas: false,
			maxRecordings: 40,
			existingPaths: [],
			speakerAliases: aliases,
		});
		expect(plan.hubs.map((hub) => hub.path)).toEqual(["HeyPocket/Mind Map/People/Jordan.md"]);
		expect(plan.profileNotes.map((hub) => hub.path)).toEqual(["People/Mike Gotfryd.md"]);
		const mike = plan.profileNotes[0];
		expect(mike?.body).toContain("[[HeyPocket/Mind Map/People/Jordan|Jordan]] (1 meeting)");
		const jordan = plan.hubs[0];
		expect(jordan?.body).toContain("[[People/Mike Gotfryd|Mike Gotfryd]] (1 meeting)");
	});

	it("lets the last mapping win", () => {
		const parsed = parseSpeakerAliases("Mike G = People/Old\nMike G = People/Mike Gotfryd");
		expect(resolveSpeaker("Mike G", parsed).linkPath).toBe("People/Mike Gotfryd");
	});
});
