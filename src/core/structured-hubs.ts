import { MANAGED_BLOCK_END, MANAGED_BLOCK_START } from "./types";
import { mergeOwned, taskTitleKey } from "./merge";
import { parseLocalParts } from "./filename";
import { yamlString } from "./note";
import {
	dataRoot,
	localDate,
	wikiLink,
	renderContextLines,
	renderStructuredFrontmatterLines,
	replaceContextLines,
	MEETINGS_FOLDER,
	STRUCTURED_OWNED_KEYS,
	type MeetingLinks,
	type StructuredFrontmatter,
} from "./structured";

/**
 * Hub notes, the action items rollup, and the Bases file for the structured layout. All of it is
 * built from the meeting notes in the vault, so what a hub says always matches the notes.
 */

export interface ParsedTask {
	/** Text without the owner and due date. */
	label: string;
	owner: string;
	/** YYYY-MM-DD or empty. */
	due: string;
	done: boolean;
}

export interface MeetingRecord {
	path: string;
	id: string;
	title: string;
	/** Local YYYY-MM-DD or empty. */
	date: string;
	/** Local YYYY-MM-DD HH:mm, for sorting. */
	when: string;
	attendees: string[];
	series?: string;
	projects: string[];
	tasks: ParsedTask[];
	decisions: string[];
	updated?: string;
}

type FrontmatterValue = string | string[];

function unquote(raw: string): string {
	const text = raw.trim();
	if (text.startsWith('"')) {
		try {
			const parsed: unknown = JSON.parse(text);
			if (typeof parsed === "string") return parsed;
		} catch {
			// fall through to the plain value
		}
	}
	if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) return text.slice(1, -1);
	return text;
}

/** Top-level keys from simple YAML frontmatter: scalars and lists of scalars. */
export function parseSimpleFrontmatter(content: string): Record<string, FrontmatterValue> | null {
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
	if (!match) return null;
	const result: Record<string, FrontmatterValue> = {};
	let listKey: string | null = null;
	for (const line of (match[1] ?? "").split(/\r?\n/)) {
		const item = /^\s+-\s+(.*)$/.exec(line);
		if (item && listKey) {
			const list = result[listKey];
			if (Array.isArray(list)) list.push(unquote(item[1] ?? ""));
			continue;
		}
		const pair = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
		if (!pair) continue;
		const key = pair[1] ?? "";
		const value = (pair[2] ?? "").trim();
		if (value === "") {
			result[key] = [];
			listKey = key;
		} else if (value === "[]") {
			result[key] = [];
			listKey = null;
		} else if (value.startsWith("[") && value.endsWith("]")) {
			result[key] = value.slice(1, -1).split(",").map(unquote).filter((part) => part.length > 0);
			listKey = null;
		} else {
			result[key] = unquote(value);
			listKey = null;
		}
	}
	return result;
}

/** The label of [[path|Label]], the target of [[path]], or the text itself. */
export function linkLabel(value: string): string {
	const match = /^\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]\s*$/.exec(value);
	if (!match) return value.trim();
	return (match[2] ?? match[1]?.split("/").pop() ?? "").trim();
}

function asList(value: FrontmatterValue | undefined): string[] {
	if (value === undefined) return [];
	return (Array.isArray(value) ? value : [value]).map((item) => item.trim()).filter((item) => item.length > 0);
}

function asString(value: FrontmatterValue | undefined): string {
	if (value === undefined) return "";
	return Array.isArray(value) ? value[0] ?? "" : value;
}

const TASK_LINE = /^\s*[-*+]\s+\[([ xX])\]\s+(.+?)\s*$/;

