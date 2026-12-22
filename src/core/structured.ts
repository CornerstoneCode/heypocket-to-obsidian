import { MANAGED_BLOCK_END, MANAGED_BLOCK_START, PLUGIN_TAG, type Recording } from "./types";
import { parseLocalParts, sanitizeFilename, type LocalParts } from "./filename";
import { headingKey, isDecisionHeading, isQuestionHeading, extractDecisions, extractOpenQuestions, meetingTypeLabel } from "./sections";
import {
	extractActionItems,
	formatActionItem,
	mergeTagList,
	pocketTagNames,
	recordingTimestamp,
	recordingTitle,
	resolveActionAssignee,
	selectSummarization,
	demoteSummaryHeadings,
	yamlString,
	extractTranscript,
} from "./note";
import { isGenericSpeakerName } from "./mind-map";
import { resolveSpeaker, type SpeakerAlias } from "./speakers";

/**
 * The structured layout: one meeting note per recording under Meetings/YYYY/YYYY-MM, plus a short
 * list of hub notes that are easy to trust. A series is the same meeting title on two or more
 * dates, a project is a name that recurs in meeting titles, and a person is a named speaker who is
 * in several meetings. Nothing is guessed from summary text.
 */

export const ALL_DATA_FOLDER = "All data";
export const MEETINGS_FOLDER = "Meetings";
export const SERIES_FOLDER = "Series";
export const PROJECTS_FOLDER = "Projects";
export const PEOPLE_FOLDER = "People";
export const TRANSCRIPTS_FOLDER = "Transcripts";
export const ARCHIVE_FOLDER = "Archive";
export const DEFAULT_PEOPLE_MIN_MEETINGS = 3;
export const MEETINGS_BASE_FILE_NAME = "HeyPocket Meetings.base";

/** Folder that holds raw synced notes, hubs, transcripts, and archives under the sync root. */
export function dataRoot(root: string): string {
	return joinPath(root, ALL_DATA_FOLDER);
}

/** Frontmatter keys the structured layout writes. Older keys are listed so a switched note drops them. */
export const STRUCTURED_OWNED_KEYS = [
	"title",
	"date",
	"duration",
	"duration_min",
	"meeting_type",
	"attendees",
	"projects",
	"series",
	"tags",
	"heypocket_id",
	"heypocket_updated",
	"source",
] as const;

const MAX_PROJECTS_PER_MEETING = 3;

/** One meeting as detection sees it: what the list response or the note frontmatter says. */
export interface CatalogEntry {
	id: string;
	title: string;
	/** Local YYYY-MM-DD, or empty when the recording has no date. */
	date: string;
	/** Sort key, local YYYY-MM-DD HH:mm. */
	when: string;
	/** Named speakers, after speaker aliases. Generic labels such as Speaker 1 are left out. */
	speakers: string[];
}

export interface ProjectAlias {
	/** Text to look for in a meeting title. */
	match: string;
	/** The project it belongs to. */
	project: string;
}

export interface StructuredRules {
	ownerName: string;
	peopleMinMeetings: number;
	/** Names that never get a People page. */
	peopleHide: readonly string[];
	projectAliases: readonly ProjectAlias[];
	/** Words or names that are never a project. */
	projectIgnore: readonly string[];
}

export interface Detection {
	/** Series name for each recording id in a series. */
	seriesById: Map<string, string>;
	/** Project names for each recording id, in a stable order. */
	projectsById: Map<string, string[]>;
	/** Names that get a People page, in their display form. */
	people: Set<string>;
}

// ---------------------------------------------------------------------------------------------
// Settings text

/** "Blue Harbor = Harbor rebuild" lines. A line without an equals sign names a project by itself. */
export function parseProjectAliases(text: string): ProjectAlias[] {
	const result: ProjectAlias[] = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith("#")) continue;
		const eq = line.indexOf("=");
		const match = (eq === -1 ? line : line.slice(0, eq)).trim();
		const project = (eq === -1 ? line : line.slice(eq + 1)).trim();
		if (match && project) result.push({ match, project });
	}
	return result;
}

/** One entry per line or comma. */
export function parseNameList(text: string): string[] {
	return text
		.split(/[\r\n,]+/)
		.map((item) => item.replace(/\s+/g, " ").trim())
		.filter((item) => item.length > 0);
}

