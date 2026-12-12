import { extractOpenActionItems } from "./action-rollup";
import { sanitizeFilename, sanitizePathSegment } from "./filename";
import { resolveSpeaker, resolveTranscriptSpeaker, type SpeakerAlias } from "./speakers";
import { MANAGED_BLOCK_END, MANAGED_BLOCK_START, type Recording } from "./types";

/**
 * Local mind map extraction, hub notes, and JSON Canvas layout.
 * No network calls and no Obsidian imports. The vault adapter writes the files.
 */

export const DEFAULT_MIND_MAP_FOLDER = "HeyPocket/Mind Map";
export const DEFAULT_MIND_MAP_MAX_RECORDINGS = 40;
export const MIND_MAP_CANVAS_FILENAME = "HeyPocket Mind Map.canvas";

/** JSON Canvas colors. Teal recordings, purple topics, cyan tags, slate people. */
export const MIND_MAP_COLORS = {
	recording: "#108474",
	topic: "#A88BFA",
	tag: "#6FBFB4",
	person: "#5E7480",
} as const;

/** Headings first, then recurring phrases, never more than this many topics per recording. */
const MAX_TOPICS_PER_RECORDING = 5;
const MAX_HEADING_TOPICS = MAX_TOPICS_PER_RECORDING;
const MAX_RECURRING_TOPICS = MAX_TOPICS_PER_RECORDING;
const HUB_WIDTH = 240;
const HUB_HEIGHT = 96;
const RECORDING_WIDTH = 360;
const RECORDING_HEIGHT = 150;
/** Vertical space between cards. Obsidian draws a file title above the card, so this stays at least 60px. */
const CARD_GAP_Y = 60;
const COLUMN_GAP = 160;
const GROUP_PAD = 48;
const TAG_LANE_GAP = 96;

/** Caps that keep generated hub notes readable. */
const MAX_HUB_PROPERTY_LINKS = 5;
const MAX_HUB_COLLABORATORS = 15;
const MAX_HUB_ACTION_ITEMS = 15;
const MAX_HUB_TIMELINE = 20;
const MAX_TAKEAWAY_LENGTH = 160;

/** Markers around the part of a person hub this plugin refreshes. Text outside them is yours. */
export const PERSON_HUB_START = "<!-- heypocket:person-hub:start -->";
export const PERSON_HUB_END = "<!-- heypocket:person-hub:end -->";
/** Markers around the part of a topic hub this plugin refreshes. */
export const TOPIC_HUB_START = "<!-- heypocket:topic-hub:start -->";
export const TOPIC_HUB_END = "<!-- heypocket:topic-hub:end -->";

/** Frontmatter keys this plugin owns on person and topic hubs. Every other key is left as it is. */
export const HUB_MANAGED_KEYS: ReadonlySet<string> = new Set([
	"heypocket_hub",
	"recording_count",
	"last_meeting",
	"top_topics",
	"collaborators",
	"open_action_items",
	"key_people",
]);

/** Light frames so the column reads as a group without competing with the cards. */
const GROUP_COLORS = {
	person: "#E4EAED",
	recording: "#E5F4F1",
	topic: "#F1ECFE",
	tag: "#E7F6F3",
} as const;

const BOILERPLATE_HEADINGS = new Set([
	"summary",
	"summaries",
	"action items",
	"action item",
	"actions",
	"overview",
	"key takeaways",
	"key takeaway",
	"takeaways",
	"transcript",
	"next steps",
	"next step",
	"connections",
]);

const STOPWORDS = new Set([
	"a", "an", "the", "and", "or", "but", "if", "then", "else", "when", "while", "of", "to", "for", "in", "on", "at",
	"by", "with", "from", "as", "is", "are", "was", "were", "be", "been", "being", "it", "its", "this", "that",
	"these", "those", "we", "you", "they", "i", "he", "she", "them", "our", "your", "their", "not", "no", "yes",
	"do", "did", "does", "have", "has", "had", "will", "would", "can", "could", "should", "just", "also", "into",
	"about", "over", "after", "before", "than", "so", "very", "really", "there", "here", "what", "which", "who",
	"how", "why", "all", "any", "some", "more", "most", "other", "such", "only", "own", "same", "too", "via", "per",
	"etc", "up", "out", "off", "down", "across", "through", "during", "without", "within", "between", "because",
	"once", "again", "still", "already", "going", "want", "need", "needs", "make", "made", "like", "well", "right",
	"please", "thanks", "thank", "okay", "yeah", "something", "anything", "everything", "everyone", "someone",
	"today", "tomorrow", "yesterday", "week", "weeks", "month", "year", "time", "times", "back", "get", "got",
	"let", "lets", "dont", "doesnt", "im", "ive", "youre", "were", "thats", "theres",
]);

/**
 * Single-word fallback topics. These pad a recording when a heading is thin,
 * and they are too generic to stand as their own hub.
 */
const GENERIC_TOPIC_WORDS = new Set([
	"first", "second", "third", "fourth", "fifth", "next", "last", "previous", "upcoming",
	"rate", "rates", "launch", "launches", "update", "updates", "updated",
	"review", "reviews", "notes", "note", "meeting", "meetings", "call", "calls",
	"team", "teams", "work", "plan", "plans", "planning", "items", "item",
	"details", "detail", "overview", "overviews", "summary", "summaries",
	"general", "misc", "miscellaneous", "various", "additional", "extra", "overall",
	"discussion", "discussions", "follow", "following", "followup",
	"status", "intro", "introduction", "conclusion", "recap", "agenda", "minutes",
	"info", "information", "topic", "topics",
	"weekly", "daily", "monthly",
	"new", "old", "current", "quick", "brief", "main", "key",
	"action", "actions", "step", "steps", "question", "questions",
	"takeaway", "takeaways", "sync", "checkin", "todo", "todos",
	"basic", "simple", "stuff", "things", "thing", "wrap", "wrapup",
]);

/**
 * Short English words that should stay Title Case when a heading is written in all caps.
 * "OPEN QUESTIONS" stays "Open Questions". Tokens in ACRONYM_CANONICAL are excluded.
 */
const COMMON_SHORT_WORDS = new Set([
	"a", "an", "the", "and", "or", "but", "if", "of", "to", "for", "in", "on", "at", "by", "as", "is", "are", "was",
	"be", "its", "we", "you", "they", "our", "your", "not", "no", "yes", "do", "did", "all", "any", "some", "more",
	"most", "into", "over", "than", "so", "very", "here", "what", "who", "how", "why", "with", "from", "this", "that",
	"have", "been", "were", "them", "will", "just", "also", "then", "when", "which", "where", "there", "their", "about",
	"after", "other", "these", "those", "open", "hands", "team", "plan", "note", "notes", "call", "work", "next", "rate",
	"item", "items", "data", "user", "users", "file", "name", "time", "week", "home", "list", "view", "mode", "test",
	"code", "full", "high", "good", "best", "long", "free", "help", "cost", "risk", "goal", "task", "role", "page",
	"real", "ship", "first", "last", "new", "old", "key", "main", "sync", "part", "step", "done", "back", "each", "both",
	"many", "much", "less", "meet", "talk", "idea", "issue", "docs", "spec", "flow", "path", "type", "form", "text",
	"line", "body", "head", "left", "true", "half", "live", "beta", "demo", "info", "sale", "deal", "lead", "graph",
	"once", "still", "make", "made", "like", "well", "need", "want", "year", "day", "days", "bugs", "fix", "kind",
	"only", "such", "same", "too", "via", "per", "out", "off", "down", "null", "none", "paid", "chat", "ideas",
]);

/** Canonical spelling for acronyms, including mixed-case forms such as iOS and SaaS. */
const ACRONYM_CANONICAL = [
	"AI", "API", "APIs", "AWS", "B2B", "B2C", "BI", "CD", "CDN", "CEO", "CFO", "CI", "CIO", "CLI",
	"COO", "CPU", "CRM", "CSS", "CTA", "CTO", "DB", "DNS", "DRI", "ETA", "FAQ", "GCP", "GDPR", "GPU",
	"HR", "HTML", "HTTP", "HTTPS", "IDE", "IoT", "IP", "IT", "JSON", "KPI", "KPIs", "LLM", "LLMs",
	"ML", "MVP", "MVPs", "NLP", "OCR", "OK", "OKR", "OKRs", "OS", "PDF", "PHP", "PM", "PR", "PRs",
	"QA", "Q1", "Q2", "Q3", "Q4", "RAG", "REST", "ROI", "RPA", "SDK", "SDKs", "SEO", "SLA", "SLAs",
	"SMS", "SQL", "SRE", "SSH", "SSO", "UI", "UX", "URL", "URLs", "VIP", "VM", "VPC", "XML", "YAML",
	"CI/CD", "UI/UX", "iOS", "SaaS", "GraphQL",
] as const;

const ACRONYM_FORMS = new Map<string, string>(ACRONYM_CANONICAL.map((form) => [form.toLowerCase(), form]));