/** "Send the deck (Maya Lin) 📅 2026-12-10" into its parts. */
export function parseTaskText(text: string, done = false): ParsedTask {
	let rest = text.replace(/\s+/g, " ").trim();
	let due = "";
	const dueMatch = /\s*\u{1F4C5}\s*(\d{4}-\d{2}-\d{2})\s*$/u.exec(rest);
	if (dueMatch) {
		due = dueMatch[1] ?? "";
		rest = rest.slice(0, dueMatch.index).trim();
	}
	rest = rest.replace(/\s*\[\[[^\]]+\]\]\s*$/, "").trim();
	let owner = "";
	const ownerMatch = /\s*\(([^()]*)\)\s*$/.exec(rest);
	if (ownerMatch) {
		const extras = (ownerMatch[1] ?? "").split(",").map((part) => part.trim());
		for (const part of extras) {
			const dueText = /^due (\d{4}-\d{2}-\d{2})$/.exec(part);
			if (dueText) {
				if (!due) due = dueText[1] ?? "";
				continue;
			}
			if (/^[A-Z_]+$/.test(part)) continue;
			if (!owner && part) owner = part;
		}
		rest = rest.slice(0, ownerMatch.index).trim();
	}
	return { label: rest, owner, due, done };
}

function managedInnerText(content: string): string {
	const start = content.indexOf(MANAGED_BLOCK_START);
	if (start === -1) return "";
	const end = content.indexOf(MANAGED_BLOCK_END, start);
	return end === -1 ? "" : content.slice(start + MANAGED_BLOCK_START.length, end);
}

function sectionLines(block: string, heading: string): string[] {
	const lines = block.split(/\r?\n/);
	const out: string[] = [];
	let inside = false;
	for (const line of lines) {
		const match = /^##\s+(.+?)\s*$/.exec(line.trim());
		if (match) {
			inside = (match[1] ?? "").toLowerCase() === heading.toLowerCase();
			continue;
		}
		if (inside) out.push(line);
	}
	return out;
}

/** What a structured meeting note says, read back from the vault. Null for anything else. */
export function readMeetingRecord(path: string, content: string): MeetingRecord | null {
	const fm = parseSimpleFrontmatter(content);
	if (!fm) return null;
	const id = asString(fm["heypocket_id"]).trim();
	if (!id) return null;
	const dateValue = asString(fm["date"]);
	const parts = parseLocalParts(dateValue);
	const block = managedInnerText(content);
	const tasks: ParsedTask[] = [];
	for (const line of sectionLines(block, "Action items")) {
		const match = TASK_LINE.exec(line);
		if (match) tasks.push(parseTaskText(match[2] ?? "", (match[1] ?? " ") !== " "));
	}
	const decisions = sectionLines(block, "Decisions")
		.map((line) => /^\s*[-*+]\s+(.+)$/.exec(line)?.[1]?.trim() ?? "")
		.filter((line) => line.length > 0);
	const series = linkLabel(asString(fm["series"]));
	const updated = asString(fm["heypocket_updated"]);
	return {
		path,
		id,
		title: asString(fm["title"]) || path.split("/").pop()?.replace(/\.md$/i, "") || "Untitled",
		date: localDate(parts),
		when: parts ? `${localDate(parts)} ${parts.hh}:${parts.min}` : "",
		attendees: asList(fm["attendees"]).map(linkLabel),
		...(series ? { series } : {}),
		projects: asList(fm["projects"]).map(linkLabel),
		tasks,
		decisions,
		...(updated ? { updated } : {}),
	};
}

// ---------------------------------------------------------------------------------------------
// Hubs

function occurrenceLine(meeting: MeetingRecord): string {
	return `- ${wikiLink(meeting.path, meeting.when || meeting.date || meeting.title)}`;
}

export type HubKind = "series" | "project" | "person";

function meetingLine(meeting: MeetingRecord): string {
	const when = meeting.when || meeting.date || "Undated";
	return `- ${when} ${wikiLink(meeting.path, meeting.title)}`;
}

function followUpLine(task: ParsedTask, meeting: MeetingRecord): string {
	const owner = task.owner ? `, ${task.owner}` : "";
	const due = task.due ? `, due ${task.due}` : "";
	return `- ${task.label}${owner}${due}. From ${wikiLink(meeting.path, meeting.date || meeting.title)}`;
}

