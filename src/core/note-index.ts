/**
 * Where each recording note lives, keyed by recording id.
 *
 * The plugin finds notes in the configured folder by reading their frontmatter. A note that was
 * moved out of that folder is found through this index instead of listing the whole vault. The
 * index is saved in the plugin data, kept current from Obsidian rename and delete events, and
 * every entry is checked against the note's own `heypocket_id` before it is trusted.
 */
export type NoteIndexData = Record<string, string>;

export class NoteIndex {
	private readonly paths = new Map<string, string>();
	private dirty = false;

	constructor(data?: unknown) {
		if (!data || typeof data !== "object" || Array.isArray(data)) return;
		for (const [id, path] of Object.entries(data as Record<string, unknown>)) {
			const cleanId = id.trim();
			if (cleanId && typeof path === "string" && path.trim()) this.paths.set(cleanId, path);
		}
	}

	get size(): number {
		return this.paths.size;
	}

	/** True when something changed since the last call to markSaved. */
	get needsSave(): boolean {
		return this.dirty;
	}

	markSaved(): void {
		this.dirty = false;
	}

	get(id: string): string | undefined {
		return this.paths.get(id.trim());
	}

	set(id: string, path: string): void {
		const cleanId = id.trim();
		if (!cleanId || !path) return;
		if (this.paths.get(cleanId) === path) return;
		this.paths.set(cleanId, path);
		this.dirty = true;
	}

	delete(id: string): void {
		if (this.paths.delete(id.trim())) this.dirty = true;
	}

	/** A file or folder was renamed or moved. Entries at or under the old path follow it. */
	rename(oldPath: string, newPath: string): void {
		for (const [id, path] of [...this.paths]) {
			if (path === oldPath) {
				this.paths.set(id, newPath);
				this.dirty = true;
			} else if (path.startsWith(oldPath + "/")) {
				this.paths.set(id, newPath + path.slice(oldPath.length));
				this.dirty = true;
			}
		}
	}

	/** A file or folder was deleted. Entries at or under that path are dropped. */
	removePath(deletedPath: string): void {
		for (const [id, path] of [...this.paths]) {
			if (path === deletedPath || path.startsWith(deletedPath + "/")) {
				this.paths.delete(id);
				this.dirty = true;
			}
		}
	}

	toJSON(): NoteIndexData {
		return Object.fromEntries([...this.paths].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
	}
}
