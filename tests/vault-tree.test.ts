import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectFilesUnder, planSync, type ExistingNote, type Recording, type VaultTreeNode } from "../src/core";
import { teamStandupRecording } from "./fixtures";

function folder(path: string, ...children: VaultTreeNode[]): VaultTreeNode {
	return { path, children };
}

function file(path: string): VaultTreeNode {
	return { path };
}

describe("folder scoped file listing", () => {
	it("returns only the files under the folder, depth first and in order", () => {
		const root = folder(
			"HeyPocket",
			file("HeyPocket/a.md"),
			folder("HeyPocket/2026", file("HeyPocket/2026/b.md"), folder("HeyPocket/2026/12", file("HeyPocket/2026/12/c.md"))),
			file("HeyPocket/d.base"),
		);
		expect(collectFilesUnder(root).map((node) => node.path)).toEqual([
			"HeyPocket/a.md",
			"HeyPocket/2026/b.md",
			"HeyPocket/2026/12/c.md",
			"HeyPocket/d.base",
		]);
	});

	it("returns nothing for a missing folder or an empty one", () => {
		expect(collectFilesUnder(null)).toEqual([]);
		expect(collectFilesUnder(undefined)).toEqual([]);
		expect(collectFilesUnder(folder("HeyPocket"))).toEqual([]);
		expect(collectFilesUnder(folder("HeyPocket", folder("HeyPocket/empty")))).toEqual([]);
	});
});

function note(path: string, id = "rec_abc123"): ExistingNote {
	return { path, heypocketId: id, heypocketUpdated: "2026-02-17T09:00:00.000Z" };
}

function plan(existing: ExistingNote[], folder: string, recordings: Recording[] = [teamStandupRecording()]) {
	return planSync({ recordings, existing, folder, filenamePattern: "YYYY-MM-DD Title", force: false });
}

describe("planning against notes found by recording id", () => {
	it("a note moved outside HeyPocket is updated in place instead of duplicated", () => {
		const result = plan([note("Archive/2026/Standup.md")], "HeyPocket");
		expect(result.creates).toEqual([]);
		expect(result.updates.map((item) => item.path)).toEqual(["Archive/2026/Standup.md"]);
		expect(result.duplicates).toEqual([]);
	});

	it("changing the Folder setting updates a previously synced note in place", () => {
		const result = plan([note("HeyPocket/2026-02-17 Team Standup.md")], "Meetings/Voice");
		expect(result.creates).toEqual([]);
		expect(result.updates.map((item) => item.path)).toEqual(["HeyPocket/2026-02-17 Team Standup.md"]);
	});

	it("creates a note when no existing note carries the id", () => {
		const result = plan([], "HeyPocket");
		expect(result.creates.map((item) => item.path)).toEqual(["HeyPocket/2026-02-17 Team Standup.md"]);
	});

	it("still reports duplicates when two notes share an id", () => {
		const result = plan([note("A/one.md"), note("B/two.md")], "HeyPocket");
		expect(result.creates).toEqual([]);
		expect(result.updates).toEqual([]);
		expect(result.duplicates.map((item) => item.paths)).toEqual([["A/one.md", "B/two.md"]]);
	});
});

function sourceFiles(dir: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(dir)) {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) files.push(...sourceFiles(path));
		else if (entry.endsWith(".ts")) files.push(path);
	}
	return files;
}

describe("review guards for the plugin source", () => {
	it("never lists the whole vault anywhere in src", () => {
		for (const path of sourceFiles("src")) {
			const source = readFileSync(path, "utf8");
			expect(source, path).not.toMatch(/\b(?:getMarkdownFiles|getFiles|getAllLoadedFiles|getAllFolders|getCachedFiles)\s*\(/);
			expect(source, path).not.toMatch(/vaultWideMarkdownFiles|loadVaultWide/);
		}
	});

	it("keeps Mind Map hubs, hub path checks, and the Action Items rollup folder scoped", () => {
		const sync = readFileSync("src/vault-sync.ts", "utf8");
		expect(sync).toMatch(/existingPaths: filesInFolder\(app, folder\)/);
		expect(sync).toMatch(/for \(const file of markdownFilesInFolder\(app, notesFolder\)\)/);
		expect(readFileSync("src/vault-features.ts", "utf8")).toMatch(/markdownFilesInFolder\(/);
	});

	it("never calls a bare setTimeout or clearTimeout", () => {
		for (const path of sourceFiles("src")) {
			const source = readFileSync(path, "utf8");
			expect(source, path).not.toMatch(/(?<![.\w])(?:setTimeout|clearTimeout)\(/);
		}
	});
});