function openFollowUps(meetings: readonly MeetingRecord[], filter: (task: ParsedTask) => boolean = () => true): string[] {
	const lines: string[] = [];
	for (const meeting of [...meetings].sort((a, b) => b.when.localeCompare(a.when))) {
		for (const task of meeting.tasks) if (!task.done && task.label && filter(task)) lines.push(followUpLine(task, meeting));
	}
	return lines;
}

/** The part of a hub the plugin writes. Meetings are oldest first for a series, newest first otherwise. */
export function renderStructuredHubBlock(kind: HubKind, name: string, meetings: readonly MeetingRecord[]): string {
	const ordered = [...meetings].sort((a, b) => a.when.localeCompare(b.when) || a.path.localeCompare(b.path));
	const lines: string[] = [MANAGED_BLOCK_START];
	if (kind === "series") {
		lines.push(`## Occurrences (${ordered.length})`, "", ...ordered.map(occurrenceLine));
		const open = openFollowUps(ordered);
		lines.push("", "## Open follow-ups", "", ...(open.length > 0 ? open : ["None."]));
	} else if (kind === "project") {
		const newest = [...ordered].reverse();
		lines.push(`## Meetings (${newest.length})`, "", ...newest.map(meetingLine));
		const open = openFollowUps(newest);
		lines.push("", "## Open follow-ups", "", ...(open.length > 0 ? open : ["None."]));
		const decisions: string[] = [];
		for (const meeting of newest) {
			for (const decision of meeting.decisions) {
				if (decisions.length >= 15) break;
				decisions.push(`- ${decision} (${wikiLink(meeting.path, meeting.date || meeting.title)})`);
			}
		}
		if (decisions.length > 0) lines.push("", "## Recent decisions", "", ...decisions);
	} else {
		const newest = [...ordered].reverse();
		lines.push(`## Meetings (${newest.length})`, "", ...newest.map(meetingLine));
		const key = name.toLowerCase();
		const open = openFollowUps(newest, (task) => task.owner.toLowerCase() === key);
		lines.push("", `## Open items for ${name}`, "", ...(open.length > 0 ? open : ["None."]));
	}
	lines.push(MANAGED_BLOCK_END);
	return lines.join("\n");
}

export const STRUCTURED_HUB_OWNED_KEYS = [
	"heypocket_hub",
	"source",
	"thread_kind",
	"recording_count",
	"last_meeting",
	"key_people",
	"top_threads",
	"open_action_items",
] as const;

export interface StructuredHubMeta {
	kind: HubKind;
	recordingCount: number;
	lastMeeting?: string;
	keyPeople?: readonly string[];
	topThreads?: readonly string[];
	openActionItems: number;
	threadKind?: string;
}

export function renderStructuredHubFrontmatterLines(meta: StructuredHubMeta): string[] {
	const lines: string[] = [`heypocket_hub: ${meta.kind}`, "source: heypocket"];
	if (meta.threadKind) lines.push(`thread_kind: ${yamlString(meta.threadKind)}`);
	lines.push(`recording_count: ${meta.recordingCount}`);
	if (meta.lastMeeting) lines.push(`last_meeting: ${yamlString(meta.lastMeeting)}`);
	if (meta.keyPeople && meta.keyPeople.length > 0) {
		lines.push("key_people:", ...meta.keyPeople.map((item) => `  - ${yamlString(item)}`));
	}
	if (meta.topThreads && meta.topThreads.length > 0) {
		lines.push("top_threads:", ...meta.topThreads.map((item) => `  - ${yamlString(item)}`));
	}
	lines.push(`open_action_items: ${meta.openActionItems}`);
	return lines;
}

