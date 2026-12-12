/**
 * Bases formula that shows `duration` (stored as seconds) as 45s, 46m, 1h, or 1h 12m.
 * The note keeps the raw number, so sync and other tools are unaffected.
 */
export const DURATION_FORMULA =
	'if(duration.isEmpty(), "", if(duration < 60, duration.floor().toString() + "s", ' +
	'if(duration < 3600, (duration / 60).floor().toString() + "m", ' +
	'(duration / 3600).floor().toString() + "h" + ' +
	'if(((duration % 3600) / 60).floor() > 0, " " + ((duration % 3600) / 60).floor().toString() + "m", ""))))';

/**
 * Bases formula that shows `heypocket_updated` (an ISO UTC timestamp) as 2026-12-10 15:04 UTC.
 * It slices the stored text, so it does not depend on how Bases parses dates.
 */
export const UPDATED_FORMULA =
	'if(heypocket_updated.isEmpty(), "", heypocket_updated.slice(0, 10) + " " + heypocket_updated.slice(11, 16) + " UTC")';

/**
 * Obsidian Bases file for recording notes this plugin wrote.
 * Global filter is `source == "heypocket"` and a non-empty `heypocket_id`.
 * Mind map hubs are excluded even when an older hub still has `source: heypocket`.
 * Duration and Updated columns come from formulas. The second view keeps notes that have
 * a tag other than the plugin tag.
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
		'        - \'list(tags).filter(value != "heypocket").length > 0\'',
		"    order:",
		"      - file.name",
		"      - date",
		"      - formula.duration_label",
		"      - tags",
		"      - formula.updated_label",
		"    sort:",
		"      - property: date",
		"        direction: DESC",
		"",
	].join("\n");
}

export const BASES_FILE_NAME = "HeyPocket Recordings.base";
