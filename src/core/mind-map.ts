import { extractOpenActionItems } from "./action-rollup";
import { sanitizeFilename, sanitizePathSegment } from "./filename";
import { resolveSpeaker, resolveTranscriptSpeaker, type SpeakerAlias } from "./speakers";
import { MANAGED_BLOCK_END, MANAGED_BLOCK_START, type Recording } from "./types";
import { extractDecisions, extractOpenQuestions } from "./sections";
import {
	DEFAULT_OVERVIEW_DAYS,
	DEFAULT_THREAD_RULES,
	applyThreadSelection,
	extractThreadCandidates,
	remapThreadTakeaways,
	selectThreads,

	threadTakeaways,
	type ThreadRules,
	type ThreadSelection,
} from "./threads";

/**
 * Local mind map extraction, hub notes, and JSON Canvas layout.
 * No network calls and no Obsidian imports. The vault adapter writes the files.
 */

export const DEFAULT_MIND_MAP_FOLDER = "HeyPocket/Mind Map";
export const DEFAULT_MIND_MAP_MAX_RECORDINGS = 40;
export const MIND_MAP_CANVAS_FILENAME = "HeyPocket Mind Map.canvas";
export const DECISIONS_NOTE_FILENAME = "HeyPocket Decisions.md";
/** Folder for thread notes inside the mind map folder. */
export const THREADS_FOLDER = "Threads";
/** Where 1.3.x wrote topic hubs. Untouched ones are retired on upgrade. */
export const LEGACY_TOPICS_FOLDER = "Topics";
/** Person focus canvases, one per person, written by the focus map command. */
export const FOCUS_FOLDER = "Focus";

/** JSON Canvas colors. Teal recordings, purple topics, cyan tags, slate people. */
export const MIND_MAP_COLORS = {
	recording: "#108474",
	topic: "#A88BFA",
	tag: "#6FBFB4",
	person: "#5E7480",
} as const;

/** Vertical space between cards. Obsidian draws a file title above the card, so this stays at least 60px. */

/** Caps that keep generated hub notes readable. */
const MAX_HUB_PROPERTY_LINKS = 5;
const MAX_HUB_COLLABORATORS = 15;
const MAX_HUB_ACTION_ITEMS = 15;
const MAX_HUB_TIMELINE = 20;
const MAX_TAKEAWAY_LENGTH = 160;
const MAX_HUB_DECISIONS = 10;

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
	"top_threads",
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

/**
 * SPEAKER_00, Speaker 1, Speaker A, the generic self label Me, Other, Unknown, and labels such as
 * Guest 2 or Pocket that are not a person. Longer names such as Megan or Otherton stay.
 */