export function computeStructuredHubMeta(
	kind: HubKind,
	name: string,
	meetings: readonly MeetingRecord[],
	ownerName = "",
): StructuredHubMeta {
	const sorted = [...meetings].sort((a, b) => b.when.localeCompare(a.when) || a.path.localeCompare(b.path));
	const lastMeeting = sorted.find((m) => m.date)?.date;
	const owner = ownerName.trim().toLowerCase();
	if (kind === "person") {
		const lower = name.toLowerCase();
		let openActionItems = 0;
		const threadCounts = new Map<string, number>();
		for (const m of sorted) {
			for (const t of m.tasks) if (!t.done && t.owner.toLowerCase() === lower) openActionItems += 1;
			if (m.series) threadCounts.set(m.series, (threadCounts.get(m.series) ?? 0) + 1);
			for (const p of m.projects) threadCounts.set(p, (threadCounts.get(p) ?? 0) + 1);
		}
		const topThreads = [...threadCounts.entries()]
			.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
			.slice(0, 5)
			.map(([thread]) => thread);
		return {
			kind,
			recordingCount: sorted.length,
			...(lastMeeting ? { lastMeeting } : {}),
			...(topThreads.length > 0 ? { topThreads } : {}),
			openActionItems,
		};
	}

	let openActionItems = 0;
	const peopleCounts = new Map<string, number>();
	for (const m of sorted) {
		for (const t of m.tasks) if (!t.done && t.label) openActionItems += 1;
		for (const person of new Set(m.attendees)) {
			if (person.toLowerCase() === owner) continue;
			peopleCounts.set(person, (peopleCounts.get(person) ?? 0) + 1);
		}
	}
	const keyPeople = [...peopleCounts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, 6)
		.map(([person]) => person);
	return {
		kind,
		threadKind: kind === "project" ? "Project" : "Series",
		recordingCount: sorted.length,
		...(lastMeeting ? { lastMeeting } : {}),
		...(keyPeople.length > 0 ? { keyPeople } : {}),
		openActionItems,
	};
}

/** A new hub note. Text you add below the block is never touched. */
export function renderStructuredHubNote(kind: HubKind, block: string, meta?: StructuredHubMeta): string {
	const fm = meta ? renderStructuredHubFrontmatterLines(meta) : [`heypocket_hub: ${kind}`, "source: heypocket"];
	return ["---", ...fm, "---", block, "", ""].join("\n");
}

/** Update an existing hub note's owned frontmatter and managed block, keeping user text and extra properties. */
export function updateStructuredHubNote(content: string, block: string, meta: StructuredHubMeta): string {
	const withFm = mergeOwned(content, STRUCTURED_HUB_OWNED_KEYS, () => renderStructuredHubFrontmatterLines(meta));
	return replaceOrAppendBlock(withFm, block);
}

/** Put the block in an existing note: replace the old block, or add one at the end. */
export function replaceOrAppendBlock(content: string, block: string): string {
	const start = content.indexOf(MANAGED_BLOCK_START);
	const end = start === -1 ? -1 : content.indexOf(MANAGED_BLOCK_END, start);
	const newline = content.includes("\r\n") ? "\r\n" : "\n";
	const normalized = block.split("\n").join(newline);
	if (start !== -1 && end !== -1) return content.slice(0, start) + normalized + content.slice(end + MANAGED_BLOCK_END.length);
	const trimmed = content.replace(/\s+$/, "");
	return `${trimmed}${trimmed ? newline + newline : ""}${normalized}${newline}`;
}

/** True when a hub note holds nothing but what the plugin wrote. */
export function isGeneratedOnlyHubNote(content: string): boolean {
	const start = content.indexOf(MANAGED_BLOCK_START);
	const end = start === -1 ? -1 : content.indexOf(MANAGED_BLOCK_END, start);
	if (start === -1 || end === -1) return false;
	const outside = (content.slice(0, start) + content.slice(end + MANAGED_BLOCK_END.length))
		.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")
		.trim();
	return outside.length === 0;
}

