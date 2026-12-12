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
export const PEOPLE_BASE_FILE_NAME = "HeyPocket People.base";
export const TOPICS_BASE_FILE_NAME = "HeyPocket Topics.base";

const PEOPLE_COLUMNS = ["file.name", "recording_count", "top_topics", "collaborators", "open_action_items", "last_meeting"];
const TOPIC_COLUMNS = ["file.name", "recording_count", "key_people", "last_meeting"];

/**
 * Obsidian Bases file for person hubs from HeyPocket Mind Map.
 * Hubs carry recording_count, top_topics, collaborators, open_action_items, and last_meeting.
 */
export function renderPeopleBase(): string {
	return [
		"filters:",
		"  and:",
		"    - 'type == \"heypocket-person\"'",
		"    - 'file.ext == \"md\"'",
		"properties:",
		"  file.name:",
		"    displayName: Person",
		"  note.recording_count:",
		"    displayName: Recordings",
		"  note.top_topics:",
		"    displayName: Top topics",
		"  note.collaborators:",
		"    displayName: Frequent collaborators",
		"  note.open_action_items:",
		"    displayName: Open action items",
		"  note.last_meeting:",
		"    displayName: Last meeting",
		"views:",
		...tableView("All People", PEOPLE_COLUMNS, "recording_count"),
		...tableView("People with Open Action Items", PEOPLE_COLUMNS, "open_action_items", "open_action_items > 0"),
		...tableView("Recently Active People", PEOPLE_COLUMNS, "last_meeting"),
		"",
	].join("\n");
}

/**
 * Obsidian Bases file for topic hubs from HeyPocket Mind Map.
 * Hubs carry recording_count, key_people, and last_meeting.
 */
export function renderTopicsBase(): string {
	return [
		"filters:",
		"  and:",
		"    - 'type == \"heypocket-topic\"'",
		"    - 'file.ext == \"md\"'",
		"properties:",
		"  file.name:",
		"    displayName: Topic",
		"  note.recording_count:",
		"    displayName: Recordings",
		"  note.key_people:",
		"    displayName: Key people",
		"  note.last_meeting:",
		"    displayName: Latest meeting",
		"views:",
		...tableView("All Topics", TOPIC_COLUMNS, "recording_count"),
		...tableView("Recent Topics", TOPIC_COLUMNS, "last_meeting"),
		"",
	].join("\n");
}

function tableView(name: string, columns: readonly string[], sortBy: string, filter?: string): string[] {
	return [
		"  - type: table",
		`    name: ${name}`,
		...(filter ? ["    filters:", "      and:", `        - '${filter}'`] : []),
		"    order:",
		...columns.map((column) => `      - ${column}`),
		"    sort:",
		`      - property: ${sortBy}`,
		"        direction: DESC",
	];
}
