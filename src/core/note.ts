import {
	MANAGED_BLOCK_END,
	MANAGED_BLOCK_START,
	PLUGIN_TAG,
	type ActionItem,
	type Recording,
	type SummarizationPackage,
} from "./types";
import { parseLocalParts } from "./filename";
import { extractDecisions, extractOpenQuestions, meetingTypeLabel } from "./sections";
import { extractThreadCandidates } from "./threads";
import {
	extractMindMapLinks,
	hubNotePath,
	personHubPath,
	aliasForPerson,
	isGenericSpeakerName,
	linksForNote,
	extractSpeakerNames,
	resolvePersonName,
	renderConnectionsSection,
	summaryTakeaway,
	topicTakeaways,
	type MindMapEntry,
	type MindMapNoteOptions,
	type LinkContext,
} from "./mind-map";
import { formatDurationLabel, hasCustomTemplate, renderNoteTemplate, type NoteTemplateValues } from "./template";
import {
	resolveSpeaker,
	resolveTranscriptSpeaker,
	speakerWikilink,
	type SpeakerAlias,
} from "./speakers";

export interface NoteRenderOptions {
	includeTranscript: boolean;
	includeActionItems: boolean;
	/** Write due dates as `📅 YYYY-MM-DD` for the Obsidian Tasks plugin. */
	tasksDueDate?: boolean;
	speakerAliases?: readonly SpeakerAlias[];
	/** Your name from settings. Action items Pocket assigns to "me" show it. */
	ownerName?: string;
	/** Present only when HeyPocket Mind Map graph links are on. */
	mindMap?: MindMapNoteOptions;
	/**
	 * Optional Markdown template for the managed block body.
	 * Empty or whitespace means the built-in layout.
	 */
	template?: string;
}

export interface ActionItemFormatOptions {
	tasksDueDate?: boolean;
	/** Turns Pocket's raw assignee into a name. Return an empty string to leave it out. */
	resolveAssignee?: (raw: string) => string;
}

export interface MindMapEntryOptions {
	speakerAliases?: readonly SpeakerAlias[];
	/** False when recording notes leave out the Action items section. */
	includeActionItems?: boolean;
	tasksDueDate?: boolean;
	ownerName?: string;
}

/**
 * Mind map entry for a recording that was just written.
 * Open action items use the same text as the note checklist, so a hub never lists
 * an item the recording note does not show.
 */
export function mindMapEntryFromRecording(
	recording: Recording,
	path: string,
	options: MindMapEntryOptions = {},
): MindMapEntry {
	const title = recordingTitle(recording);
	const summary = extractSummaryMarkdown(recording);
	const resolveAssignee = assigneeResolver(recording, options.ownerName ?? "", options.speakerAliases ?? []);
	const actionItems = options.includeActionItems === false
		? []
		: extractActionItems(recording)
			.filter((item) => !isActionItemCompleted(item))
			.map((item) => formatActionItem(item, { tasksDueDate: options.tasksDueDate, resolveAssignee }).replace(/^- \[ \] /, ""));
	const takeaway = summaryTakeaway(summary);
	const byTopic = topicTakeaways(summary, title);
	const personHints = extractThreadCandidates(title, summary).personHints;
	const decisions = extractDecisions(summary);
	const openQuestions = extractOpenQuestions(summary);
	const meetingType = recordingMeetingType(recording);
	return {
		id: recording.id.trim(),
		path,
		title,
		recordedAt: recordingTimestamp(recording),
		...extractMindMapLinks(recording, summary, title, options.speakerAliases ?? []),
		...(actionItems.length > 0 ? { actionItems } : {}),
		...(takeaway ? { takeaway } : {}),
		...(Object.keys(byTopic).length > 0 ? { topicTakeaways: byTopic } : {}),
		...(personHints.length > 0 ? { personHints } : {}),
		...(decisions.length > 0 ? { decisions } : {}),
		...(openQuestions.length > 0 ? { openQuestions } : {}),
		...(meetingType ? { meetingType } : {}),
	};
}

/** The meeting template as a readable label, such as Technical meeting. Empty for auto detect. */
export function recordingMeetingType(recording: Recording): string {
	return meetingTypeLabel(selectSummarization(recording)?.settings?.themeId ?? "");
}

const SELF_ASSIGNEES = new Set(["me", "myself", "i", "self", "owner", "you"]);

