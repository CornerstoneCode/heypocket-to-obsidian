/**
 * Obsidian Bases file for recording notes this plugin wrote.
 * Global filter is `source == "heypocket"` and a non-empty `heypocket_id`.
 * Mind map hubs are excluded even when an older hub still has `source: heypocket`.
 * The second view keeps notes that have a tag other than the plugin tag.
 */
export function renderRecordingsBase(): string {
	return [
		"filters:",
		"  and:",
		"    - 'source == \"heypocket\"'",
		"    - '!heypocket_id.isEmpty()'",
		"    - 'file.ext == \"md\"'",
		"properties:",
		"  file.name:",
		"    displayName: Name",
		"  note.date:",
		"    displayName: Date",
		"  note.duration:",
		"    displayName: Duration",
		"  note.tags:",
		"    displayName: Tags",
		"  note.heypocket_updated:",
		"    displayName: Updated",
		"views:",
		"  - type: table",
		"    name: All Recordings",
		"    order:",
		"      - file.name",
		"      - date",
		"      - duration",
		"      - tags",
		"      - heypocket_updated",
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
		"      - duration",
		"      - tags",
		"      - heypocket_updated",
		"    sort:",
		"      - property: date",
		"        direction: DESC",
		"",
	].join("\n");
}

export const BASES_FILE_NAME = "HeyPocket Recordings.base";
