import { describe, expect, it } from "vitest";
import { extractOpenActionItems, formatActionItem, renderActionItemsRollup, renderManagedBlock } from "../src/core";
import { teamStandupRecording } from "./fixtures";

const managed = renderManagedBlock(teamStandupRecording(), { includeTranscript: false, includeActionItems: true });

describe("action item due dates", () => {
	it("keeps the parenthetical due date by default", () => {
		expect(formatActionItem({ title: "Ship v2", assignee: "Dana", dueDate: "2026-02-20", status: "TODO" })).toBe(
			"- [ ] Ship v2 (Dana, due 2026-02-20)",
		);
	});

	it("uses the Obsidian Tasks calendar date when asked", () => {
		expect(
			formatActionItem(
				{ title: "Ship v2", assignee: "Dana", dueDate: "2026-02-20T18:00:00.000Z", status: "TODO" },
				{ tasksDueDate: true },
			),
		).toBe("- [ ] Ship v2 (Dana) 📅 2026-02-20");
		expect(formatActionItem({ title: "No owner", dueDate: "2026-04-01", status: "TODO" }, { tasksDueDate: true })).toBe(
			"- [ ] No owner 📅 2026-04-01",
		);
		expect(
			formatActionItem(
				{ label: "Draft the spec", assignee: "Dana", dueDate: "2026-02-20", status: "IN_PROGRESS" },
				{ tasksDueDate: true },
			),
		).toBe("- [ ] Draft the spec (Dana, IN_PROGRESS) 📅 2026-02-20");
	});
});

describe("action items rollup", () => {
	it("reads only open tasks from the managed action items section", () => {
		expect(extractOpenActionItems(managed)).toEqual([
			"Ship v2 by Friday (due 2026-02-20)",
			"Draft the spec (IN_PROGRESS)",
		]);
		expect(extractOpenActionItems("User task\n\n- [ ] Not from Pocket\n")).toEqual([]);
	});

	it("groups open items by recording, newest first, with a link back", () => {
		const rollup = renderActionItemsRollup([
			{
				path: "HeyPocket/2026-02-16 Older.md",
				title: "Older",
				date: "2026-02-16",
				openItems: ["Call Dana"],
			},
			{
				path: "HeyPocket/2026-02-17 Team Standup.md",
				title: "Team Standup",
				date: "2026-02-17",
				openItems: ["Ship v2 by Friday (due 2026-02-20)"],
			},
			{
				path: "HeyPocket/Undated.md",
				title: "Undated",
				date: null,
				openItems: ["Someday"],
			},
			{
				path: "HeyPocket/Done.md",
				title: "Done",
				date: "2026-02-18",
				openItems: [],
			},
		]);
		const standup = rollup.indexOf("Team Standup");
		const older = rollup.indexOf("Older");
		const undated = rollup.indexOf("Undated");
		expect(standup).toBeGreaterThan(-1);
		expect(older).toBeGreaterThan(standup);
		expect(undated).toBeGreaterThan(older);
		expect(rollup).toContain("## [[HeyPocket/2026-02-17 Team Standup|Team Standup]]");
		expect(rollup).toContain("- [ ] Ship v2 by Friday (due 2026-02-20)");
		expect(rollup).not.toContain("Done");
	});

	it("says when nothing is open", () => {
		expect(renderActionItemsRollup([])).toBe("# HeyPocket action items\n\nNo open action items.\n");
	});
});
