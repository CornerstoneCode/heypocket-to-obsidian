import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectFilesUnder, type VaultTreeNode } from "../src/core";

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
	it("never lists the whole vault", () => {
		for (const path of sourceFiles("src")) {
			const source = readFileSync(path, "utf8");
			expect(source, path).not.toMatch(/vault\.getMarkdownFiles\(/);
			expect(source, path).not.toMatch(/vault\.getFiles\(/);
			expect(source, path).not.toMatch(/vault\.getAllLoadedFiles\(/);
		}
	});

	it("never calls a bare setTimeout or clearTimeout", () => {
		for (const path of sourceFiles("src")) {
			const source = readFileSync(path, "utf8");
			expect(source, path).not.toMatch(/(?<![.\w])(?:setTimeout|clearTimeout)\(/);
		}
	});
});
