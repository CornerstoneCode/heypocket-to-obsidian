import { describe, expect, it } from "vitest";
import { recordingMatchesTagFilter } from "../src/core";
import { teamStandupRecording } from "./fixtures";

describe("tag filters", () => {
	const recording = teamStandupRecording();

	it("keeps every recording when both lists are empty", () => {
		expect(recordingMatchesTagFilter(recording, "", "")).toBe(true);
		expect(recordingMatchesTagFilter(recording, "  , ", " , ")).toBe(true);
	});

	it("matches include tags without caring about case", () => {
		expect(recordingMatchesTagFilter(recording, "Meeting", "")).toBe(true);
		expect(recordingMatchesTagFilter(recording, "standup", "")).toBe(false);
	});

	it("lets an exclude tag win over an include tag", () => {
		expect(recordingMatchesTagFilter(recording, "meeting", "PRODUCT")).toBe(false);
		expect(recordingMatchesTagFilter(teamStandupRecording({ tags: [] }), "meeting", "")).toBe(false);
		expect(recordingMatchesTagFilter(teamStandupRecording({ tags: [] }), "", "private")).toBe(true);
	});
});
