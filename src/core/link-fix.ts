/**
 * Rewriting links to notes that moved. Used when switching layouts, so a link you wrote to a
 * meeting note keeps pointing at it without Obsidian asking about every single move.
 */

export interface LinkFix {
	/** Offsets of the link in the note, as the metadata cache reported them before the move. */
	start: number;
	end: number;
	/** The link exactly as written. A link that no longer matches is left alone. */
	original: string;
	/** Where the linked note is now. */
	newPath: string;
	/** Heading or block reference, with its leading #, or empty. */
	subpath: string;
}

const WIKI = /^(!?)\[\[([^\]|]*?)(?:\|([^\]]*))?\]\]$/;
const MARKDOWN = /^(!?)\[([^\]]*)\]\(([^)]*)\)$/;

/** The same link pointing at newPath. The text you see stays the same. Null when the link is not recognized. */
export function rewriteLink(original: string, newPath: string, subpath: string): string | null {
	const wiki = WIKI.exec(original);
	if (wiki) {
		const embed = wiki[1] ?? "";
		const typed = (wiki[2] ?? "").trim();
		const target = newPath.toLowerCase().endsWith(".md") ? newPath.slice(0, -3) : newPath;
		let alias = wiki[3];
		if (alias === undefined && !embed) {
			const hash = typed.indexOf("#");
			const name = (hash === -1 ? typed : typed.slice(0, hash)).replace(/\.md$/i, "");
			const shown = name.split("/").pop() ?? name;
			alias = hash === -1 ? shown : `${shown} > ${typed.slice(hash + 1).replace(/^\^/, "")}`;
		}
		return `${embed}[[${target}${subpath}${alias !== undefined ? "|" + alias : ""}]]`;
	}
	const markdown = MARKDOWN.exec(original);
	if (markdown) {
		return `${markdown[1] ?? ""}[${markdown[2] ?? ""}](${encodeURI(newPath)}${subpath ? encodeURI(subpath) : ""})`;
	}
	return null;
}

/** Apply fixes from the end of the note backwards, so earlier offsets stay right. */
export function applyLinkFixes(text: string, fixes: readonly LinkFix[]): string {
	let result = text;
	for (const fix of [...fixes].sort((a, b) => b.start - a.start)) {
		if (result.slice(fix.start, fix.end) !== fix.original) continue;
		const next = rewriteLink(fix.original, fix.newPath, fix.subpath);
		if (next === null) continue;
		result = result.slice(0, fix.start) + next + result.slice(fix.end);
	}
	return result;
}