// ---------------------------------------------------------------------------------------------
// Action items rollup

export interface RollupOptions {
	ownerName: string;
	/** Local YYYY-MM-DD. Items due before it are overdue. */
	today: string;
}

/** One action items note: Overdue, Mine, then Others. Checking an item here checks it in the meeting. */
export function renderStructuredRollupBlock(meetings: readonly MeetingRecord[], options: RollupOptions): string {
	const owner = options.ownerName.trim().toLowerCase();
	const mine = (task: ParsedTask) => {
		const who = task.owner.toLowerCase();
		return who === "me" || (owner.length > 0 && who === owner);
	};
	const overdue: string[] = [];
	const own: string[] = [];
	const others: string[] = [];
	type Row = { task: ParsedTask; meeting: MeetingRecord };
	const rows: Row[] = [];
	for (const meeting of meetings) for (const task of meeting.tasks) if (!task.done && task.label) rows.push({ task, meeting });
	rows.sort(
		(a, b) =>
			(a.task.due || "9999").localeCompare(b.task.due || "9999") ||
			b.meeting.when.localeCompare(a.meeting.when) ||
			a.meeting.path.localeCompare(b.meeting.path) ||
			a.task.label.localeCompare(b.task.label),
	);
	for (const { task, meeting } of rows) {
		const ownerText = task.owner ? ` (${task.owner})` : "";
		const due = task.due ? ` \u{1F4C5} ${task.due}` : "";
		const label = meeting.date ? `${meeting.title} ${meeting.date}` : meeting.title;
		const line = `- [ ] ${task.label}${ownerText} ${wikiLink(meeting.path, label)}${due}`;
		if (task.due && task.due < options.today) overdue.push(line);
		else if (mine(task)) own.push(line);
		else others.push(line);
	}
	const section = (heading: string, lines: string[]) => [`## ${heading} (${lines.length})`, "", ...(lines.length > 0 ? lines : ["None."]), ""];
	return [
		MANAGED_BLOCK_START,
		...section("Overdue", overdue),
		...section("Mine", own),
		...section("Others", others),
		"Check an item here and the next sync checks it in its meeting note.",
		MANAGED_BLOCK_END,
	].join("\n");
}

export function renderRollupNote(block: string): string {
	return ["---", "heypocket_hub: action-items", "source: heypocket", "---", block, "", ""].join("\n");
}

/** Items checked in the rollup, by meeting note path, as task title keys. */
export function collectRollupChecks(content: string): Map<string, Set<string>> {
	const result = new Map<string, Set<string>>();
	for (const line of managedInnerText(content).split(/\r?\n/)) {
		const match = /^\s*[-*+]\s+\[[xX]\]\s+(.+?)\s*$/.exec(line);
		if (!match) continue;
		const text = match[1] ?? "";
		const link = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(text);
		const target = link?.[1]?.trim();
		if (!target) continue;
		const path = target.toLowerCase().endsWith(".md") ? target : `${target}.md`;
		const key = taskTitleKey(parseTaskText(text).label);
		if (!key) continue;
		const set = result.get(path) ?? new Set<string>();
		set.add(key);
		result.set(path, set);
	}
	return result;
}

/** Check the open action items in a meeting note whose titles are in the set. */
export function checkTasksInNote(content: string, titles: ReadonlySet<string>): string {
	if (titles.size === 0) return content;
	const newline = content.includes("\r\n") ? "\r\n" : "\n";
	const lines = content.split(/\r?\n/);
	let inBlock = false;
	let inItems = false;
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index] ?? "";
		if (line.includes(MANAGED_BLOCK_START)) inBlock = true;
		if (line.includes(MANAGED_BLOCK_END)) inBlock = false;
		const heading = /^##\s+(.+?)\s*$/.exec(line.trim());
		if (heading) inItems = inBlock && (heading[1] ?? "").toLowerCase() === "action items";
		if (!inItems) continue;
		const open = /^(\s*[-*+]\s+)\[ \](\s+)(.+?)\s*$/.exec(line);
		if (!open) continue;
		const key = taskTitleKey(parseTaskText(open[3] ?? "").label);
		if (titles.has(key)) lines[index] = `${open[1] ?? "- "}[x]${open[2] ?? " "}${open[3] ?? ""}`;
	}
	return lines.join(newline);
}

