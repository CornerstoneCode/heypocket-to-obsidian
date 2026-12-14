/**
 * Structured parts of a HeyPocket summary. Templates add sections such as "Decision Log" and
 * "Open Questions". Those headings are noise as topics, but their items are exactly what you look
 * for later, so they feed the Decisions note and the open questions in the action items rollup.
 */

const MAX_ITEMS_PER_SECTION = 12;
const MAX_ITEM_LENGTH = 240;

const DECISION_HEADINGS = [
	/^(?:key |final |main )?decisions?(?: log| made| and agreements| reached| summary)?$/,
	/^agreements?(?: reached)?$/,
	/^(?:what was )?decided$/,
	/^outcomes? and decisions$/,
];

const QUESTION_HEADINGS = [
	/^(?:open|outstanding|unresolved|remaining|pending|unanswered) (?:questions?|issues?|items?)$/,
	/^questions?(?: to resolve| to answer| and concerns| raised)?$/,
	/^parking lot$/,
	/^(?:questions? and )?open issues$/,
];

const EMPTY_ITEM = /^(?:none|n\/?a|nothing|no (?:decisions?|questions?|open questions?|items?)(?: (?:were )?(?:made|recorded|raised|noted))?)\.?$/i;

/** Items under the decision sections of a summary, in order. */
export function extractDecisions(summaryMarkdown: string): string[] {
	return sectionItems(summaryMarkdown, DECISION_HEADINGS);
}

/** Items under the open question sections of a summary, in order. */
export function extractOpenQuestions(summaryMarkdown: string): string[] {
	return sectionItems(summaryMarkdown, QUESTION_HEADINGS);
}

/**
 * A readable meeting type from the summary template HeyPocket used, such as "Project team meeting"
 * for it_project_team_meeting. Automatic detection and unknown values give an empty string.
 */
export function meetingTypeLabel(themeId: string | null | undefined): string {
	const raw = (themeId ?? "").trim().toLowerCase();
	if (!raw || raw === "auto_detect" || raw === "auto" || raw === "default") return "";
	const known: Record<string, string> = {
		it_technical_meeting: "Technical meeting",
		it_project_team_meeting: "Project team meeting",
		sales_discovery_call: "Sales discovery call",
		interview_job_interview: "Job interview",
	};
	if (known[raw]) return known[raw] ?? "";
	const words = raw.split(/[_\s-]+/).filter((word) => word.length > 0);
	// Pocket theme ids start with a category, such as it_ or interview_. Drop it when a
	// later word repeats it or when the rest still reads as a meeting type.
	const trimmed = words.length > 2 ? words.slice(1) : words;
	const unique = trimmed.filter((word, index) => trimmed.indexOf(word) === index);
	const text = unique.join(" ");
	return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

function headingKey(text: string): string {
	return text
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/[^a-z0-9\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function sectionItems(markdown: string, headings: readonly RegExp[]): string[] {
	const items: string[] = [];
	const seen = new Set<string>();
	let level = 0;
	let fence = false;
	let paragraph: string[] = [];
	const flush = (): void => {
		if (paragraph.length === 0) return;
		push(paragraph.join(" "));
		paragraph = [];
	};
	const push = (raw: string): void => {
		const text = cleanItem(raw);
		if (!text || EMPTY_ITEM.test(text)) return;
		const key = text.toLowerCase();
		if (seen.has(key) || items.length >= MAX_ITEMS_PER_SECTION * 4) return;
		seen.add(key);
		items.push(text);
	};
	for (const line of markdown.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (/^(?:`{3}|~~~)/.test(trimmed)) {
			fence = !fence;
			continue;
		}
		if (fence) continue;
		const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(trimmed);
		const bold = heading ? null : /^\*\*([^*]+?):?\*\*:?\s*$/.exec(trimmed);
		if (heading || bold) {
			flush();
			const depth = heading ? (heading[1] ?? "").length : 7;
			const key = headingKey((heading?.[2] ?? bold?.[1] ?? "").replace(/[*_`]/g, ""));
			if (headings.some((pattern) => pattern.test(key))) {
				level = depth;
				continue;
			}
			if (level > 0 && depth <= level) level = 0;
			continue;
		}
		if (level === 0) continue;
		if (!trimmed) {
			flush();
			continue;
		}
		const bullet = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(trimmed);
		if (bullet) {
			flush();
			push(bullet[1] ?? "");
			continue;
		}
		paragraph.push(trimmed);
	}
	flush();
	return items.slice(0, MAX_ITEMS_PER_SECTION);
}

function cleanItem(raw: string): string {
	const text = raw
		.replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
		.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
		.replace(/\[\[([^\]]+)\]\]/g, "$1")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/[*_`]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (text.length <= MAX_ITEM_LENGTH) return text;
	const cut = text.slice(0, MAX_ITEM_LENGTH);
	const space = cut.lastIndexOf(" ");
	return `${(space > 80 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}...`;
}