const GENERIC_SPEAKER = /^(?:(?:speaker|spk|participant|person|voice|guest|attendee|caller|user|host|interviewer|interviewee|unknown speaker|unknown)[\s_-]*#?[\s_-]*(?:\d+|[a-z])?|unnamed|me|myself|you|i|other|others|someone|somebody|everyone|everybody|all|team|the team|n\/?a|none|tbd|pocket|heypocket|pocket ai|assistant|ai)$/i;

export type MindMapHubKind = "person" | "topic" | "tag";

export interface MindMapLinks {
	people: string[];
	topics: string[];
	tags: string[];
	/** Names that open a sentence. They join a thread that other meetings establish, but never start one. */
	mentions?: string[];
}

/**
 * In MindMapLinks and MindMapEntry, topics are thread candidates: names from the summary text.
 * Only names that recur across meetings become threads. Hub notes for threads use the "topic" kind
 * internally and live in the Threads folder.
 */
export interface MindMapEntry extends MindMapLinks {
	id: string;
	path: string;
	title: string;
	recordedAt?: string;
	/** Open (unchecked) action item text, without the checkbox. */
	actionItems?: string[];
	/** One line from the summary, used on topic hub timelines. */
	takeaway?: string;
	/**
	 * One sentence that mentions each thread. Keyed by thread key for candidate names, and by
	 * lowercase thread name once threads are selected.
	 */
	topicTakeaways?: Record<string, string>;
	/** Single names that read like a person in this meeting. They never become threads. */
	personHints?: string[];
	/** Names that open a sentence. They join an established thread but never start one. */
	mentions?: string[];
	/** Items from the decision sections of the summary. */
	decisions?: string[];
	/** Items from the open question sections of the summary. */
	openQuestions?: string[];
	/** Readable meeting type from the HeyPocket summary template, such as Project team meeting. */
	meetingType?: string;
}

export interface MindMapNoteOptions {
	folder: string;
	graphLinks: boolean;
	/** Vault-wide people and threads, so a note's Connections match the hubs. */
	context?: LinkContext;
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
	/** The Connections section each recording note should hold, so notes match the hubs. */
	connections: MindMapConnectionsWrite[];
	decisionsPath: string;
	decisionsBody: string;
	/** Selected thread names, most recorded first. */
	threads: string[];
	context: LinkContext;
	canvasPath: string | null;
	canvasBody: string | null;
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
	color?: string;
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
	/** Decisions from meetings in this thread, newest first. */
	decisions?: HubDecision[];
}

/** One decision from a meeting summary, tied to its recording note. */
export interface HubDecision {
	text: string;
	target: string;
	label: string;
	date?: string;
}

export type HubDetails = PersonHubDetails | TopicHubDetails;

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
	const candidates = extractThreadCandidates(resolvedTitle, summaryMarkdown);
	return {
		people: extractSpeakerNames(recording, aliases),
		tags: extractMindMapTags(recording),
		topics: candidates.terms,
		...(candidates.mentions.length > 0 ? { mentions: candidates.mentions } : {}),
	};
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
 * One sentence per thread candidate, taken from the summary text that names it, so a thread
 * timeline shows what was said about that thread. Keys are thread keys.
 */
export function topicTakeaways(summaryMarkdown: string, title = ""): Record<string, string> {
	const candidates = extractThreadCandidates(title, summaryMarkdown);
	return threadTakeaways(summaryMarkdown, [...candidates.terms, ...candidates.mentions]);
}

function truncateTakeaway(text: string): string {
	const sentence = /^(.+?[.!?])(\s|$)/.exec(text)?.[1] ?? text;
	if (sentence.length <= MAX_TAKEAWAY_LENGTH) return sentence;
	const cut = sentence.slice(0, MAX_TAKEAWAY_LENGTH);
	const space = cut.lastIndexOf(" ");
	return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}...`;
}

/**
 * A thread name safe for a file name and a wikilink. The spelling is kept as written, so
 * HelioSync and CRM stay as they are. Threads are chosen by selectThreads, which already picks
 * one spelling per thread.
 */
export function canonicalTopicName(name: string): string {
	const cleaned = name.normalize("NFKC").replace(/[#^[\]|]/g, " ").replace(/\s+/g, " ").trim();
	if (!cleaned) return "";
	return sanitizeTopicName(cleaned);
}

/** Keep slash acronyms such as CI/CD. Each side is still a safe filename piece. */
function sanitizeTopicName(value: string): string {
	const parts = value.split("/").map((part) => hubStem(part)).filter((part) => part.length > 0);
	return parts.join("/");
}

/**
 * The Connections section of a recording note. People who have a hub are links, everyone else
 * is plain text, so the graph only shows people who come back. Without a linked set, everyone links.
 */
export function renderConnectionsSection(
	links: MindMapLinks,
	folder: string,
	aliases: readonly SpeakerAlias[] = [],
	linkedPeople?: ReadonlySet<string>,
): string {
	const lines = [
		peopleLine(links.people, folder, aliases, linkedPeople),
		linkLine("Threads", links.topics, folder, "topic", aliases),
		linkLine("Tags", links.tags, folder, "tag", aliases),
	].filter((line) => line.length > 0);
	if (lines.length === 0) return "";
	return ["## Connections", "", ...lines].join("\n");
}

/**
 * Put a new Connections section at the end of a recording note's managed block, replacing the
 * old one. An empty section removes it. Returns null when the note has no managed block.
 * The result matches what a full render writes, so a later sync does not rewrite the note again.
 */
export function replaceConnectionsSection(content: string, section: string): string | null {
	const start = content.indexOf(MANAGED_BLOCK_START);
	if (start === -1) return null;
	const end = content.indexOf(MANAGED_BLOCK_END, start + MANAGED_BLOCK_START.length);
	if (end === -1) return null;
	const newline = content.includes("\r\n") ? "\r\n" : "\n";
	let inner = content.slice(start + MANAGED_BLOCK_START.length, end).replace(/\r\n/g, "\n");
	const marker = inner.lastIndexOf("\n## Connections\n");
	if (marker !== -1) inner = inner.slice(0, marker);
	inner = inner.replace(/\s+$/, "");
	const next = section.trim() ? `${inner}\n\n${section.trim()}\n\n` : `${inner}\n\n`;
	const rendered = newline === "\r\n" ? next.replace(/\n/g, "\r\n") : next;
	return content.slice(0, start + MANAGED_BLOCK_START.length) + rendered + content.slice(end);
}

export function hubNotePath(folder: string, kind: MindMapHubKind, name: string): string {
	const stem = hubStem(name);
	if (!stem) return "";
	const base = cleanMindMapFolder(folder);
	const group = kind === "person" ? "People" : kind === "topic" ? THREADS_FOLDER : "Tags";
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
	const type = kind === "person" ? "heypocket-person" : kind === "topic" ? "heypocket-thread" : "heypocket-tag";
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
	topic: "Meetings that mention this thread link here.",
	tag: "Recordings with this tag link here.",
};

/** Frontmatter lines this plugin owns on a person or topic hub. */
export function hubPropertyLines(
	kind: "person" | "topic",
	related: readonly HubRelatedLink[] = [],
	details?: HubDetails,
): string[] {
	const rich = details && details.kind === kind ? details : undefined;
	return [`heypocket_hub: ${kind === "topic" ? "thread" : kind}`, ...(rich ? hubProperties(rich, related) : [])];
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
		const decisions = decisionsSection(rich.decisions ?? []);
		if (decisions) lines.push("", decisions);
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
	"Meetings that mention this thread link here.",
	"Recordings with this tag link here.",
]);

const HUB_PROPERTY_KEYS: Record<MindMapHubKind, ReadonlySet<string>> = {
	person: new Set(["recording_count", "last_meeting", "top_topics", "top_threads", "collaborators", "open_action_items"]),
	topic: new Set(["recording_count", "last_meeting", "key_people"]),
	tag: new Set(),
};
const HUB_LIST_KEYS = new Set(["top_topics", "top_threads", "collaborators", "key_people"]);
const HUB_COUNT_KEYS = new Set(["recording_count", "open_action_items"]);

const HUB_SECTIONS: Record<MindMapHubKind, ReadonlySet<string>> = {
	person: new Set(["Topics", "Threads", "Frequent collaborators", "Open action items"]),
	topic: new Set(["People", "Timeline of recent meetings", "Decisions"]),
	tag: new Set(),
};
const ACTION_SUBHEADINGS = new Set(["Assigned or mentioned", "From shared recordings", "Unassigned, from shared recordings"]);
const HUB_ITEM_PATTERNS: Record<string, RegExp> = {
	Topics: /^- \[\[[^\]\n]+\]\] \(\d+ recordings?\)$/,
	Threads: /^- \[\[[^\]\n]+\]\] \(\d+ (?:recordings?|meetings?)\)$/,
	Decisions: /^- (?:\d{4}-\d{2}-\d{2}|Undated): .+ \(\[\[[^\]\n]+\]\]\)$/,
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
	const typeMatch = /^type: heypocket-(person|topic|thread|tag)$/.exec(lines[1] ?? "");
	const kind = (typeMatch?.[1] === "thread" ? "topic" : typeMatch?.[1]) as MindMapHubKind | undefined;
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
		lines.push(...propertyLinks("top_threads", sortRelated(related)));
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

function decisionsSection(items: readonly HubDecision[]): string {
	const lines = items
		.slice(0, MAX_HUB_DECISIONS)
		.map((item) => `- ${item.date ?? "Undated"}: ${inlineText(item.text)} ([[${item.target}|${wikiText(item.label)}]])`);
	if (lines.length === 0) return "";
	return ["## Decisions", "", ...lines].join("\n");
}

/** One line of plain text, safe inside a list item. */
function inlineText(value: string): string {
	return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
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
	const links = connected ? parseConnections(inner, aliases) : linksFromNoteBody(content, inner, aliases);
	const people = connected
		? collectNames([...links.people, ...peopleFromTranscript(sectionUntilNextH2(inner, "transcript"), aliases)], "person")
		: links.people;
	const actionItems = extractOpenActionItems(content);
	const summary = summarySection(inner);
	// Threads come from the summary text, never from the Connections section, so a thread that
	// a note does not link yet still counts toward the meetings that mention it.
	const source = summary.trim() ? summary : topicSource(inner);
	const candidates = extractThreadCandidates(title, source);
	const takeaway = summaryTakeaway(summary);
	const byTopic = threadTakeaways(source, [...candidates.terms, ...candidates.mentions]);
	const decisions = extractDecisions(source);
	const openQuestions = extractOpenQuestions(source);
	const meetingType = frontmatterScalar(content, "meeting_type")?.trim();
	return {
		id,
		path,
		title,
		recordedAt,
		people,
		topics: candidates.terms,
		...(candidates.mentions.length > 0 ? { mentions: candidates.mentions } : {}),
		tags: links.tags,
		...(actionItems.length > 0 ? { actionItems } : {}),
		...(takeaway ? { takeaway } : {}),
		...(Object.keys(byTopic).length > 0 ? { topicTakeaways: byTopic } : {}),
		...(candidates.personHints.length > 0 ? { personHints: candidates.personHints } : {}),
		...(decisions.length > 0 ? { decisions } : {}),
		...(openQuestions.length > 0 ? { openQuestions } : {}),
		...(meetingType ? { meetingType } : {}),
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

/** Who is you, and the full names that a lone first name can resolve to. */
export interface PeopleContext {
	/** Your name from settings, resolved through speaker aliases. Empty when not set. */
	ownerName: string;
	/** Multi-word names seen across the vault, sorted. */
	fullNames: readonly string[];
	aliases: readonly SpeakerAlias[];
}

/** Everything a recording note needs to render its Connections section consistently with the hubs. */
export interface LinkContext {
	people: PeopleContext;
	threads: ThreadSelection;
	/** Lowercase names of people who get a hub note. Everyone else is listed as plain text. */
	linkedPeople: ReadonlySet<string>;
}

export interface LinkContextOptions {
	ownerName?: string;
	threadRules?: ThreadRules;
	speakerAliases?: readonly SpeakerAlias[];
}

export function buildPeopleContext(
	entries: readonly MindMapEntry[],
	ownerName: string,
	aliases: readonly SpeakerAlias[] = [],
): PeopleContext {
	const names = new Map<string, string>();
	const owner = ownerName.trim() ? canonicalPersonName(cleanPerson(ownerName), aliases) : "";
	for (const entry of entries) {
		for (const name of orderedUniquePeople(entry.people, aliases)) {
			if (!isMultiWordName(name)) continue;
			const key = name.toLowerCase();
			const current = names.get(key);
			names.set(key, current ? preferHubName(current, name) : name);
		}
	}
	if (owner && isMultiWordName(owner) && !names.has(owner.toLowerCase())) names.set(owner.toLowerCase(), owner);
	return { ownerName: owner, fullNames: [...names.values()].sort((a, b) => a.localeCompare(b)), aliases };
}

/**
 * The people of one meeting, cleaned up. You are left out, because a hub for yourself says nothing.
 * A lone first name becomes the full name of the one person in the same meeting who has it, then
 * you, then the one person in the vault who has it. An ambiguous first name stays as it is.
 * Generic labels such as Speaker 2, Other, and Pocket are dropped.
 */
/**
 * The full name for one person, as resolvePeople picks it: a first name becomes the one full name
 * with that first name in the same meeting, then you, then the one person in the vault. Unlike
 * resolvePeople, you are kept, so an action item assigned to you keeps your name.
 */
export function resolvePersonName(name: string, context: PeopleContext, meetingPeople: readonly string[] = []): string {
	const trimmed = name.trim();
	if (!trimmed || isMultiWordName(trimmed)) return trimmed;
	const first = trimmed.toLowerCase();
	const inMeeting = orderedUniquePeople([...meetingPeople], context.aliases).filter((full) => isMultiWordName(full) && firstToken(full) === first);
	if (inMeeting.length === 1) return inMeeting[0] ?? trimmed;
	if (inMeeting.length > 1) return trimmed;
	if (firstToken(context.ownerName) === first) return context.ownerName;
	const owner = context.ownerName.toLowerCase();
	const known = context.fullNames.filter((full) => firstToken(full) === first && full.toLowerCase() !== owner);
	return known.length === 1 ? known[0] ?? trimmed : trimmed;
}

/** An action item with its assignee replaced, as in "Send it (Maya, due ...)" to "Send it (Maya Lin, due ...)". */
export function withActionAssignee(text: string, from: string, to: string): string {
	if (!from || from === to) return text;
	return text.replace(/\(([^()]+)\)(\s*\u{1F4C5}\s*\d{4}-\d{2}-\d{2})?\s*$/u, (whole: string, inner: string, due?: string) => {
		const parts = inner.split(",");
		if ((parts[0] ?? "").trim() !== from) return whole;
		parts[0] = to;
		return `(${parts.join(",")})${due ?? ""}`;
	});
}

export function resolvePeople(names: readonly string[], context: PeopleContext): string[] {
	const aliases = context.aliases;
	const owner = context.ownerName.toLowerCase();
	const ownerFirst = firstToken(context.ownerName);
	const local = orderedUniquePeople([...names], aliases);
	const localFull = local.filter(isMultiWordName);
	const result: string[] = [];
	for (const name of local) {
		let resolved = name;
		if (!isMultiWordName(name)) {
			const first = name.toLowerCase();
			const inMeeting = localFull.filter((full) => firstToken(full) === first);
			if (inMeeting.length === 1) resolved = inMeeting[0] ?? name;
			else if (inMeeting.length === 0) {
				if (ownerFirst && first === ownerFirst) resolved = context.ownerName;
				else {
					const known = context.fullNames.filter((full) => firstToken(full) === first && full.toLowerCase() !== owner);
					if (known.length === 1) resolved = known[0] ?? name;
				}
			}
		}
		if (owner && resolved.toLowerCase() === owner) continue;
		if (isGenericSpeakerName(resolved)) continue;
		result.push(resolved);
	}
	return collectNames(result, "person");
}

function firstToken(name: string): string {
	return name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

/**
 * Resolve people and pick threads for the whole vault. Returns the context that note rendering uses,
 * and the entries with resolved people and selected threads.
 */
export function buildLinkContext(
	entries: readonly MindMapEntry[],
	options: LinkContextOptions = {},
): { context: LinkContext; entries: MindMapEntry[] } {
	const aliases = options.speakerAliases ?? [];
	const unique = uniqueEntries([...entries]);
	const people = buildPeopleContext(unique, options.ownerName ?? "", aliases);
	const withPeople = unique.map((entry) => {
		const next: MindMapEntry = { ...entry, people: resolvePeople(entry.people, people) };
		if (entry.actionItems) {
			next.actionItems = entry.actionItems.map((text) => {
				const assignee = splitActionItem(text).assignee;
				return assignee ? withActionAssignee(text, assignee, resolvePersonName(assignee, people, entry.people)) : text;
			});
		}
		return next;
	});

	// Every name that belongs to a person, so no thread is ever named after one.
	const personNames = new Set<string>([...people.fullNames]);
	if (people.ownerName) personNames.add(people.ownerName);
	for (const entry of unique) {
		for (const name of entry.people) personNames.add(name);
		for (const text of entry.actionItems ?? []) {
			const assignee = splitActionItem(text).assignee;
			if (assignee && !isGenericSpeakerName(assignee)) personNames.add(assignee);
		}
	}
	for (const alias of aliases) {
		personNames.add(aliasDisplayName(alias));
		if (!isGenericSpeakerName(alias.pocketName)) personNames.add(alias.pocketName);
	}
	const rules = options.threadRules ?? DEFAULT_THREAD_RULES;
	const threads = selectThreads(withPeople, rules, [...personNames]);
	const resolved = withPeople.map((entry) => {
		const next: MindMapEntry = { ...entry, topics: applyThreadSelection([...entry.topics, ...(entry.mentions ?? [])], threads) };
		delete next.mentions;
		const takeaways = remapThreadTakeaways(entry.topicTakeaways, threads);
		if (takeaways) next.topicTakeaways = takeaways;
		else delete next.topicTakeaways;
		return next;
	});

	// A person gets a hub after two meetings, or once an open item is assigned to them,
	// or when a speaker alias maps them to a note of your own.
	const meetings = new Map<string, number>();
	const assigned = new Set<string>();
	for (const entry of resolved) {
		for (const name of entry.people) meetings.set(name.toLowerCase(), (meetings.get(name.toLowerCase()) ?? 0) + 1);
		for (const text of entry.actionItems ?? []) {
			for (const owner of actionItemOwners(text, entry.people, aliases).owners) assigned.add(owner);
		}
	}
	const linkedPeople = new Set<string>();
	for (const [key, count] of meetings) {
		if (count >= 2 || assigned.has(key) || aliasForPerson(key, aliases)) linkedPeople.add(key);
	}
	return { context: { people, threads, linkedPeople }, entries: resolved };
}

/** The links one recording note shows, given the vault context. */
export function linksForNote(links: MindMapLinks, context: LinkContext): MindMapLinks {
	return {
		people: resolvePeople(links.people, context.people),
		topics: applyThreadSelection([...links.topics, ...(links.mentions ?? [])], context.threads),
		tags: links.tags,
	};
}

export function planMindMapFiles(input: {
	entries: MindMapEntry[];
	folder: string;
	graphLinks: boolean;
	canvas: boolean;
	existingPaths: readonly string[];
	speakerAliases?: readonly SpeakerAlias[];
	ownerName?: string;
	threadRules?: ThreadRules;
	/** Days before the newest recording that the overview canvas covers. */
	recentDays?: number;
}): MindMapFilePlan {
	const aliases = input.speakerAliases ?? [];
	const { context, entries: resolved } = buildLinkContext(input.entries, {
		ownerName: input.ownerName,
		threadRules: input.threadRules,
		speakerAliases: aliases,
	});
	// Hubs, relations, and canvases only name people who get a hub, so every link resolves.
	const linked = resolved.map((entry) => ({
		...entry,
		people: entry.people.filter((name) => context.linkedPeople.has(name.toLowerCase())),
	}));
	const existing = new Set(input.existingPaths.map(pathKey));
	const existingByKey = existingPathMap(input.existingPaths);
	const hubs: MindMapHubWrite[] = [];
	const hubRefreshes: MindMapHubWrite[] = [];
	const profileNotes: MindMapHubWrite[] = [];
	const retired = new Set<string>();
	const planned = new Set<string>();
	const connections: MindMapConnectionsWrite[] = [];
	if (input.graphLinks) {
		const relations = buildHubRelations(linked, input.folder, aliases);
		const details = buildHubDetails(linked, input.folder, aliases);
		for (const hub of collectHubs(linked, aliases)) {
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
				if (path && existing.has(key)) retired.add(path);
				continue;
			}
			planned.add(key);
			const body = renderHubNote(hub.kind, hub.name, related, detail);
			if (existing.has(key)) {
				if (hub.kind === "person" || hub.kind === "topic") hubRefreshes.push({ path, body, ...managed });
				continue;
			}
			existing.add(key);
			hubs.push({ path, body, ...managed });
		}
		// Generated person and thread notes that no longer qualify, and every 1.3.x topic hub, are
		// candidates for the trash. The vault adapter trashes one only when you never edited it.
		const base = cleanMindMapFolder(input.folder);
		const prefix = (group: string) => (base ? `${base}/${group}/` : `${group}/`).toLowerCase();
		const groups = [prefix("People"), prefix(THREADS_FOLDER), prefix(LEGACY_TOPICS_FOLDER)];
		for (const path of input.existingPaths) {
			const clean = canvasPath(path);
			const lower = clean.toLowerCase();
			if (!lower.endsWith(".md") || planned.has(lower)) continue;
			const group = groups.find((item) => lower.startsWith(item));
			if (!group || lower.slice(group.length).includes("/")) continue;
			retired.add(clean);
		}
		for (const entry of resolved) {
			const original = input.entries.find((item) => item.id.trim() === entry.id);
			if (!original) continue;
			const section = renderConnectionsSection(
				{ people: entry.people, topics: entry.topics, tags: entry.tags },
				input.folder,
				aliases,
				context.linkedPeople,
			);
			connections.push({ path: canvasPath(original.path), section });
		}
		hubs.sort((a, b) => a.path.localeCompare(b.path));
		hubRefreshes.sort((a, b) => a.path.localeCompare(b.path));
		profileNotes.sort((a, b) => a.path.localeCompare(b.path));
		connections.sort((a, b) => a.path.localeCompare(b.path));
	}
	const retiredHubs = [...retired].sort((a, b) => a.localeCompare(b));
	const decisions = renderDecisionsNote(linked, input.folder, input.graphLinks);
	const base: MindMapFilePlan = {
		hubs,
		hubRefreshes,
		profileNotes,
		retiredHubs,
		connections,
		decisionsPath: decisionsNotePath(input.folder),
		decisionsBody: decisions,
		threads: [...context.threads.ordered],
		context,
		canvasPath: null,
		canvasBody: null,
	};
	if (!input.canvas) return base;
	const canvas = buildOverviewCanvas(linked, context, {
		folder: input.folder,
		hubFiles: input.graphLinks,
		recentDays: input.recentDays ?? DEFAULT_OVERVIEW_DAYS,
		minRecordings: (input.threadRules ?? DEFAULT_THREAD_RULES).minRecordings,
		speakerAliases: aliases,
		existingPaths: input.existingPaths,
	});
	return { ...base, canvasPath: mindMapCanvasPath(input.folder), canvasBody: serializeMindMapCanvas(canvas) };
}

/** A recording note and the Connections section it should hold. An empty section means none. */
export interface MindMapConnectionsWrite {
	path: string;
	section: string;
}

export function decisionsNotePath(folder: string): string {
	const base = cleanMindMapFolder(folder);
	return base ? `${base}/${DECISIONS_NOTE_FILENAME}` : DECISIONS_NOTE_FILENAME;
}

const MAX_DECISION_MEETINGS = 60;

/** True when a file is the Decisions note this plugin writes, so it is safe to replace. */
export function isDecisionsNote(content: string): boolean {
	return /^---\r?\n(?:[\s\S]*?\r?\n)?type: heypocket-decisions\r?\n/.test(content);
}

/**
 * One note with every decision from the decision sections of your meeting summaries, newest
 * meeting first, each under a link to its meeting and the threads it belongs to.
 */
export function renderDecisionsNote(entries: readonly MindMapEntry[], folder: string, links: boolean): string {
	const meetings = uniqueEntries([...entries])
		.filter((entry) => (entry.decisions ?? []).length > 0)
		.sort(byRecent)
		.slice(0, MAX_DECISION_MEETINGS);
	const lines = [
		"---",
		"type: heypocket-decisions",
		"---",
		"",
		"# Decisions",
		"",
		"Decisions from the decision sections of your meeting summaries, newest first. HeyPocket Sync rewrites this note on every sync, so keep your own notes elsewhere.",
	];
	if (meetings.length === 0) {
		lines.push("", "No decisions yet. They appear here when a meeting summary has a decision section, such as Decision Log.");
	}
	for (const entry of meetings) {
		const date = dateKey(entry.recordedAt) || "Undated";
		const target = wikiTarget(canvasPath(entry.path));
		lines.push("", `## ${date} [[${target}|${wikiText(entry.title || "Untitled")}]]`, "");
		const threads = orderedUniqueTopics(entry.topics);
		if (links && threads.length > 0) {
			const items = threads.map((name) => `[[${wikiTarget(hubNotePath(folder, "topic", name))}|${wikiText(name)}]]`);
			lines.push(`Threads: ${items.join(", ")}`, "");
		}
		for (const text of entry.decisions ?? []) lines.push(`- ${inlineText(text)}`);
	}
	return `${lines.join("\n")}\n`;
}

