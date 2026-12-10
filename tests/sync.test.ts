import { describe, expect, it } from "vitest";
import { lookbackStartDate, planSync, selectForFetch, type ExistingNote, type Recording } from "../src/core";
import { teamStandupRecording } from "./fixtures";

function listed(partial: Partial<Recording> & Pick<Recording, "id">): Recording {
	return {
		title: "Team Standup",
		recording_at: "2026-02-17T15:02:00.000Z",
		updated_at: "2026-02-18T12:00:05.000Z",
		...partial,
	};
}

describe("sync planning", () => {
	it("creates a note when the id is new", () => {
		const plan = planSync({
			recordings: [teamStandupRecording()],
			existing: [],
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			force: false,
		});
		expect(plan.creates.map((item) => item.path)).toEqual(["HeyPocket/2026-02-17 Team Standup.md"]);
		expect(plan.updates).toEqual([]);
		expect(plan.duplicates).toEqual([]);
	});

	it("updates a moved note in place and skips an unchanged timestamp", () => {
		const existing: ExistingNote[] = [
			{
				path: "Archive/custom name.md",
				heypocketId: "rec_abc123",
				heypocketUpdated: "2026-02-18T12:00:05.000Z",
			},
		];
		const skipped = planSync({
			recordings: [teamStandupRecording()],
			existing,
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			force: false,
		});
		expect(skipped.creates).toEqual([]);
		expect(skipped.updates).toEqual([]);
		expect(skipped.skips).toEqual([{ kind: "skip", id: "rec_abc123", path: "Archive/custom name.md" }]);

		const changed = planSync({
			recordings: [teamStandupRecording({ updated_at: "2026-02-19T00:00:00.000Z" })],
			existing,
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			force: false,
		});
		expect(changed.updates.map((item) => item.path)).toEqual(["Archive/custom name.md"]);
		expect(changed.creates).toEqual([]);
	});

	it("resyncs unchanged notes when force is set", () => {
		const plan = planSync({
			recordings: [teamStandupRecording()],
			existing: [
				{
					path: "Archive/custom name.md",
					heypocketId: "rec_abc123",
					heypocketUpdated: "2026-02-18T12:00:05.000Z",
				},
			],
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			force: true,
		});
		expect(plan.updates).toHaveLength(1);
		expect(plan.skips).toEqual([]);
	});

	it("reports duplicate ids and does not write either note", () => {
		const plan = planSync({
			recordings: [teamStandupRecording()],
			existing: [
				{ path: "HeyPocket/one.md", heypocketId: "rec_abc123", heypocketUpdated: "old" },
				{ path: "Archive/two.md", heypocketId: "rec_abc123", heypocketUpdated: "old" },
			],
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			force: true,
		});
		expect(plan.creates).toEqual([]);
		expect(plan.updates).toEqual([]);
		expect(plan.duplicates).toEqual([
			{ kind: "duplicate", id: "rec_abc123", paths: ["Archive/two.md", "HeyPocket/one.md"] },
		]);
	});

	it("does not overwrite a file that belongs to a different note", () => {
		const plan = planSync({
			recordings: [teamStandupRecording()],
			existing: [],
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			force: false,
			isPathTaken: (path) => path === "HeyPocket/2026-02-17 Team Standup.md",
		});
		expect(plan.creates.map((item) => item.path)).toEqual(["HeyPocket/2026-02-17 Team Standup-rec_abc123.md"]);
	});

	it("suffixes the second new recording that wants the same file name", () => {
		const second = teamStandupRecording({
			id: "rec_other",
			updated_at: "2026-02-18T13:00:00.000Z",
		});
		const plan = planSync({
			recordings: [teamStandupRecording(), second],
			existing: [],
			folder: "HeyPocket",
			filenamePattern: "YYYY-MM-DD Title",
			force: false,
		});
		expect(plan.creates.map((item) => item.path)).toEqual([
			"HeyPocket/2026-02-17 Team Standup.md",
			"HeyPocket/2026-02-17 Team Standup-rec_other.md",
		]);
	});

	it("skips a detail fetch when the listed timestamp is unchanged", () => {
		const selection = selectForFetch(
			[listed({ id: "rec_abc123" }), listed({ id: "rec_new", updated_at: "2026-03-01T00:00:00.000Z" })],
			[{ path: "Archive/custom name.md", heypocketId: "rec_abc123", heypocketUpdated: "2026-02-18T12:00:05.000Z" }],
			false,
		);
		expect(selection.unchanged).toEqual([{ id: "rec_abc123", path: "Archive/custom name.md" }]);
		expect(selection.fetch.map((item) => item.id)).toEqual(["rec_new"]);
		expect(selection.duplicates).toEqual([]);
	});

	it("does not fetch an id that already has duplicate notes", () => {
		const selection = selectForFetch(
			[listed({ id: "rec_abc123" })],
			[
				{ path: "A.md", heypocketId: "rec_abc123", heypocketUpdated: null },
				{ path: "B.md", heypocketId: "rec_abc123", heypocketUpdated: null },
			],
			true,
		);
		expect(selection.fetch).toEqual([]);
		expect(selection.duplicates).toEqual([{ id: "rec_abc123", paths: ["A.md", "B.md"] }]);
	});

	it("keeps the newer list row when the same id appears twice", () => {
		const selection = selectForFetch(
			[
				listed({ id: "rec_abc123", updated_at: "2026-02-01T00:00:00.000Z", title: "Old" }),
				listed({ id: "rec_abc123", updated_at: "2026-03-01T00:00:00.000Z", title: "New" }),
			],
			[],
			false,
		);
		expect(selection.fetch).toHaveLength(1);
		expect(selection.fetch[0]?.title).toBe("New");
	});
});

describe("lookback start date", () => {
	it("omits the filter for all history and subtracts whole UTC days otherwise", () => {
		const now = new Date("2026-12-10T15:00:00.000Z");
		expect(lookbackStartDate(0, now)).toBeUndefined();
		expect(lookbackStartDate(-5, now)).toBeUndefined();
		expect(lookbackStartDate(30, now)).toBe("2026-11-10");
		expect(lookbackStartDate(1, now)).toBe("2026-12-09");
		expect(lookbackStartDate(1, new Date("2024-03-01T00:30:00.000Z"))).toBe("2024-02-29");
	});
});
