/**
 * Body of one changelog version, without the heading.
 * Headings look like `## 1.2.0` or `## [1.2.0] - 2026-12-11`.
 * Returns null when that version is missing or empty.
 */
export function extractChangelogSection(markdown: string, version: string): string | null {
	const wanted = version.trim();
	if (!wanted) return null;
	const escaped = escapeRegExp(wanted);
	const heading = new RegExp(
		`^##[ \\t]+(?:\\[${escaped}\\]|${escaped})(?:[ \\t]+-[ \\t]+[^\\n]*)?\\n`,
		"m",
	);
	const match = heading.exec(markdown);
	if (!match || match.index === undefined) return null;
	const rest = markdown.slice(match.index + match[0].length);
	const next = /^#{1,2}\s+\S/m.exec(rest);
	const body = (next ? rest.slice(0, next.index) : rest).trim();
	return body.length > 0 ? body : null;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