/** Overview canvas sizes. Cards are wide and tall enough to read on a phone at fit-to-screen zoom. */
const OVERVIEW_COLUMNS_PER_ROW = 4;
const OVERVIEW_MAX_THREADS = 8;
const OVERVIEW_MEETINGS_PER_THREAD = 5;
const OVERVIEW_COLUMN_WIDTH = 440;
const OVERVIEW_COLUMN_GAP = 80;
const OVERVIEW_ROW_GAP = 140;
const OVERVIEW_PAD = 28;
const OVERVIEW_HEADER_HEIGHT = 200;
const OVERVIEW_THREAD_HEIGHT = 190;
const OVERVIEW_MEETING_HEIGHT = 170;
const OVERVIEW_MEETING_GAP = 44;
const OVERVIEW_MORE_HEIGHT = 70;
const CARD_LINE_LENGTH = 150;

export interface OverviewCanvasOptions {
	folder: string;
	hubFiles: boolean;
	recentDays: number;
	minRecordings: number;
	speakerAliases?: readonly SpeakerAlias[];
	existingPaths?: readonly string[];
}

/**
 * The overview: your top threads from the recent window as columns, four to a row. Each column
 * starts with the thread card (meetings, open items, people) and lists its newest meetings with the
 * key decision, open question, or open item. Older meetings are counted at the bottom and live in
 * the thread note. Only short vertical edges inside a column, so nothing crosses.
 */