/** SPEAKER_00, Speaker 1, and the generic self label Me. Longer names such as Megan stay. */
const GENERIC_SPEAKER = /^(speaker[\s_-]*#?[\s_-]*\d+|spk[\s_-]*#?[\s_-]*\d+|speaker|unknown|unnamed|participant|me|myself)$/i;

export type MindMapHubKind = "person" | "topic" | "tag";

export interface MindMapLinks {
	people: string[];
	topics: string[];
	tags: string[];
}

export interface MindMapEntry extends MindMapLinks {
	id: string;
	path: string;
	title: string;
	recordedAt?: string;
	/** Open (unchecked) action item text, without the checkbox. */
	actionItems?: string[];
	/** One line from the summary, used on topic hub timelines. */
	takeaway?: string;
	/** One line from the text under each summary heading, keyed by lowercase topic name. */
	topicTakeaways?: Record<string, string>;
}

export interface MindMapNoteOptions {
	folder: string;
	graphLinks: boolean;
}

export interface MindMapHubWrite {
	path: string;
	/** Full file content for a new hub. */
	body: string;
	kind?: MindMapHubKind;
	/** The managed block for person and topic hubs, markers included. */
	block?: string;
	/** Frontmatter lines this plugin owns on the hub. */
	properties?: string[];
}

export interface MindMapFilePlan {
	hubs: MindMapHubWrite[];
	/** Existing person and topic hubs whose generated body may be refreshed. */
	hubRefreshes: MindMapHubWrite[];
	/**
	 * Person hubs that live in your own note, because a speaker alias points at it.
	 * The plugin writes a managed block inside that note, or creates the note when it is missing.
	 */
	profileNotes: MindMapHubWrite[];
	/**
	 * Generated person hubs that an alias now replaces with your own note. Each is moved to the
	 * trash only when it holds nothing but generated content, so a vault never keeps two hubs for one person.
	 */
	retiredHubs: string[];
	canvasPath: string | null;
	canvasBody: string | null;
}

export interface MindMapCanvasOptions {
	folder: string;
	maxRecordings: number;
	hubFiles: boolean;
	speakerAliases?: readonly SpeakerAlias[];
	/**
	 * Files already in the mind map folder. A hub that exists under a different letter case keeps
	 * its real path, so a Canvas file node never points at a name that is only missing by case.
	 */
	existingPaths?: readonly string[];
}

export interface CanvasFileNode {
	id: string;
	type: "file";
	file: string;
	x: number;
	y: number;
	width: number;
	height: number;
	color: string;
}

export interface CanvasTextNode {
	id: string;
	type: "text";
	text: string;
	x: number;
	y: number;
	width: number;
	height: number;
	color: string;
}

export interface CanvasGroupNode {
	id: string;
	type: "group";
	x: number;
	y: number;
	width: number;
	height: number;
	label: string;
	color: string;
}

export type CanvasSide = "left" | "right" | "top" | "bottom";

export interface CanvasEdge {
	id: string;
	fromNode: string;
	toNode: string;
	fromSide: CanvasSide;
	toSide: CanvasSide;
}

export interface CanvasDocument {
	nodes: Array<CanvasFileNode | CanvasTextNode | CanvasGroupNode>;
	edges: CanvasEdge[];
}

/** A related hub, with the number of recordings that mention both sides. */
export interface HubRelatedLink {
	label: string;
	target: string;
	count: number;
}

/** An open action item on a person hub, always tied to the recording it came from. */
export interface HubActionItem {
	text: string;
	sourceTarget: string;
	sourceLabel: string;
	date?: string;
	/** True when the item names this person, for example as the assignee. */
	assigned: boolean;
}

/** One recording on a topic hub timeline. */
export interface HubTimelineItem {
	target: string;
	label: string;
	date?: string;
	people: string[];
	takeaway?: string;
}

export interface PersonHubDetails {
	kind: "person";
	recordingCount: number;
	lastMeeting?: string;
	collaborators: HubRelatedLink[];
	openActionItems: HubActionItem[];
}

export interface TopicHubDetails {
	kind: "topic";
	recordingCount: number;
	lastMeeting?: string;
	timeline: HubTimelineItem[];
}

export type HubDetails = PersonHubDetails | TopicHubDetails;

interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

export function isGenericSpeakerName(name: string): boolean {
	const cleaned = cleanPerson(name);
	if (!cleaned) return true;
	return GENERIC_SPEAKER.test(cleaned);
}

/**
 * Named speakers from transcript speakerName values and the recording speaker list.
 * A speaker alias turns a generic label such as Speaker 1 into the person it names,
 * so an aliased speaker still reaches the people hubs. Unaliased generic labels are skipped.
 */
export function extractSpeakerNames(recording: Recording, aliases: readonly SpeakerAlias[] = []): string[] {
	const raw: string[] = [];
	for (const segment of recording.transcript?.segments ?? []) {
		if (!segment) continue;
		const resolved = aliases.length > 0 ? resolveTranscriptSpeaker(segment, aliases) : null;
		if (resolved?.aliased) raw.push(resolved.displayName);
		else if (segment.speakerName) raw.push(segment.speakerName);
	}
	const speakers = recording.speakers ?? {};
	for (const key of Object.keys(speakers).sort()) {
		const speaker = speakers[key];
		const name = speaker?.name;
		const resolved = aliases.length > 0
			? resolveTranscriptSpeaker({ speaker: key, speakerName: name }, aliases)
			: null;
		if (resolved?.aliased) raw.push(resolved.displayName);
		else if (name) raw.push(name);
	}
	return collectNames(raw.map((name) => canonicalPersonName(name, aliases)), "person");
}

export function extractMindMapTags(recording: Recording): string[] {
	const raw: string[] = [];
	for (const tag of recording.tags ?? []) {
		if (tag?.name) raw.push(tag.name);
	}
	return collectNames(raw, "label");
}

export function extractMindMapLinks(
	recording: Recording,
	summaryMarkdown: string,
	title?: string,
	aliases: readonly SpeakerAlias[] = [],
): MindMapLinks {
	const resolvedTitle = title?.trim() || recording.title?.trim() || "";
	return {
		people: extractSpeakerNames(recording, aliases),
		tags: extractMindMapTags(recording),
		topics: extractTopics(resolvedTitle, summaryMarkdown, RENDERED_HEADING_LEVEL),
	};
}

/** Deepest heading that counts as a topic in raw summary text. */
const RAW_HEADING_LEVEL = 3;
/** Rendered notes sit one level deeper, because the summary lives under a Summary heading. */
const RENDERED_HEADING_LEVEL = 4;

export function extractTopics(title: string, summaryMarkdown: string, deepestHeading = RAW_HEADING_LEVEL): string[] {
	const headings = headingTopics(summaryMarkdown, deepestHeading);
	if (headings.length >= MAX_TOPICS_PER_RECORDING) return headings.slice(0, MAX_TOPICS_PER_RECORDING);
	const recurring = recurringTopics(title, summaryMarkdown, headings);
	return [...headings, ...recurring].slice(0, MAX_TOPICS_PER_RECORDING);
}

/**
 * One plain sentence from a summary for a topic hub timeline.
 * Headings, empty lines, and placeholder text are skipped. Markdown markup is removed.
 */
export function summaryTakeaway(summaryMarkdown: string): string {
	let fence = false;
	for (const line of summaryMarkdown.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (/^```/.test(trimmed)) {
			fence = !fence;
			continue;
		}
		if (fence || !trimmed || /^#{1,6}\s/.test(trimmed) || /^<!--/.test(trimmed)) continue;
		if (/^-\s+\[[ xX]\]\s+/.test(trimmed)) continue;
		const plain = trimmed
			.replace(/^>\s*/, "")
			.replace(/^(?:[-*+]|\d+[.)])\s+/, "")
			.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
			.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
			.replace(/\[\[([^\]]+)\]\]/g, "$1")
			.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
			.replace(/[*_`]/g, "")
			.replace(/\s+/g, " ")
			.trim();
		if (!plain || /^no summary is available yet/i.test(plain)) continue;
		return truncateTakeaway(plain);
	}
	return "";
}

/**
 * One plain sentence per summary heading, taken from the text under that heading, so a topic
 * hub timeline shows what was said about that topic rather than the first line of the summary.
 * Keys are lowercase topic names, matching the topic hub names.
 */