// ---------------------------------------------------------------------------------------------
// Time, titles, and paths

export function recordingLocalParts(recording: Recording, timeZone?: string): LocalParts | undefined {
	return parseLocalParts(recordingTimestamp(recording), timeZone);
}

export function localDate(parts: LocalParts | undefined): string {
	return parts ? `${parts.yyyy}-${parts.mm}-${parts.dd}` : "";
}

export function localWhen(parts: LocalParts | undefined): string {
	return parts ? `${parts.yyyy}-${parts.mm}-${parts.dd} ${parts.hh}:${parts.min}` : "";
}

/**
 * A meeting title as a file name: 1:1 becomes 1-1, "Jordan / Maya" becomes "Jordan and Maya", and a
 * colon after a name becomes a dash, instead of the blank gaps a plain clean-up leaves.
 */
export function structuredFileTitle(title: string): string {
	const text = title
		.normalize("NFKC")
		.replace(/(\d)\s*:\s*(\d)/g, "$1-$2")
		.replace(/\s*\/\s*/g, " and ")
		.replace(/\s*\|\s*/g, " - ")
		.replace(/\s*:\s*/g, " - ")
		.replace(/[?*"<>\\]/g, "")
		.replace(/\s+-\s+-\s+/g, " - ")
		.replace(/^[\s-]+|[\s-]+$/g, "");
	return sanitizeFilename(text || "Untitled");
}

function joinPath(...segments: string[]): string {
	return segments
		.flatMap((segment) => segment.split("/"))
		.map((segment) => segment.trim())
		.filter((segment) => segment.length > 0)
		.join("/");
}

/** All data/Meetings/YYYY/YYYY-MM/YYYY-MM-DD HHmm Title.md in local time. */
export function structuredNotePath(root: string, title: string, parts: LocalParts | undefined): string {
	const name = structuredFileTitle(title);
	const base = dataRoot(root);
	if (!parts) return joinPath(base, MEETINGS_FOLDER, "Undated", `${name}.md`);
	const month = `${parts.yyyy}-${parts.mm}`;
	return joinPath(base, MEETINGS_FOLDER, parts.yyyy, month, `${month}-${parts.dd} ${parts.hh}${parts.min} ${name}.md`);
}

/** The transcript file mirrors the meetings tree under All data/Transcripts, named after the meeting with a transcript suffix. */
export function transcriptPathFor(root: string, notePath: string): string {
	const base = dataRoot(root);
	const meetingsRoot = joinPath(base, MEETINGS_FOLDER) + "/";
	const legacyMeetingsRoot = joinPath(root, MEETINGS_FOLDER) + "/";
	const relative = notePath.startsWith(meetingsRoot)
		? notePath.slice(meetingsRoot.length)
		: notePath.startsWith(legacyMeetingsRoot)
			? notePath.slice(legacyMeetingsRoot.length)
			: notePath.split("/").pop() ?? notePath;
	return joinPath(base, TRANSCRIPTS_FOLDER, relative.replace(/\.md$/i, "") + " transcript.md");
}

export function hubPath(root: string, kind: "series" | "project" | "person", name: string): string {
	const folder = kind === "series" ? SERIES_FOLDER : kind === "project" ? PROJECTS_FOLDER : PEOPLE_FOLDER;
	return joinPath(dataRoot(root), folder, `${structuredFileTitle(name)}.md`);
}

/** [[path|Label]] with the .md left off. The full path keeps the link the same on every sync. */
export function wikiLink(path: string, label: string): string {
	const target = path.replace(/\.md$/i, "");
	const text = label.replace(/[[\]|]/g, " ").replace(/\s+/g, " ").trim();
	return `[[${target}|${text}]]`;
}

// ---------------------------------------------------------------------------------------------
// Meeting type

/** A readable meeting type from the title first, then from the HeyPocket template. */
export function structuredMeetingType(title: string, themeId: string | null | undefined): string {
	const text = title.toLowerCase();
	if (/(^|[^\d])1\s*(?::|-|x|on)\s*1(?!\d)|\bone[\s-]on[\s-]one\b/.test(text)) return "One on one";
	if (/\bstand[\s-]?ups?\b|\bdaily scrum\b/.test(text)) return "Standup";
	if (/\binterviews?\b/.test(text)) return "Interview";
	if (/\bretro(?:spective)?s?\b/.test(text)) return "Retrospective";
	if (/\ball[\s-]hands\b/.test(text)) return "All hands";
	return meetingTypeLabel(themeId);
}

// ---------------------------------------------------------------------------------------------
// Series

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATE_PATTERNS = [
	/\b\d{4}-\d{2}-\d{2}\b/g,
	/\b\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?\b/g,
	new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*\\d{4})?\\b`, "gi"),
	new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}(?:\\s+\\d{4})?\\b`, "gi"),
	/\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day)?\b/gi,
];
const GENERIC_TITLES = new Set([
	"untitled",
	"untitled recording",
	"new recording",
	"recording",
	"meeting",
	"call",
	"note",
	"notes",
	"voice note",
	"voice memo",
	"audio",
	"conversation",
]);

