import { TFile, TFolder, normalizePath, type App } from "obsidian";
import { collectFilesUnder } from "./core";

/**
 * Files under one vault folder. This walks that folder only, instead of listing the whole vault.
 * An empty path or "/" means the vault root. A missing folder returns no files.
 */
export function filesInFolder(app: App, folder: string): TFile[] {
	const normalized = normalizePath(folder.trim());
	const root = normalized === "" || normalized === "/" ? app.vault.getRoot() : app.vault.getAbstractFileByPath(normalized);
	if (!(root instanceof TFolder)) return [];
	return collectFilesUnder<TFile | TFolder>(root).filter((node): node is TFile => node instanceof TFile);
}

/** Markdown files under one vault folder. */
export function markdownFilesInFolder(app: App, folder: string): TFile[] {
	return filesInFolder(app, folder).filter((file) => file.extension === "md");
}