export function topicTakeaways(summaryMarkdown: string): Record<string, string> {
	const result: Record<string, string> = {};
	let key = "";
	let body: string[] = [];
	let fence = false;
	const flush = (): void => {
		if (key && !(key in result)) {
			const line = summaryTakeaway(body.join("\n"));
			if (line) result[key] = line;
		}
		body = [];
	};
	for (const line of summaryMarkdown.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (/^```/.test(trimmed)) fence = !fence;
		const match = fence ? null : /^#{2,6}\s+(.+?)\s*#*\s*$/.exec(trimmed);
		if (match) {
			flush();
			const text = cleanHeadingText(match[1] ?? "");
			key = text && !isBoilerplateHeading(text) ? canonicalTopicName(text).toLowerCase() : "";
			continue;
		}
		body.push(line);
	}
	flush();
	return result;
}

function truncateTakeaway(text: string): string {
	const sentence = /^(.+?[.!?])(\s|$)/.exec(text)?.[1] ?? text;
	if (sentence.length <= MAX_TAKEAWAY_LENGTH) return sentence;
	const cut = sentence.slice(0, MAX_TAKEAWAY_LENGTH);
	const space = cut.lastIndexOf(" ");
	return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}...`;
}

/**
 * One casing for a topic, so "Open questions" and "Open Questions" share a hub file and a wikilink.
 * Each word is Title Case. Acronyms such as API, Q1, B2B, CI/CD, and APIs keep their canonical form.
 * A slash stays in the name. The hub file path still runs through hubStem, which removes it.
 */
export function canonicalTopicName(name: string): string {
	const cleaned = name.normalize("NFKC").replace(/[#^[\]|]/g, " ").replace(/\s+/g, " ").trim();
	if (!cleaned) return "";
	return sanitizeTopicName(titleCaseWords(cleaned));
}

/** Keep slash acronyms such as CI/CD. Each side is still a safe filename piece. */
function sanitizeTopicName(value: string): string {
	const parts = value.split("/").map((part) => hubStem(part)).filter((part) => part.length > 0);
	return parts.join("/");
}

export function renderConnectionsSection(
	links: MindMapLinks,
	folder: string,
	aliases: readonly SpeakerAlias[] = [],
): string {
	const lines = [
		linkLine("People", links.people, folder, "person", aliases),
		linkLine("Tags", links.tags, folder, "tag", aliases),
		linkLine("Topics", links.topics, folder, "topic", aliases),
	].filter((line) => line.length > 0);
	if (lines.length === 0) return "";
	return ["## Connections", "", ...lines].join("\n");
}

export function hubNotePath(folder: string, kind: MindMapHubKind, name: string): string {
	const stem = hubStem(name);
	if (!stem) return "";
	const base = cleanMindMapFolder(folder);
	const group = kind === "person" ? "People" : kind === "topic" ? "Topics" : "Tags";
	return [...(base ? [base] : []), group, `${stem}.md`].join("/");
}

/**
 * Where a person hub lives. A speaker alias that points at a note path, such as
 * `Speaker 1 = People/Maya Lin`, makes your own `People/Maya Lin.md` the hub, so the vault never
 * has two notes for one person. Everyone else gets a generated hub under the mind map folder.
 */
export function personHubPath(folder: string, name: string, aliases: readonly SpeakerAlias[] = []): string {
	const profile = personProfilePath(name, folder, aliases);
	return profile ? `${profile}.md` : hubNotePath(folder, "person", name);
}

/**
 * The vault note a speaker alias names for this person, without .md. A bare name such as
 * Maya Lin only names the person, and a path inside the mind map People folder is the generated
 * hub itself, so neither counts.
 */
export function personProfilePath(name: string, folder: string, aliases: readonly SpeakerAlias[] = []): string | undefined {
	const normalized = canonicalPersonName(name, aliases);
	if (!normalized) return undefined;
	const hubKey = aliasTargetKey(hubNotePath(folder, "person", normalized));
	const matches = aliases
		.filter((alias) => canonicalPersonName(alias.pocketName, aliases).toLowerCase() === normalized.toLowerCase())
		.map((alias) => cleanNotePath(alias.notePath))
		.filter((path) => path.includes("/") && aliasTargetKey(path) !== hubKey)
		.sort((a, b) => a.localeCompare(b));
	return matches[0];
}

/** The speaker alias that names this person, if any. */
export function aliasForPerson(name: string, aliases: readonly SpeakerAlias[] = []): SpeakerAlias | undefined {
	const normalized = canonicalPersonName(name, aliases).toLowerCase();
	if (!normalized) return undefined;
	return aliases.find((alias) => canonicalPersonName(alias.pocketName, aliases).toLowerCase() === normalized);
}

function cleanNotePath(path: string): string {
	return path
		.trim()
		.replace(/\\/g, "/")
		.replace(/\.md$/i, "")
		.split("/")
		.map((part) => part.trim())
		.filter((part) => part.length > 0 && part !== "." && part !== "..")
		.join("/");
}

export function renderHubNote(
	kind: MindMapHubKind,
	name: string,
	related: readonly HubRelatedLink[] = [],
	details?: HubDetails,
): string {
	const stem = hubStem(name) || name.trim();
	const type = kind === "person" ? "heypocket-person" : kind === "topic" ? "heypocket-topic" : "heypocket-tag";
	if (kind === "tag") {
		return ["---", `type: ${type}`, "---", "", `# ${stem}`, "", HUB_BLURB.tag, ""].join("\n");
	}
	return [
		"---",
		`type: ${type}`,
		...hubPropertyLines(kind, related, details),
		"---",
		"",
		`# ${stem}`,
		"",
		renderHubBlock(kind, related, details),
		"",
	].join("\n");
}

const HUB_BLURB: Record<MindMapHubKind, string> = {
	person: "Recordings that name this person link here.",
	topic: "Recordings that share this topic link here.",
	tag: "Recordings with this tag link here.",
};

/** Frontmatter lines this plugin owns on a person or topic hub. */
export function hubPropertyLines(
	kind: "person" | "topic",
	related: readonly HubRelatedLink[] = [],
	details?: HubDetails,
): string[] {
	const rich = details && details.kind === kind ? details : undefined;
	return [`heypocket_hub: ${kind}`, ...(rich ? hubProperties(rich, related) : [])];
}

export function hubMarkers(kind: "person" | "topic"): { start: string; end: string } {
	return kind === "person"
		? { start: PERSON_HUB_START, end: PERSON_HUB_END }
		: { start: TOPIC_HUB_START, end: TOPIC_HUB_END };
}

/** The refreshed part of a person or topic hub, markers included. */
export function renderHubBlock(
	kind: "person" | "topic",
	related: readonly HubRelatedLink[] = [],
	details?: HubDetails,
): string {
	const rich = details && details.kind === kind ? details : undefined;
	const markers = hubMarkers(kind);
	const lines = [markers.start, HUB_BLURB[kind]];
	const section = relatedSection(kind, related);
	if (section) lines.push("", section);
	if (rich?.kind === "person") {
		const collaborators = collaboratorsSection(rich.collaborators);
		if (collaborators) lines.push("", collaborators);
		const actions = actionItemsSection(rich.openActionItems);
		if (actions) lines.push("", actions);
	}
	if (rich?.kind === "topic") {
		const timeline = timelineSection(rich.timeline);
		if (timeline) lines.push("", timeline);
	}
	lines.push(markers.end);
	return lines.join("\n");
}

/**
 * A new note for a person whose hub lives in your own note (a speaker alias points at it).
 * It holds the plugin properties and the managed block. Anything you add outside the block stays.
 */
export function renderProfileNote(hub: Pick<MindMapHubWrite, "block" | "properties">): string {
	const properties = hub.properties ?? [];
	const head = properties.length > 0 ? ["---", ...properties, "---", ""] : [];
	return [...head, hub.block ?? "", ""].join("\n");
}

/**
 * New content for an existing hub, or null when nothing should change.
 * A hub with managed markers gets its block and plugin properties refreshed, and every line you
 * wrote outside the markers stays as it is. A hub from 1.2.x that you never edited is upgraded
 * in place. Your own note behind a speaker alias gets the block appended once, then refreshed.
 * A 1.2.x hub you edited, which has no markers, is left alone.
 */
export function refreshHubFile(current: string, hub: MindMapHubWrite, options: { userNote: boolean }): string | null {
	const kind = hub.kind;
	if ((kind !== "person" && kind !== "topic") || !hub.block) return null;
	const properties = hub.properties ?? [];
	const replaced = replaceHubBlock(current, kind, hub.block);
	let next: string | null = null;
	if (replaced !== null) next = mergeFrontmatterProperties(replaced, properties);
	else if (!options.userNote && isManagedHubBody(current)) next = hub.body;
	else if (options.userNote) next = mergeFrontmatterProperties(appendHubBlock(current, hub.block), properties);
	if (next === null || next === current) return null;
	return next;
}

/** Replace the managed block between the hub markers. Null when the markers are missing. */
export function replaceHubBlock(content: string, kind: "person" | "topic", block: string): string | null {
	const markers = hubMarkers(kind);
	const start = content.indexOf(markers.start);
	if (start === -1) return null;
	const end = content.indexOf(markers.end, start + markers.start.length);
	if (end === -1) return null;
	return content.slice(0, start) + block + content.slice(end + markers.end.length);
}

function appendHubBlock(content: string, block: string): string {
	const trimmed = content.replace(/\s+$/, "");
	return trimmed ? `${trimmed}\n\n${block}\n` : `${block}\n`;
}

/**
 * Set the plugin properties in a note's frontmatter. Keys in managedKeys are replaced, and every
 * other key, value, list, and comment is kept in its original order. A note with no frontmatter
 * gets one. Plugin properties always go last, so repeated syncs produce the same text.
 */
export function mergeFrontmatterProperties(
	content: string,
	lines: readonly string[],
	managedKeys: ReadonlySet<string> = HUB_MANAGED_KEYS,
): string {
	const normalized = content.replace(/\r\n/g, "\n");
	const match = /^---\n(?:([\s\S]*?)\n)?---(\n|$)/.exec(normalized);
	if (!match) {
		if (lines.length === 0) return content;
		return ["---", ...lines, "---", ""].join("\n") + normalized.replace(/^\n+/, "");
	}
	const kept: string[] = [];
	let dropping = false;
	for (const line of (match[1] ?? "").split("\n")) {
		const key = /^([^\s#:-][^:]*?)\s*:(?:\s|$)/.exec(line);
		if (key) {
			dropping = managedKeys.has((key[1] ?? "").trim());
			if (!dropping) kept.push(line);
			continue;
		}
		if (!dropping) kept.push(line);
	}
	while (kept.length > 0 && (kept[kept.length - 1] ?? "").trim() === "") kept.pop();
	const body = [...kept, ...lines];
	const rest = normalized.slice(match[0].length);
	const inner = body.length > 0 ? `${body.join("\n")}\n` : "";
	return `---\n${inner}---${match[2] ?? ""}${rest}`;
}

/**
 * True when a generated hub holds nothing you wrote: an untouched 1.2.x hub, or a hub whose only
 * content is the plugin frontmatter, its title heading, and the managed block.
 */
export function isGeneratedOnlyHub(content: string): boolean {
	if (isManagedHubBody(content)) return true;
	const normalized = content.replace(/\r\n/g, "\n");
	const kind = normalized.includes(PERSON_HUB_START) ? "person" : normalized.includes(TOPIC_HUB_START) ? "topic" : null;
	if (!kind) return false;
	const withoutBlock = replaceHubBlock(normalized, kind, "");
	if (withoutBlock === null) return false;
	const match = /^---\n(?:([\s\S]*?)\n)?---(?:\n|$)/.exec(withoutBlock);
	if (!match) return false;
	for (const line of (match[1] ?? "").split("\n")) {
		if (line.trim() === "" || /^\s+- /.test(line)) continue;
		const key = /^([a-z_]+):/.exec(line)?.[1] ?? "";
		if (key !== "type" && !HUB_MANAGED_KEYS.has(key)) return false;
	}
	const rest = withoutBlock
		.slice(match[0].length)
		.split("\n")
		.filter((line) => line.trim() !== "" && !/^# \S/.test(line));
	return rest.length === 0;
}

const HUB_BLURBS = new Set([
	"Recordings that name this person link here.",
	"Recordings that share this topic link here.",
	"Recordings with this tag link here.",
]);

const HUB_PROPERTY_KEYS: Record<MindMapHubKind, ReadonlySet<string>> = {
	person: new Set(["recording_count", "last_meeting", "top_topics", "collaborators", "open_action_items"]),
	topic: new Set(["recording_count", "last_meeting", "key_people"]),
	tag: new Set(),
};
const HUB_LIST_KEYS = new Set(["top_topics", "collaborators", "key_people"]);
const HUB_COUNT_KEYS = new Set(["recording_count", "open_action_items"]);

const HUB_SECTIONS: Record<MindMapHubKind, ReadonlySet<string>> = {
	person: new Set(["Topics", "Frequent collaborators", "Open action items"]),
	topic: new Set(["People", "Timeline of recent meetings"]),
	tag: new Set(),
};
const ACTION_SUBHEADINGS = new Set(["Assigned or mentioned", "From shared recordings", "Unassigned, from shared recordings"]);
const HUB_ITEM_PATTERNS: Record<string, RegExp> = {
	Topics: /^- \[\[[^\]\n]+\]\] \(\d+ recordings?\)$/,
	People: /^- \[\[[^\]\n]+\]\] \(\d+ recordings?\)$/,
	"Frequent collaborators": /^- \[\[[^\]\n]+\]\] \(\d+ meetings?\)$/,
	"Open action items": /^- .+ \(source: \[\[[^\]\n]+\]\](?:, \d{4}-\d{2}-\d{2})?\)$/,
	"Timeline of recent meetings": /^- (?:\d{4}-\d{2}-\d{2}|Undated): \[\[[^\]\n]+\]\]/,
};
const PROFILE_LINE = /^Vault note: \[\[[^\]\n]+\]\]$/;

/**
 * True when the file is still a hub this plugin wrote.
 * Generated frontmatter properties, sections, and list items are allowed.
 * A note with any extra paragraph, heading, list item, or frontmatter key is left alone.
 */
export function isManagedHubBody(content: string): boolean {
	const lines = content.replace(/\r\n/g, "\n").replace(/\n+$/g, "").split("\n");
	if (lines[0] !== "---") return false;
	const close = lines.indexOf("---", 1);
	if (close < 2) return false;
	const typeMatch = /^type: heypocket-(person|topic|tag)$/.exec(lines[1] ?? "");
	const kind = typeMatch?.[1] as MindMapHubKind | undefined;
	if (!kind) return false;
	if (!isManagedHubProperties(lines.slice(2, close), kind)) return false;
	let index = close + 1;
	if (lines[index] !== "") return false;
	if (!/^# \S/.test(lines[index + 1] ?? "")) return false;
	if (lines[index + 2] !== "") return false;
	if (!HUB_BLURBS.has(lines[index + 3] ?? "")) return false;
	index += 4;
	let heading: string | null = null;
	let subheading: string | null = null;
	let sawProfile = false;
	for (; index < lines.length; index++) {
		const line = lines[index] ?? "";
		if (line === "") continue;
		if (heading === null && !sawProfile && kind === "person" && PROFILE_LINE.test(line)) {
			sawProfile = true;
			continue;
		}
		const h2 = /^## (.+)$/.exec(line);
		if (h2) {
			const name = h2[1] ?? "";
			if (!HUB_SECTIONS[kind].has(name)) return false;
			heading = name;
			subheading = null;
			continue;
		}
		const h3 = /^### (.+)$/.exec(line);
		if (h3) {
			if (heading !== "Open action items" || !ACTION_SUBHEADINGS.has(h3[1] ?? "")) return false;
			subheading = h3[1] ?? null;
			continue;
		}
		if (heading === null) return false;
		if (heading === "Open action items" && subheading === null) return false;
		const pattern = HUB_ITEM_PATTERNS[heading];
		if (!pattern || !pattern.test(line)) return false;
	}
	return true;
}

function isManagedHubProperties(lines: readonly string[], kind: MindMapHubKind): boolean {
	const allowed = HUB_PROPERTY_KEYS[kind];
	const seen = new Set<string>();
	let listKey: string | null = null;
	for (const line of lines) {
		if (/^ {2}- "(?:[^"\\]|\\.)*"$/.test(line)) {
			if (listKey === null) return false;
			continue;
		}
		const match = /^([a-z_]+):(?: (.*))?$/.exec(line);
		if (!match) return false;
		const key = match[1] ?? "";
		const value = (match[2] ?? "").trim();
		if (!allowed.has(key) || seen.has(key)) return false;
		seen.add(key);
		listKey = null;
		if (HUB_COUNT_KEYS.has(key)) {
			if (!/^\d+$/.test(value)) return false;
		} else if (key === "last_meeting") {
			if (!/^"\d{4}-\d{2}-\d{2}"$/.test(value)) return false;
		} else if (HUB_LIST_KEYS.has(key)) {
			if (value === "") listKey = key;
			else if (value !== "[]") return false;
		} else {
			return false;
		}
	}
	return true;
}

function hubProperties(details: HubDetails, related: readonly HubRelatedLink[]): string[] {
	const lines = [`recording_count: ${details.recordingCount}`];
	if (details.lastMeeting) lines.push(`last_meeting: ${JSON.stringify(details.lastMeeting)}`);
	if (details.kind === "person") {
		lines.push(...propertyLinks("top_topics", sortRelated(related)));
		lines.push(...propertyLinks("collaborators", sortRelated(details.collaborators)));
		// Only items assigned to or naming this person count. Unassigned items from shared recordings do not.
		lines.push(`open_action_items: ${details.openActionItems.filter((item) => item.assigned).length}`);
	} else {
		lines.push(...propertyLinks("key_people", sortRelated(related)));
	}
	return lines;
}

