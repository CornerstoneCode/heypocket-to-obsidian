import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectFilesUnder, indexExistingNotes, planSync, type ExistingNote, type Recording, type VaultTreeNode } from "../src/core";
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

describe("recording id lookup across the vault", () => {
	it("keeps the folder walk when every wanted id is found there, with no vault-wide listing", () => {
		let calls = 0;
		const scoped = [note("HeyPocket/a.md")];
		const index = indexExistingNotes({
			wantedIds: ["rec_abc123"],
			scoped,
			loadVaultWide: () => {
				calls += 1;
				return [];
			},
		});
		expect(index).toEqual(scoped);
		expect(calls).toBe(0);
	});

	it("moving a synced note outside HeyPocket updates it in place instead of duplicating", () => {
		let calls = 0;
		const moved = note("Archive/2026/Standup.md");
		const existing = indexExistingNotes({
			wantedIds: ["rec_abc123"],
			scoped: [],
			loadVaultWide: () => {
				calls += 1;
				return [moved, note("Projects/other.md", "rec_other")];
			},
		});
		expect(calls).toBe(1);
		expect(existing).toEqual([moved]);
		const result = plan(existing, "HeyPocket");
		expect(result.creates).toEqual([]);
		expect(result.updates.map((item) => item.path)).toEqual(["Archive/2026/Standup.md"]);
		expect(result.duplicates).toEqual([]);
	});

	it("changing the Folder setting updates previously synced notes in place instead of duplicating", () => {
		const earlier = note("HeyPocket/2026-02-17 Team Standup.md");
		const existing = indexExistingNotes({ wantedIds: ["rec_abc123"], scoped: [], loadVaultWide: () => [earlier] });
		const result = plan(existing, "Meetings/Voice");
		expect(result.creates).toEqual([]);
		expect(result.updates.map((item) => item.path)).toEqual(["HeyPocket/2026-02-17 Team Standup.md"]);
	});

	it("creates a note only when the id exists nowhere in the vault", () => {
		const existing = indexExistingNotes({ wantedIds: ["rec_abc123"], scoped: [], loadVaultWide: () => [note("x.md", "rec_other")] });
		expect(existing).toEqual([]);
		const result = plan(existing, "HeyPocket");
		expect(result.creates.map((item) => item.path)).toEqual(["HeyPocket/2026-02-17 Team Standup.md"]);
	});

	it("loads the vault once per run and only adds ids the folder walk did not find", () => {
		let calls = 0;
		const inFolder = note("HeyPocket/in.md", "rec_in");
		const index = indexExistingNotes({
			wantedIds: ["rec_in", "rec_a", "rec_b"],
			scoped: [inFolder],
			loadVaultWide: () => {
				calls += 1;
				return [inFolder, note("Elsewhere/in-copy.md", "rec_in"), note("Archive/a.md", "rec_a"), note("Archive/b.md", "rec_b")];
			},
		});
		expect(calls).toBe(1);
		expect(index.map((item) => item.path)).toEqual(["HeyPocket/in.md", "Archive/a.md", "Archive/b.md"]);
	});

	it("still reports duplicates when two notes share an id", () => {
		const existing = indexExistingNotes({
			wantedIds: ["rec_abc123"],
			scoped: [],
			loadVaultWide: () => [note("A/one.md"), note("B/two.md")],
		});
		const result = plan(existing, "HeyPocket");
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
	it("lists the whole vault in one place only, for the recording id lookup", () => {
		const scope = readFileSync("src/vault-scope.ts", "utf8");
		expect(scope.match(/vault\.getMarkdownFiles\(/g)).toHaveLength(1);
		for (const path of sourceFiles("src")) {
			if (path.replace(/\\/g, "/") === "src/vault-scope.ts") continue;
			const source = readFileSync(path, "utf8");
			expect(source, path).not.toMatch(/vault\.getMarkdownFiles\(/);
			expect(source, path).not.toMatch(/vault\.getFiles\(/);
			expect(source, path).not.toMatch(/vault\.getAllLoadedFiles\(/);
		}
	});

	it("keeps Mind Map hubs, hub path checks, and the Action Items rollup folder scoped", () => {
		const features = readFileSync("src/vault-features.ts", "utf8");
		expect(features).not.toMatch(/vaultWideMarkdownFiles/);
		expect(features).toMatch(/markdownFilesInFolder\(/);
		const sync = readFileSync("src/vault-sync.ts", "utf8");
		const uses = sync.match(/vaultWideMarkdownFiles\(/g) ?? [];
		expect(uses).toHaveLength(1);
		expect(sync).toMatch(/missingNoteIds\(wantedIds, scopedNotes\)\.size > 0 \? await indexNotes\(vaultWideMarkdownFiles\(app\), app\)/);
		expect(sync).toMatch(/existingPaths: filesInFolder\(app, folder\)/);
		expect(sync).toMatch(/for \(const file of markdownFilesInFolder\(app, notesFolder\)\)/);
	});

	it("never calls a bare setTimeout or clearTimeout", () => {
		for (const path of sourceFiles("src")) {
			const source = readFileSync(path, "utf8");
			expect(source, path).not.toMatch(/(?<![.\w])(?:setTimeout|clearTimeout)\(/);
		}
	});
});
