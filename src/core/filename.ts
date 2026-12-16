const ILLEGAL_FILENAME_CHARS = new Set(["<", ">", ":", '"', "/", "\\", "|", "?", "*"]);
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_STEM_LENGTH = 120;

function isIllegalFilenameChar(char: string): boolean {
	const code = char.charCodeAt(0);
	if (code <= 31) return true;
	return ILLEGAL_FILENAME_CHARS.has(char);
}

export interface FilenameParts {
	title: string;
	iso?: string;
}

export interface UtcParts {
	yyyy: string;
	mm: string;
	dd: string;
	hh: string;
	min: string;
}

/** Remove characters that are illegal in Windows and Unix file names. */
export function sanitizeFilename(input: string): string {
	let name = "";
	for (const char of input.normalize("NFKC")) {
		name += isIllegalFilenameChar(char) ? " " : char;
	}
	name = name.replace(/\s+/g, " ").trim();
	name = name.replace(/[. ]+$/g, "").replace(/^\.+/g, "").trim();
	if (!name) return "Untitled";
	if (WINDOWS_RESERVED.test(name)) name = `_${name}`;
	if (name.length > MAX_STEM_LENGTH) {
		name = name.slice(0, MAX_STEM_LENGTH).replace(/[. ]+$/g, "").trim();
	}
	return name || "Untitled";
}

export function sanitizePathSegment(segment: string): string {
	const trimmed = segment.trim();
	if (!trimmed || trimmed === "." || trimmed === "..") return "";
	return sanitizeFilename(trimmed);
}

const ZONED_TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Date and time parts in your local time zone, or in timeZone when given. A timestamp with a zone,
 * such as Pocket's 2026-12-08T03:30:00Z, is converted, so an evening meeting in Chicago is filed
 * under its local date instead of the next UTC day. A timestamp without a zone is read as written.
 */
export function parseLocalParts(iso: string | undefined, timeZone?: string): LocalParts | undefined {
	if (!iso) return undefined;
	const trimmed = iso.trim();
	if (ZONED_TIMESTAMP.test(trimmed)) {
		const time = Date.parse(trimmed.replace(" ", "T"));
		if (Number.isFinite(time)) return zonedParts(new Date(time), timeZone);
	}
	const literal = parseUtcParts(trimmed);
	if (!literal) return undefined;
	const weekday = new Date(Date.UTC(Number(literal.yyyy), Number(literal.mm) - 1, Number(literal.dd))).getUTCDay();
	return { ...literal, weekday: WEEKDAYS[weekday] ?? "" };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface LocalParts extends UtcParts {
	/** Short English weekday, such as Tue. */
	weekday: string;
}

function zonedParts(date: Date, timeZone?: string): LocalParts {
	const format = new Intl.DateTimeFormat("en-US", {
		...(timeZone ? { timeZone } : {}),
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
		weekday: "short",
	});
	const parts: Record<string, string> = {};
	for (const part of format.formatToParts(date)) parts[part.type] = part.value;
	return {
		yyyy: parts["year"] ?? "0000",
		mm: parts["month"] ?? "00",
		dd: parts["day"] ?? "00",
		hh: (parts["hour"] ?? "00") === "24" ? "00" : parts["hour"] ?? "00",
		min: parts["minute"] ?? "00",
		weekday: parts["weekday"] ?? "",
	};
}

/** The literal date and time written in a timestamp, without any time zone conversion. */
export function parseUtcParts(iso: string | undefined): UtcParts | undefined {
	if (!iso) return undefined;
	const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso.trim());
	if (!match) return undefined;
	return {
		yyyy: match[1] ?? "0000",
		mm: match[2] ?? "00",
		dd: match[3] ?? "00",
		hh: match[4] ?? "00",
		min: match[5] ?? "00",
	};
}

/**
 * Render a file stem from a pattern. Supported tokens: YYYY, MM, DD, HH, mm, Title.
 * HH and mm are the local time of the recording. The result is sanitized.
 */
export function renderFilename(pattern: string, parts: FilenameParts): string {
	const dt = parseLocalParts(parts.iso);
	const title = sanitizeFilename(parts.title || "Untitled");
	let result = pattern.trim() || "YYYY-MM-DD Title";
	const tokens: Record<string, string> = dt
		? { YYYY: dt.yyyy, MM: dt.mm, DD: dt.dd, HH: dt.hh, mm: dt.min }
		: { YYYY: "undated", MM: "00", DD: "00", HH: "00", mm: "00" };
	result = result.replace(/YYYY|MM|DD|HH|mm/g, (token) => tokens[token] ?? token);
	result = result.replaceAll("Title", title);
	return sanitizeFilename(result);
}

/** Join a vault folder and file stem into a forward-slash path ending in .md. */
export function notePath(folder: string, filename: string): string {
	const segments = folder.split(/[\\/]+/).map(sanitizePathSegment).filter((segment) => segment.length > 0);
	const stem = filename.toLowerCase().endsWith(".md") ? filename.slice(0, -3) : filename;
	const safeStem = sanitizeFilename(stem);
	return [...segments, `${safeStem}.md`].join("/");
}

export interface NotePathParts {
	title: string;
	iso?: string;
	id: string;
}

const NOTE_PATH_TOKEN = /\{\{\s*(year|month|day|date|title|id|hour|minute)\s*\}\}/gi;