function propertyLinks(key: string, links: readonly HubRelatedLink[]): string[] {
	const items = links
		.slice(0, MAX_HUB_PROPERTY_LINKS)
		.map((link) => `  - ${JSON.stringify(`[[${link.target}|${wikiText(link.label)}]]`)}`);
	return items.length === 0 ? [`${key}: []`] : [`${key}:`, ...items];
}

function collaboratorsSection(links: readonly HubRelatedLink[]): string {
	const items = sortRelated(links)
		.slice(0, MAX_HUB_COLLABORATORS)
		.map((link) => `- [[${link.target}|${wikiText(link.label)}]] (${link.count} ${link.count === 1 ? "meeting" : "meetings"})`);
	if (items.length === 0) return "";
	return ["## Frequent collaborators", "", ...items].join("\n");
}

function actionItemsSection(items: readonly HubActionItem[]): string {
	const assigned = items.filter((item) => item.assigned).slice(0, MAX_HUB_ACTION_ITEMS);
	const shared = items.filter((item) => !item.assigned).slice(0, MAX_HUB_ACTION_ITEMS);
	if (assigned.length === 0 && shared.length === 0) return "";
	const lines = ["## Open action items"];
	if (assigned.length > 0) lines.push("", "### Assigned or mentioned", "", ...assigned.map(formatHubActionItem));
	if (shared.length > 0) {
		lines.push(
			"",
			"### Unassigned, from shared recordings",
			"",
			"Open items with no owner from recordings this person joined. They are not counted above.",
			"",
			...shared.map(formatHubActionItem),
		);
	}
	return lines.join("\n");
}

function formatHubActionItem(item: HubActionItem): string {
	const date = item.date ? `, ${item.date}` : "";
	return `- ${item.text} (source: [[${item.sourceTarget}|${wikiText(item.sourceLabel)}]]${date})`;
}

function timelineSection(items: readonly HubTimelineItem[]): string {
	const lines = items.slice(0, MAX_HUB_TIMELINE).map((item) => {
		const people = item.people.length > 0 ? ` with ${joinNames(item.people)}` : "";
		const takeaway = item.takeaway ? ` ${item.takeaway}` : "";
		return `- ${item.date ?? "Undated"}: [[${item.target}|${wikiText(item.label)}]]${people}.${takeaway}`;
	});
	if (lines.length === 0) return "";
	return ["## Timeline of recent meetings", "", ...lines].join("\n");
}

