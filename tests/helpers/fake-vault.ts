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
		return {
			vault: {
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
				renameFile: async (file: TFile | TFolder, to: string) => {
					const from = file.path;
					writes.push({ op: "rename", path: `${from} -> ${to}` });
					for (const key of [...files.keys()]) {
						if (key !== from && !key.startsWith(from + "/")) continue;
						const content = files.get(key) ?? "";
						files.delete(key);
						objects.delete(key);
						files.set(to + key.slice(from.length), content);
					}
				},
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
					return { frontmatter: id ? { heypocket_id: id, ...(updated ? { heypocket_updated: updated } : {}) } : {} };
				},
			},
		} as unknown as App;
	};
	return { files, writes, trashed, app };
}