/**
 * Turn Pocket's assignee into a name. "me" is you, SPEAKER_01 becomes that speaker's name, and
 * placeholders such as Other or Unknown are left out, since they tell you nothing.
 */
export function resolveActionAssignee(
	raw: string,
	recording: Pick<Recording, "speakers">,
	ownerName: string,
	aliases: readonly SpeakerAlias[] = [],
): string {
	const value = cleanInline(raw);
	if (!value) return "";
	if (SELF_ASSIGNEES.has(value.toLowerCase())) return ownerName.trim();
	if (/^SPEAKER_\d+$/i.test(value)) {
		const speakers = recording.speakers ?? {};
		const key = Object.keys(speakers).find((item) => item.toLowerCase() === value.toLowerCase());
		const name = key ? speakers[key]?.name?.trim() ?? "" : "";
		const resolved = resolveSpeaker(name || value, aliases);
		const display = resolved.aliased ? resolved.displayName : name;
		return display && !isGenericSpeakerName(display) ? display : "";
	}
	if (isGenericSpeakerName(value)) return "";
	return value;
}

function assigneeResolver(
	recording: Recording,
	ownerName: string,
	aliases: readonly SpeakerAlias[],
	context?: LinkContext,
): (raw: string) => string {
	return (raw) => {
		const name = resolveActionAssignee(raw, recording, ownerName, aliases);
		if (!name || !context) return name;
		return resolvePersonName(name, context.people, extractSpeakerNames(recording, aliases));
	};
}

export function recordingTimestamp(recording: Recording): string | undefined {
	return firstNonEmpty(recording.recording_at, recording.created_at);
}

export function recordingTitle(recording: Recording): string {
	const fromRecording = recording.title?.trim();
	if (fromRecording) return fromRecording;
	const fromSummary = selectSummarization(recording)?.v2?.summary?.title?.trim();
	return fromSummary || "Untitled";
}

/** The recording's date in your local time zone, as YYYY-MM-DD. */
export function recordingDate(recording: Recording): string | undefined {
	return formatUtcDate(recordingTimestamp(recording));
}

/** YYYY-MM-DD in your local time zone. The name is kept for older callers. */
export function formatUtcDate(iso: string | undefined): string | undefined {
	const parts = parseLocalParts(iso);
	if (!parts) return undefined;
	return `${parts.yyyy}-${parts.mm}-${parts.dd}`;
}

export function selectSummarization(recording: Recording): SummarizationPackage | undefined {
	const value = recording.summarizations;
	if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
	const packages = Object.values(value).filter(
		(item): item is SummarizationPackage => !!item && typeof item === "object",
	);
	if (packages.length === 0) return undefined;
	const completed = packages.filter((item) => packageStatus(item) === "completed");
	const pool = completed.length > 0 ? completed : packages;
	return [...pool].sort((a, b) => packageTime(b).localeCompare(packageTime(a)))[0];
}

export function pocketTagNames(recording: Recording): string[] {
	const names: string[] = [];
	for (const tag of recording.tags ?? []) {
		const name = tag?.name?.trim();
		if (name) names.push(name.replace(/[\r\n]/g, " "));
	}
	return names;
}

export function renderManagedBlock(recording: Recording, options: NoteRenderOptions): string {
	const summary = extractSummaryMarkdown(recording);
	if (hasCustomTemplate(options.template)) {
		const body = neutralizeMarkers(renderNoteTemplate(options.template, templateValues(recording, summary, options)));
		const templated: string[] = [MANAGED_BLOCK_START, body];
		const connections = connectionsFor(recording, summary, options);
		if (connections) templated.push("", connections);
		templated.push("", MANAGED_BLOCK_END);
		return templated.join("\n");
	}
	const lines: string[] = [MANAGED_BLOCK_START, "## Summary", "", summary];
	if (options.includeActionItems) {
		lines.push("", "## Action items", "");
		const items = extractActionItems(recording);
		const resolveAssignee = assigneeResolver(recording, options.ownerName ?? "", options.speakerAliases ?? [], options.mindMap?.context);
		if (items.length === 0) {
			lines.push("No action items.");
		} else {
			for (const item of items) lines.push(formatActionItem(item, { tasksDueDate: options.tasksDueDate, resolveAssignee }));
		}
	}
	if (options.includeTranscript) {
		lines.push("", "## Transcript", "", extractTranscript(recording, options.speakerAliases ?? []));
	}
	const connections = connectionsFor(recording, summary, options);
	if (connections) lines.push("", connections);
	lines.push("", MANAGED_BLOCK_END);
	return lines.join("\n");
}

