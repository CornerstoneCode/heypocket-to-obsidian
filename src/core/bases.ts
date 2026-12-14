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
		"  note.meeting_type:",
		"    displayName: Meeting type",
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
		"      - meeting_type",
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
export const PEOPLE_BASE_FILE_NAME = "HeyPocket People.base";
/** Written by 1.3.x. Retired on upgrade when it still holds the generated content. */
export const TOPICS_BASE_FILE_NAME = "HeyPocket Topics.base";
export const THREADS_BASE_FILE_NAME = "HeyPocket Threads.base";

const PEOPLE_COLUMNS = ["file.name", "recording_count", "top_threads", "collaborators", "open_action_items", "last_meeting"];
const TOPIC_COLUMNS = ["file.name", "recording_count", "key_people", "last_meeting"];

/**
 * Obsidian Bases file for person hubs from HeyPocket Mind Map.
 * A person hub is a generated note with `type: heypocket-person`, or your own note behind a speaker
 * alias, which carries `heypocket_hub: person` and keeps whatever `type` you gave it. Both match, so
 * aliased and generated people show up once each.
 * Hubs carry recording_count, top_threads, collaborators, open_action_items, and last_meeting.
 */
export function renderPeopleBase(): string {
	return [
		"filters:",
		"  and:",
		"    - or:",
		"        - 'type == \"heypocket-person\"'",
		"        - 'heypocket_hub == \"person\"'",
		"    - 'file.ext == \"md\"'",
		"properties:",
		"  file.name:",
		"    displayName: Person",
		"  note.recording_count:",
		"    displayName: Recordings",
		"  note.top_threads:",
		"    displayName: Top threads",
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
		"    - or:",
		"        - 'type == \"heypocket-topic\"'",
		"        - 'heypocket_hub == \"topic\"'",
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

/**
 * Obsidian Bases file for thread notes. Threads carry recording_count, key_people, and last_meeting.
 */
export function renderThreadsBase(): string {
	return [
		"filters:",
		"  and:",
		"    - or:",
		"        - 'type == \"heypocket-thread\"'",
		"        - 'heypocket_hub == \"thread\"'",
		"    - 'file.ext == \"md\"'",
		"properties:",
		"  file.name:",
		"    displayName: Thread",
		"  note.recording_count:",
		"    displayName: Meetings",
		"  note.key_people:",
		"    displayName: Key people",
		"  note.last_meeting:",
		"    displayName: Latest meeting",
		"views:",
		...tableView("All Threads", TOPIC_COLUMNS, "recording_count"),
		...tableView("Recent Threads", TOPIC_COLUMNS, "last_meeting"),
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
