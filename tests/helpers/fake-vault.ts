import { TFile, TFolder, type App } from "obsidian";

export interface FakeVault {
	files: Map<string, string>;
	writes: { op: string; path: string }[];
	trashed: string[];
	app(): App;
}

function fileId(content: string, key = "heypocket_id"): string {
	const match = new RegExp("^" + key + ":\\s*(.+)$", "m").exec(content);
	const raw = match?.[1]?.trim() ?? "";
	if (raw.startsWith('"')) {
		try {
			const parsed: unknown = JSON.parse(raw);
			return typeof parsed === "string" ? parsed : "";
		} catch {
			return "";
		}
	}
	return raw;
}

function vaultFile(path: string): TFile {
	const file = new TFile();
	(file as unknown as { path: string }).path = path;
	(file as unknown as { basename: string }).basename = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
	(file as unknown as { name: string }).name = path.slice(path.lastIndexOf("/") + 1);
	return file;
}

function linkRefs(content: string): { link: string; original: string; position: { start: { offset: number }; end: { offset: number } } }[] {
	const refs: { link: string; original: string; position: { start: { offset: number }; end: { offset: number } } }[] = [];
	for (const match of content.matchAll(/!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
		const start = match.index ?? 0;
		refs.push({ link: (match[1] ?? "").trim(), original: match[0], position: { start: { offset: start }, end: { offset: start + match[0].length } } });
	}
	return refs;
}

export function fakeVault(initial: Record<string, string> = {}): FakeVault {
	const files = new Map(Object.entries(initial));
	const writes: { op: string; path: string }[] = [];
	const trashed: string[] = [];
	const app = (): App => {
		const objects = new Map<string, TFile>();
		const syncObjects = () => {
			for (const path of files.keys()) if (!objects.has(path)) objects.set(path, vaultFile(path));
			for (const path of [...objects.keys()]) if (!files.has(path)) objects.delete(path);
		};
		const buildFolders = () => {
			syncObjects();
			const folders = new Map<string, TFolder>();
			const folderAt = (path: string): TFolder => {
				const known = folders.get(path);
				if (known) return known;
				const created = new TFolder();
				(created as unknown as { path: string }).path = path;
				(created as unknown as { name: string }).name = path.slice(path.lastIndexOf("/") + 1);
				(created as unknown as { children: unknown[] }).children ??= [];
				folders.set(path, created);
				if (path !== "") folderAt(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "").children.push(created);
				return created;
			};
			folderAt("");
			for (const file of objects.values()) {
				folderAt(file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "").children.push(file);
			}
			return folders;
		};
		const resolve = (linkpath: string): string | null => {
			const clean = linkpath.split("#")[0]?.trim() ?? "";
			if (!clean) return null;
			const withExt = clean.endsWith(".md") ? clean : clean + ".md";
			if (files.has(withExt)) return withExt;
			const byName = [...files.keys()].filter((key) => key.endsWith("/" + withExt) || key === withExt).sort();
			return byName[0] ?? null;
		};
		const rename = async (file: TFile | TFolder, to: string) => {
			const from = file.path;
			writes.push({ op: "rename", path: `${from} -> ${to}` });
			for (const key of [...files.keys()]) {
				if (key !== from && !key.startsWith(from + "/")) continue;
				const content = files.get(key) ?? "";
				files.delete(key);
				objects.delete(key);
				files.set(to + key.slice(from.length), content);
			}
		};
		return {
			vault: {
				rename,
				getRoot: () => buildFolders().get("") as TFolder,
				getAbstractFileByPath: (path: string) => {
					syncObjects();
					return objects.get(path) ?? buildFolders().get(path) ?? null;
				},
				cachedRead: async (file: TFile) => files.get(file.path) ?? "",
				read: async (file: TFile) => files.get(file.path) ?? "",
				modify: async (file: TFile, data: string) => {
					writes.push({ op: "modify", path: file.path });
					files.set(file.path, data);
				},
				process: async (file: TFile, fn: (data: string) => string) => {
					const next = fn(files.get(file.path) ?? "");
					writes.push({ op: "modify", path: file.path });
					files.set(file.path, next);
					return next;
				},
				create: async (path: string, data: string) => {
					writes.push({ op: "create", path });
					files.set(path, data);
					const created = vaultFile(path);
					objects.set(path, created);
					return created;
				},
				createFolder: async () => {},
			},
			fileManager: {
				renameFile: rename,
				trashFile: async (file: TFile) => {
					trashed.push(file.path);
					files.delete(file.path);
					objects.delete(file.path);
				},
			},
			metadataCache: {
				getFileCache: (file: TFile) => {
					const content = files.get(file.path) ?? "";
					const id = fileId(content);
					const updated = fileId(content, "heypocket_updated");
					return {
						frontmatter: id ? { heypocket_id: id, ...(updated ? { heypocket_updated: updated } : {}) } : {},
						links: linkRefs(content).filter((ref) => !ref.original.startsWith("!")),
						embeds: linkRefs(content).filter((ref) => ref.original.startsWith("!")),
					};
				},
				getFirstLinkpathDest: (linkpath: string) => {
					const path = resolve(linkpath);
					return path ? (syncObjects(), objects.get(path) ?? null) : null;
				},
				get resolvedLinks(): Record<string, Record<string, number>> {
					const result: Record<string, Record<string, number>> = {};
					for (const [path, content] of files) {
						if (!path.endsWith(".md")) continue;
						const targets: Record<string, number> = {};
						for (const ref of linkRefs(content)) {
							const target = resolve(ref.link);
							if (target) targets[target] = (targets[target] ?? 0) + 1;
						}
						result[path] = targets;
					}
					return result;
				},
			},
		} as unknown as App;
	};
	return { files, writes, trashed, app };
}