/** A title without dates, weekdays, and numbering such as #12 or Sprint 14, for grouping. */
export function stripTitleDates(title: string): string {
	let text = title.replace(/(\d)\s*:\s*(\d)(?!\d)/g, "$1-$2");
	for (const pattern of DATE_PATTERNS) text = text.replace(pattern, " ");
	return text
		.replace(/#\s*\d+\b/g, " ")
		.replace(/\(\s*\d+\s*\)/g, " ")
		.replace(/\b(week|wk|sprint|session|part|day|episode|ep)\s*\d+\b/gi, "$1")
		.replace(/\s+/g, " ")
		.replace(/^[\s\-:|,.]+|[\s\-:|,.]+$/g, "")
		.trim();
}

/** Lower case, dates and punctuation removed. Empty for generic titles such as New recording. */
export function normalizeSeriesKey(title: string): string {
	const key = stripTitleDates(title)
		.toLowerCase()
		.replace(/\brecording\s*\d+\b/g, "recording")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.replace(/\s+/g, " ")
		.trim();
	if (!key || GENERIC_TITLES.has(key)) return "";
	return key;
}

// ---------------------------------------------------------------------------------------------
// Projects

const GENERIC_WORDS = new Set(
	(
		"a an and the of for to on in at by with from about into over vs via re or but not no go up out off per our your my their " +
		"daily weekly biweekly monthly quarterly annual yearly morning afternoon evening today tomorrow week month year quarter " +
		"meeting meetings call calls sync syncs standup stand review reviews planning plan plans update updates status check checkin " +
		"kickoff kick retro retrospective demo demos workshop training session sessions interview interviews discussion discussions " +
		"chat catch catchup brainstorm brainstorming debrief prep preparation follow followup touch touchbase base onboarding offboarding " +
		"team teams staff all hands leadership management manager managers board exec executive office hours lunch coffee dinner " +
		"one 1 1-1 1on1 project projects program programs client clients customer customers vendor vendors partner partners " +
		"internal external general misc miscellaneous new old next last first final quick short long open closed " +
		"budget budgets roadmap strategy strategic hiring recruiting design engineering product marketing sales finance financial " +
		"legal security compliance operations ops support release releases launch deployment deploy migration integration " +
		"architecture data platform infrastructure research analysis report reports reporting performance feedback career coaching " +
		"mentoring mentorship growth goals goal okr okrs metrics kpi kpis pipeline forecast pricing contract contracts proposal " +
		"presentation pitch intro introduction introductions overview summary notes note agenda action items decision decisions " +
		"q1 q2 q3 q4 h1 h2 fy am pm eod eow asap tbd fyi ai api ui ux qa it hr qbr mbr wbr pr prs " +
		"jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december " +
		"monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri sat sun " +
		"go-live golive live test testing bug bugs issue issues incident incidents fix fixes question questions " +
		"recording untitled voice memo conversation personal family doctor learn learning lunch"
	)
		.split(/\s+/)
		.filter((word) => word.length > 0),
);

const WORD = /[\p{L}\p{N}][\p{L}\p{N}&'.-]*/gu;

function isAcronym(word: string): boolean {
	return /^[A-Z][A-Z0-9&]{1,9}$/.test(word) && /[A-Z].*[A-Z]|[A-Z]{2}/.test(word);
}

function isCamelCase(word: string): boolean {
	return /^[A-Z]?[a-z]+[A-Z][A-Za-z]*$/.test(word) || /^[A-Z][a-z]+[A-Z][A-Za-z]*$/.test(word);
}

function isCapitalized(word: string): boolean {
	return /^\p{Lu}[\p{Ll}'.-]{2,}$/u.test(word);
}

/**
 * True when every longer word starts with a capital, as in "Weekly Budget Review". Capitals there
 * say nothing about names, so only acronyms and CamelCase names count in such a title.
 */
function isTitleCase(words: readonly string[]): boolean {
	const long = words.filter((word) => word.length >= 4 && /^\p{L}/u.test(word));
	if (long.length < 2) return false;
	return long.every((word) => /^\p{Lu}/u.test(word));
}

function isGenericWord(word: string): boolean {
	return GENERIC_WORDS.has(word.toLowerCase().replace(/[.']+$/g, ""));
}

const SEPARATOR_PREFIX = /^\s*([^:|]{2,40}?)\s*(?::|\|| - )\s*\S/;

/**
 * Names a title could belong to: the part before a colon, a bar, or " - ", acronyms such as ACME,
 * CamelCase names such as NetSuite, and capitalized names inside sentence case titles.
 */
export function projectCandidates(title: string, nameWords: ReadonlySet<string>): string[] {
	const cleaned = stripTitleDates(title);
	const found: string[] = [];
	const push = (value: string) => {
		const text = value.replace(/\s+/g, " ").replace(/^[\s\-'.]+|[\s\-'.]+$/g, "").trim();
		if (text.length < 2) return;
		const words = text.split(" ");
		if (words.every((word) => isGenericWord(word) || nameWords.has(word.toLowerCase()) || /^\d+$/.test(word))) return;
		if (words.some((word) => nameWords.has(word.toLowerCase()))) return;
		if (!found.some((item) => item.toLowerCase() === text.toLowerCase())) found.push(text);
	};
	const prefix = SEPARATOR_PREFIX.exec(cleaned)?.[1]?.trim();
	if (prefix && prefix.split(/\s+/).length <= 4 && /^\p{Lu}|^\d/u.test(prefix)) push(prefix);
	const words = cleaned.match(WORD) ?? [];
	const titleCase = isTitleCase(words);
	let run: string[] = [];
	const flush = () => {
		if (run.length > 0) push(run.join(" "));
		run = [];
	};
	for (const word of words) {
		const bare = word.replace(/[.']+$/g, "");
		const strong = (isAcronym(bare) || isCamelCase(bare)) && !isGenericWord(bare);
		const weak = !titleCase && isCapitalized(bare) && !isGenericWord(bare);
		if ((strong || weak) && !nameWords.has(bare.toLowerCase())) run.push(bare);
		else flush();
	}
	flush();
	return found;
}

function containsWords(title: string, phrase: string, caseSensitive: boolean): boolean {
	const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
	const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, caseSensitive ? "u" : "iu");
	return pattern.test(title);
}

// ---------------------------------------------------------------------------------------------
// Detection

/**
 * Series, projects, and people for a set of meetings. The same catalog always gives the same answer,
 * so links do not change between syncs unless the meetings themselves change.
 */
export function detectStructure(entries: readonly CatalogEntry[], rules: StructuredRules): Detection {
	const sorted = [...entries].sort((a, b) => a.when.localeCompare(b.when) || a.id.localeCompare(b.id));

	// Series: same normalized title on two or more distinct dates.
	const byKey = new Map<string, CatalogEntry[]>();
	for (const entry of sorted) {
		const key = normalizeSeriesKey(entry.title);
		if (!key) continue;
		const list = byKey.get(key) ?? [];
		list.push(entry);
		byKey.set(key, list);
	}
	const seriesById = new Map<string, string>();
	const usedSeriesNames = new Set<string>();
	for (const key of [...byKey.keys()].sort()) {
		const list = byKey.get(key) ?? [];
		const dates = new Set(list.map((entry) => entry.date).filter((date) => date.length > 0));
		if (dates.size < 2) continue;
		let name = stripTitleDates(list[0]?.title ?? key) || key;
		if (usedSeriesNames.has(name.toLowerCase())) name = `${name} (${key})`;
		usedSeriesNames.add(name.toLowerCase());
		for (const entry of list) seriesById.set(entry.id, name);
	}

	// People: named speakers in enough meetings. You and hidden names are left out.
	const owner = rules.ownerName.trim().toLowerCase();
	const hidden = new Set(rules.peopleHide.map((name) => name.toLowerCase()));
	const meetingsByPerson = new Map<string, Set<string>>();
	const displayByPerson = new Map<string, string>();
	for (const entry of sorted) {
		for (const name of entry.speakers) {
			const key = name.toLowerCase();
			if (!key || key === owner || isGenericSpeakerName(name)) continue;
			const set = meetingsByPerson.get(key) ?? new Set<string>();
			set.add(entry.id);
			meetingsByPerson.set(key, set);
			if (!displayByPerson.has(key)) displayByPerson.set(key, name);
		}
	}
	const minMeetings = Math.max(1, Math.floor(rules.peopleMinMeetings) || DEFAULT_PEOPLE_MIN_MEETINGS);
	const people = new Set<string>();
	for (const [key, ids] of meetingsByPerson) {
		if (ids.size < minMeetings || hidden.has(key)) continue;
		people.add(displayByPerson.get(key) ?? key);
	}

	// Projects: a name in the titles of meetings on two or more dates, in two or more different
	// meetings, never a person's name, never a generic meeting word.
	const nameWords = new Set<string>();
	for (const key of meetingsByPerson.keys()) for (const word of key.split(/\s+/)) if (word.length > 1) nameWords.add(word);
	for (const word of owner.split(/\s+/)) if (word.length > 1) nameWords.add(word);
	const ignored = new Set(rules.projectIgnore.map((item) => item.toLowerCase()));
	const lowerWords = new Set<string>();
	for (const entry of sorted) {
		for (const word of entry.title.match(WORD) ?? []) if (/^\p{Ll}/u.test(word)) lowerWords.add(word.toLowerCase());
	}
	const candidates = new Map<string, { forms: Map<string, number>; dates: Set<string>; keys: Set<string> }>();
	for (const entry of sorted) {
		const key = normalizeSeriesKey(entry.title) || entry.id;
		for (const candidate of projectCandidates(entry.title, nameWords)) {
			const lower = candidate.toLowerCase();
			if (ignored.has(lower)) continue;
			// A word that also appears in lower case in other titles is an ordinary word, not a name.
			if (!candidate.includes(" ") && lowerWords.has(lower) && !isAcronym(candidate)) continue;
			const slot = candidates.get(lower) ?? { forms: new Map<string, number>(), dates: new Set<string>(), keys: new Set<string>() };
			slot.forms.set(candidate, (slot.forms.get(candidate) ?? 0) + 1);
			if (entry.date) slot.dates.add(entry.date);
			slot.keys.add(key);
			candidates.set(lower, slot);
		}
	}
	const detected: string[] = [];
	for (const [, slot] of [...candidates].sort((a, b) => a[0].localeCompare(b[0]))) {
		if (slot.dates.size < 2 || slot.keys.size < 2) continue;
		const form = [...slot.forms].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
		if (form) detected.push(form);
	}
	// A longer name that only repeats a shorter detected one, such as "Orion" and "Orion Phase", keeps the shorter.
	const projects = detected.filter(
		(name) => !detected.some((other) => other !== name && other.length < name.length && containsWords(name, other, false)),
	);
	const projectsById = new Map<string, string[]>();
	for (const entry of sorted) {
		const names: string[] = [];
		for (const alias of rules.projectAliases) {
			if (ignored.has(alias.project.toLowerCase())) continue;
			if (containsWords(entry.title, alias.match, false) && !names.includes(alias.project)) names.push(alias.project);
		}
		for (const name of projects) {
			const aliased = rules.projectAliases.some((alias) => alias.match.toLowerCase() === name.toLowerCase());
			if (aliased || names.some((item) => item.toLowerCase() === name.toLowerCase())) continue;
			if (containsWords(entry.title, name, !isAcronym(name))) names.push(name);
		}
		if (names.length > 0) projectsById.set(entry.id, names.slice(0, MAX_PROJECTS_PER_MEETING));
	}
	return { seriesById, projectsById, people };
}

/** Named speakers of a recording from its speaker list, after speaker aliases. */
export function recordingSpeakerNames(recording: Recording, aliases: readonly SpeakerAlias[]): string[] {
	const names: string[] = [];
	const speakers = recording.speakers ?? {};
	for (const key of Object.keys(speakers).sort()) {
		const raw = speakers[key]?.name?.trim() || key;
		const resolved = resolveSpeaker(raw, aliases);
		const name = resolved.displayName.replace(/\s+/g, " ").trim();
		if (!name || isGenericSpeakerName(name)) continue;
		if (!names.some((item) => item.toLowerCase() === name.toLowerCase())) names.push(name);
	}
	return names;
}

export function catalogEntryFromRecording(recording: Recording, aliases: readonly SpeakerAlias[], timeZone?: string): CatalogEntry {
	const parts = recordingLocalParts(recording, timeZone);
	return {
		id: recording.id.trim(),
		title: recordingTitle(recording),
		date: localDate(parts),
		when: localWhen(parts),
		speakers: recordingSpeakerNames(recording, aliases),
	};
}

// ---------------------------------------------------------------------------------------------
// Empty recordings

/** No summary and no action items: nothing worth a note yet. */
export function isEmptyRecording(recording: Recording): boolean {
	const summary = selectSummarization(recording)?.v2?.summary;
	if (summary?.markdown?.trim()) return false;
	if ((summary?.bulletPoints ?? []).some((item) => item.trim().length > 0)) return false;
	return extractActionItems(recording).length === 0;
}

// ---------------------------------------------------------------------------------------------
// Summary clean-up

const NOISE_HEADINGS = new Set([
	"summary",
	"meeting summary",
	"call summary",
	"conversation summary",
	"overview",
	"meeting overview",
	"executive summary",
	"key points",
	"key takeaways",
	"takeaways",
	"highlights",
	"details",
	"discussion",
	"discussion points",
	"main points",
	"notes",
]);
const DROPPED_SECTIONS = new Set(["attendees", "participants", "people", "meeting participants"]);
const ACTION_SECTIONS = new Set(["action items", "next steps", "to dos", "to do", "todos", "follow ups", "follow up items", "tasks"]);
const EMPTY_LINE = /^\s*(?:[-*+]\s+)?(?:none|n\/?a|nothing(?: to report)?|no (?:decisions?|questions?|open questions?|action items?|items?)(?: (?:were )?(?:made|recorded|raised|noted|identified))?)\.?\s*$/i;

/**
 * The HeyPocket summary without template noise: generic headings such as Summary or Overview, an
 * attendee list, sections shown elsewhere in the note (decisions, open questions, and action items
 * when HeyPocket returned them), and "None" placeholders.
 */
export function cleanSummaryMarkdown(markdown: string, title: string, hasActionItems: boolean): string {
	const titleKey = headingKey(title);
	const out: string[] = [];
	let skipLevel = 0;
	let fence = false;
	for (const line of markdown.split(/\r?\n/)) {
		if (/^\s*(\x60\x60\x60|~~~)/.test(line)) fence = !fence;
		const heading = fence ? null : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
		const bold = fence || heading ? null : /^\s*\*\*([^*]+?)\*\*:?\s*$/.exec(line);
		if (heading || bold) {
			const level = heading ? (heading[1] ?? "#").length : 6;
			const text = (heading?.[2] ?? bold?.[1] ?? "").replace(/[*_\x60]/g, "").replace(/:$/, "").trim();
			if (skipLevel > 0 && level > skipLevel) continue;
			skipLevel = 0;
			const key = headingKey(text);
			if (
				isDecisionHeading(text) ||
				isQuestionHeading(text) ||
				DROPPED_SECTIONS.has(key) ||
				(hasActionItems && ACTION_SECTIONS.has(key))
			) {
				skipLevel = level;
				continue;
			}
			if (NOISE_HEADINGS.has(key) || key === titleKey) continue;
			out.push(line);
			continue;
		}
		if (skipLevel > 0) continue;
		if (!fence && EMPTY_LINE.test(line)) continue;
		out.push(line);
	}
	// Drop headings left with nothing under them.
	const kept: string[] = [];
	for (let index = 0; index < out.length; index++) {
		const line = out[index] ?? "";
		const level = /^(#{1,6})\s/.exec(line)?.[1]?.length;
		if (level) {
			let next = index + 1;
			while (next < out.length && (out[next] ?? "").trim() === "") next++;
			const nextLevel = /^(#{1,6})\s/.exec(out[next] ?? "")?.[1]?.length;
			if (next >= out.length || (nextLevel !== undefined && nextLevel <= level)) continue;
		}
		kept.push(line);
	}
	return demoteSummaryHeadings(kept.join("\n").replace(/\n{3,}/g, "\n\n").trim());
}

// ---------------------------------------------------------------------------------------------
// Rendering

export interface MeetingLinks {
	/** Named speakers other than you. A link when the person has a People page. */
	attendees: { name: string; path?: string }[];
	series?: { name: string; path: string };
	projects: { name: string; path: string }[];
}

export interface StructuredRenderOptions {
	ownerName: string;
	speakerAliases: readonly SpeakerAlias[];
	includeActionItems: boolean;
	/** Vault path of the transcript file, when transcripts are on. */
	transcriptPath?: string;
	timeZone?: string;
}

export interface StructuredFrontmatter {
	title: string;
	date?: string;
	durationMin?: number;
	meetingType?: string;
	attendees: string[];
	projects: string[];
	series?: string;
	tags: string[];
	id: string;
	updated?: string;
}

function durationMinutes(duration: number | undefined): number | undefined {
	if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) return undefined;
	return Math.max(1, Math.round(duration / 60));
}

function linkValues(links: MeetingLinks): { attendees: string[]; projects: string[]; series?: string } {
	return {
		attendees: links.attendees.map((person) => (person.path ? wikiLink(person.path, person.name) : person.name)),
		projects: links.projects.map((project) => wikiLink(project.path, project.name)),
		...(links.series ? { series: wikiLink(links.series.path, links.series.name) } : {}),
	};
}

export function structuredFrontmatterValues(
	recording: Recording,
	links: MeetingLinks,
	existingTags: readonly string[],
	timeZone?: string,
): StructuredFrontmatter {
	const parts = recordingLocalParts(recording, timeZone);
	const title = recordingTitle(recording);
	const durationMin = durationMinutes(recording.duration);
	const meetingType = structuredMeetingType(title, selectSummarization(recording)?.settings?.themeId);
	const updated = recording.updated_at?.trim();
	return {
		title,
		...(parts ? { date: `${localDate(parts)}T${parts.hh}:${parts.min}` } : {}),
		...(durationMin !== undefined ? { durationMin } : {}),
		...(meetingType ? { meetingType } : {}),
		...linkValues(links),
		tags: mergeTagList([...existingTags], pocketTagNames(recording)),
		id: recording.id,
		...(updated ? { updated } : {}),
	};
}

function yamlList(key: string, values: readonly string[]): string[] {
	if (values.length === 0) return [];
	return [`${key}:`, ...values.map((value) => `  - ${yamlString(value)}`)];
}

/** The plugin's frontmatter lines, without the --- fences. */
export function renderStructuredFrontmatterLines(values: StructuredFrontmatter): string[] {
	return [
		`title: ${yamlString(values.title)}`,
		...(values.date ? [`date: ${yamlString(values.date)}`] : []),
		...(values.durationMin !== undefined ? [`duration_min: ${values.durationMin}`] : []),
		...(values.meetingType ? [`meeting_type: ${yamlString(values.meetingType)}`] : []),
		...yamlList("attendees", values.attendees),
		...yamlList("projects", values.projects),
		...(values.series ? [`series: ${yamlString(values.series)}`] : []),
		...(values.tags.length > 0 ? yamlList("tags", values.tags) : ["tags: []"]),
		`heypocket_id: ${yamlString(values.id)}`,
		...(values.updated ? [`heypocket_updated: ${yamlString(values.updated)}`] : []),
		"source: heypocket",
	];
}

/** The bold line at the top: weekday, date, time, length, series, and projects, then who was there. */
export function renderContextLines(dateValue: string | undefined, durationMin: number | undefined, links: MeetingLinks): string[] {
	const parts = parseLocalParts(dateValue);
	const head: string[] = [];
	if (parts) head.push(`${parts.weekday} ${localDate(parts)}`, `${parts.hh}:${parts.min}`);
	if (durationMin !== undefined) head.push(`${durationMin} min`);
	let first = head.length > 0 ? `**${head.join(", ")}.**` : "";
	if (links.series) first += `${first ? " " : ""}Series: ${wikiLink(links.series.path, links.series.name)}.`;
	if (links.projects.length > 0) {
		const label = links.projects.length === 1 ? "Project" : "Projects";
		first += `${first ? " " : ""}${label}: ${links.projects.map((item) => wikiLink(item.path, item.name)).join(", ")}.`;
	}
	const lines = first ? [first] : [];
	if (links.attendees.length > 0) {
		const names = links.attendees.map((person) => (person.path ? wikiLink(person.path, person.name) : person.name));
		lines.push(`With ${names.join(", ")}.`);
	}
	return lines;
}

const CONTEXT_START = "<!-- heypocket:context -->";
const CONTEXT_END = "<!-- heypocket:context-end -->";

export function renderStructuredBlock(recording: Recording, links: MeetingLinks, options: StructuredRenderOptions): string {
	const values = structuredFrontmatterValues(recording, links, [], options.timeZone);
	const lines: string[] = [MANAGED_BLOCK_START, CONTEXT_START, ...renderContextLines(values.date, values.durationMin, links), CONTEXT_END];
	const summaryPackage = selectSummarization(recording)?.v2?.summary;
	const rawSummary = summaryPackage?.markdown?.trim() ?? "";
	const decisions = extractDecisions(rawSummary);
	const questions = extractOpenQuestions(rawSummary);
	const items = options.includeActionItems ? extractActionItems(recording) : [];
	if (decisions.length > 0) lines.push("", "## Decisions", "", ...decisions.map((item) => `- ${item}`));
	if (items.length > 0) {
		const owner = options.ownerName.trim() || "Me";
		const resolveAssignee = (raw: string) => resolveActionAssignee(raw, recording, owner, options.speakerAliases);
		lines.push("", "## Action items", "", ...items.map((item) => formatActionItem(item, { tasksDueDate: true, resolveAssignee })));
	}
	if (questions.length > 0) lines.push("", "## Open questions", "", ...questions.map((item) => `- ${item}`));
	const summary = rawSummary
		? cleanSummaryMarkdown(rawSummary, values.title, items.length > 0)
		: (summaryPackage?.bulletPoints ?? []).map((item) => item.trim()).filter((item) => item.length > 0).map((item) => `- ${item}`).join("\n");
	if (summary) lines.push("", "## Summary", "", neutralize(summary));
	if (options.transcriptPath) lines.push("", `Transcript: ${wikiLink(options.transcriptPath, "full transcript")}`);
	lines.push(MANAGED_BLOCK_END);
	return lines.join("\n");
}

function neutralize(text: string): string {
	return text
		.replaceAll(MANAGED_BLOCK_START, "<!-- heypocket:start (escaped) -->")
		.replaceAll(MANAGED_BLOCK_END, "<!-- heypocket:end (escaped) -->")
		.replaceAll(CONTEXT_START, "")
		.replaceAll(CONTEXT_END, "");
}

export const MY_NOTES_HEADING = "## My notes";

/** A new meeting note. Your notes go under My notes, outside the part the plugin rewrites. */
export function renderStructuredNote(recording: Recording, links: MeetingLinks, options: StructuredRenderOptions): string {
	const values = structuredFrontmatterValues(recording, links, [], options.timeZone);
	return ["---", ...renderStructuredFrontmatterLines(values), "---", renderStructuredBlock(recording, links, options), "", MY_NOTES_HEADING, "", ""].join("\n");
}

/** The transcript file for a meeting. It links back to the meeting note. */
export function renderTranscriptNote(recording: Recording, notePath: string, aliases: readonly SpeakerAlias[]): string {
	const title = recordingTitle(recording);
	return [
		"---",
		`title: ${yamlString(`Transcript: ${title}`)}`,
		`heypocket_transcript: ${yamlString(recording.id)}`,
		`tags:`,
		`  - ${yamlString(PLUGIN_TAG)}`,
		"source: heypocket",
		"---",
		MANAGED_BLOCK_START,
		`Transcript of ${wikiLink(notePath, title)}.`,
		"",
		extractTranscript(recording, aliases),
		MANAGED_BLOCK_END,
		"",
	].join("\n");
}

/** Replace the context lines in a meeting note, for when its series, projects, or people change. */
export function replaceContextLines(content: string, lines: readonly string[]): string {
	const start = content.indexOf(CONTEXT_START);
	if (start === -1) return content;
	const end = content.indexOf(CONTEXT_END, start);
	if (end === -1) return content;
	const newline = content.includes("\r\n") ? "\r\n" : "\n";
	const inner = lines.length > 0 ? newline + lines.join(newline) + newline : newline;
	return content.slice(0, start + CONTEXT_START.length) + inner + content.slice(end);
}

export { linkValues as meetingLinkValues };
