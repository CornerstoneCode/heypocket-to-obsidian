import {
	MANAGED_BLOCK_END,
	MANAGED_BLOCK_START,
	OWNED_FRONTMATTER_KEYS,
	type OwnedFrontmatterKey,
	type Recording,
} from "./types";
import {
	mergeTagList,
	pocketTagNames,
	recordingDate,
	recordingMeetingType,
	recordingTitle,
	renderFrontmatter,
	renderManagedBlock,
	type FrontmatterValues,
	type NoteRenderOptions,
} from "./note";

const OWNED = new Set<string>(OWNED_FRONTMATTER_KEYS);

interface FrontmatterBlock {
	key: string | null;
	raw: string;
}

/**
 * Replace plugin-owned frontmatter keys and the managed block.
 * Text outside the managed block, including frontmatter keys this plugin does
 * not own, is kept as it was.
 */
export function mergeNote(existing: string, recording: Recording, options: NoteRenderOptions): string {
	const split = splitFrontmatter(existing);
	const newline = split.newline;
	const blocks = split.frontmatter === null ? [] : parseBlocks(split.frontmatter, newline);
	const existingTags = readExistingTags(blocks);
	const values: FrontmatterValues = {
		title: recordingTitle(recording),
		date: recordingDate(recording),
		duration: finiteDuration(recording.duration),
		meetingType: recordingMeetingType(recording) || undefined,
		tags: mergeTagList(existingTags, pocketTagNames(recording)),
		id: recording.id,
		updated: recording.updated_at?.trim() || undefined,
	};
	const ownedRaw = renderOwnedBlocks(values, newline);
	const kept = blocks.filter((block) => block.key === null || !OWNED.has(block.key));
	const frontmatter = [...kept.map((block) => block.raw), ownedRaw]
		.filter((part) => part.trim().length > 0)
		.join(newline);
	const completed = collectCompletedTasks(managedInner(split.body) ?? "");
	const block = applyCompletedTasks(renderManagedBlock(recording, options), completed);
	const body = replaceManagedBlock(split.body, block, newline);
	return compose(frontmatter, body, newline);
}

/**
 * Replace the frontmatter keys in ownedKeys with the lines ownedLines returns, and the managed block
 * with block when one is given. Keys you added and text outside the managed block stay as they were,
 * and a task you checked stays checked.
 */
export function mergeOwned(
	existing: string,
	ownedKeys: readonly string[],
	ownedLines: (existingTags: string[]) => string[],
	block?: string,
): string {
	const split = splitFrontmatter(existing);
	const newline = split.newline;
	const blocks = split.frontmatter === null ? [] : parseBlocks(split.frontmatter, newline);
	const owned = new Set(ownedKeys);
	const kept = blocks.filter((item) => item.key === null || !owned.has(item.key));
	const frontmatter = [...kept.map((item) => item.raw), ownedLines(readExistingTags(blocks)).join(newline)]
		.filter((part) => part.trim().length > 0)
		.join(newline);
	let body = split.body;
	if (block !== undefined) {
		const completed = collectCompletedTasks(managedInner(split.body) ?? "");
		body = replaceManagedBlock(split.body, applyCompletedTasks(block, completed), newline);
	}
	return compose(frontmatter, body, newline);
}

const CHECKED_TASK = /^\s*[-*+]\s+\[[xX]\]\s+(.+?)\s*$/;
const OPEN_TASK_LINE = /^(\s*[-*+]\s+)\[ \](\s+)(.+?)\s*$/;