// ---------------------------------------------------------------------------------------------
// Bases

export function renderMeetingsBase(root: string): string {
	const meetings = [dataRoot(root), MEETINGS_FOLDER].filter((part) => part.length > 0).join("/");
	return [
		"filters:",
		"  and:",
		`    - 'file.inFolder("${meetings.replace(/'/g, "''")}")'`,
		"    - '!heypocket_id.isEmpty()'",
		"properties:",
		"  file.name:",
		"    displayName: Meeting",
		"  note.date:",
		"    displayName: Date",
		"  note.meeting_type:",
		"    displayName: Type",
		"  note.series:",
		"    displayName: Series",
		"  note.projects:",
		"    displayName: Projects",
		"  note.attendees:",
		"    displayName: With",
		"  note.duration_min:",
		"    displayName: Minutes",
		"views:",
		"  - type: table",
		"    name: All meetings",
		"    order:",
		"      - file.name",
		"      - date",
		"      - meeting_type",
		"      - series",
		"      - projects",
		"      - attendees",
		"      - duration_min",
		"    sort:",
		"      - property: date",
		"        direction: DESC",
		"  - type: table",
		"    name: Recurring",
		"    filters:",
		"      and:",
		"        - '!series.isEmpty()'",
		"    order:",
		"      - series",
		"      - date",
		"      - file.name",
		"      - attendees",
		"    sort:",
		"      - property: series",
		"        direction: ASC",
		"      - property: date",
		"        direction: DESC",
		"",
	].join("\n");
}

/**
 * Top-level HeyPocket Threads.base for the 1.6.0 visual workspace.
 * Summarizes Projects and Recurring Series with Transcripts count, Latest meeting, Key people,
 * and Open items, plus a quick Key People table view right alongside them.
 */
