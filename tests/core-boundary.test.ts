import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function typescriptFiles(dir: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(dir)) {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) {
			files.push(...typescriptFiles(path));
		} else if (entry.endsWith(".ts")) {
			files.push(path);
		}
	}
	return files;
}

describe("core boundary", () => {
	it("does not import Obsidian from the reusable core", () => {
		const files = typescriptFiles("src/core");
		expect(files.length).toBeGreaterThan(0);
		for (const file of files) {
			const source = readFileSync(file, "utf8");
			expect(source, file).not.toMatch(/from\s+["']obsidian["']/);
			expect(source, file).not.toMatch(/require\(\s*["']obsidian["']\s*\)/);
		}
	});
});
