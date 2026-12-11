/**
 * Obsidian Bases file for notes this plugin wrote.
 * Global filter is `source == "heypocket"`. The second view keeps notes that
 * have a tag other than the plugin tag.
 */
export function renderRecordingsBase(): string {
	return [
		"filters:",
		"  and:",
		"    - 'source == \"heypocket\"'",
		"    - 'file.ext == \"md\"'",
		"properties:",
		"  file.name:",
		"    displayName: Name",
		"  date:",
		"    displayName: Date",
		"  duration:",
		"    displayName: Duration",
		"  tags:",
		"    displayName: Tags",
		"  heypocket_updated:",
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