function connectionsFor(recording: Recording, summary: string, options: NoteRenderOptions): string {
	if (!options.mindMap?.graphLinks) return "";
	const raw = extractMindMapLinks(recording, summary, recordingTitle(recording), options.speakerAliases ?? []);
	const context = options.mindMap.context;
	return renderConnectionsSection(
		context ? linksForNote(raw, context) : raw,
		options.mindMap.folder,
		options.speakerAliases ?? [],
		context?.linkedPeople,
	);
}

/**
 * Values for a custom note template. A template is explicit, so every
 * placeholder is filled even when the matching built-in section is turned off.
 */
export function templateValues(recording: Recording, summary: string, options: NoteRenderOptions): NoteTemplateValues {
	const title = recordingTitle(recording);
	const aliases = options.speakerAliases ?? [];
	const items = extractActionItems(recording);
	// People and topics come from the same extraction as the Connections section, so the two never disagree.
	const raw = extractMindMapLinks(recording, summary, title, aliases);
	const context = options.mindMap?.context;
	const links = context ? linksForNote(raw, context) : raw;
	const resolveAssignee = assigneeResolver(recording, options.ownerName ?? "", aliases, context);
	const people = links.people.map((name) => {
		const linked = !context || context.linkedPeople.has(name.toLowerCase());
		if (options.mindMap?.graphLinks && linked) return hubLink(options.mindMap.folder, "person", name, aliases);
		const alias = aliasForPerson(name, aliases);
		return alias ? speakerWikilink(resolveSpeaker(alias.pocketName, aliases)) : name;
	});
	const topics = links.topics.map((topic) =>
		options.mindMap?.graphLinks ? hubLink(options.mindMap.folder, "topic", topic, aliases) : topic,
	);
	return {
		title,
		date: recordingDate(recording) ?? "",
		duration: formatDurationLabel(finiteDuration(recording.duration)),
		summary,
		action_items:
			items.length === 0
				? "No action items."
				: items.map((item) => formatActionItem(item, { tasksDueDate: options.tasksDueDate, resolveAssignee })).join("\n"),
		people: people.join(", "),
		threads: topics.join(", "),
		topics: topics.join(", "),
		tags: pocketTagNames(recording).map(inlineTag).filter((tag) => tag.length > 1).join(" "),
		transcript: extractTranscript(recording, aliases),
	};
}

