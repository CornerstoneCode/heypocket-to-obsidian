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
 * HH and mm are the UTC time from the recording timestamp. The result is sanitized.
 */
export function renderFilename(pattern: string, parts: FilenameParts): string {
	const dt = parseUtcParts(parts.iso);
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
