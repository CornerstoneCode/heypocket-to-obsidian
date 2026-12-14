/**
 * Custom note templates.
 *
 * A template is the Markdown body that goes inside the managed block of a
 * recording note. YAML frontmatter is always written by the plugin, so a
 * template never needs (or keeps) its own frontmatter. An empty template means
 * the built-in layout, so notes stay exactly as they were before templates.
 */

export const NOTE_TEMPLATE_PLACEHOLDERS = [
	"title",
	"date",
	"duration",
	"summary",
	"action_items",
	"people",
	"threads",
	"topics",
	"tags",
	"transcript",
] as const;

export type NoteTemplatePlaceholder = (typeof NOTE_TEMPLATE_PLACEHOLDERS)[number];

export type NoteTemplateValues = Record<NoteTemplatePlaceholder, string>;

/**
 * Starter template offered in settings. It mirrors the built-in layout without the transcript,
 * so choosing it never turns transcripts on. Add a Transcript section with {{transcript}} to
 * include one.
 */
export const STARTER_NOTE_TEMPLATE = [
	"# {{title}}",
	"",
	"Recorded {{date}} ({{duration}})",
	"",
	"People: {{people}}",
	"Threads: {{threads}}",
	"Tags: {{tags}}",
	"",
	"## Summary",
	"",
	"{{summary}}",
	"",
	"## Action items",
	"",
	"{{action_items}}",
].join("\n");

/** The heading the Action Items rollup and person hubs read open tasks from. */
const ACTION_ITEMS_HEADING = /^##[ \t]+Action items[ \t]*$/m;

/**
 * Problems worth showing next to a custom template, in plain language. An empty template has none.
 * The Action Items rollup and person hubs read open tasks under a "## Action items" heading, so a
 * template without that heading and the {{action_items}} placeholder leaves both empty.
 */
export function templateWarnings(template: string | undefined | null): string[] {
	if (!hasCustomTemplate(template)) return [];
	const warnings: string[] = [];
	const body = stripTemplateFrontmatter(template);
	const heading = ACTION_ITEMS_HEADING.test(body);
	const placeholder = templateUsesPlaceholder(template, "action_items");
	if (!heading || !placeholder) {
		const missing = [!heading ? '"## Action items"' : "", !placeholder ? "{{action_items}}" : ""].filter(Boolean).join(" and ");
		warnings.push(
			`This template is missing ${missing}. The Action Items rollup and person hubs read open tasks from a "## Action items" section with {{action_items}} under it, so they stay empty without it.`,
		);
	}
	const unknown = unknownTemplatePlaceholders(body);
	if (unknown.length > 0) {
		warnings.push(`Unknown placeholders are left as typed: ${unknown.map((name) => `{{${name}}}`).join(", ")}.`);
	}
	return warnings;
}

const PLACEHOLDER = /\{\{\s*([A-Za-z_]+)\s*\}\}/g;
const KNOWN = new Set<string>(NOTE_TEMPLATE_PLACEHOLDERS);

/** True when the template has any non-whitespace content once frontmatter is removed. */
export function hasCustomTemplate(template: string | undefined | null): template is string {
	if (typeof template !== "string") return false;
	return stripTemplateFrontmatter(template).trim().length > 0;
}

/** True when the template uses the placeholder, ignoring spacing and case inside the braces. */
export function templateUsesPlaceholder(template: string | undefined | null, name: NoteTemplatePlaceholder): boolean {
	if (!hasCustomTemplate(template)) return false;
	for (const match of template.matchAll(PLACEHOLDER)) {
		if ((match[1] ?? "").toLowerCase() === name) return true;
	}
	return false;
}

/** Placeholders in the template that this plugin does not know. They are left as typed. */
export function unknownTemplatePlaceholders(template: string): string[] {
	const unknown: string[] = [];
	for (const match of template.matchAll(PLACEHOLDER)) {
		const name = (match[1] ?? "").toLowerCase();
		if (!KNOWN.has(name) && !unknown.includes(name)) unknown.push(name);
	}
	return unknown;
}

/**
 * Fill placeholders in one pass, so a value that itself contains a placeholder
 * (for example a transcript that says {{summary}}) is never expanded again.
 * Unknown placeholders are left exactly as typed. Line endings become \n and
 * trailing blank lines are trimmed, so the output is stable across devices.
 */
export function renderNoteTemplate(template: string, values: NoteTemplateValues): string {
	const body = stripTemplateFrontmatter(template).replace(/\r\n?/g, "\n");
	const rendered = body.replace(PLACEHOLDER, (token, name: string) => {
		const key = name.toLowerCase();
		return KNOWN.has(key) ? values[key as NoteTemplatePlaceholder] : token;
	});
	return rendered.replace(/\s+$/, "").replace(/^\n+/, "");
}

/** Remove a leading YAML frontmatter block. The plugin owns frontmatter. */
export function stripTemplateFrontmatter(template: string): string {
	const match = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(template);
	return match ? template.slice(match[0].length) : template;
}

/**
 * Human-readable duration for seconds: 45s, 46m, 46m 5s, 1h 2m.
 * Seconds are dropped once a recording passes an hour. Unknown values render empty.
 */
export function formatDurationLabel(seconds: number | undefined | null): string {
	if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return "";
	const total = Math.round(seconds);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const secs = total % 60;
	if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
	if (minutes > 0) return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
	return `${secs}s`;
}
