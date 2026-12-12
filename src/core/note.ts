import {
	MANAGED_BLOCK_END,
	MANAGED_BLOCK_START,
	PLUGIN_TAG,
	type ActionItem,
	type Recording,
	type SummarizationPackage,
} from "./types";
import { parseUtcParts } from "./filename";
import {
	extractMindMapLinks,
	extractSpeakerNames,
	extractTopics,
	hubNotePath,
	renderConnectionsSection,
	type MindMapNoteOptions,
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

export function recordingDate(recording: Recording): string | undefined {
	return parseUtcParts(recordingTimestamp(recording))?.yyyy
		? formatUtcDate(recordingTimestamp(recording))
		: undefined;
}

export function formatUtcDate(iso: string | undefined): string | undefined {
	const parts = parseUtcParts(iso);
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
		if (items.length === 0) {
			lines.push("No action items.");
		} else {
			for (const item of items) lines.push(formatActionItem(item, { tasksDueDate: options.tasksDueDate }));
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
	return renderConnectionsSection(
		extractMindMapLinks(recording, summary, recordingTitle(recording)),
		options.mindMap.folder,
		options.speakerAliases ?? [],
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
	const people = extractSpeakerNames(recording).map((name) => {
		const resolved = resolveSpeaker(name, aliases);
		if (resolved.aliased) return speakerWikilink(resolved);
		return options.mindMap?.graphLinks ? hubLink(options.mindMap.folder, "person", name) : name;
	});
	const topics = extractTopics(title, summary).map((topic) =>
		options.mindMap?.graphLinks ? hubLink(options.mindMap.folder, "topic", topic) : topic,
	);
	return {
		title,
		date: recordingDate(recording) ?? "",
		duration: formatDurationLabel(finiteDuration(recording.duration)),
		summary,
		action_items:
			items.length === 0
				? "No action items."
				: items.map((item) => formatActionItem(item, { tasksDueDate: options.tasksDueDate })).join("\n"),
		people: people.join(", "),
		topics: topics.join(", "),
		tags: pocketTagNames(recording).map(inlineTag).filter((tag) => tag.length > 1).join(" "),
		transcript: extractTranscript(recording, aliases),
	};
}

function hubLink(folder: string, kind: "person" | "topic", name: string): string {
	const path = hubNotePath(folder, kind, name).replace(/\.md$/i, "");
	if (!path) return name;
	const base = path.split("/").pop() ?? path;
	const label = name.replace(/[\]|#]/g, " ").replace(/\s+/g, " ").trim();
	return base === label ? `[[${path}]]` : `[[${path}|${label}]]`;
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
		tags: mergeTagList([], pocketTagNames(recording)),
		id: recording.id,
		updated: recording.updated_at?.trim() || undefined,
	});
	return `${frontmatter}\n${renderManagedBlock(recording, options)}\n`;
}

export function extractSummaryMarkdown(recording: Recording): string {
	const summary = selectSummarization(recording)?.v2?.summary;
	const markdown = summary?.markdown?.trim();
	if (markdown) return neutralizeMarkers(markdown);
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
	const assignee = cleanInline(item.assignee);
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
