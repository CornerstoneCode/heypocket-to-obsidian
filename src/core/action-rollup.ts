import { extractOpenQuestions } from "./sections";
import { MANAGED_BLOCK_END, MANAGED_BLOCK_START } from "./types";
import { wikiLabel } from "./daily-note";

export interface ActionRollupNote {
	path: string;
	title: string;
	/** `YYYY-MM-DD`, or null when the note has no date. */
	date: string | null;
	openItems: string[];
	/** Open questions from the summary, listed under the meeting's items. */
	openQuestions?: string[];
}

const OPEN_TASK = /^\s*-\s+\[ \]\s+(.+)$/;
const DONE_TASK = /^\s*-\s+\[[xX]\]\s+(.+)$/;
const ACTION_HEADING = /^##\s+Action items\s*$/;

/** Open checklist lines from the managed Action items section. */
export function extractOpenActionItems(markdown: string): string[] {
	return actionItemLines(markdown, OPEN_TASK);
}

/** Checklist lines you checked off in the managed Action items section. */
export function extractCheckedActionItems(markdown: string): string[] {
	return actionItemLines(markdown, DONE_TASK);
}

/**
 * Drops items that are checked off in the note. Pocket can still report an item as open after
 * you check it off in Obsidian, and the note is what you see, so hubs follow the note.
 */
export function withoutCheckedActionItems(items: readonly string[], noteMarkdown: string): string[] {
	const checked = new Set(extractCheckedActionItems(noteMarkdown).map(taskKey));
	if (checked.size === 0) return [...items];
	return items.filter((item) => !checked.has(taskKey(item)));
}

function taskKey(text: string): string {
	return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function actionItemLines(markdown: string, task: RegExp): string[] {
	const block = managedBlock(markdown);
	if (!block) return [];
	const lines = block.split(/\r?\n/);
	let inItems = false;
	const items: string[] = [];
	for (const line of lines) {
		if (ACTION_HEADING.test(line.trim())) {
			inItems = true;
			continue;
		}
		if (inItems && /^##\s+\S/.test(line.trim())) break;
		if (!inItems) continue;
		const match = task.exec(line);
		const text = match?.[1]?.trim();
		if (text) items.push(text);
	}
	return items;
}

/**
 * Open action items grouped by recording, newest date first.
 * The whole note is replaced on each rebuild.
 */
export function renderActionItemsRollup(notes: readonly ActionRollupNote[]): string {
	const groups = notes
		.filter((note) => note.openItems.length > 0 || (note.openQuestions ?? []).length > 0)
		.slice()
		.sort(compareNewestFirst);
	if (groups.length === 0) {
		return "# HeyPocket action items\n\nNo open action items.\n";
	}
	const lines = ["# HeyPocket action items", ""];
	for (const group of groups) {
		const target = stripMd(group.path);
		lines.push(`## [[${target}|${wikiLabel(group.title)}]]`, "");
		for (const item of group.openItems) lines.push(`- [ ] ${item}`);
		const questions = group.openQuestions ?? [];
		if (questions.length > 0) {
			if (group.openItems.length > 0) lines.push("");
			lines.push("Open questions:", "");
			for (const question of questions) lines.push(`- ${question}`);
		}
		lines.push("");
	}
	return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

/** Open questions from the Summary section of a recording note's managed block. */
export function extractNoteOpenQuestions(markdown: string): string[] {
	const block = managedBlock(markdown);
	if (!block) return [];
	const lines = block.split(/\r?\n/);
	const start = lines.findIndex((line) => /^##\s+Summary\s*$/.test(line.trim()));
	if (start === -1) return [];
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((line) => /^##\s+\S/.test(line.trim()));
	return extractOpenQuestions((end === -1 ? rest : rest.slice(0, end)).join("\n"));
}

function compareNewestFirst(a: ActionRollupNote, b: ActionRollupNote): number {
	if (a.date && b.date && a.date !== b.date) return b.date.localeCompare(a.date);
	if (a.date && !b.date) return -1;
	if (!a.date && b.date) return 1;
	const title = a.title.localeCompare(b.title);
	if (title !== 0) return title;
	return a.path.localeCompare(b.path);
}

function managedBlock(markdown: string): string | null {
	const start = markdown.indexOf(MANAGED_BLOCK_START);
	if (start === -1) return null;
	const end = markdown.indexOf(MANAGED_BLOCK_END, start + MANAGED_BLOCK_START.length);
	if (end === -1) return null;
	return markdown.slice(start + MANAGED_BLOCK_START.length, end);
}

function stripMd(path: string): string {
	const normalized = path.trim().replace(/\\/g, "/");
	return normalized.toLowerCase().endsWith(".md") ? normalized.slice(0, -3) : normalized;
}
