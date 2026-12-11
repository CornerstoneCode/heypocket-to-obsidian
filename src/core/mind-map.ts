import { sanitizeFilename, sanitizePathSegment } from "./filename";
import { resolveSpeaker, type SpeakerAlias } from "./speakers";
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
const GAP_Y = 36;
const GAP_X = 48;
const BAND_GAP = 96;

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
}

export interface MindMapNoteOptions {
	folder: string;
	graphLinks: boolean;
}

export interface MindMapFilePlan {
	hubs: { path: string; body: string }[];
	canvasPath: string | null;
	canvasBody: string | null;
}

export interface MindMapCanvasOptions {
	folder: string;
	maxRecordings: number;
	hubFiles: boolean;
	speakerAliases?: readonly SpeakerAlias[];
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

export interface CanvasEdge {
	id: string;
	fromNode: string;
	toNode: string;
	fromSide: "left" | "right";
	toSide: "left" | "right";
}

export interface CanvasDocument {
	nodes: Array<CanvasFileNode | CanvasTextNode>;
	edges: CanvasEdge[];
}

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

/** Named speakers from transcript speakerName values and the recording speaker list. */
export function extractSpeakerNames(recording: Recording): string[] {
	const raw: string[] = [];
	for (const segment of recording.transcript?.segments ?? []) {
		if (segment?.speakerName) raw.push(segment.speakerName);
	}
	const speakers = recording.speakers ?? {};
	for (const key of Object.keys(speakers).sort()) {
		const name = speakers[key]?.name;
		if (name) raw.push(name);
	}
	return collectNames(raw, "person");
}

export function extractMindMapTags(recording: Recording): string[] {
	const raw: string[] = [];
	for (const tag of recording.tags ?? []) {
		if (tag?.name) raw.push(tag.name);
	}
	return collectNames(raw, "label");
}

export function extractMindMapLinks(recording: Recording, summaryMarkdown: string, title?: string): MindMapLinks {
	const resolvedTitle = title?.trim() || recording.title?.trim() || "";
	return {
		people: extractSpeakerNames(recording),
		tags: extractMindMapTags(recording),
		topics: extractTopics(resolvedTitle, summaryMarkdown),
	};
}

export function extractTopics(title: string, summaryMarkdown: string): string[] {
	const headings = headingTopics(summaryMarkdown);
	if (headings.length >= MAX_TOPICS_PER_RECORDING) return headings.slice(0, MAX_TOPICS_PER_RECORDING);
	const recurring = recurringTopics(title, summaryMarkdown, headings);
	return [...headings, ...recurring].slice(0, MAX_TOPICS_PER_RECORDING);
}

/**
 * One casing for a topic, so "Open questions" and "Open Questions" share a hub file and a wikilink.
 * Each word is Title Case. The result is safe to use as a filename stem.
 */
export function canonicalTopicName(name: string): string {
	const cleaned = name.normalize("NFKC").replace(/[#^[\]|]/g, " ").replace(/\s+/g, " ").trim();
	if (!cleaned) return "";
	return hubStem(titleCaseWords(cleaned));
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

export function renderHubNote(kind: MindMapHubKind, name: string): string {
	const stem = hubStem(name) || name.trim();
	const type = kind === "person" ? "heypocket-person" : kind === "topic" ? "heypocket-topic" : "heypocket-tag";
	const blurb =
		kind === "person"
			? "Recordings that name this person link here."
			: kind === "topic"
				? "Recordings that share this topic link here."
				: "Recordings with this tag link here.";
	return ["---", `type: ${type}`, "---", "", `# ${stem}`, "", blurb, ""].join("\n");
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
	const links = hasConnections(inner) ? parseConnections(inner, aliases) : linksFromNoteBody(content, inner, title, aliases);
	return {
		id,
		path,
		title,
		recordedAt,
		people: links.people,
		topics: links.topics,
		tags: links.tags,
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
	const hubs: { path: string; body: string }[] = [];
	if (input.graphLinks) {
		for (const hub of collectHubs(input.entries, aliases)) {
			const path = hubNotePath(input.folder, hub.kind, hub.name);
			if (!path) continue;
			const key = pathKey(path);
			if (existing.has(key)) continue;
			existing.add(key);
			hubs.push({ path, body: renderHubNote(hub.kind, hub.name) });
		}
		hubs.sort((a, b) => a.path.localeCompare(b.path));
	}
	if (!input.canvas) {
		return { hubs, canvasPath: null, canvasBody: null };
	}
	const canvas = buildMindMapCanvas(input.entries, {
		folder: input.folder,
		maxRecordings: input.maxRecordings,
		hubFiles: input.graphLinks,
		speakerAliases: aliases,
	});
	return {
		hubs,
		canvasPath: mindMapCanvasPath(input.folder),
		canvasBody: serializeMindMapCanvas(canvas),
	};
}

export function buildMindMapCanvas(entries: MindMapEntry[], options: MindMapCanvasOptions): CanvasDocument {
	const aliases = options.speakerAliases ?? [];
	const prepared = prepareEntries(entries, aliases);
	const selected = [...prepared].sort(byRecent).slice(0, recordingCap(options.maxRecordings));
	if (selected.length === 0) return { nodes: [], edges: [] };

	const topics = rankedNames(selected, "topics");
	const tags = rankedNames(selected, "tags");
	const people = rankedNames(selected, "people");

	let cursor = 0;
	const topicBoxes = placeGrid(topics, HUB_WIDTH, HUB_HEIGHT, () => cursor, (next) => {
		cursor = next;
	});
	const tagBoxes = placeGrid(tags, HUB_WIDTH, HUB_HEIGHT, () => cursor, (next) => {
		cursor = next;
	});
	const recordingBoxes = placeRecordings(selected, () => cursor, (next) => {
		cursor = next;
	});
	const peopleBoxes = placeGrid(people, HUB_WIDTH, HUB_HEIGHT, () => cursor, (next) => {
		cursor = next;
	});

	const used = new Set<string>();
	const nodes: Array<CanvasFileNode | CanvasTextNode> = [];
	const topicIds = hubNodes(topics, "topic", topicBoxes, options, used, nodes);
	const tagIds = hubNodes(tags, "tag", tagBoxes, options, used, nodes);
	const recordingIds = new Map<string, string>();
	for (const entry of selected) {
		const box = recordingBoxes.get(entry.path);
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
	const peopleIds = hubNodes(people, "person", peopleBoxes, options, used, nodes);

	const edges: CanvasEdge[] = [];
	for (const entry of selected) {
		const from = recordingIds.get(entry.path);
		const fromBox = recordingBoxes.get(entry.path);
		if (!from || !fromBox) continue;
		linkEdges(entry.topics, topicIds, topicBoxes, from, fromBox, edges, used);
		linkEdges(entry.tags, tagIds, tagBoxes, from, fromBox, edges, used);
		linkEdges(entry.people, peopleIds, peopleBoxes, from, fromBox, edges, used);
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
		if (kind === "person") {
			const resolved = resolveSpeaker(name, aliases);
			if (resolved.aliased) return `[[${resolved.linkPath}|${resolved.displayName}]]`;
		}
		const path = hubNotePath(folder, kind, name).replace(/\.md$/i, "");
		return `[[${path}|${name}]]`;
	});
	return `${label}: ${links.join(" ")}`;
}

function headingTopics(markdown: string): string[] {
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
		const match = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(trimmed);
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
		if (!isContentWord(token) || !isContentWord(next) || token.length < 3 || next.length < 3) continue;
		const phrase = `${token} ${next}`;
		bigrams.set(phrase, (bigrams.get(phrase) ?? 0) + 1);
	}
	const seen = new Set(headings.map((topic) => topic.toLowerCase()));
	const chosen: string[] = [];
	const covered = new Set<string>();
	for (const [phrase] of [...bigrams.entries()].filter((entry) => entry[1] >= 2).sort(byCountThenText)) {
		if (chosen.length >= MAX_RECURRING_TOPICS) break;
		const display = titleCasePhrase(phrase);
		if (seen.has(display.toLowerCase())) continue;
		if (!addTopic(chosen, seen, display)) continue;
		for (const word of phrase.split(" ")) covered.add(word);
	}
	for (const [word] of [...unigrams.entries()].filter((entry) => entry[1] >= 2).sort(byCountThenText)) {
		if (chosen.length >= MAX_RECURRING_TOPICS) break;
		if (covered.has(word)) continue;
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
	return token.length >= 4 && !STOPWORDS.has(token) && !/^\d+$/.test(token);
}

function titleCaseWords(value: string): string {
	return value
		.split(" ")
		.map((part) =>
			part
				.split("-")
				.map((piece) => {
					if (!piece) return piece;
					const lower = piece.toLowerCase();
					return lower.charAt(0).toUpperCase() + lower.slice(1);
				})
				.join("-"),
		)
		.join(" ");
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
		topics: extractTopics(title, topicSource(inner)),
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
		const name = personFromSpeakerLabel(match[1] ?? "", aliases);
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
	if (alias) return alias.pocketName;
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
		if (alias) names.push(alias.pocketName);
		else {
			const stem = label || target.split("/").pop() || "";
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

function collectHubs(
	entries: MindMapEntry[],
	aliases: readonly SpeakerAlias[],
): { kind: MindMapHubKind; name: string }[] {
	const seen = new Set<string>();
	const hubs: { kind: MindMapHubKind; name: string }[] = [];
	const add = (kind: MindMapHubKind, name: string) => {
		const normalized = kind === "topic" ? canonicalTopicName(name) : kind === "person" ? canonicalPersonName(name, aliases) : name;
		if (!normalized) return;
		if (kind === "person" && resolveSpeaker(normalized, aliases).aliased) return;
		const stem = kind === "topic" ? normalized : hubStem(normalized);
		if (!stem) return;
		const key = `${kind}:${stem.toLowerCase()}`;
		if (seen.has(key)) return;
		seen.add(key);
		hubs.push({ kind, name: stem });
	};
	for (const entry of entries) {
		for (const name of entry.people) add("person", name);
		for (const name of entry.topics) add("topic", name);
		for (const name of entry.tags) add("tag", name);
	}
	return hubs;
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

/**
 * Hubs that show up in more recordings come first. Equal counts use the lowercase name,
 * so a fresh sync and a vault rebuild lay out the same grid.
 */
function rankedNames(entries: MindMapEntry[], field: "people" | "topics" | "tags"): string[] {
	const stats = new Map<string, { name: string; count: number }>();
	for (const entry of entries) {
		const seen = new Set<string>();
		for (const raw of entry[field]) {
			const name = raw.trim();
			if (!name) continue;
			const key = name.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			const current = stats.get(key);
			if (!current) {
				stats.set(key, { name, count: 1 });
				continue;
			}
			current.count += 1;
			current.name = betterName(current.name, name);
		}
	}
	return [...stats.values()]
		.sort((a, b) => {
			if (a.count !== b.count) return b.count - a.count;
			const byKey = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
			if (byKey !== 0) return byKey;
			return a.name.localeCompare(b.name);
		})
		.map((item) => item.name);
}

function canonicalPersonName(name: string, aliases: readonly SpeakerAlias[]): string {
	const cleaned = name.trim();
	if (!cleaned) return "";
	if (resolveSpeaker(cleaned, aliases).aliased) return cleaned;
	const match = aliasMatchingPersonName(cleaned, aliases);
	return match ? match.pocketName : cleaned;
}

function personNodeTarget(
	name: string,
	folder: string,
	aliases: readonly SpeakerAlias[],
): { file: string; text: string } {
	const normalized = canonicalPersonName(name, aliases);
	const resolved = resolveSpeaker(normalized, aliases);
	if (resolved.aliased) return { file: markdownPath(resolved.linkPath), text: resolved.displayName };
	return { file: hubNotePath(folder, "person", normalized), text: normalized };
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

function markdownPath(path: string): string {
	return path.toLowerCase().endsWith(".md") ? path : `${path}.md`;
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

function placeGrid(
	names: string[],
	width: number,
	height: number,
	readCursor: () => number,
	writeCursor: (next: number) => void,
): Map<string, Box> {
	const boxes = new Map<string, Box>();
	if (names.length === 0) return boxes;
	const columns = gridColumns(names.length, width, height);
	const x0 = readCursor();
	names.forEach((name, index) => {
		const column = index % columns;
		const row = Math.floor(index / columns);
		boxes.set(name.toLowerCase(), {
			x: x0 + column * (width + GAP_X),
			y: row * (height + GAP_Y),
			width,
			height,
		});
	});
	const blockWidth = columns * width + (columns - 1) * GAP_X;
	writeCursor(x0 + blockWidth + BAND_GAP);
	return boxes;
}

/** More columns as the hub count grows, so a long list stays a compact block instead of one tall strip. */
function gridColumns(count: number, width: number, height: number): number {
	if (count <= 1) return 1;
	const cellW = width + GAP_X;
	const cellH = height + GAP_Y;
	const balanced = Math.ceil(Math.sqrt((count * cellH) / cellW));
	return Math.max(1, Math.min(count, 8, balanced));
}

function placeRecordings(
	entries: MindMapEntry[],
	readCursor: () => number,
	writeCursor: (next: number) => void,
): Map<string, Box> {
	const boxes = new Map<string, Box>();
	if (entries.length === 0) return boxes;
	const columns = entries.length > 10 ? 2 : 1;
	const x = readCursor();
	const blockWidth = columns * RECORDING_WIDTH + (columns - 1) * GAP_X;
	entries.forEach((entry, index) => {
		const column = index % columns;
		const row = Math.floor(index / columns);
		boxes.set(entry.path, {
			x: x + column * (RECORDING_WIDTH + GAP_X),
			y: row * (RECORDING_HEIGHT + GAP_Y),
			width: RECORDING_WIDTH,
			height: RECORDING_HEIGHT,
		});
	});
	writeCursor(x + blockWidth + BAND_GAP);
	return boxes;
}

function hubNodes(
	names: string[],
	kind: MindMapHubKind,
	boxes: Map<string, Box>,
	options: MindMapCanvasOptions,
	used: Set<string>,
	nodes: Array<CanvasFileNode | CanvasTextNode>,
): Map<string, string> {
	const ids = new Map<string, string>();
	const color = kind === "topic" ? MIND_MAP_COLORS.topic : kind === "tag" ? MIND_MAP_COLORS.tag : MIND_MAP_COLORS.person;
	const prefix = kind === "topic" ? "topic" : kind === "tag" ? "tag" : "person";
	for (const name of names) {
		const box = boxes.get(name.toLowerCase());
		if (!box) continue;
		const id = uniqueId(prefix, name, used);
		ids.set(name.toLowerCase(), id);
		const person = kind === "person" ? personNodeTarget(name, options.folder, options.speakerAliases ?? []) : null;
		if (options.hubFiles) {
			const file = person ? person.file : hubNotePath(options.folder, kind, name);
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
): void {
	for (const name of uniqueNames(names)) {
		const toId = ids.get(name.toLowerCase());
		const toBox = boxes.get(name.toLowerCase());
		if (!toId || !toBox) continue;
		const side = toBox.x < fromBox.x
			? { fromSide: "left" as const, toSide: "right" as const }
			: { fromSide: "right" as const, toSide: "left" as const };
		const id = uniqueId("edge", `${fromId}-${toId}`, used);
		edges.push({ id, fromNode: fromId, fromSide: side.fromSide, toNode: toId, toSide: side.toSide });
	}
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
