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

/** MAJOR.MINOR.PATCH, with an optional pre-release or build suffix. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

describe("community plugin manifest", () => {
	const manifest = JSON.parse(readFileSync("manifest.json", "utf8")) as {
		id: string;
		name: string;
		version: string;
		minAppVersion: string;
		description: string;
		author: string;
		authorUrl: string;
		isDesktopOnly: boolean;
	};

	it("points authorUrl at the GitHub profile and keeps the 1.6.0 release fields aligned", () => {
		expect(manifest.id).toBe("heypocket-sync");
		expect(manifest.name).toBe("HeyPocket Sync");
		expect(manifest.version).toBe("1.6.0");
		expect(manifest.version).toMatch(SEMVER);
		expect(manifest.minAppVersion).toBe("1.5.0");
		expect(manifest.minAppVersion).toMatch(SEMVER);
		expect(manifest.author).toBe("Mike Gotfryd");
		expect(manifest.authorUrl).toBe("https://github.com/CornerstoneCode");
		expect(manifest.isDesktopOnly).toBe(false);
		expect(manifest.description.length).toBeLessThanOrEqual(250);
		expect(manifest.description.endsWith(".")).toBe(true);
		expect(manifest.description.toLowerCase()).not.toContain("obsidian");
		expect(manifest.description.toLowerCase()).not.toMatch(/\bplugin\b/);
		expect(manifest.description.startsWith(manifest.name)).toBe(false);

		const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
		expect(pkg.version).toBe(manifest.version);
		const versions = JSON.parse(readFileSync("versions.json", "utf8")) as Record<string, string>;
		expect(versions[manifest.version]).toBe(manifest.minAppVersion);
	});
});

describe("release workflow", () => {
	const workflow = readFileSync(".github/workflows/release.yml", "utf8");

	it("checks that the tag matches manifest.json and that every release file exists", () => {
		expect(workflow).toContain("require('./manifest.json').version");
		expect(workflow).toContain('if [ "$tag" != "$version" ]');
		expect(workflow).toContain('if [ ! -s "$file" ]');
		expect(workflow).toContain("for file in main.js manifest.json styles.css");
	});

	it("attests all three assets, then uploads them to a draft, verifies, and only then publishes", () => {
		const attest = workflow.indexOf("actions/attest-build-provenance");
		const create = workflow.indexOf("gh release create");
		const verify = workflow.indexOf("gh attestation verify");
		const publish = workflow.indexOf("--draft=false");
		expect(attest).toBeGreaterThan(-1);
		expect(create).toBeGreaterThan(attest);
		expect(verify).toBeGreaterThan(create);
		expect(publish).toBeGreaterThan(verify);
		const subjects = workflow.slice(attest, create);
		for (const file of ["main.js", "manifest.json", "styles.css"]) expect(subjects).toContain(file);
		expect(workflow).toMatch(/subject-path: \|\n\s+main\.js\n\s+manifest\.json\n\s+styles\.css/);
	});

	it("never creates a release that is public before its assets are attached", () => {
		const creates = workflow.match(/gh release create[^\n]*\n(?:\s+--[^\n]*\n|\s+main\.js[^\n]*\n)*/g) ?? [];
		expect(creates.length).toBeGreaterThan(0);
		for (const command of creates) {
			expect(command).toContain("--draft");
			expect(command).toContain("main.js manifest.json styles.css");
		}
		expect(workflow).toContain("gh release edit");
		expect(workflow).not.toContain("--prerelease");
	});

	it("keeps the workflow free of em dashes and en dashes", () => {
		expect(workflow).not.toMatch(/[\u2013\u2014]/);
	});
});

describe("mobile styles", () => {
	it("scopes every style rule to a heypocket class and keeps the plugin available on mobile", () => {
		const css = readFileSync("styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
		const selectors = [...css.matchAll(/([^{}]+)\{/g)]
			.map((match) => (match[1] ?? "").trim())
			.filter((selector) => selector.length > 0 && !selector.startsWith("@media"));
		expect(selectors.length).toBeGreaterThan(0);
		for (const selector of selectors) {
			for (const part of selector.split(",")) expect(part, part).toMatch(/\.heypocket-/);
		}
		const manifest = JSON.parse(readFileSync("manifest.json", "utf8")) as { isDesktopOnly: boolean };
		expect(manifest.isDesktopOnly).toBe(false);
	});
});

describe("plugin source safety", () => {
	it("keeps desktop-only APIs, raw HTML injection, fetch, and console.log out of src", () => {
		const files = typescriptFiles("src");
		expect(files.length).toBeGreaterThan(0);
		for (const file of files) {
			const source = readFileSync(file, "utf8");
			expect(source, file).not.toMatch(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/);
			expect(source, file).not.toMatch(/\bconsole\.log\b/);
			expect(source, file).not.toMatch(/\bfetch\s*\(/);
			expect(source, file).not.toMatch(
				/from\s+["'](?:node:)?(?:fs|path|electron|child_process|os|crypto)["']/,
			);
			expect(source, file).not.toContain("\u2014");
		}
	});
});
