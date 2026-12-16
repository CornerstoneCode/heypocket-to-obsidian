import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractChangelogSection } from "../src/core";

const changelog = readFileSync("CHANGELOG.md", "utf8");

describe("changelog extraction", () => {
	it("returns the 1.5.0 structured notes and stops before 1.4.3", () => {
		const notes = extractChangelogSection(changelog, "1.5.0");
		expect(notes).toContain("### Structured notes");
		expect(notes).toContain("### Switching from the classic layout");
		expect(notes).toContain("Saved connections and keys are untouched");
		expect(notes).not.toContain("## 1.4.3");
		expect(notes).not.toMatch(/[\u2013\u2014]/);
	});

	it("returns the 1.4.3 rate limit notes and stops before 1.4.2", () => {
		const notes = extractChangelogSection(changelog, "1.4.3");
		expect(notes).toContain("### Rate limits and outages");
		expect(notes).toContain("Saved connections and keys are untouched");
		expect(notes).not.toContain("## 1.4.2");
		expect(notes).not.toMatch(/[\u2013\u2014]/);
	});

	it("returns the 1.4.2 upgrade fix notes and stops before 1.4.1", () => {
		const notes = extractChangelogSection(changelog, "1.4.2");
		expect(notes).toContain("### Upgrade fix");
		expect(notes).toContain("nothing to change in settings");
		expect(notes).not.toContain("## 1.4.1");
		expect(notes).not.toMatch(/[\u2013\u2014]/);
	});

	it("returns the 1.4.0 notes with upgrade notes and stops before 1.3.2", () => {
		const notes = extractChangelogSection(changelog, "1.4.0");
		expect(notes).toContain("### Upgrade notes");
		expect(notes).toContain("Your name");
		expect(notes).not.toContain("## 1.3.2");
	});

	it("returns the 1.3.2 notes and stops before 1.3.1", () => {
		const notes = extractChangelogSection(changelog, "1.3.2");
		expect(notes).toBeTruthy();
		expect(notes).toContain("### Releases");
		expect(notes).toContain("### Vault access");
		expect(notes).not.toContain("## 1.3.1");
		expect(notes).not.toMatch(/[\u2013\u2014]/);
	});

	it("returns the 1.3.1 notes and stops before 1.3.0", () => {
		const notes = extractChangelogSection(changelog, "1.3.1");
		expect(notes).toBeTruthy();
		expect(notes).toContain("### Fixes");
		expect(notes).toContain("People hubs now work out of the box");
		expect(notes).toContain("Mind Map canvas");
		expect(notes).not.toContain("## 1.3.0");
		expect(notes).not.toMatch(/[\u2013\u2014]/);
	});

	it("returns the dated 1.3.0 notes with their subsections and stops before 1.2.2", () => {
		const notes = extractChangelogSection(changelog, "1.3.0");
		expect(notes).toBeTruthy();
		expect(notes?.startsWith("### New installs work out of the box")).toBe(true);
		expect(notes).toContain("### Speaker aliases");
		expect(notes).toContain("### Maintenance");
		expect(notes).not.toContain("## 1.2.2");
		expect(notes).not.toContain("2026-12-12");
		expect(notes).not.toMatch(/[\u2013\u2014]/);
	});

	it("returns the 1.2.1 notes and stops before 1.2.0", () => {
		const notes = extractChangelogSection(changelog, "1.2.1");
		expect(notes).toBeTruthy();
		expect(notes).toContain("heypocket_id");
		expect(notes).not.toContain("## 1.2.0");
		expect(notes).not.toContain("\u2014");
		expect(notes?.startsWith("##")).toBe(false);
	});

	it("returns the 1.2.0 notes and stops before 1.1.0", () => {
		const notes = extractChangelogSection(changelog, "1.2.0");
		expect(notes).toBeTruthy();
		expect(notes).toContain("Test connection");
		expect(notes).not.toContain("## 1.1.0");
		expect(notes?.startsWith("##")).toBe(false);
	});

	it("returns the 1.0.0 and 1.1.0 sections", () => {
		expect(extractChangelogSection(changelog, "1.0.0")).toContain("First release");
		expect(extractChangelogSection(changelog, "1.1.0")).toContain("HeyPocket Mind Map");
	});

	it("accepts a bracketed heading and ignores an unknown version", () => {
		const sample = "## [1.2.0] - 2026-12-11\n\nNotes here.\n\n## 1.1.0\n\nOlder.\n";
		expect(extractChangelogSection(sample, "1.2.0")).toBe("Notes here.");
		expect(extractChangelogSection(sample, "9.9.9")).toBeNull();
		expect(extractChangelogSection(sample, "1.2")).toBeNull();
	});

	it("points the release workflow at this changelog and at Node 24 actions", () => {
		const release = readFileSync(".github/workflows/release.yml", "utf8");
		const ci = readFileSync(".github/workflows/ci.yml", "utf8");
		for (const workflow of [release, ci]) {
			expect(workflow).toContain("actions/checkout@v5");
			expect(workflow).toContain("actions/setup-node@v5");
			expect(workflow).toContain("FORCE_JAVASCRIPT_ACTIONS_TO_NODE24");
		}
		expect(release).toContain("extractChangelogSection");
		expect(release).toContain("--generate-notes");
		expect(release).toContain("--notes-file");
	});

	it("attests main.js, manifest.json, and styles.css in the release workflow", () => {
		const release = readFileSync(".github/workflows/release.yml", "utf8");
		expect(release).toMatch(/^ {2}id-token: write$/m);
		expect(release).toMatch(/^ {2}attestations: write$/m);
		expect(release).toMatch(/^ {2}contents: write$/m);
		const attest = release.indexOf("actions/attest-build-provenance@v");
		expect(attest).toBeGreaterThan(release.indexOf("npm run build"));
		expect(attest).toBeLessThan(release.indexOf("gh release create"));
		const subjects = release.slice(attest, release.indexOf("- name: Publish release"));
		for (const file of ["main.js", "manifest.json", "styles.css"]) {
			expect(subjects).toContain(file);
		}
	});
});