export function renderStructuredThreadsBase(root: string): string {
	const folder = dataRoot(root).replace(/'/g, "''");
	return [
		"filters:",
		"  and:",
		"    - 'file.ext == \"md\"'",
		"    - or:",
		`        - 'file.inFolder("${folder}")'`,
		"        - 'source == \"heypocket\"'",
		"    - or:",
		"        - 'heypocket_hub == \"project\"'",
		"        - 'heypocket_hub == \"series\"'",
		"        - 'heypocket_hub == \"person\"'",
		"properties:",
		"  file.name:",
		"    displayName: Thread",
		"  note.thread_kind:",
		"    displayName: Kind",
		"  note.recording_count:",
		"    displayName: Transcripts",
		"  note.last_meeting:",
		"    displayName: Latest meeting",
		"  note.key_people:",
		"    displayName: Key people",
		"  note.top_threads:",
		"    displayName: Threads",
		"  note.open_action_items:",
		"    displayName: Open items",
		"views:",
		"  - type: table",
		"    name: All Threads",
		"    filters:",
		"      or:",
		"        - 'heypocket_hub == \"project\"'",
		"        - 'heypocket_hub == \"series\"'",
		"    order:",
		"      - file.name",
		"      - thread_kind",
		"      - recording_count",
		"      - last_meeting",
		"      - key_people",
		"      - open_action_items",
		"    sort:",
		"      - property: recording_count",
		"        direction: DESC",
		"  - type: table",
		"    name: Recent Threads",
		"    filters:",
		"      or:",
		"        - 'heypocket_hub == \"project\"'",
		"        - 'heypocket_hub == \"series\"'",
		"    order:",
		"      - file.name",
		"      - thread_kind",
		"      - recording_count",
		"      - last_meeting",
		"      - key_people",
		"      - open_action_items",
		"    sort:",
		"      - property: last_meeting",
		"        direction: DESC",
		"  - type: table",
		"    name: Key People",
		"    filters:",
		"      and:",
		"        - 'heypocket_hub == \"person\"'",
		"    order:",
		"      - file.name",
		"      - recording_count",
		"      - top_threads",
		"      - open_action_items",
		"      - last_meeting",
		"    sort:",
		"      - property: recording_count",
		"        direction: DESC",
		"",
	].join("\n");
}

/** Raw People table tucked under All data/HeyPocket People.base. */
export function renderStructuredPeopleBase(root: string): string {
	const folder = dataRoot(root).replace(/'/g, "''");
	return [
		"filters:",
		"  and:",
		"    - 'file.ext == \"md\"'",
		"    - 'heypocket_hub == \"person\"'",
		"    - or:",
		`        - 'file.inFolder("${folder}")'`,
		"        - 'source == \"heypocket\"'",
		"properties:",
		"  file.name:",
		"    displayName: Person",
		"  note.recording_count:",
		"    displayName: Transcripts",
		"  note.top_threads:",
		"    displayName: Threads",
		"  note.open_action_items:",
		"    displayName: Open items",
		"  note.last_meeting:",
		"    displayName: Latest meeting",
		"views:",
		"  - type: table",
		"    name: All People",
		"    order:",
		"      - file.name",
		"      - recording_count",
		"      - top_threads",
		"      - open_action_items",
		"      - last_meeting",
		"    sort:",
		"      - property: recording_count",
		"        direction: DESC",
		"  - type: table",
		"    name: Recent People",
		"    order:",
		"      - file.name",
		"      - recording_count",
		"      - top_threads",
		"      - open_action_items",
		"      - last_meeting",
		"    sort:",
		"      - property: last_meeting",
		"        direction: DESC",
		"",
	].join("\n");
}

// ---------------------------------------------------------------------------------------------
// Relinking

/** True for a note in the structured format, which has context markers in its managed block. */
export function isStructuredNote(content: string): boolean {
	return content.includes("<!-- heypocket:context -->");
}

function frontmatterFromNote(content: string, links: MeetingLinks): StructuredFrontmatter | null {
	const fm = parseSimpleFrontmatter(content);
	if (!fm) return null;
	const text = (key: string): string => {
		const value = fm[key];
		return typeof value === "string" ? value : "";
	};
	const list = (key: string): string[] => {
		const value = fm[key];
		return Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [];
	};
	const id = text("heypocket_id");
	if (!id) return null;
	const minutes = Number(text("duration_min"));
	const attendeeValues = links.attendees.map((person) => (person.path ? `[[${person.path.replace(/\.md$/i, "")}|${person.name}]]` : person.name));
	return {
		title: text("title") || "Untitled",
		...(text("date") ? { date: text("date") } : {}),
		...(Number.isFinite(minutes) && minutes > 0 ? { durationMin: minutes } : {}),
		...(text("meeting_type") ? { meetingType: text("meeting_type") } : {}),
		attendees: attendeeValues,
		projects: links.projects.map((item) => `[[${item.path.replace(/\.md$/i, "")}|${item.name}]]`),
		...(links.series ? { series: `[[${links.series.path.replace(/\.md$/i, "")}|${links.series.name}]]` } : {}),
		tags: list("tags"),
		id,
		...(text("heypocket_updated") ? { updated: text("heypocket_updated") } : {}),
	};
}

/** New links for a note that was not fetched: the link keys in frontmatter and the context lines. */
export function relinkNote(content: string, links: MeetingLinks): string {
	const values = frontmatterFromNote(content, links);
	if (!values) return content;
	const merged = mergeOwned(content, STRUCTURED_OWNED_KEYS, () => renderStructuredFrontmatterLines(values));
	return replaceContextLines(merged, renderContextLines(values.date, values.durationMin, links));
}

