/**
 * Bases formula that shows `note.duration` (stored as seconds) as 45s, 46m, 1h, or 1h 12m.
 * It reads `note.duration` explicitly so it never collides with the Bases `duration()` function.
 * The note keeps the raw number, so sync and other tools are unaffected.
 * The result is text, so clicking this column header sorts alphabetically. The Longest First view
 * sorts on the numeric `note.duration` property instead.
 */
export const DURATION_FORMULA =
	'if(note.duration.isEmpty(), "", if(note.duration < 60, note.duration.floor().toString() + "s", ' +
	'if(note.duration < 3600, (note.duration / 60).floor().toString() + "m", ' +
	'(note.duration / 3600).floor().toString() + "h" + ' +
	'if(((note.duration % 3600) / 60).floor() > 0, " " + ((note.duration % 3600) / 60).floor().toString() + "m", ""))))';

/**
 * Bases formula that shows `note.heypocket_updated` as 2026-12-10 09:04. The stored value is an
 * ISO UTC timestamp. Obsidian Bases reads it as a Date and shows it in the viewer's local time,
 * so the label carries no zone. `date()` accepts a Date or text, so the formula works whether
 * the property is read as a Date and time or as Text. Zero padded year to minute text sorts
 * chronologically, so the Updated column sorts correctly.
 */
export const UPDATED_FORMULA =
	'if(note.heypocket_updated, date(note.heypocket_updated).format("YYYY-MM-DD HH:mm"), "")';

/**
 * Obsidian Bases file for recording notes this plugin wrote.
 * Global filter is `source == "heypocket"` and a non-empty `heypocket_id`.
 * Mind map hubs are excluded even when an older hub still has `source: heypocket`.
 * Duration and Updated columns come from formulas. The second view keeps notes that have
 * a tag other than the plugin tag. The third view lists the longest recordings first.
 */
export function renderRecordingsBase(): string {
	return [
		"filters:",
		"  and:",
		"    - 'source == \"heypocket\"'",
		"    - '!heypocket_id.isEmpty()'",
		"    - 'file.ext == \"md\"'",
		"formulas:",
		"  duration_label: '" + DURATION_FORMULA + "'",
		"  updated_label: '" + UPDATED_FORMULA + "'",
		"properties:",
		"  file.name:",
		"    displayName: Name",
		"  note.date:",
		"    displayName: Date",
		"  formula.duration_label:",
		"    displayName: Duration",
		"  note.tags:",
		"    displayName: Tags",
		"  formula.updated_label:",
		"    displayName: Updated",
		"views:",
		"  - type: table",
		"    name: All Recordings",
		"    order:",
		"      - file.name",
		"      - date",
		"      - formula.duration_label",
		"      - tags",
		"      - formula.updated_label",
		"    sort:",
		"      - property: date",
		"        direction: DESC",
		"  - type: table",
		"    name: Recordings with Tags",
		"    filters:",
		"      and:",
		'        - \'list(tags).filter(value.toString().replace("#", "") != "heypocket").length > 0\'',
		"    order:",
		"      - file.name",
		"      - date",
		"      - formula.duration_label",
		"      - tags",
		"      - formula.updated_label",
		"    sort:",
		"      - property: date",
		"        direction: DESC",
		"  - type: table",
		"    name: Longest First",
		"    order:",
		"      - file.name",
		"      - date",
		"      - formula.duration_label",
		"      - tags",
		"      - formula.updated_label",
		"    sort:",
		"      - property: note.duration",
		"        direction: DESC",
		"",
	].join("\n");
}

export const BASES_FILE_NAME = "HeyPocket Recordings.base";
