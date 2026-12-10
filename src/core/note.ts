import {
	MANAGED_BLOCK_END,
	MANAGED_BLOCK_START,
	PLUGIN_TAG,
	type ActionItem,
	type Recording,
	type SummarizationPackage,
} from "./types";
import { parseUtcParts } from "./filename";

export interface NoteRenderOptions {
	includeTranscript: boolean;
	includeActionItems: boolean;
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
	const lines: string[] = [MANAGED_BLOCK_START, "## Summary", "", extractSummaryMarkdown(recording)];
	if (options.includeActionItems) {
		lines.push("", "## Action items", "");
		const items = extractActionItems(recording);
		if (items.length === 0) {
			lines.push("No action items.");
		} else {
			for (const item of items) lines.push(formatActionItem(item));
		}
	}
	if (options.includeTranscript) {
		lines.push("", "## Transcript", "", extractTranscript(recording));
	}
	lines.push("", MANAGED_BLOCK_END);
	return lines.join("\n");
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

export function extractActionItems(recording: Recording): ActionItem[] {
	const items = selectSummarization(recording)?.v2?.actionItems?.actionItems;
	if (!Array.isArray(items)) return [];
	return items.filter((item) => !!item && typeof item.title === "string" && item.title.trim().length > 0);
}

export function formatActionItem(item: ActionItem): string {
	const title = (item.title ?? "").replace(/[\r\n]+/g, " ").trim();
	const checked = isActionItemCompleted(item) ? "x" : " ";
	const extras: string[] = [];
	if (item.dueDate?.trim()) extras.push(`due ${item.dueDate.trim()}`);
	const status = item.status?.trim() ?? "";
	const normalized = status.toUpperCase();
	if (status && normalized !== "TODO" && normalized !== "COMPLETED") extras.push(normalized);
	const suffix = extras.length > 0 ? ` (${extras.join(", ")})` : "";
	return `- [${checked}] ${title}${suffix}`;
}

export function isActionItemCompleted(item: ActionItem): boolean {
	if (item.isCompleted === true || item.is_completed === true) return true;
	return (item.status ?? "").trim().toUpperCase() === "COMPLETED";
}

export function extractTranscript(recording: Recording): string {
	const segments = recording.transcript?.segments ?? [];
	const lines: string[] = [];
	for (const segment of segments) {
		const text = (segment.text ?? segment.originalText ?? "").trim();
		if (!text) continue;
		const speaker = (segment.speakerName ?? segment.speaker ?? "").trim();
		lines.push(speaker ? `**${speaker}:** ${text}` : text);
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