export function buildOverviewCanvas(
	entries: readonly MindMapEntry[],
	context: LinkContext,
	options: OverviewCanvasOptions,
): CanvasDocument {
	const all = uniqueEntries([...entries]).sort(byRecent);
	const existingByKey = existingPathMap(options.existingPaths ?? []);
	// A thread note that exists under another letter case keeps its real path in every link.
	const threadLink = (name: string): string => {
		const planned = hubNotePath(options.folder, "topic", name);
		return `[[${wikiTarget(existingByKey.get(pathKey(planned)) ?? planned)}|${wikiText(name)}]]`;
	};
	const used = new Set<string>();
	const nodes: Array<CanvasFileNode | CanvasTextNode | CanvasGroupNode> = [];
	const edges: CanvasEdge[] = [];
	const width = OVERVIEW_COLUMNS_PER_ROW * OVERVIEW_COLUMN_WIDTH + (OVERVIEW_COLUMNS_PER_ROW - 1) * OVERVIEW_COLUMN_GAP;
	const newest = all.map((entry) => dateKey(entry.recordedAt)).find((day) => day.length > 0) ?? "";
	const cutoff = newest ? shiftDay(newest, -Math.max(1, Math.floor(options.recentDays) || DEFAULT_OVERVIEW_DAYS)) : "";
	const recent = all.filter((entry) => !cutoff || dateKey(entry.recordedAt) >= cutoff);
	const oldestRecent = [...recent].reverse().map((entry) => dateKey(entry.recordedAt)).find((day) => day.length > 0) ?? "";

	const inWindow = new Map<string, number>();
	for (const entry of recent) {
		for (const name of entry.topics) inWindow.set(name, (inWindow.get(name) ?? 0) + 1);
	}
	const rank = new Map(context.threads.ordered.map((name, index) => [name, index]));
	const threads = [...inWindow.keys()]
		.sort((a, b) => (inWindow.get(b) ?? 0) - (inWindow.get(a) ?? 0) || (rank.get(a) ?? 0) - (rank.get(b) ?? 0) || a.localeCompare(b))
		.slice(0, OVERVIEW_MAX_THREADS);

	const header = threads.length > 0
		? [
			"# HeyPocket overview",
			"",
			`Your top threads from ${oldestRecent || "your recordings"} to ${newest || "today"}. Each column is one thread, newest meetings first.`,
			"Open a thread for its full timeline, or run **Open HeyPocket focus map** on a person note.",
		]
		: [
			"# HeyPocket overview",
			"",
			`No threads yet. A name becomes a thread once ${Math.max(1, options.minRecordings)} meetings mention it.`,
			"Your latest meetings are below.",
		];
	nodes.push({ id: uniqueId("overview", "header", used), type: "text", text: header.join("\n"), x: 0, y: 0, width, height: OVERVIEW_HEADER_HEIGHT, color: "5" });

	const columns: Array<{ title: string; card: string; meetings: MindMapEntry[]; more: number; thread?: string }> = [];
	for (const thread of threads) {
		const meetings = all.filter((entry) => entry.topics.includes(thread));
		columns.push({
			title: thread,
			thread,
			card: threadCardText(thread, meetings, options, threadLink),
			meetings: meetings.slice(0, OVERVIEW_MEETINGS_PER_THREAD),
			more: Math.max(0, meetings.length - OVERVIEW_MEETINGS_PER_THREAD),
		});
	}
	if (columns.length === 0 && all.length > 0) {
		columns.push({ title: "Latest meetings", card: "## Latest meetings\nYour most recent recordings.", meetings: all.slice(0, OVERVIEW_MEETINGS_PER_THREAD + 3), more: 0 });
	}

	let rowTop = OVERVIEW_HEADER_HEIGHT + OVERVIEW_ROW_GAP;
	for (let start = 0; start < columns.length; start += OVERVIEW_COLUMNS_PER_ROW) {
		const row = columns.slice(start, start + OVERVIEW_COLUMNS_PER_ROW);
		let rowBottom = rowTop;
		row.forEach((column, offset) => {
			const x = offset * (OVERVIEW_COLUMN_WIDTH + OVERVIEW_COLUMN_GAP);
			const innerX = x + OVERVIEW_PAD;
			const innerWidth = OVERVIEW_COLUMN_WIDTH - OVERVIEW_PAD * 2;
			let y = rowTop + OVERVIEW_PAD;
			const slug = column.thread ?? column.title;
			const cardId = uniqueId("thread", slug, used);
			nodes.push({ id: cardId, type: "text", text: column.card, x: innerX, y, width: innerWidth, height: OVERVIEW_THREAD_HEIGHT, color: MIND_MAP_COLORS.topic });
			let previous = cardId;
			y += OVERVIEW_THREAD_HEIGHT + OVERVIEW_MEETING_GAP;
			for (const meeting of column.meetings) {
				const id = uniqueId("meeting", `${slug}-${meeting.id}`, used);
				nodes.push({
					id,
					type: "text",
					text: meetingCardText(meeting, column.thread),
					x: innerX,
					y,
					width: innerWidth,
					height: OVERVIEW_MEETING_HEIGHT,
					color: MIND_MAP_COLORS.recording,
				});
				edges.push({ id: uniqueId("edge", `${previous}-${id}`, used), fromNode: previous, fromSide: "bottom", toNode: id, toSide: "top", color: MIND_MAP_COLORS.topic });
				previous = id;
				y += OVERVIEW_MEETING_HEIGHT + OVERVIEW_MEETING_GAP;
			}
			if (column.more > 0) {
				const noun = column.more === 1 ? "meeting" : "meetings";
				const where = column.thread && options.hubFiles ? `in ${threadLink(column.thread)}` : "in the thread note";
				nodes.push({ id: uniqueId("more", slug, used), type: "text", text: `+${column.more} older ${noun} ${where}`, x: innerX, y, width: innerWidth, height: OVERVIEW_MORE_HEIGHT, color: "#7A8288" });
				y += OVERVIEW_MORE_HEIGHT + OVERVIEW_MEETING_GAP;
			}
			const bottom = y - OVERVIEW_MEETING_GAP + OVERVIEW_PAD;
			nodes.push({ id: uniqueId("group", slug, used), type: "group", label: column.title, x, y: rowTop, width: OVERVIEW_COLUMN_WIDTH, height: bottom - rowTop, color: GROUP_COLORS.topic });
			rowBottom = Math.max(rowBottom, bottom);
		});
		rowTop = rowBottom + OVERVIEW_ROW_GAP;
	}
	nodes.sort((a, b) => a.id.localeCompare(b.id));
	edges.sort((a, b) => a.id.localeCompare(b.id));
	return { nodes, edges };
}