/**
 * Turn an older filename pattern into a note path template.
 * `YYYY-MM-DD Title` becomes `{{date}} {{title}}`.
 */
export function filenamePatternToTemplate(pattern: string): string {
	const trimmed = pattern.trim();
	if (!trimmed || trimmed === "YYYY-MM-DD Title") return "{{date}} {{title}}";
	return trimmed
		.replaceAll("YYYY-MM-DD", "{{date}}")
		.replaceAll("YYYY", "{{year}}")
		.replaceAll("DD", "{{day}}")
		.replaceAll("HH", "{{hour}}")
		.replaceAll("mm", "{{minute}}")
		.replaceAll("MM", "{{month}}")
		.replaceAll("Title", "{{title}}");
}

/**
 * Path inside the notes folder. Slashes in the template are folders.
 * Token values are sanitized before they are joined, so a title cannot add a folder.
 */
export function renderNotePathTemplate(folder: string, template: string, parts: NotePathParts): string {
	const dt = parseLocalParts(parts.iso);
	const date = dt ? `${dt.yyyy}-${dt.mm}-${dt.dd}` : "undated";
	const values: Record<string, string> = {
		year: dt?.yyyy ?? "undated",
		month: dt?.mm ?? "00",
		day: dt?.dd ?? "00",
		date,
		hour: dt?.hh ?? "00",
		minute: dt?.min ?? "00",
		title: sanitizeFilename(parts.title.trim() || "Untitled"),
		id: sanitizeFilename(parts.id.trim() || "id"),
	};
	const pattern = template.trim() || "{{date}} {{title}}";
	const rendered = pattern.replace(NOTE_PATH_TOKEN, (_token, name: string) => values[name.toLowerCase()] ?? "");
	const relative = rendered.split(/[\\/]+/).map(sanitizePathSegment).filter((segment) => segment.length > 0);
	const stem = relative.pop() ?? "Untitled";
	const folderPath = [...splitPath(folder), ...relative].join("/");
	return notePath(folderPath, stem);
}

/**
 * Clean a user-entered vault path. The last segment keeps `.md` or `.base`.
 * `..` segments are dropped.
 */
export function sanitizeVaultFilePath(path: string, fallback: string): string {
	const raw = (path.trim() || fallback).replace(/\\/g, "/");
	const segments = raw
		.split("/")
		.map((segment) => segment.trim())
		.filter((segment) => segment.length > 0 && segment !== "." && segment !== "..");
	if (segments.length === 0) return fallback;
	const file = segments.pop() ?? "note.md";
	const dot = file.lastIndexOf(".");
	const extension = dot > 0 ? file.slice(dot).toLowerCase() : ".md";
	const stem = dot > 0 ? file.slice(0, dot) : file;
	const safeExtension = extension === ".md" || extension === ".base" ? extension : ".md";
	const folders = segments.map(sanitizePathSegment).filter((segment) => segment.length > 0);
	return [...folders, `${sanitizeFilename(stem)}${safeExtension}`].join("/");
}

/** Join a folder and a file name, keeping the file's extension. */
export function joinVaultPath(folder: string, filename: string): string {
	const segments = splitPath(folder);
	const file = filename.trim().replace(/\\/g, "/").split("/").filter((segment) => segment.length > 0).pop() ?? "note.md";
	const dot = file.lastIndexOf(".");
	const extension = dot > 0 ? file.slice(dot) : "";
	const stem = extension ? file.slice(0, dot) : file;
	const safeStem = sanitizeFilename(stem);
	const safeExtension = extension.replace(/[^\w.]/g, "") || "";
	return [...segments, `${safeStem}${safeExtension}`].join("/");
}

/**
 * Pick a path that is not already taken. The suffix is added to the file name, not the folders.
 */
export function allocateRenderedPath(path: string, id: string, isTaken: (path: string) => boolean): string {
	if (!isTaken(path)) return path;
	const slug = sanitizeFilename(id).slice(0, 24) || "id";
	const md = path.toLowerCase().endsWith(".md");
	const stemPath = md ? path.slice(0, -3) : path;
	for (let attempt = 1; attempt < 100; attempt++) {
		const suffix = attempt === 1 ? slug : `${slug}-${attempt}`;
		const candidate = `${stemPath}-${suffix}${md ? ".md" : ""}`;
		if (!isTaken(candidate)) return candidate;
	}
	return `${stemPath}-${slug}-extra${md ? ".md" : ""}`;
}

function splitPath(folder: string): string[] {
	return folder.split(/[\\/]+/).map(sanitizePathSegment).filter((segment) => segment.length > 0);
}

/**
 * Pick a path that is not already taken. The first collision appends a short id.
 * Later collisions add a counter.
 */
export function allocatePath(
	folder: string,
	filename: string,
	id: string,
	isTaken: (path: string) => boolean,
): string {
	const base = notePath(folder, filename);
	if (!isTaken(base)) return base;
	const slug = sanitizeFilename(id).slice(0, 24) || "id";
	for (let attempt = 1; attempt < 100; attempt++) {
		const suffix = attempt === 1 ? slug : `${slug}-${attempt}`;
		const candidate = notePath(folder, `${filename}-${suffix}`);
		if (!isTaken(candidate)) return candidate;
	}
	return notePath(folder, `${filename}-${slug}-extra`);
}