function hubLink(folder: string, kind: "person" | "topic", name: string, aliases: readonly SpeakerAlias[]): string {
	const target = kind === "person" ? personHubPath(folder, name, aliases) : hubNotePath(folder, kind, name);
	const path = target.replace(/\.md$/i, "");
	if (!path) return name;
	// Same form as the Connections section, so the link reads as the name in every view.
	const label = name.replace(/[\]|#]/g, " ").replace(/\s+/g, " ").trim();
	return path === label ? `[[${path}]]` : `[[${path}|${label}]]`;
}

/** Obsidian inline tag: letters, numbers, underscore, hyphen, and slash. Spaces become hyphens. */
function inlineTag(name: string): string {
	const cleaned = name
		.trim()
		.replace(/\s+/g, "-")
		.replace(/[^\p{L}\p{N}_\-/]/gu, "")
		.replace(/^[-/]+|[-/]+$/g, "");
	return `#${cleaned}`;
}

export function renderNewNote(recording: Recording, options: NoteRenderOptions): string {
	const frontmatter = renderFrontmatter({
		title: recordingTitle(recording),
		date: recordingDate(recording),
		duration: finiteDuration(recording.duration),
		meetingType: recordingMeetingType(recording) || undefined,
		tags: mergeTagList([], pocketTagNames(recording)),
		id: recording.id,
		updated: recording.updated_at?.trim() || undefined,
	});
	return `${frontmatter}\n${renderManagedBlock(recording, options)}\n`;
}

export function extractSummaryMarkdown(recording: Recording): string {
	const summary = selectSummarization(recording)?.v2?.summary;
	const markdown = summary?.markdown?.trim();
	if (markdown) return neutralizeMarkers(demoteSummaryHeadings(markdown));
	const bullets = (summary?.bulletPoints ?? []).map((item) => item.trim()).filter((item) => item.length > 0);
	if (bullets.length > 0) {
		return neutralizeMarkers(bullets.map((item) => `- ${item}`).join("\n"));
	}
	const errors = (recording.summarizations_errors ?? []).map((item) => item.trim()).filter((item) => item.length > 0);
	if (errors.length > 0) {
		const detail = errors.map((item) => item.slice(0, 500)).join("\n");
		return neutralizeMarkers(`No summary is available yet.\n\n${detail}`);
	}
	return "No summary is available yet.";
}

const CHECKBOX_STATUSES = new Set(["TODO", "COMPLETED", "DONE"]);
export function extractActionItems(recording: Recording): ActionItem[] {
	const container = selectSummarization(recording)?.v2?.actionItems;
	if (!container) return [];
	const live = collectActionItems(container.actions);
	if (live.length > 0) return live;
	return collectActionItems(container.actionItems);
}

export function formatActionItem(item: ActionItem, options: ActionItemFormatOptions = {}): string {
	const title = actionItemText(item);
	const checked = isActionItemCompleted(item) ? "x" : " ";
	const extras: string[] = [];
	const rawAssignee = cleanInline(item.assignee);
	const assignee = options.resolveAssignee ? options.resolveAssignee(rawAssignee) : rawAssignee;
	if (assignee) extras.push(assignee);
	const due = formatDueDate(item.dueDate);
	if (due && !options.tasksDueDate) extras.push(`due ${due}`);
	const status = typeof item.status === "string" ? item.status.trim() : "";
	const normalized = status.toUpperCase();
	if (status && !CHECKBOX_STATUSES.has(normalized)) extras.push(normalized);
	const suffix = extras.length > 0 ? ` (${extras.join(", ")})` : "";
	const tasksDue = due && options.tasksDueDate ? ` 📅 ${due}` : "";
	return `- [${checked}] ${title}${suffix}${tasksDue}`;
}

export function isActionItemCompleted(item: ActionItem): boolean {
	if (item.isCompleted === true || item.is_completed === true) return true;
	const status = (typeof item.status === "string" ? item.status : "").trim().toUpperCase();
	return status === "COMPLETED" || status === "DONE";
}

export function extractTranscript(recording: Recording, aliases: readonly SpeakerAlias[] = []): string {
	const segments = recording.transcript?.segments ?? [];
	const lines: string[] = [];
	for (const segment of segments) {
		const text = (segment.text ?? segment.originalText ?? "").trim();
		if (!text) continue;
		const resolved = resolveTranscriptSpeaker(segment, aliases);
		if (!resolved) {
			lines.push(text);
			continue;
		}
		const label = resolved.aliased ? speakerWikilink(resolved) : resolved.displayName;
		lines.push(`**${label}:** ${text}`);
	}
	if (lines.length > 0) return neutralizeMarkers(lines.join("\n\n"));
	const error = recording.transcript_error?.trim();
	if (error) return neutralizeMarkers(`Transcript is not available.\n\n${error.slice(0, 500)}`);
	return "Transcript is not available.";
}

export function mergeTagList(existing: string[], pocketNames: string[]): string[] {
	const result: string[] = [];
	const seen = new Set<string>();
	const push = (tag: string) => {
		const clean = tag.trim().replace(/[\r\n]/g, "");
		if (!clean || seen.has(clean)) return;
		seen.add(clean);
		result.push(clean);
	};
	push(PLUGIN_TAG);
	for (const name of pocketNames) push(name);
	for (const tag of existing) push(tag);
	return result;
}

export interface FrontmatterValues {
	title: string;
	date?: string;
	duration?: number;
	/** Readable meeting template, such as Technical meeting. */
	meetingType?: string;
	tags: string[];
	id: string;
	updated?: string;
}

export function renderFrontmatter(values: FrontmatterValues): string {
	const lines = [
		"---",
		`title: ${yamlString(values.title)}`,
		...(values.date ? [`date: ${yamlString(values.date)}`] : []),
		...(values.duration !== undefined ? [`duration: ${formatDuration(values.duration)}`] : []),
		...(values.meetingType ? [`meeting_type: ${yamlString(values.meetingType)}`] : []),
		...renderTags(values.tags),
		`heypocket_id: ${yamlString(values.id)}`,
		...(values.updated ? [`heypocket_updated: ${yamlString(values.updated)}`] : []),
		"source: heypocket",
		"---",
	];
	return lines.join("\n");
}

export function yamlString(value: string): string {
	return JSON.stringify(value);
}

function renderTags(tags: string[]): string[] {
	if (tags.length === 0) return ["tags: []"];
	return ["tags:", ...tags.map((tag) => `  - ${yamlString(tag)}`)];
}

function formatDuration(duration: number): string {
	if (Number.isInteger(duration)) return String(duration);
	return String(duration);
}

function finiteDuration(duration: number | undefined): number | undefined {
	if (typeof duration !== "number" || !Number.isFinite(duration)) return undefined;
	return duration;
}

function packageStatus(item: SummarizationPackage): string {
	return (item.processingStatus ?? item.processing_status ?? "").trim().toLowerCase();
}

function packageTime(item: SummarizationPackage): string {
	return item.updatedAt ?? item.updated_at ?? item.createdAt ?? item.created_at ?? "";
}

function collectActionItems(items: Array<ActionItem | null> | null | undefined): ActionItem[] {
	if (!Array.isArray(items)) return [];
	const result: ActionItem[] = [];
	const seen = new Set<string>();
	const push = (item: ActionItem | null | undefined) => {
		if (!item || typeof item !== "object") return;
		if (!actionItemText(item)) return;
		const id = typeof item.id === "string" ? item.id.trim() : "";
		if (id) {
			if (seen.has(id)) return;
			seen.add(id);
		}
		result.push(item);
	};
	for (const item of items) {
		if (!item || typeof item !== "object") continue;
		push(item);
		if (!Array.isArray(item.subtasks)) continue;
		for (const subtask of item.subtasks) push(subtask);
	}
	return result;
}

function actionItemText(item: ActionItem): string {
	const label = typeof item.label === "string" ? item.label.trim() : "";
	const title = typeof item.title === "string" ? item.title.trim() : "";
	return cleanInline(label || title);
}

function cleanInline(value: string | null | undefined): string {
	if (typeof value !== "string") return "";
	return value.replace(/[\r\n]+/g, " ").trim();
}

function formatDueDate(value: string | null | undefined): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	if (!trimmed) return undefined;
	const datePrefix = /^(\d{4}-\d{2}-\d{2})(?:[T\s].*)?$/.exec(trimmed);
	return datePrefix?.[1] ?? cleanInline(trimmed);
}

