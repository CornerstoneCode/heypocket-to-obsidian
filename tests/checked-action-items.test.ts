import { describe, expect, it } from "vitest";
import { extractCheckedActionItems, extractOpenActionItems, withoutCheckedActionItems } from "../src/core";

const note = [
	"---",
	'heypocket_id: "rec_1"',
	"---",
	"<!-- heypocket:start -->",
	"## Summary",
	"",
	"- [x] Not an action item, it sits in the summary",
	"",
	"## Action items",
	"",
	"- [x] Schedule the go or no go review (Jordan Brooks, due 2026-12-18)",
	"- [ ] Freeze the beta feature list (Maya Lin, due 2026-12-16)",
	"- [X] Finish the profile screens",
	"",
	"## Connections",
	"",
	"- [x] Not an action item either",
	"<!-- heypocket:end -->",
	"",
	"- [x] Outside the managed block",
].join("\n");

describe("checked action items in a recording note", () => {
	it("reads checked and open items from the Action items section only", () => {
		expect(extractCheckedActionItems(note)).toEqual([
			"Schedule the go or no go review (Jordan Brooks, due 2026-12-18)",
			"Finish the profile screens",
		]);
		expect(extractOpenActionItems(note)).toEqual(["Freeze the beta feature list (Maya Lin, due 2026-12-16)"]);
	});

	it("drops items checked off in the note so hubs follow the note, not a stale Pocket status", () => {
		const fromPocket = [
			"Schedule the go or no go review (Jordan Brooks, due 2026-12-18)",
			"Freeze the beta feature list (Maya Lin, due 2026-12-16)",
			"finish  the profile screens",
		];
		expect(withoutCheckedActionItems(fromPocket, note)).toEqual(["Freeze the beta feature list (Maya Lin, due 2026-12-16)"]);
	});

	it("keeps every item when nothing is checked or the note has no managed block", () => {
		const items = ["Freeze the beta feature list"];
		expect(withoutCheckedActionItems(items, "# A note without a managed block\n\n- [x] Freeze the beta feature list\n")).toEqual(items);
	});
});
