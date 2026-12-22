import { ALL_DATA_FOLDER, MEETINGS_FOLDER, PEOPLE_FOLDER, PROJECTS_FOLDER, SERIES_FOLDER } from "./structured";

export interface GraphColor {
	a: number;
	rgb: number;
}

export interface GraphColorGroup {
	query: string;
	color: GraphColor;
}

export interface GraphColorMergeResult {
	config: Record<string, unknown>;
	added: number;
	updated: number;
}

function cleanRoot(root: string): string {
	return root.replace(/^\/+|\/+$/g, "").trim() || "HeyPocket";
}

function quoteQuery(value: string): string {
	return value.replace(/"/g, '\\"');
}

/**
 * Recommended Obsidian Graph View color groups for the 1.6.0 visual workspace:
 * Projects (green), Series (yellow), People (purple), Meetings (muted grey), Action Items (blue).
 */
export function buildHeyPocketGraphColorGroups(root: string): GraphColorGroup[] {
	const base = `${cleanRoot(root)}/${ALL_DATA_FOLDER}`;
	return [
		{ query: `path:"${quoteQuery(`${base}/${PROJECTS_FOLDER}`)}"`, color: { a: 1, rgb: 4906624 } },
		{ query: `path:"${quoteQuery(`${base}/${SERIES_FOLDER}`)}"`, color: { a: 1, rgb: 16498468 } },
		{ query: `path:"${quoteQuery(`${base}/${PEOPLE_FOLDER}`)}"`, color: { a: 1, rgb: 10980346 } },
		{ query: `path:"${quoteQuery(`${base}/${MEETINGS_FOLDER}`)}"`, color: { a: 1, rgb: 7041664 } },
		{ query: 'file:"HeyPocket Action Items"', color: { a: 1, rgb: 3986687 } },
	];
}

function isColorGroup(value: unknown): value is GraphColorGroup {
	if (!value || typeof value !== "object") return false;
	const group = value as { query?: unknown; color?: { a?: unknown; rgb?: unknown } };
	return (
		typeof group.query === "string" &&
		Boolean(group.color) &&
		typeof group.color?.a === "number" &&
		typeof group.color?.rgb === "number"
	);
}

/**
 * Merge HeyPocket color groups into an existing Obsidian graph.json object without wiping or
 * overwriting any existing user settings or user-defined color groups.
 */
export function mergeGraphColorGroups(existing: unknown, root: string): GraphColorMergeResult {
	const base: Record<string, unknown> =
		existing && typeof existing === "object" && !Array.isArray(existing)
			? { ...(existing as Record<string, unknown>) }
			: {};
	const currentGroups = Array.isArray(base["colorGroups"])
		? (base["colorGroups"] as unknown[]).map((item) =>
				item && typeof item === "object" ? { ...(item as Record<string, unknown>) } : item,
			)
		: [];
	const desired = buildHeyPocketGraphColorGroups(root);
	let added = 0;
	let updated = 0;

	for (const target of desired) {
		const index = currentGroups.findIndex((item) => isColorGroup(item) && item.query === target.query);
		if (index === -1) {
			currentGroups.push({ query: target.query, color: { ...target.color } });
			added += 1;
		} else {
			const existingGroup = currentGroups[index] as GraphColorGroup;
			if (existingGroup.color.rgb !== target.color.rgb || existingGroup.color.a !== target.color.a) {
				currentGroups[index] = { query: target.query, color: { ...target.color } };
				updated += 1;
			}
		}
	}

	base["colorGroups"] = currentGroups;
	return { config: base, added, updated };
}