function joinNames(names: readonly string[]): string {
	if (names.length <= 1) return names[0] ?? "";
	if (names.length === 2) return `${names[0]} and ${names[1]}`;
	return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/** Safe text for the label side of a wikilink. */
function wikiText(value: string): string {
	return value.replace(/[\][|#^]/g, " ").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim() || "Untitled";
}

function sortRelated(links: readonly HubRelatedLink[]): HubRelatedLink[] {
	return [...links]
		.filter((link) => link.label.trim() && link.target.trim() && link.count > 0)
		.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label) || a.target.localeCompare(b.target));
}

export function mindMapCanvasPath(folder: string): string {
	const base = cleanMindMapFolder(folder);
	return base ? `${base}/${MIND_MAP_CANVAS_FILENAME}` : MIND_MAP_CANVAS_FILENAME;
}

/**
 * Read people, tags, and topics back out of a synced note.
 * A Connections section is authoritative. Otherwise topics come from the summary,
 * tags from frontmatter (except the plugin tag), and people from the transcript.
 */
export function mindMapEntryFromNote(
	path: string,
	content: string,
	aliases: readonly SpeakerAlias[] = [],
): MindMapEntry | null {
	const id = frontmatterScalar(content, "heypocket_id")?.trim();
	if (!id) return null;
	const title = frontmatterScalar(content, "title")?.trim() || "Untitled";
	const recordedAt = frontmatterScalar(content, "date")?.trim() || undefined;
	const inner = managedInner(content);
	const connected = hasConnections(inner);
	const links = connected ? parseConnections(inner, aliases) : linksFromNoteBody(content, inner, title, aliases);
	const people = connected
		? collectNames([...links.people, ...peopleFromTranscript(sectionUntilNextH2(inner, "transcript"), aliases)], "person")
		: links.people;
	const actionItems = extractOpenActionItems(content);
	const summary = summarySection(inner);
	const takeaway = summaryTakeaway(summary);
	const byTopic = topicTakeaways(summary);
	return {
		id,
		path,
		title,
		recordedAt,
		people,
		topics: links.topics,
		tags: links.tags,
		...(actionItems.length > 0 ? { actionItems } : {}),
		...(takeaway ? { takeaway } : {}),
		...(Object.keys(byTopic).length > 0 ? { topicTakeaways: byTopic } : {}),
	};
}

export function mergeMindMapEntries(scanned: MindMapEntry[], fresh: MindMapEntry[]): MindMapEntry[] {
	const freshById = new Map<string, MindMapEntry>();
	for (const entry of fresh) {
		const id = entry.id.trim();
		if (id) freshById.set(id, entry);
	}
	const seen = new Set<string>();
	const merged: MindMapEntry[] = [];
	for (const entry of scanned) {
		const id = entry.id.trim();
		if (id) seen.add(id);
		const update = id ? freshById.get(id) : undefined;
		merged.push(update ? { ...update, path: entry.path } : entry);
	}
	for (const entry of fresh) {
		const id = entry.id.trim();
		if (!id || seen.has(id)) continue;
		merged.push(entry);
	}
	return merged;
}

export function planMindMapFiles(input: {
	entries: MindMapEntry[];
	folder: string;
	graphLinks: boolean;
	canvas: boolean;
	maxRecordings: number;
	existingPaths: readonly string[];
	speakerAliases?: readonly SpeakerAlias[];
}): MindMapFilePlan {
	const aliases = input.speakerAliases ?? [];
	const existing = new Set(input.existingPaths.map(pathKey));
	const existingByKey = existingPathMap(input.existingPaths);
	const hubs: MindMapHubWrite[] = [];
	const hubRefreshes: MindMapHubWrite[] = [];
	const profileNotes: MindMapHubWrite[] = [];
	const retiredHubs: string[] = [];
	if (input.graphLinks) {
		const relations = buildHubRelations(input.entries, input.folder, aliases);
		const details = buildHubDetails(input.entries, input.folder, aliases);
		for (const hub of collectHubs(input.entries, aliases)) {
			const profile = hub.kind === "person" ? personProfilePath(hub.name, input.folder, aliases) : undefined;
			const plannedPath = hubNotePath(input.folder, hub.kind, hub.name);
			if (!plannedPath && !profile) continue;
			// A hub that already exists under another letter case keeps its real path.
			const path = plannedPath ? existingByKey.get(pathKey(plannedPath)) ?? plannedPath : plannedPath;
			const key = pathKey(path);
			const related = hub.kind === "person"
				? relations.topicsForPerson.get(hub.name.toLowerCase()) ?? []
				: hub.kind === "topic"
					? relations.peopleForTopic.get(hub.name.toLowerCase()) ?? []
					: [];
			const detail = hub.kind === "person"
				? details.people.get(hub.name.toLowerCase())
				: hub.kind === "topic"
					? details.topics.get(hub.name.toLowerCase())
					: undefined;
			const managed = hub.kind === "person" || hub.kind === "topic"
				? { kind: hub.kind, block: renderHubBlock(hub.kind, related, detail), properties: hubPropertyLines(hub.kind, related, detail) }
				: { kind: hub.kind };
			if (profile) {
				profileNotes.push({ path: `${profile}.md`, body: renderProfileNote(managed), ...managed });
				if (path && existing.has(key)) retiredHubs.push(path);
				continue;
			}
			const body = renderHubNote(hub.kind, hub.name, related, detail);
			if (existing.has(key)) {
				if (hub.kind === "person" || hub.kind === "topic") hubRefreshes.push({ path, body, ...managed });
				continue;
			}
			existing.add(key);
			hubs.push({ path, body, ...managed });
		}
		hubs.sort((a, b) => a.path.localeCompare(b.path));
		hubRefreshes.sort((a, b) => a.path.localeCompare(b.path));
		profileNotes.sort((a, b) => a.path.localeCompare(b.path));
		retiredHubs.sort((a, b) => a.localeCompare(b));
	}
	if (!input.canvas) {
		return { hubs, hubRefreshes, profileNotes, retiredHubs, canvasPath: null, canvasBody: null };
	}
	const canvas = buildMindMapCanvas(input.entries, {
		folder: input.folder,
		maxRecordings: input.maxRecordings,
		hubFiles: input.graphLinks,
		speakerAliases: aliases,
		existingPaths: input.existingPaths,
	});
	return {
		hubs,
		hubRefreshes,
		profileNotes,
		retiredHubs,
		canvasPath: mindMapCanvasPath(input.folder),
		canvasBody: serializeMindMapCanvas(canvas),
	};
}

export function buildMindMapCanvas(entries: MindMapEntry[], options: MindMapCanvasOptions): CanvasDocument {
	const aliases = options.speakerAliases ?? [];
	// Hub names come from the same resolver the hub planner uses, over every entry, so a
	// Canvas file node always names a file the planner creates or finds, letter for letter.
	const naming: HubNaming = {
		names: new Map(collectHubs(entries, aliases).map((hub) => [hubKey(hub.kind, hub.name), hub.name])),
		existing: existingPathMap(options.existingPaths ?? []),
		aliases,
	};
	const prepared = prepareEntries(entries, aliases);
	const selected = [...prepared].sort(byRecent).slice(0, recordingCap(options.maxRecordings));
	if (selected.length === 0) return { nodes: [], edges: [] };

	const recordings = [...selected].sort(byRecent);
	const people = columnNames(recordings, "people");
	const topics = columnNames(recordings, "topics");
	const tags = columnNames(recordings, "tags");
	const layout = layoutMindMapColumns(recordings, people, topics, tags);

	const used = new Set<string>();
	const nodes: Array<CanvasFileNode | CanvasTextNode | CanvasGroupNode> = [];
	addGroupNode("People", layout.peopleBoxes, GROUP_COLORS.person, used, nodes);
	addGroupNode("Recordings", layout.recordingBoxes, GROUP_COLORS.recording, used, nodes);
	addGroupNode("Topics", layout.topicBoxes, GROUP_COLORS.topic, used, nodes);
	addGroupNode("Tags", layout.tagBoxes, GROUP_COLORS.tag, used, nodes);

	const peopleIds = hubNodes(people, "person", layout.peopleBoxes, options, naming, used, nodes);
	const topicIds = hubNodes(topics, "topic", layout.topicBoxes, options, naming, used, nodes);
	const tagIds = hubNodes(tags, "tag", layout.tagBoxes, options, naming, used, nodes);
	const recordingIds = new Map<string, string>();
	for (const entry of recordings) {
		const box = layout.recordingBoxes.get(entry.path);
		if (!box) continue;
		const id = uniqueId("recording", `${entry.id}-${entry.path}`, used);
		recordingIds.set(entry.path, id);
		nodes.push({
			id,
			type: "file",
			file: entry.path,
			x: box.x,
			y: box.y,
			width: box.width,
			height: box.height,
			color: MIND_MAP_COLORS.recording,
		});
	}

	const edges: CanvasEdge[] = [];
	for (const entry of recordings) {
		const from = recordingIds.get(entry.path);
		const fromBox = layout.recordingBoxes.get(entry.path);
		if (!from || !fromBox) continue;
		linkEdges(entry.people, peopleIds, layout.peopleBoxes, from, fromBox, edges, used, "beside");
		linkEdges(entry.topics, topicIds, layout.topicBoxes, from, fromBox, edges, used, "beside");
		linkEdges(entry.tags, tagIds, layout.tagBoxes, from, fromBox, edges, used, "below");
	}

	nodes.sort((a, b) => a.id.localeCompare(b.id));
	edges.sort((a, b) => a.id.localeCompare(b.id));
	return { nodes, edges };
}

/** True when the canvas file is missing or its text differs. Identical content is not written again. */
export function shouldWriteCanvas(existing: string | null | undefined, next: string): boolean {
	return existing !== next;
}

export function serializeMindMapCanvas(canvas: CanvasDocument): string {
	return `${JSON.stringify(canvas, null, "\t")}\n`;
}

export function cleanMindMapFolder(folder: string): string {
	const parts: string[] = [];
	for (const part of folder.trim().replace(/\\/g, "/").split("/")) {
		const safe = sanitizePathSegment(part);
		if (safe) parts.push(safe);
	}
	return parts.join("/");
}

export function hubStem(name: string): string {
	const cleaned = name.normalize("NFKC").replace(/[#^[\]|]/g, " ").replace(/\s+/g, " ").trim();
	if (!cleaned) return "";
	const safe = sanitizeFilename(cleaned);
	if (safe === "Untitled" && cleaned.toLowerCase() !== "untitled") return "";
	return safe;
}

function linkLine(
	label: string,
	names: string[],
	folder: string,
	kind: MindMapHubKind,
	aliases: readonly SpeakerAlias[],
): string {
	const labels = kind === "topic" ? orderedUniqueTopics(names) : kind === "person" ? orderedUniquePeople(names, aliases) : uniqueNames(names);
	if (labels.length === 0) return "";
	const links = labels.map((name) => {
		const path = (kind === "person" ? personHubPath(folder, name, aliases) : hubNotePath(folder, kind, name)).replace(/\.md$/i, "");
		return `[[${path}|${name}]]`;
	});
	return `${label}: ${links.join(" ")}`;
}

function headingTopics(markdown: string, deepestHeading: number): string[] {
	const topics: string[] = [];
	const seen = new Set<string>();
	let fence = false;
	for (const line of markdown.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (/^```/.test(trimmed)) {
			fence = !fence;
			continue;
		}
		if (fence) continue;
		const match = new RegExp("^(#{2," + deepestHeading + "})\\s+(.+?)\\s*#*\\s*$").exec(trimmed);
		if (!match) continue;
		const text = cleanHeadingText(match[2] ?? "");
		if (!text || isBoilerplateHeading(text)) continue;
		addTopic(topics, seen, text);
		if (topics.length >= MAX_HEADING_TOPICS) break;
	}
	return topics;
}

function recurringTopics(title: string, summaryMarkdown: string, headings: string[]): string[] {
	const body = summaryMarkdown
		.split(/\r?\n/)
		.filter((line) => !/^#{1,6}\s+/.test(line.trim()))
		.join("\n");
	const corpus = `${title}\n${body}`;
	const tokens = tokenize(corpus);
	const bigrams = new Map<string, number>();
	const unigrams = new Map<string, number>();
	for (let index = 0; index < tokens.length; index++) {
		const token = tokens[index] ?? "";
		if (isContentWord(token)) unigrams.set(token, (unigrams.get(token) ?? 0) + 1);
		const next = tokens[index + 1] ?? "";
		if (!isContentWord(token) || !isContentWord(next)) continue;
		const phrase = `${token} ${next}`;
		bigrams.set(phrase, (bigrams.get(phrase) ?? 0) + 1);
	}
	const seen = new Set(headings.map((topic) => topic.toLowerCase()));
	const chosen: string[] = [];
	const covered = new Set<string>();
	for (const topic of headings) {
		if (!isMultiWordTopic(topic)) continue;
		for (const word of topicWords(topic)) covered.add(word);
	}
	for (const [phrase] of [...bigrams.entries()].filter((entry) => entry[1] >= 2).sort(byCountThenText)) {
		if (chosen.length >= MAX_RECURRING_TOPICS) break;
		const display = titleCasePhrase(phrase);
		if (seen.has(display.toLowerCase())) continue;
		if (!addTopic(chosen, seen, display)) continue;
		if (!isMultiWordTopic(display)) continue;
		for (const word of topicWords(display)) covered.add(word);
	}
	const strong = [...headings, ...chosen].filter(isMultiWordTopic).length;
	if (strong >= 2) return chosen;
	for (const [word] of [...unigrams.entries()].filter((entry) => entry[1] >= 2).sort(byCountThenText)) {
		if (chosen.length >= MAX_RECURRING_TOPICS) break;
		if (covered.has(word) || GENERIC_TOPIC_WORDS.has(word)) continue;
		const display = titleCasePhrase(word);
		if (seen.has(display.toLowerCase())) continue;
		addTopic(chosen, seen, display);
	}
	return chosen;
}

function addTopic(topics: string[], seen: Set<string>, name: string): boolean {
	const stem = canonicalTopicName(name);
	if (!stem) return false;
	const key = stem.toLowerCase();
	if (seen.has(key)) return false;
	seen.add(key);
	topics.push(stem);
	return true;
}

function isBoilerplateHeading(text: string): boolean {
	return BOILERPLATE_HEADINGS.has(headingKey(text));
}

function headingKey(text: string): string {
	return text
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/[^a-z0-9\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function cleanHeadingText(raw: string): string {
	let text = raw.trim();
	text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
	text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
	text = text.replace(/[*_`]/g, "");
	text = text.replace(/\s+/g, " ").trim();
	text = text.replace(/[.:,;!?]+$/g, "").trim();
	return text;
}

function tokenize(text: string): string[] {
	const plain = text
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/https?:\/\/\S+/g, " ")
		.toLowerCase();
	const matches = plain.match(/[a-z0-9]+(?:['-][a-z0-9]+)*/g) ?? [];
	return matches.map((token) => token.replace(/'/g, "")).filter((token) => token.length > 0);
}

function isContentWord(token: string): boolean {
	if (STOPWORDS.has(token) || /^\d+$/.test(token)) return false;
	if (ACRONYM_FORMS.has(token)) return true;
	return token.length >= 4;
}

function isMultiWordTopic(name: string): boolean {
	return name.trim().split(/\s+/).filter((word) => word.length > 0).length >= 2;
}

function topicWords(name: string): string[] {
	return name
		.toLowerCase()
		.split(/[\s/]+/)
		.flatMap((part) => part.split("-"))
		.map((word) => word.replace(/[^a-z0-9]/g, ""))
		.filter((word) => word.length > 0);
}

function titleCaseWords(value: string): string {
	return value
		.split(" ")
		.map((part) => part.split("-").map((piece) => formatTopicPiece(piece)).join("-"))
		.join(" ");
}

function formatTopicPiece(piece: string): string {
	if (!piece) return piece;
	if (piece.includes("/")) {
		const slashed = formatSlashedTopic(piece);
		if (slashed) return slashed;
	}
	const known = ACRONYM_FORMS.get(piece.toLowerCase());
	if (known) return known;
	if (preserveSourceAcronym(piece)) return displaySourceAcronym(piece);
	const lower = piece.toLowerCase();
	return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function formatSlashedTopic(piece: string): string | null {
	const parts = piece.split("/");
	if (parts.length < 2 || parts.some((part) => part.length === 0)) return null;
	if (!parts.every((part) => isAcronymToken(part))) return null;
	return parts.map((part) => formatTopicPiece(part)).join("/");
}

function isAcronymToken(piece: string): boolean {
	if (ACRONYM_FORMS.has(piece.toLowerCase())) return true;
	return preserveSourceAcronym(piece);
}

function preserveSourceAcronym(piece: string): boolean {
	if (isAlphanumericAcronym(piece)) return true;
	const plural = /^([A-Z]{2,5})s$/.exec(piece) ?? /^([A-Z]{2,5})S$/.exec(piece);
	if (plural) return !isCommonShortWord(plural[1] ?? "");
	if (/^[A-Z]{2,5}$/.test(piece)) return !isCommonShortWord(piece);
	return false;
}

function isAlphanumericAcronym(piece: string): boolean {
	if (piece.length < 2 || piece.length > 5) return false;
	return /^[A-Za-z]\d$/.test(piece)
		|| /^[A-Za-z]\d[A-Za-z]$/.test(piece)
		|| /^[A-Za-z]\d{2}[A-Za-z]$/.test(piece)
		|| /^\d[A-Za-z]{1,2}$/.test(piece);
}

function displaySourceAcronym(piece: string): string {
	if (isAlphanumericAcronym(piece)) return piece.toUpperCase();
	const plural = /^([A-Za-z]{2,5})[sS]$/.exec(piece);
	if (plural) {
		const stem = (plural[1] ?? "").toUpperCase();
		if (!isCommonShortWord(stem)) return `${stem}s`;
	}
	return piece.toUpperCase();
}

function isCommonShortWord(word: string): boolean {
	const lower = word.toLowerCase();
	if (ACRONYM_FORMS.has(lower)) return false;
	if (COMMON_SHORT_WORDS.has(lower)) return true;
	return lower.length >= 2 && lower.length <= 5 && STOPWORDS.has(lower);
}

function titleCasePhrase(phrase: string): string {
	return titleCaseWords(phrase);
}

function byCountThenText(a: [string, number], b: [string, number]): number {
	if (a[1] !== b[1]) return b[1] - a[1];
	return a[0].localeCompare(b[0]);
}

function collectNames(values: string[], mode: "person" | "label"): string[] {
	const order: string[] = [];
	const byKey = new Map<string, string>();
	for (const value of values) {
		const cleaned = mode === "person" ? cleanPerson(value) : cleanLabel(value);
		if (!cleaned) continue;
		if (mode === "person" && isGenericSpeakerName(cleaned)) continue;
		const stem = hubStem(cleaned);
		if (!stem) continue;
		const key = stem.toLowerCase();
		const current = byKey.get(key);
		if (!current) {
			byKey.set(key, stem);
			order.push(key);
			continue;
		}
		if (mode === "person") byKey.set(key, betterName(current, stem));
	}
	return order.map((key) => byKey.get(key)).filter((item): item is string => item !== undefined);
}

function cleanLabel(value: string): string {
	return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

function cleanPerson(value: string): string {
	return cleanLabel(value).replace(/[.,:;]+$/g, "").trim();
}

function betterName(current: string, candidate: string): string {
	return nameScore(candidate) > nameScore(current) ? candidate : current;
}

function nameScore(value: string): number {
	const letters = [...value].filter((char) => /\p{L}/u.test(char));
	if (letters.length === 0) return 0;
	const uppers = letters.filter((char) => char === char.toUpperCase() && char !== char.toLowerCase()).length;
	if (uppers === letters.length) return 1;
	const titled = value.split(" ").every((word) => {
		const first = word.charAt(0);
		return first !== "" && first === first.toUpperCase() && first !== first.toLowerCase();
	});
	if (titled) return 3;
	if (uppers > 0) return 2;
	return 0;
}

function linksFromNoteBody(content: string, inner: string, title: string, aliases: readonly SpeakerAlias[]): MindMapLinks {
	return {
		people: peopleFromTranscript(sectionUntilNextH2(inner, "transcript"), aliases),
		topics: extractTopics(title, topicSource(inner), RENDERED_HEADING_LEVEL),
		tags: collectNames(
			frontmatterTags(content).filter((tag) => tag.toLowerCase() !== "heypocket"),
			"label",
		),
	};
}

function peopleFromTranscript(transcript: string, aliases: readonly SpeakerAlias[]): string[] {
	const names: string[] = [];
	const pattern = /\*\*([^*]+):\*\*/g;
	let match: RegExpExecArray | null = pattern.exec(transcript);
	while (match) {
		const name = canonicalPersonName(personFromSpeakerLabel(match[1] ?? "", aliases), aliases);
		if (name) names.push(name);
		match = pattern.exec(transcript);
	}
	return collectNames(names, "person");
}

function personFromSpeakerLabel(raw: string, aliases: readonly SpeakerAlias[]): string {
	const trimmed = raw.trim();
	const wiki = /^\[\[([^\]|#^]+)(?:\|([^\]]+))?\]\]$/.exec(trimmed);
	if (!wiki) return trimmed;
	const target = (wiki[1] ?? "").trim();
	const label = (wiki[2] ?? "").trim();
	const alias = pickAliasForTarget(target, label, aliases);
	if (alias) return aliasDisplayName(alias);
	return label || target.split("/").pop() || "";
}

function topicSource(inner: string): string {
	const kept: string[] = [];
	let skippingTranscript = false;
	for (const line of inner.split(/\r?\n/)) {
		const match = /^##\s+(.+?)\s*#*\s*$/.exec(line.trim());
		if (match) {
			const key = headingKey(match[1] ?? "");
			if (key === "connections") break;
			if (key === "transcript") {
				skippingTranscript = true;
				continue;
			}
			skippingTranscript = false;
		}
		if (skippingTranscript) continue;
		if (/^\s*-\s+\[[ xX]\]\s+/.test(line)) continue;
		kept.push(line);
	}
	return kept.join("\n");
}

function sectionUntilNextH2(markdown: string, name: string): string {
	const kept: string[] = [];
	let active = false;
	for (const line of markdown.split(/\r?\n/)) {
		const match = /^##\s+(.+?)\s*#*\s*$/.exec(line.trim());
		if (match) {
			const key = headingKey(match[1] ?? "");
			if (!active && key === name) {
				active = true;
				continue;
			}
			if (active) break;
		}
		if (active) kept.push(line);
	}
	return kept.join("\n");
}

/** The Summary section of a recording note. Headings inside the summary stay in it. */
function summarySection(inner: string): string {
	const kept: string[] = [];
	let active = false;
	for (const line of inner.split(/\r?\n/)) {
		const match = /^##\s+(.+?)\s*#*\s*$/.exec(line.trim());
		const key = match ? headingKey(match[1] ?? "") : "";
		if (!active) {
			if (key === "summary") active = true;
			continue;
		}
		if (key === "action items" || key === "transcript" || key === "connections") break;
		kept.push(line);
	}
	return kept.join("\n");
}

function hasConnections(inner: string): boolean {
	return /^## Connections\s*$/m.test(inner);
}

function parseConnections(inner: string, aliases: readonly SpeakerAlias[]): MindMapLinks {
	const links: MindMapLinks = { people: [], topics: [], tags: [] };
	for (const line of inner.split(/\r?\n/)) {
		const people = /^People:\s*(.*)$/.exec(line);
		const tags = /^Tags:\s*(.*)$/.exec(line);
		const topics = /^Topics:\s*(.*)$/.exec(line);
		if (people) links.people = namesFromPeopleWikilinks(people[1] ?? "", aliases);
		if (tags) links.tags = namesFromWikilinks(tags[1] ?? "");
		if (topics) links.topics = orderedUniqueTopics(namesFromWikilinks(topics[1] ?? ""));
	}
	return links;
}

function namesFromPeopleWikilinks(line: string, aliases: readonly SpeakerAlias[]): string[] {
	const names: string[] = [];
	const pattern = /\[\[([^\]|#^]+)(?:\|([^\]]+))?\]\]/g;
	let match: RegExpExecArray | null = pattern.exec(line);
	while (match) {
		const target = (match[1] ?? "").trim();
		const label = (match[2] ?? "").trim();
		const alias = pickAliasForTarget(target, label, aliases);
		if (alias) names.push(aliasDisplayName(alias));
		else {
			const stem = canonicalPersonName(label || target.split("/").pop() || "", aliases);
			if (stem) names.push(stem);
		}
		match = pattern.exec(line);
	}
	return collectNames(names, "person");
}

function namesFromWikilinks(line: string): string[] {
	const names: string[] = [];
	const pattern = /\[\[([^\]|#^]+)(?:\|([^\]]+))?\]\]/g;
	let match: RegExpExecArray | null = pattern.exec(line);
	while (match) {
		const alias = match[2]?.trim();
		const target = (match[1] ?? "").trim();
		const stem = alias || target.split("/").pop() || "";
		if (stem) names.push(stem);
		match = pattern.exec(line);
	}
	return collectNames(names, "label");
}

function managedInner(content: string): string {
	const start = content.indexOf(MANAGED_BLOCK_START);
	const end = content.indexOf(MANAGED_BLOCK_END);
	if (start === -1 || end === -1 || end <= start) return content;
	return content.slice(start + MANAGED_BLOCK_START.length, end);
}

function frontmatterBlock(content: string): string | null {
	const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
	return match?.[1] ?? null;
}

function frontmatterScalar(content: string, key: string): string | undefined {
	const block = frontmatterBlock(content);
	if (block === null) return undefined;
	for (const line of block.split(/\r?\n/)) {
		const match = new RegExp(`^${key}:\\s*(.*)$`).exec(line);
		if (!match) continue;
		const rest = (match[1] ?? "").trim();
		if (!rest || rest === "|" || rest === ">") return undefined;
		return parseScalar(rest);
	}
	return undefined;
}

function frontmatterTags(content: string): string[] {
	const block = frontmatterBlock(content);
	if (block === null) return [];
	const tags: string[] = [];
	let inTags = false;
	for (const line of block.split(/\r?\n/)) {
		if (/^[A-Za-z0-9_]+:/.test(line)) {
			const match = /^tags:\s*(.*)$/.exec(line);
			inTags = Boolean(match);
			if (!match) continue;
			const rest = (match[1] ?? "").trim();
			if (rest.startsWith("[") && rest.endsWith("]")) {
				const inner = rest.slice(1, -1).trim();
				if (inner) {
					for (const item of inner.split(",")) {
						const value = parseScalar(item);
						if (value) tags.push(value);
					}
				}
			} else if (rest) {
				const value = parseScalar(rest);
				if (value) tags.push(value);
			}
			continue;
		}
		if (!inTags) continue;
		const item = /^\s*-\s*(.*)$/.exec(line);
		if (!item) continue;
		const value = parseScalar(item[1] ?? "");
		if (value) tags.push(value);
	}
	return tags;
}

function parseScalar(input: string): string {
	const trimmed = input.trim();
	if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
		try {
			const parsed: unknown = JSON.parse(trimmed);
			return typeof parsed === "string" ? parsed : trimmed.slice(1, -1);
		} catch {
			return trimmed.slice(1, -1);
		}
	}
	if (trimmed.startsWith("'") && trimmed.endsWith("'")) return trimmed.slice(1, -1).replace(/''/g, "'");
	return trimmed;
}

interface HubNaming {
	/** Hub key to the one canonical hub name, shared by the hub planner and the Canvas. */
	names: Map<string, string>;
	/** Lower-case path key to the real path of a file that already exists. */
	existing: Map<string, string>;
	aliases: readonly SpeakerAlias[];
}

function hubKey(kind: MindMapHubKind, stem: string): string {
	return `${kind}:${stem.toLowerCase()}`;
}

/** Hub name before any casing choice. Empty when the name cannot make a hub. */
function hubStemFor(kind: MindMapHubKind, name: string, aliases: readonly SpeakerAlias[]): string {
	const normalized = kind === "topic" ? canonicalTopicName(name) : kind === "person" ? canonicalPersonName(name, aliases) : name;
	if (!normalized) return "";
	return kind === "topic" ? normalized : hubStem(normalized);
}

/** The canonical spelling for a hub, or the given name when no entry produced one. */
function canonicalHubName(kind: MindMapHubKind, name: string, naming: HubNaming): string {
	const stem = hubStemFor(kind, name, naming.aliases);
	if (!stem) return name;
	return naming.names.get(hubKey(kind, stem)) ?? stem;
}

/** Better casing wins. A tie goes to the lower string, so the pick never depends on entry order. */
function preferHubName(current: string, candidate: string): string {
	const better = nameScore(candidate) - nameScore(current);
	if (better !== 0) return better > 0 ? candidate : current;
	return candidate < current ? candidate : current;
}

function existingPathMap(paths: readonly string[]): Map<string, string> {
	const map = new Map<string, string>();
	for (const path of paths) {
		const clean = canvasPath(path);
		if (!clean) continue;
		const key = pathKey(clean);
		const current = map.get(key);
		map.set(key, current === undefined || clean < current ? clean : current);
	}
	return map;
}

/**
 * One hub per kind and name, ignoring letter case. When recordings spell the same hub with
 * different case, one spelling wins everywhere, whatever order the recordings arrive in.
 */
function collectHubs(
	entries: MindMapEntry[],
	aliases: readonly SpeakerAlias[],
): { kind: MindMapHubKind; name: string }[] {
	const chosen = new Map<string, { kind: MindMapHubKind; name: string }>();
	const add = (kind: MindMapHubKind, name: string) => {
		const stem = hubStemFor(kind, name, aliases);
		if (!stem) return;
		const key = hubKey(kind, stem);
		const current = chosen.get(key);
		chosen.set(key, { kind, name: current ? preferHubName(current.name, stem) : stem });
	};
	for (const entry of entries) {
		for (const name of entry.people) add("person", name);
		for (const name of entry.topics) add("topic", name);
		for (const name of entry.tags) add("tag", name);
	}
	return [...chosen.values()];
}

function prepareEntries(entries: MindMapEntry[], aliases: readonly SpeakerAlias[]): MindMapEntry[] {
	const byPath = new Map<string, MindMapEntry>();
	for (const entry of entries) {
		const id = entry.id.trim();
		const path = canvasPath(entry.path);
		if (!id || !path) continue;
		byPath.set(path, {
			id,
			path,
			title: entry.title.trim() || "Untitled",
			recordedAt: entry.recordedAt?.trim() || undefined,
			people: orderedUniquePeople(entry.people, aliases),
			topics: orderedUniqueTopics(entry.topics),
			tags: sortLabels(uniqueNames(entry.tags)),
		});
	}
	return [...byPath.values()];
}

function uniqueNames(names: string[]): string[] {
	return collectNames(names, "label");
}

function orderedUniqueTopics(names: string[]): string[] {
	const result: string[] = [];
	const seen = new Set<string>();
	for (const name of names) {
		const canonical = canonicalTopicName(name);
		if (!canonical) continue;
		const key = canonical.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(canonical);
	}
	return result;
}

function orderedUniquePeople(names: string[], aliases: readonly SpeakerAlias[]): string[] {
	const normalized = names.map((name) => canonicalPersonName(name, aliases)).filter((name) => name.length > 0);
	return collectNames(normalized, "person");
}

function sortLabels(names: string[]): string[] {
	return [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()) || a.localeCompare(b));
}

/** Unique labels for one column. Casing prefers the clearer form. Order is finalized by barycenter. */
function columnNames(entries: MindMapEntry[], field: "people" | "topics" | "tags"): string[] {
	const names = new Map<string, string>();
	const order: string[] = [];
	for (const entry of entries) {
		const seen = new Set<string>();
		for (const raw of entry[field]) {
			const name = raw.trim();
			if (!name) continue;
			const key = name.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			const current = names.get(key);
			if (!current) {
				names.set(key, name);
				order.push(key);
				continue;
			}
			names.set(key, betterName(current, name));
		}
	}
	return order.map((key) => names.get(key)).filter((name): name is string => name !== undefined);
}

function canonicalPersonName(name: string, aliases: readonly SpeakerAlias[]): string {
	const cleaned = name.trim();
	if (!cleaned) return "";
	const resolved = resolveSpeaker(cleaned, aliases);
	if (resolved.aliased) return resolved.displayName;
	const match = aliasMatchingPersonName(cleaned, aliases);
	return match ? aliasDisplayName(match) : cleaned;
}

function personNodeTarget(
	name: string,
	folder: string,
	aliases: readonly SpeakerAlias[],
): { file: string; text: string } {
	const normalized = canonicalPersonName(name, aliases);
	return { file: personHubPath(folder, normalized, aliases), text: normalized };
}

function aliasMatchingPersonName(name: string, aliases: readonly SpeakerAlias[]): SpeakerAlias | undefined {
	const byPath = aliasesForTargetPath(name, aliases);
	if (byPath.length > 0) return preferAliasLabel(byPath, name);
	const base = name.trim().toLowerCase();
	if (!base) return undefined;
	const byBase = aliases.filter((alias) => aliasBasename(alias.notePath) === base);
	if (byBase.length === 0) return undefined;
	return preferAliasLabel(byBase, name);
}

function pickAliasForTarget(target: string, label: string, aliases: readonly SpeakerAlias[]): SpeakerAlias | undefined {
	const matches = aliasesForTargetPath(target, aliases);
	if (matches.length === 0) return undefined;
	return preferAliasLabel(matches, label);
}

function preferAliasLabel(matches: SpeakerAlias[], label: string): SpeakerAlias | undefined {
	const labelKey = label.trim().toLowerCase();
	return matches.find((alias) => alias.pocketName.trim().toLowerCase() === labelKey) ?? matches[0];
}

function aliasesForTargetPath(target: string, aliases: readonly SpeakerAlias[]): SpeakerAlias[] {
	const key = aliasTargetKey(target);
	if (!key) return [];
	return aliases.filter((alias) => aliasTargetKey(alias.notePath) === key);
}

function aliasBasename(path: string): string {
	const key = aliasTargetKey(path);
	return key.split("/").pop() ?? "";
}

/** Case-insensitive note path, with or without a trailing .md. */
function aliasTargetKey(path: string): string {
	return path
		.trim()
		.replace(/\\/g, "/")
		.replace(/\.md$/i, "")
		.split("/")
		.map((part) => part.trim())
		.filter((part) => part.length > 0 && part !== "." && part !== "..")
		.join("/")
		.toLowerCase();
}

/** The person an alias names: the last segment of its note path. */
function aliasDisplayName(alias: SpeakerAlias): string {
	const parts = alias.notePath.split("/");
	return parts[parts.length - 1] ?? alias.notePath;
}

function recordingCap(value: number): number {
	if (!Number.isInteger(value) || value < 1) return DEFAULT_MIND_MAP_MAX_RECORDINGS;
	return value;
}

function byRecent(a: MindMapEntry, b: MindMapEntry): number {
	const aDay = dateKey(a.recordedAt);
	const bDay = dateKey(b.recordedAt);
	if (aDay !== bDay) return aDay < bDay ? 1 : -1;
	return a.id.localeCompare(b.id);
}

function dateKey(value: string | undefined): string {
	const match = /^(\d{4}-\d{2}-\d{2})/.exec(value?.trim() ?? "");
	return match?.[1] ?? "";
}

interface ColumnLayout {
	peopleBoxes: Map<string, Box>;
	recordingBoxes: Map<string, Box>;
	topicBoxes: Map<string, Box>;
	tagBoxes: Map<string, Box>;
}

/**
 * People, recordings, and topics are single vertical columns.
 * People and topics use a barycenter sort on the average Y of the recordings they touch,
 * then shift down only far enough to keep CARD_GAP_Y between cards.
 * Tags sit in their own column under the recordings so side edges stay in the gutters.
 */
function layoutMindMapColumns(
	recordings: MindMapEntry[],
	people: string[],
	topics: string[],
	tags: string[],
): ColumnLayout {
	const recordingBoxes = new Map<string, Box>();
	recordings.forEach((entry, index) => {
		recordingBoxes.set(entry.path, {
			x: 0,
			y: GROUP_PAD + index * (RECORDING_HEIGHT + CARD_GAP_Y),
			width: RECORDING_WIDTH,
			height: RECORDING_HEIGHT,
		});
	});
	const peopleBoxes = placeBarycenterColumn(people, "people", recordings, recordingBoxes, 0);
	const topicBoxes = placeBarycenterColumn(topics, "topics", recordings, recordingBoxes, 0);
	const tagTargets = barycenterTargets(tags, "tags", recordings, recordingBoxes);

	let cursor = 0;
	if (peopleBoxes.size > 0) {
		shiftColumnX(peopleBoxes, cursor + GROUP_PAD);
		cursor += GROUP_PAD * 2 + HUB_WIDTH + COLUMN_GAP;
	}
	shiftColumnX(recordingBoxes, cursor + GROUP_PAD);
	const recordingX = cursor + GROUP_PAD;
	cursor += GROUP_PAD * 2 + RECORDING_WIDTH + COLUMN_GAP;
	if (topicBoxes.size > 0) {
		shiftColumnX(topicBoxes, cursor + GROUP_PAD);
	}

	const tagBoxes = new Map<string, Box>();
	if (tags.length > 0 && recordingBoxes.size > 0) {
		const recordingBottom = Math.max(...[...recordingBoxes.values()].map((box) => box.y + box.height));
		const tagX = recordingX + Math.floor((RECORDING_WIDTH - HUB_WIDTH) / 2);
		const tagY = recordingBottom + GROUP_PAD + TAG_LANE_GAP + GROUP_PAD;
		placePackedColumn(sortByTarget(tags, tagTargets), tagX, tagY, HUB_WIDTH, HUB_HEIGHT, tagBoxes);
	}

	return { peopleBoxes, recordingBoxes, topicBoxes, tagBoxes };
}

function placeBarycenterColumn(
	names: string[],
	field: "people" | "topics" | "tags",
	recordings: MindMapEntry[],
	recordingBoxes: Map<string, Box>,
	x: number,
): Map<string, Box> {
	const boxes = new Map<string, Box>();
	if (names.length === 0) return boxes;
	const targets = barycenterTargets(names, field, recordings, recordingBoxes);
	const sorted = sortByTarget(names, targets);
	let cursor = GROUP_PAD;
	for (const name of sorted) {
		const desired = targets.get(name.toLowerCase()) ?? GROUP_PAD;
		const y = Math.max(cursor, desired);
		boxes.set(name.toLowerCase(), { x, y, width: HUB_WIDTH, height: HUB_HEIGHT });
		cursor = y + HUB_HEIGHT + CARD_GAP_Y;
	}
	return boxes;
}

function barycenterTargets(
	names: string[],
	field: "people" | "topics" | "tags",
	recordings: MindMapEntry[],
	recordingBoxes: Map<string, Box>,
): Map<string, number> {
	const targets = new Map<string, number>();
	for (const name of names) {
		const key = name.toLowerCase();
		let sum = 0;
		let count = 0;
		for (const entry of recordings) {
			if (!entry[field].some((item) => item.toLowerCase() === key)) continue;
			const box = recordingBoxes.get(entry.path);
			if (!box) continue;
			sum += box.y + box.height / 2;
			count += 1;
		}
		const top = count === 0 ? GROUP_PAD : Math.round(sum / count - HUB_HEIGHT / 2);
		targets.set(key, Math.max(GROUP_PAD, top));
	}
	return targets;
}

function sortByTarget(names: string[], targets: Map<string, number>): string[] {
	return [...names].sort((a, b) => {
		const ay = targets.get(a.toLowerCase()) ?? 0;
		const by = targets.get(b.toLowerCase()) ?? 0;
		if (ay !== by) return ay - by;
		const byKey = a.toLowerCase().localeCompare(b.toLowerCase());
		if (byKey !== 0) return byKey;
		return a.localeCompare(b);
	});
}

function placePackedColumn(
	names: string[],
	x: number,
	y0: number,
	width: number,
	height: number,
	boxes: Map<string, Box>,
): void {
	names.forEach((name, index) => {
		boxes.set(name.toLowerCase(), {
			x,
			y: y0 + index * (height + CARD_GAP_Y),
			width,
			height,
		});
	});
}

function shiftColumnX(boxes: Map<string, Box>, x: number): void {
	for (const box of boxes.values()) box.x = x;
}

function addGroupNode(
	label: string,
	boxes: Map<string, Box>,
	color: string,
	used: Set<string>,
	nodes: Array<CanvasFileNode | CanvasTextNode | CanvasGroupNode>,
): void {
	const frames = [...boxes.values()];
	if (frames.length === 0) return;
	const minX = Math.min(...frames.map((box) => box.x));
	const minY = Math.min(...frames.map((box) => box.y));
	const maxX = Math.max(...frames.map((box) => box.x + box.width));
	const maxY = Math.max(...frames.map((box) => box.y + box.height));
	nodes.push({
		id: uniqueId("group", label, used),
		type: "group",
		x: minX - GROUP_PAD,
		y: minY - GROUP_PAD,
		width: maxX - minX + GROUP_PAD * 2,
		height: maxY - minY + GROUP_PAD * 2,
		label,
		color,
	});
}

function hubNodes(
	names: string[],
	kind: MindMapHubKind,
	boxes: Map<string, Box>,
	options: MindMapCanvasOptions,
	naming: HubNaming,
	used: Set<string>,
	nodes: Array<CanvasFileNode | CanvasTextNode | CanvasGroupNode>,
): Map<string, string> {
	const ids = new Map<string, string>();
	const color = kind === "topic" ? MIND_MAP_COLORS.topic : kind === "tag" ? MIND_MAP_COLORS.tag : MIND_MAP_COLORS.person;
	const prefix = kind === "topic" ? "topic" : kind === "tag" ? "tag" : "person";
	for (const name of names) {
		const box = boxes.get(name.toLowerCase());
		if (!box) continue;
		const id = uniqueId(prefix, name, used);
		ids.set(name.toLowerCase(), id);
		const hubName = options.hubFiles ? canonicalHubName(kind, name, naming) : name;
		const person = kind === "person" ? personNodeTarget(hubName, options.folder, naming.aliases) : null;
		if (options.hubFiles) {
			const planned = person ? person.file : hubNotePath(options.folder, kind, hubName);
			const file = naming.existing.get(pathKey(planned)) ?? planned;
			nodes.push({
				id,
				type: "file",
				file,
				x: box.x,
				y: box.y,
				width: box.width,
				height: box.height,
				color,
			});
		} else {
			nodes.push({
				id,
				type: "text",
				text: person ? person.text : name,
				x: box.x,
				y: box.y,
				width: box.width,
				height: box.height,
				color,
			});
		}
	}
	return ids;
}

function linkEdges(
	names: string[],
	ids: Map<string, string>,
	boxes: Map<string, Box>,
	fromId: string,
	fromBox: Box,
	edges: CanvasEdge[],
	used: Set<string>,
	direction: "beside" | "below",
): void {
	for (const name of uniqueNames(names)) {
		const toId = ids.get(name.toLowerCase());
		const toBox = boxes.get(name.toLowerCase());
		if (!toId || !toBox) continue;
		const side = direction === "below"
			? { fromSide: "bottom" as const, toSide: "top" as const }
			: toBox.x < fromBox.x
				? { fromSide: "left" as const, toSide: "right" as const }
				: { fromSide: "right" as const, toSide: "left" as const };
		const id = uniqueId("edge", `${fromId}-${toId}`, used);
		edges.push({ id, fromNode: fromId, fromSide: side.fromSide, toNode: toId, toSide: side.toSide });
	}
}

function relatedSection(kind: MindMapHubKind, related: readonly HubRelatedLink[]): string {
	if (kind === "tag" || related.length === 0) return "";
	const heading = kind === "person" ? "## Topics" : "## People";
	const items = sortRelated(related)
		.map((link) => {
			const noun = link.count === 1 ? "recording" : "recordings";
			return `- [[${link.target}|${wikiText(link.label)}]] (${link.count} ${noun})`;
		});
	if (items.length === 0) return "";
	return [heading, "", ...items].join("\n");
}

interface PersonAccumulator {
	recordingCount: number;
	lastMeeting: string;
	collaborators: Map<string, HubRelatedLink>;
	openActionItems: HubActionItem[];
}

interface TopicAccumulator {
	recordingCount: number;
	lastMeeting: string;
	timeline: HubTimelineItem[];
}

/**
 * Recording counts, last meeting dates, frequent collaborators, open action items,
 * and topic timelines. Every item points back at the recording note it came from.
 */
function buildHubDetails(
	entries: MindMapEntry[],
	folder: string,
	aliases: readonly SpeakerAlias[],
): { people: Map<string, PersonHubDetails>; topics: Map<string, TopicHubDetails> } {
	const people = new Map<string, PersonAccumulator>();
	const topics = new Map<string, TopicAccumulator>();
	const displayNames = new Map<string, string>();
	const ordered = uniqueEntries(entries).sort(byRecent);
	const perEntryPeople = new Map<MindMapEntry, string[]>();

	for (const entry of ordered) {
		const names = orderedUniquePeople(entry.people, aliases);
		perEntryPeople.set(entry, names);
		const date = dateKey(entry.recordedAt);
		const target = wikiTarget(canvasPath(entry.path));
		const label = entry.title.trim() || "Untitled";
		for (const name of names) {
			const key = name.toLowerCase();
			if (!displayNames.has(key)) displayNames.set(key, name);
			const person = people.get(key) ?? { recordingCount: 0, lastMeeting: "", collaborators: new Map<string, HubRelatedLink>(), openActionItems: [] };
			person.recordingCount += 1;
			if (date > person.lastMeeting) person.lastMeeting = date;
			for (const other of names) {
				const otherKey = other.toLowerCase();
				if (otherKey === key) continue;
				const link = personRelationLink(other, folder, aliases);
				const current = person.collaborators.get(otherKey);
				if (current) current.count += 1;
				else person.collaborators.set(otherKey, { label: link.label, target: link.target, count: 1 });
			}
			people.set(key, person);
		}
		for (const topic of orderedUniqueTopics(entry.topics)) {
			const key = topic.toLowerCase();
			const item = topics.get(key) ?? { recordingCount: 0, lastMeeting: "", timeline: [] };
			const topicLine = (entry.topicTakeaways?.[key] ?? entry.takeaway ?? "").trim();
			item.recordingCount += 1;
			if (date > item.lastMeeting) item.lastMeeting = date;
			item.timeline.push({
				target,
				label,
				...(date ? { date } : {}),
				people: names,
				...(topicLine ? { takeaway: topicLine } : {}),
			});
			topics.set(key, item);
		}
	}

	// Action items go only to people who were in that recording. An item is assigned to a person
	// when Pocket's assignee is that person, or when the item names them in full (or by a multi-word
	// alias). A bare first name never assigns anything: Mark, Will, and May are also verbs, and two
	// people can share a first name. Items with no owner are listed separately and are not counted.
	for (const entry of ordered) {
		const items = (entry.actionItems ?? []).map((text) => cleanLabel(text)).filter((text) => text.length > 0);
		if (items.length === 0) continue;
		const participants = perEntryPeople.get(entry) ?? [];
		const date = dateKey(entry.recordedAt);
		const sourceTarget = wikiTarget(canvasPath(entry.path));
		const sourceLabel = entry.title.trim() || "Untitled";
		for (const text of items) {
			const { owners, hasAssignee } = actionItemOwners(text, participants, aliases);
			for (const name of participants) {
				const key = name.toLowerCase();
				const person = people.get(key);
				if (!person) continue;
				const assigned = owners.has(key);
				if (!assigned && (owners.size > 0 || hasAssignee)) continue;
				person.openActionItems.push({ text, sourceTarget, sourceLabel, ...(date ? { date } : {}), assigned });
			}
		}
	}

	const finishedPeople = new Map<string, PersonHubDetails>();
	for (const [key, person] of people) {
		finishedPeople.set(key, {
			kind: "person",
			recordingCount: person.recordingCount,
			...(person.lastMeeting ? { lastMeeting: person.lastMeeting } : {}),
			collaborators: [...person.collaborators.values()],
			openActionItems: person.openActionItems,
		});
	}
	const finishedTopics = new Map<string, TopicHubDetails>();
	for (const [key, topic] of topics) {
		finishedTopics.set(key, {
			kind: "topic",
			recordingCount: topic.recordingCount,
			...(topic.lastMeeting ? { lastMeeting: topic.lastMeeting } : {}),
			timeline: topic.timeline,
		});
	}
	return { people: finishedPeople, topics: finishedTopics };
}

function uniqueEntries(entries: MindMapEntry[]): MindMapEntry[] {
	const seen = new Set<string>();
	const result: MindMapEntry[] = [];
	for (const entry of entries) {
		const key = entry.id.trim() || pathKey(entry.path);
		if (!key || seen.has(key)) continue;
		seen.add(key);
		result.push(entry);
	}
	return result;
}

/**
 * Split a rendered action item into its text and Pocket's assignee. Items render as
 * `Text (Assignee, due 2026-12-08)`, with an optional Tasks due date at the end.
 */
export function splitActionItem(text: string): { title: string; assignee?: string } {
	const withoutTasksDue = text.replace(/\s*\u{1F4C5}\s*\d{4}-\d{2}-\d{2}\s*$/u, "").trim();
	const match = /^(.*\S)\s+\(([^()]+)\)$/.exec(withoutTasksDue);
	if (!match) return { title: withoutTasksDue };
	const first = (match[2] ?? "").split(",")[0]?.trim() ?? "";
	const isDue = /^due \d{4}-\d{2}-\d{2}$/i.test(first);
	const isStatus = /^[A-Z_]+$/.test(first);
	if (!first || isDue || isStatus) return { title: match[1] ?? withoutTasksDue };
	return { title: match[1] ?? withoutTasksDue, assignee: first };
}

/** Lowercase names of the participants an action item belongs to. */
export function actionItemOwners(
	text: string,
	participants: readonly string[],
	aliases: readonly SpeakerAlias[] = [],
): { owners: Set<string>; hasAssignee: boolean } {
	const { title, assignee } = splitActionItem(text);
	const assigneeKey = assignee ? canonicalPersonName(assignee, aliases).toLowerCase() : "";
	const owners = new Set<string>();
	for (const name of participants) {
		const key = name.toLowerCase();
		if (assigneeKey && assigneeKey === key) {
			owners.add(key);
			continue;
		}
		const patterns = personMentionPatterns(name, aliases);
		if (patterns.some((pattern) => pattern.test(title) || (assignee ? pattern.test(assignee) : false))) owners.add(key);
	}
	return { owners, hasAssignee: Boolean(assignee) };
}

/**
 * Case-sensitive whole-word patterns for a person: the full name, and any multi-word Pocket
 * name aliased to them. Single words never match on their own.
 */
function personMentionPatterns(name: string, aliases: readonly SpeakerAlias[]): RegExp[] {
	const forms = new Set<string>();
	if (isMultiWordName(name)) forms.add(name);
	for (const alias of aliases) {
		if (canonicalPersonName(alias.pocketName, aliases).toLowerCase() !== name.toLowerCase()) continue;
		const pocketName = cleanPerson(alias.pocketName);
		if (!isGenericSpeakerName(pocketName) && isMultiWordName(pocketName)) forms.add(pocketName);
	}
	return [...forms].map((form) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(form)}(?=$|[^\\p{L}\\p{N}])`, "u"));
}

function isMultiWordName(name: string): boolean {
	return name.trim().split(/\s+/).filter((word) => word.length > 0).length >= 2;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildHubRelations(
	entries: MindMapEntry[],
	folder: string,
	aliases: readonly SpeakerAlias[],
): { topicsForPerson: Map<string, HubRelatedLink[]>; peopleForTopic: Map<string, HubRelatedLink[]> } {
	const topicCounts = new Map<string, Map<string, HubRelatedLink>>();
	const peopleCounts = new Map<string, Map<string, HubRelatedLink>>();
	const seenEntries = new Set<string>();
	for (const entry of entries) {
		const entryKey = entry.id.trim() || pathKey(entry.path);
		if (!entryKey || seenEntries.has(entryKey)) continue;
		seenEntries.add(entryKey);
		const topics = orderedUniqueTopics(entry.topics);
		const people = orderedUniquePeople(entry.people, aliases);
		for (const topic of topics) {
			const topicKey = topic.toLowerCase();
			const topicLink = wikiTarget(hubNotePath(folder, "topic", topic));
			for (const person of people) {
				const personKey = person.toLowerCase();
				const personLink = personRelationLink(person, folder, aliases);
				addRelation(topicCounts, personKey, topicKey, { label: topic, target: topicLink, count: 1 });
				addRelation(peopleCounts, topicKey, personKey, { label: personLink.label, target: personLink.target, count: 1 });
			}
		}
	}
	return {
		topicsForPerson: finishRelations(topicCounts),
		peopleForTopic: finishRelations(peopleCounts),
	};
}

function personRelationLink(
	name: string,
	folder: string,
	aliases: readonly SpeakerAlias[],
): { label: string; target: string } {
	const normalized = canonicalPersonName(name, aliases);
	return { label: normalized, target: wikiTarget(personHubPath(folder, normalized, aliases)) };
}

function wikiTarget(path: string): string {
	return path.replace(/\.md$/i, "");
}

function addRelation(
	groups: Map<string, Map<string, HubRelatedLink>>,
	ownerKey: string,
	itemKey: string,
	link: HubRelatedLink,
): void {
	let items = groups.get(ownerKey);
	if (!items) {
		items = new Map();
		groups.set(ownerKey, items);
	}
	const current = items.get(itemKey);
	if (!current) {
		items.set(itemKey, { ...link });
		return;
	}
	current.count += link.count;
	if (link.label.length > 0) current.label = link.label;
	if (link.target.length > 0) current.target = link.target;
}

function finishRelations(groups: Map<string, Map<string, HubRelatedLink>>): Map<string, HubRelatedLink[]> {
	const finished = new Map<string, HubRelatedLink[]>();
	for (const [key, items] of groups) {
		finished.set(key, [...items.values()]);
	}
	return finished;
}

function uniqueId(prefix: string, name: string, used: Set<string>): string {
	const slug = name
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	const base = `${prefix}-${slug || "item"}`;
	let id = base;
	let suffix = 2;
	while (used.has(id)) {
		id = `${base}-${suffix}`;
		suffix += 1;
	}
	used.add(id);
	return id;
}

function pathKey(path: string): string {
	return path.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();
}

function canvasPath(path: string): string {
	return path.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
}
