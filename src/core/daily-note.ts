import { notePath, sanitizePathSegment } from "./filename";

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface DailyNoteLocationInput {
	folderOverride: string;
	coreFolder?: string | null;
	coreFormat?: string | null;
}

export interface DailyNoteLocation {
	folder: string;
	format: string;
}

/**
 * A saved folder replaces the core plugin folder.
 * The format still comes from the core plugin when it has one, otherwise `YYYY-MM-DD`.
 */
export function resolveDailyNoteLocation(input: DailyNoteLocationInput): DailyNoteLocation {
	const override = input.folderOverride.trim();
	const coreFolder = input.coreFolder?.trim() ?? "";
	const coreFormat = input.coreFormat?.trim() ?? "";
	return {
		folder: override || coreFolder,
		format: coreFormat || "YYYY-MM-DD",
	};
}

export function normalizeDailyHeading(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) return "## Conversations";
	const match = /^(#{1,6})\s+(.+)$/.exec(trimmed);
	if (match?.[1] && match[2]) return `${match[1]} ${match[2].trim()}`;
	return `## ${trimmed}`;
}

/** Render an Obsidian daily note file name from a `YYYY-MM-DD` recording date. */
export function formatDailyNoteName(date: string, format: string): string {
	const parsed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
	const pattern = format.trim() || "YYYY-MM-DD";
	if (!parsed?.[1] || !parsed[2] || !parsed[3]) return pattern;
	const year = Number(parsed[1]);
	const month = Number(parsed[2]);
	const day = Number(parsed[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return pattern;
	const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
	const tokens: Record<string, string> = {
		YYYY: parsed[1],
		YY: parsed[1].slice(2),
		MMMM: MONTHS[month - 1] ?? parsed[2],
		MMM: MONTHS_SHORT[month - 1] ?? parsed[2],
		MM: parsed[2],
		DD: parsed[3],
		dddd: WEEKDAYS[weekday] ?? "",
		ddd: WEEKDAYS_SHORT[weekday] ?? "",
		D: String(day),
		M: String(month),
	};
	return pattern.replace(/YYYY|YY|MMMM|MMM|MM|DD|dddd|ddd|D|M/g, (token) => tokens[token] ?? token);
}

export function dailyNoteFilePath(date: string, folder: string, format: string): string {
	const relative = formatDailyNoteName(date, format)
		.split(/[\\/]+/)
		.map(sanitizePathSegment)
		.filter((segment) => segment.length > 0);
	const stem = relative.pop() ?? "Untitled";
	const folderPath = [folder, ...relative].filter((segment) => segment.trim().length > 0).join("/");
	return notePath(folderPath, stem);
}

export function dailyNoteLinkLine(notePathValue: string, title: string): string {
	const target = stripMd(notePathValue);
	return `- [[${target}|${wikiLabel(title)}]]`;
}

export function dailyNoteAlreadyLinked(content: string, notePathValue: string): boolean {
	const target = stripMd(notePathValue);
	if (!target) return false;
	const pattern = new RegExp(`\\[\\[${escapeRegExp(target)}(?:\\.md)?(?:\\|[^\\]\\n]*)?\\]\\]`);
	return pattern.test(content);
}

/**
 * Add `- [[path|title]]` under the heading.
 * If that note is already linked anywhere in the file, the content is returned unchanged.
 */
export function appendDailyNoteLink(content: string, heading: string, notePathValue: string, title: string): string {
	if (dailyNoteAlreadyLinked(content, notePathValue)) return content;
	const newline = content.includes("\r\n") ? "\r\n" : "\n";
	const headingLine = normalizeDailyHeading(heading);
	const linkLine = dailyNoteLinkLine(notePathValue, title);
	const lines = splitLines(content);
	const headingIndex = lines.findIndex((line) => line.trim() === headingLine);
	if (headingIndex === -1) {
		const base = content.replace(/\s*$/, "");
		const prefix = base.length === 0 ? "" : `${base}${newline}${newline}`;
		return `${prefix}${headingLine}${newline}${newline}${linkLine}${newline}`;
	}
	const level = headingLevel(headingLine);
	let sectionEnd = lines.length;
	for (let index = headingIndex + 1; index < lines.length; index++) {
		const next = lines[index] ?? "";
		const nextLevel = headingLevel(next);
		if (nextLevel > 0 && nextLevel <= level) {
			sectionEnd = index;
			break;
		}
	}
	let insertAt = sectionEnd;
	while (insertAt > headingIndex + 1 && (lines[insertAt - 1] ?? "").trim() === "") {
		insertAt -= 1;
	}
	const nextLines = [...lines.slice(0, insertAt), linkLine, ...lines.slice(insertAt)];
	const joined = nextLines.join(newline);
	if (content.endsWith("\n") || content.endsWith("\r\n") || content.length === 0) {
		return joined.endsWith("\n") ? joined : `${joined}${newline}`;
	}
	return joined;
}

function splitLines(content: string): string[] {
	if (content.length === 0) return [];
	const parts = content.split(/\r?\n/);
	if (content.endsWith("\n") || content.endsWith("\r\n")) parts.pop();
	return parts;
}

function headingLevel(line: string): number {
	const match = /^(#{1,6})\s+\S/.exec(line.trim());
	return match?.[1]?.length ?? 0;
}

function stripMd(path: string): string {
	const normalized = path.trim().replace(/\\/g, "/");
	return normalized.toLowerCase().endsWith(".md") ? normalized.slice(0, -3) : normalized;
}

export function wikiLabel(title: string): string {
	const cleaned = title.replace(/[\]|#\r\n]/g, " ").replace(/\s+/g, " ").trim();
	return cleaned || "Untitled";
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
