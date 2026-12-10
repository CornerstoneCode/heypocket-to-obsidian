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
		tags: mergeTagList(existingTags, pocketTagNames(recording)),
		id: recording.id,
		updated: recording.updated_at?.trim() || undefined,
	};
	const ownedRaw = renderOwnedBlocks(values, newline);
	const kept = blocks.filter((block) => block.key === null || !OWNED.has(block.key));
	const frontmatter = [...kept.map((block) => block.raw), ownedRaw]
		.filter((part) => part.trim().length > 0)
		.join(newline);
	const body = replaceManagedBlock(split.body, renderManagedBlock(recording, options), newline);
	return compose(frontmatter, body, newline);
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