function threadCardText(
	thread: string,
	meetings: readonly MindMapEntry[],
	options: OverviewCanvasOptions,
	threadLink: (name: string) => string,
): string {
	const title = options.hubFiles ? `## ${threadLink(thread)}` : `## ${wikiText(thread)}`;
	const last = meetings.map((entry) => dateKey(entry.recordedAt)).find((day) => day.length > 0);
	const open = meetings.reduce((sum, entry) => sum + (entry.actionItems ?? []).length, 0);
	const people = new Map<string, number>();
	for (const entry of meetings) for (const name of entry.people) people.set(name, (people.get(name) ?? 0) + 1);
	const top = [...people.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map((item) => item[0]);
	const lines = [title, `${meetings.length} ${meetings.length === 1 ? "meeting" : "meetings"}${last ? `, last ${last}` : ""}`];
	lines.push(open > 0 ? `${open} open action ${open === 1 ? "item" : "items"}` : "No open action items");
	if (top.length > 0) lines.push(`With ${joinNames(top)}`);
	return lines.join("\n");
}

function meetingCardText(entry: MindMapEntry, thread?: string): string {
	const date = dateKey(entry.recordedAt) || "Undated";
	const lines = [`**[[${wikiTarget(canvasPath(entry.path))}|${wikiText(entry.title || "Untitled")}]]**`, entry.meetingType ? `${date}, ${entry.meetingType}` : date];
	const decision = entry.decisions?.[0];
	const question = entry.openQuestions?.[0];
	const action = entry.actionItems?.[0];
	const takeaway = thread ? entry.topicTakeaways?.[thread.toLowerCase()] : entry.takeaway;
	if (decision) lines.push(`Decision: ${clipLine(decision)}`);
	else if (question) lines.push(`Open question: ${clipLine(question)}`);
	else if (action) lines.push(`Open: ${clipLine(splitActionItem(action).title)}`);
	else if (takeaway) lines.push(clipLine(takeaway));
	return lines.join("\n");
}

function clipLine(text: string): string {
	const plain = inlineText(text);
	if (plain.length <= CARD_LINE_LENGTH) return plain;
	const cut = plain.slice(0, CARD_LINE_LENGTH);
	const space = cut.lastIndexOf(" ");
	return `${(space > 60 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}...`;
}

function shiftDay(day: string, days: number): string {
	const time = Date.parse(`${day}T00:00:00Z`);
	if (Number.isNaN(time)) return "";
	return new Date(time + days * 86_400_000).toISOString().slice(0, 10);
}

/** Where the focus canvas for a person lives. */
export function personFocusCanvasPath(folder: string, name: string): string {
	const stem = hubStem(name);
	if (!stem) return "";
	const base = cleanMindMapFolder(folder);
	return [...(base ? [base] : []), FOCUS_FOLDER, `${stem}.canvas`].join("/");
}

const FOCUS_MAX_THREADS = 6;
const FOCUS_MAX_ITEMS = 8;
const FOCUS_MAX_DECISIONS = 6;
const FOCUS_MAX_MEETINGS = 6;

/**
 * A canvas about one person: who they are to you in the middle, the threads you share on the left,
 * and what is open with them, recent decisions, and recent meetings on the right.
 * Null when no meeting names the person.
 */
export function buildPersonFocusCanvas(
	entries: readonly MindMapEntry[],
	person: string,
	options: { folder: string; hubFiles: boolean; speakerAliases?: readonly SpeakerAlias[] },
): CanvasDocument | null {
	const aliases = options.speakerAliases ?? [];
	const key = person.trim().toLowerCase();
	const meetings = uniqueEntries([...entries])
		.filter((entry) => entry.people.some((name) => name.toLowerCase() === key))
		.sort(byRecent);
	if (!key || meetings.length === 0) return null;
	const display = meetings.flatMap((entry) => entry.people).find((name) => name.toLowerCase() === key) ?? person.trim();
	const used = new Set<string>();
	const nodes: Array<CanvasFileNode | CanvasTextNode | CanvasGroupNode> = [];
	const edges: CanvasEdge[] = [];

	const threads = new Map<string, number>();
	const others = new Map<string, number>();
	const items: string[] = [];
	const decisions: string[] = [];
	for (const entry of meetings) {
		for (const thread of entry.topics) threads.set(thread, (threads.get(thread) ?? 0) + 1);
		for (const other of entry.people) if (other.toLowerCase() !== key) others.set(other, (others.get(other) ?? 0) + 1);
		const date = dateKey(entry.recordedAt) || "Undated";
		for (const text of entry.actionItems ?? []) {
			if (actionItemOwners(text, entry.people, aliases).owners.has(key)) items.push(`- ${clipLine(splitActionItem(text).title)} (${date})`);
		}
		for (const text of entry.decisions ?? []) decisions.push(`- ${date}: ${clipLine(text)}`);
	}
	const topThreads = [...threads.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, FOCUS_MAX_THREADS);
	const topOthers = [...others.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map((item) => item[0]);
	const personLink = options.hubFiles
		? `[[${wikiTarget(personHubPath(options.folder, display, aliases))}|${wikiText(display)}]]`
		: wikiText(display);
	const last = dateKey(meetings[0]?.recordedAt) || "Undated";

	const leftX = 0;
	const centerX = 520;
	const rightX = 1040;
	const top = 220;
	nodes.push({
		id: uniqueId("focus", "header", used),
		type: "text",
		text: `# ${wikiText(display)}\n\nFocus map from your HeyPocket meetings. Run the command again to refresh it.`,
		x: 0,
		y: 0,
		width: 1520,
		height: 150,
		color: "5",
	});
	const leftHeight = Math.max(1, topThreads.length) * 150 - 40;
	const centerHeight = 230;
	const centerY = top + Math.max(0, Math.round((leftHeight - centerHeight) / 2));
	const centerLines = [
		`## ${personLink}`,
		`${meetings.length} ${meetings.length === 1 ? "meeting" : "meetings"}, last ${last}`,
		...(topOthers.length > 0 ? [`Works with ${joinNames(topOthers)}`] : []),
		`${items.length} open ${items.length === 1 ? "item" : "items"} with ${wikiText(display.split(" ")[0] ?? display)}`,
	];
	const centerId = uniqueId("person", display, used);
	nodes.push({ id: centerId, type: "text", text: centerLines.join("\n"), x: centerX, y: centerY, width: 400, height: centerHeight, color: MIND_MAP_COLORS.person });

	topThreads.forEach(([thread, count], index) => {
		const id = uniqueId("thread", thread, used);
		const title = options.hubFiles ? `[[${wikiTarget(hubNotePath(options.folder, "topic", thread))}|${wikiText(thread)}]]` : wikiText(thread);
		nodes.push({ id, type: "text", text: `### ${title}\n${count} ${count === 1 ? "meeting" : "meetings"} together`, x: leftX, y: top + index * 150, width: 400, height: 110, color: MIND_MAP_COLORS.topic });
		edges.push({ id: uniqueId("edge", `${centerId}-${id}`, used), fromNode: centerId, fromSide: "left", toNode: id, toSide: "right", color: MIND_MAP_COLORS.topic });
	});

	const meetingLines = meetings.slice(0, FOCUS_MAX_MEETINGS).map((entry) => `- ${dateKey(entry.recordedAt) || "Undated"}: [[${wikiTarget(canvasPath(entry.path))}|${wikiText(entry.title || "Untitled")}]]`);
	const panels: Array<{ label: string; lines: string[]; color: string }> = [
		{ label: "Open items", lines: items.slice(0, FOCUS_MAX_ITEMS), color: "2" },
		{ label: "Recent decisions", lines: decisions.slice(0, FOCUS_MAX_DECISIONS), color: MIND_MAP_COLORS.recording },
		{ label: "Recent meetings", lines: meetingLines, color: MIND_MAP_COLORS.recording },
	];
	let y = top;
	for (const panel of panels) {
		const body = panel.lines.length > 0 ? panel.lines : ["- None yet"];
		const height = 90 + body.length * 34;
		const id = uniqueId("panel", panel.label, used);
		nodes.push({ id, type: "text", text: [`### ${panel.label}`, ...body].join("\n"), x: rightX, y, width: 480, height, color: panel.color });
		edges.push({ id: uniqueId("edge", `${centerId}-${id}`, used), fromNode: centerId, fromSide: "right", toNode: id, toSide: "left", color: panel.color });
		y += height + 60;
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
	return `${label}: ${links.join(", ")}`;
}

function peopleLine(
	names: string[],
	folder: string,
	aliases: readonly SpeakerAlias[],
	linkedPeople?: ReadonlySet<string>,
): string {
	const people = orderedUniquePeople(names, aliases);
	if (people.length === 0) return "";
	const linked = people.filter((name) => !linkedPeople || linkedPeople.has(name.toLowerCase()));
	const plain = people.filter((name) => linkedPeople && !linkedPeople.has(name.toLowerCase()));
	const items = [
		...linked.map((name) => `[[${personHubPath(folder, name, aliases).replace(/\.md$/i, "")}|${name}]]`),
		...plain.map((name) => wikiText(name)),
	];
	return `People: ${items.join(", ")}`;
}

function headingKey(text: string): string {
	return text
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/[^a-z0-9\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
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

function linksFromNoteBody(content: string, inner: string, aliases: readonly SpeakerAlias[]): MindMapLinks {
	return {
		people: peopleFromTranscript(sectionUntilNextH2(inner, "transcript"), aliases),
		topics: [],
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
		if (people) {
			const text = people[1] ?? "";
			const plain = text
				.replace(/\[\[[^\]]*\]\]/g, ",")
				.split(",")
				.map((name) => name.trim())
				.filter((name) => name.length > 0);
			links.people = collectNames([...namesFromPeopleWikilinks(text, aliases), ...plain.map((name) => canonicalPersonName(name, aliases))], "person");
		}
		if (tags) links.tags = namesFromWikilinks(tags[1] ?? "");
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

function hubKey(kind: MindMapHubKind, stem: string): string {
	return `${kind}:${stem.toLowerCase()}`;
}

/** Hub name before any casing choice. Empty when the name cannot make a hub. */
function hubStemFor(kind: MindMapHubKind, name: string, aliases: readonly SpeakerAlias[]): string {
	const normalized = kind === "topic" ? canonicalTopicName(name) : kind === "person" ? canonicalPersonName(name, aliases) : name;
	if (!normalized) return "";
	return kind === "topic" ? normalized : hubStem(normalized);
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

function canonicalPersonName(name: string, aliases: readonly SpeakerAlias[]): string {
	const cleaned = name.trim();
	if (!cleaned) return "";
	const resolved = resolveSpeaker(cleaned, aliases);
	if (resolved.aliased) return resolved.displayName;
	const match = aliasMatchingPersonName(cleaned, aliases);
	return match ? aliasDisplayName(match) : cleaned;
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

function relatedSection(kind: MindMapHubKind, related: readonly HubRelatedLink[]): string {
	if (kind === "tag" || related.length === 0) return "";
	const heading = kind === "person" ? "## Threads" : "## People";
	const items = sortRelated(related)
		.map((link) => {
			const noun = link.count === 1 ? "meeting" : "meetings";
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
	decisions: HubDecision[];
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
			const item = topics.get(key) ?? { recordingCount: 0, lastMeeting: "", timeline: [], decisions: [] };
			for (const text of entry.decisions ?? []) {
				item.decisions.push({ text, target, label, ...(date ? { date } : {}) });
			}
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
			...(topic.decisions.length > 0 ? { decisions: topic.decisions } : {}),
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
		if (assigneeKey && !assigneeKey.includes(" ") && isMultiWordName(name) && key.split(/\s+/)[0] === assigneeKey) {
			const sameFirst = participants.filter((other) => other.toLowerCase().split(/\s+/)[0] === assigneeKey);
			if (sameFirst.length === 1) {
				owners.add(key);
				continue;
			}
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