function taskKey(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/**
 * The task text without its trailing details: the Tasks due date and the parenthesized
 * assignee, due date, and status. Lets a checked task stay checked when only its assignee
 * label changes, such as "me" becoming your name.
 */
export function taskTitleKey(text: string): string {
	return taskKey(text)
		.replace(/\s*\u{1F4C5}\s*\d{4}-\d{2}-\d{2}\s*$/u, "")
		.replace(/\s*\([^()]*\)\s*$/, "")
		.trim();
}


/** Text of every checked task (`- [x]`) in the markdown, with spacing collapsed. */
export function collectCompletedTasks(markdown: string): Set<string> {
	const done = new Set<string>();
	for (const line of markdown.split(/\r?\n/)) {
		const match = CHECKED_TASK.exec(line);
		const text = match?.[1];
		if (text) done.add(taskKey(text));
	}
	return done;
}

/**
 * Keep tasks the user checked off in Obsidian. An open task in the new block
 * whose text matches a task that was checked before is written as checked.
 * Pocket can still close a task, but a sync never reopens one.
 */
export function applyCompletedTasks(block: string, completed: ReadonlySet<string>): string {
	if (completed.size === 0) return block;
	const titles = new Set([...completed].map(taskTitleKey).filter((title) => title.length > 0));
	return block
		.split("\n")
		.map((line) => {
			const match = OPEN_TASK_LINE.exec(line);
			const text = match?.[3] ?? "";
			if (!match || !(completed.has(taskKey(text)) || titles.has(taskTitleKey(text)))) return line;
			return `${match[1] ?? ""}[x]${match[2] ?? " "}${match[3] ?? ""}`;
		})
		.join("\n");
}

/** Inner text of the managed block, or null when the note has none. */
export function managedInner(body: string): string | null {
	const start = body.indexOf(MANAGED_BLOCK_START);
	if (start === -1) return null;
	const end = body.indexOf(MANAGED_BLOCK_END, start + MANAGED_BLOCK_START.length);
	if (end === -1) return null;
	return body.slice(start + MANAGED_BLOCK_START.length, end);
}

/**
 * True when a write would change the file. Skipping identical writes keeps the
 * file's modified time, so Obsidian Sync, iCloud, and other sync services see
 * no change and never create a conflict copy for a no-op sync.
 */
export function noteNeedsWrite(current: string, next: string): boolean {
	return current !== next;
}

export interface NoteIdentity {
	heypocketId: string;
	heypocketUpdated: string | null;
}

/**
 * Read `heypocket_id` and `heypocket_updated` straight from note text.
 * Used when Obsidian has not indexed a file yet, for example a note that
 * another device just delivered through Obsidian Sync or iCloud.
 */
export function readNoteIdentity(content: string): NoteIdentity | null {
	const split = splitFrontmatter(content);
	if (split.frontmatter === null) return null;
	const blocks = parseBlocks(split.frontmatter, split.newline);
	const scalar = (key: string): string | null => {
		const block = blocks.find((item) => item.key === key);
		if (!block) return null;
		const first = block.raw.split(/\r?\n/)[0] ?? "";
		const value = parseLooseScalar(first.slice(key.length + 1));
		return value.trim() ? value.trim() : null;
	};
	const id = scalar("heypocket_id");
	if (!id) return null;
	return { heypocketId: id, heypocketUpdated: scalar("heypocket_updated") };
}

export function splitFrontmatter(content: string): { frontmatter: string | null; body: string; newline: "\n" | "\r\n" } {
	const newline = content.includes("\r\n") ? "\r\n" : "\n";
	if (!content.startsWith("---\n") && !content.startsWith("---\r\n")) {
		return { frontmatter: null, body: content, newline };
	}
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
	if (!match) return { frontmatter: null, body: content, newline };
	return {
		frontmatter: match[1] ?? "",
		body: content.slice(match[0].length),
		newline,
	};
}

function parseBlocks(frontmatter: string, newline: "\n" | "\r\n"): FrontmatterBlock[] {
	const lines = frontmatter.split(/\r?\n/);
	const blocks: { key: string | null; lines: string[] }[] = [];
	let current: { key: string | null; lines: string[] } | null = null;
	for (const line of lines) {
		const keyMatch = /^([A-Za-z0-9_]+):/.exec(line);
		if (keyMatch?.[1] && !/^\s/.test(line)) {
			if (current) blocks.push(current);
			current = { key: keyMatch[1], lines: [line] };
		} else if (!current) {
			current = { key: null, lines: [line] };
		} else {
			current.lines.push(line);
		}
	}
	if (current) blocks.push(current);
	return blocks.map((block) => ({ key: block.key, raw: block.lines.join(newline) }));
}

function readExistingTags(blocks: FrontmatterBlock[]): string[] {
	const tagsBlock = blocks.find((block) => block.key === "tags");
	if (!tagsBlock) return [];
	return readTagBlock(tagsBlock.raw);
}

export function readTagBlock(raw: string): string[] {
	const lines = raw.split(/\r?\n/);
	const first = lines[0] ?? "";
	const inline = /^tags:\s*(.*)$/.exec(first);
	if (!inline) return [];
	const rest = (inline[1] ?? "").trim();
	if (rest.startsWith("[") && rest.endsWith("]")) {
		const inner = rest.slice(1, -1).trim();
		if (!inner) return [];
		return inner
			.split(",")
			.map((item) => parseLooseScalar(item))
			.filter((item) => item.length > 0);
	}
	if (rest) return [parseLooseScalar(rest)].filter((item) => item.length > 0);
	const tags: string[] = [];
	for (const line of lines.slice(1)) {
		const item = /^\s*-\s*(.*)$/.exec(line);
		if (!item) continue;
		const value = parseLooseScalar(item[1] ?? "");
		if (value) tags.push(value);
	}
	return tags;
}

function parseLooseScalar(input: string): string {
	const trimmed = input.trim();
	if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
		try {
			const parsed: unknown = JSON.parse(trimmed);
			return typeof parsed === "string" ? parsed : trimmed.slice(1, -1);
		} catch {
			return trimmed.slice(1, -1);
		}
	}
	if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
		return trimmed.slice(1, -1).replace(/''/g, "'");
	}
	return trimmed;
}

function renderOwnedBlocks(values: FrontmatterValues, newline: "\n" | "\r\n"): string {
	const rendered = renderFrontmatter(values);
	const inner = rendered.replace(/^---\n/, "").replace(/\n---$/, "");
	if (newline === "\n") return inner;
	return inner.replace(/\n/g, "\r\n");
}

function replaceManagedBlock(body: string, block: string, newline: "\n" | "\r\n"): string {
	const rendered = newline === "\r\n" ? block.replace(/\n/g, "\r\n") : block;
	const start = body.indexOf(MANAGED_BLOCK_START);
	const end = start === -1 ? -1 : body.indexOf(MANAGED_BLOCK_END, start + MANAGED_BLOCK_START.length);
	if (start !== -1 && end !== -1) {
		const after = end + MANAGED_BLOCK_END.length;
		return body.slice(0, start) + rendered + body.slice(after);
	}
	if (body.trim().length === 0) {
		return `${rendered}${newline}`;
	}
	const trimmedStart = body.replace(/^\r?\n/, "");
	return `${rendered}${newline}${newline}${trimmedStart}`;
}

function compose(frontmatter: string, body: string, newline: "\n" | "\r\n"): string {
	let result = `---${newline}${frontmatter}${newline}---${newline}${body}`;
	if (!result.endsWith("\n")) result += newline;
	return result;
}

function finiteDuration(duration: number | undefined): number | undefined {
	if (typeof duration !== "number" || !Number.isFinite(duration)) return undefined;
	return duration;
}

export function isOwnedFrontmatterKey(key: string): key is OwnedFrontmatterKey {
	return OWNED.has(key);
}