function firstNonEmpty(...values: (string | undefined)[]): string | undefined {
	for (const value of values) {
		const trimmed = value?.trim();
		if (trimmed) return trimmed;
	}
	return undefined;
}

function neutralizeMarkers(text: string): string {
	return text
		.replaceAll(MANAGED_BLOCK_START, "<!-- heypocket:start (escaped) -->")
		.replaceAll(MANAGED_BLOCK_END, "<!-- heypocket:end (escaped) -->");
}

const SUMMARY_TOPIC_LEVEL = 3;

/**
 * The note puts the summary under `## Summary`, so topic headings inside it start at `###`.
 * Every heading shifts by the same amount, which keeps nesting intact. Headings that are
 * already `###` or deeper stay as they are, and fenced code is left alone.
 */
export function demoteSummaryHeadings(markdown: string): string {
	const lines = markdown.split(/\r?\n/);
	let shallowest = 7;
	let fence = false;
	for (const line of lines) {
		if (/^\s{0,3}(?:```|~~~)/.test(line)) {
			fence = !fence;
			continue;
		}
		if (fence) continue;
		const match = /^ {0,3}(#{1,6})(?=\s|$)/.exec(line);
		if (match?.[1]) shallowest = Math.min(shallowest, match[1].length);
	}
	if (shallowest >= SUMMARY_TOPIC_LEVEL) return markdown;
	const shift = SUMMARY_TOPIC_LEVEL - shallowest;
	fence = false;
	return lines
		.map((line) => {
			if (/^\s{0,3}(?:```|~~~)/.test(line)) {
				fence = !fence;
				return line;
			}
			if (fence) return line;
			const match = /^( {0,3})(#{1,6})(?=\s|$)/.exec(line);
			if (!match?.[2]) return line;
			const level = Math.min(6, match[2].length + shift);
			return `${match[1] ?? ""}${"#".repeat(level)}${line.slice(match[0].length)}`;
		})
		.join("\n");
}
