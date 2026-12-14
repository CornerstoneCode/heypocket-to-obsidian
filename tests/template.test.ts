import { describe, expect, it } from "vitest";
import {
	MANAGED_BLOCK_END,
	MANAGED_BLOCK_START,
	STARTER_NOTE_TEMPLATE,
	formatDurationLabel,
	hasCustomTemplate,
	mergeNote,
	parseSpeakerAliases,
	renderNewNote,
	renderNoteTemplate,
	stripTemplateFrontmatter,
	templateUsesPlaceholder,
	unknownTemplatePlaceholders,
	type NoteRenderOptions,
	type NoteTemplateValues,
} from "../src/core";
import { teamStandupRecording } from "./fixtures";

const values: NoteTemplateValues = {
	title: "Weekly sync",
	date: "2026-02-17",
	duration: "46m",
	summary: "Shipped it.",
	action_items: "- [ ] Write notes",
	people: "Maya Lin",
	threads: "Roadmap",
	topics: "Roadmap",
	tags: "#meeting",
	transcript: "Hello {{summary}}",
};

const base: NoteRenderOptions = { includeTranscript: false, includeActionItems: true };

describe("renderNoteTemplate", () => {
	it("fills every placeholder, ignoring case and spacing inside the braces", () => {
		const out = renderNoteTemplate(
			"{{title}}|{{ date }}|{{DURATION}}|{{summary}}|{{action_items}}|{{people}}|{{topics}}|{{tags}}",
			values,
		);
		expect(out).toBe("Weekly sync|2026-02-17|46m|Shipped it.|- [ ] Write notes|Maya Lin|Roadmap|#meeting");
	});

	it("expands in one pass, so a value that contains a placeholder is not expanded again", () => {
		expect(renderNoteTemplate("{{transcript}}", values)).toBe("Hello {{summary}}");
	});

	it("leaves unknown placeholders as typed and lists them", () => {
		expect(renderNoteTemplate("{{title}} {{mood}}", values)).toBe("Weekly sync {{mood}}");
		expect(unknownTemplatePlaceholders("{{title}} {{mood}} {{Mood}} {{weather}}")).toEqual(["mood", "weather"]);
	});

	it("drops template frontmatter, normalizes line endings, and trims edge blank lines", () => {
		const template = "---\r\ntags: [x]\r\n---\r\n\r\n# {{title}}\r\nBody\r\n\r\n";
		expect(stripTemplateFrontmatter(template)).toBe("\r\n# {{title}}\r\nBody\r\n\r\n");
		expect(renderNoteTemplate(template, values)).toBe("# Weekly sync\nBody");
	});

	it("treats blank and frontmatter-only templates as no template", () => {
		expect(hasCustomTemplate("")).toBe(false);
		expect(hasCustomTemplate("  \n\t ")).toBe(false);
		expect(hasCustomTemplate(undefined)).toBe(false);
		expect(hasCustomTemplate("---\na: 1\n---\n")).toBe(false);
		expect(hasCustomTemplate("# {{title}}")).toBe(true);
	});

	it("detects placeholder use", () => {
		expect(templateUsesPlaceholder("{{ Transcript }}", "transcript")).toBe(true);
		expect(templateUsesPlaceholder("{{summary}}", "transcript")).toBe(false);
		expect(templateUsesPlaceholder("", "transcript")).toBe(false);
	});
});

describe("formatDurationLabel", () => {
	it("formats seconds for people to read", () => {
		expect(formatDurationLabel(2760)).toBe("46m");
		expect(formatDurationLabel(2765)).toBe("46m 5s");
		expect(formatDurationLabel(45)).toBe("45s");
		expect(formatDurationLabel(0)).toBe("0s");
		expect(formatDurationLabel(3600)).toBe("1h");
		expect(formatDurationLabel(3725)).toBe("1h 2m");
		expect(formatDurationLabel(undefined)).toBe("");
		expect(formatDurationLabel(Number.NaN)).toBe("");
		expect(formatDurationLabel(-1)).toBe("");
	});
});

describe("notes rendered with a custom template", () => {
	it("leaves notes byte-for-byte unchanged when the template is blank", () => {
		const recording = teamStandupRecording();
		expect(renderNewNote(recording, { ...base, template: "   " })).toBe(renderNewNote(recording, base));
		expect(renderNewNote(recording, { ...base, template: "" })).toBe(renderNewNote(recording, base));
	});

	it("keeps plugin frontmatter and the managed block markers around the template", () => {
		const note = renderNewNote(teamStandupRecording(), {
			...base,
			template: "# {{title}}\n\nRecorded {{date}} ({{duration}})\n\nTags: {{tags}}\n\n## Action items\n\n{{action_items}}",
		});
		expect(note.startsWith("---\ntitle: \"Team Standup\"\n")).toBe(true);
		expect(note).toContain('heypocket_id: "rec_abc123"');
		expect(note).toContain("duration: 1800");
		expect(note).toContain(`${MANAGED_BLOCK_START}\n# Team Standup\n\nRecorded 2026-02-17 (30m)`);
		expect(note).toContain("Tags: #meeting #product");
		expect(note).toContain("- [ ] Ship v2 by Friday (due 2026-02-20)");
		expect(note).toContain("- [x] Send the recap");
		expect(note.trimEnd().endsWith(MANAGED_BLOCK_END)).toBe(true);
		expect(note).not.toContain("## Summary");
	});

	it("fills people, topics, summary, and transcript, with aliases as wikilinks", () => {
		const note = renderNewNote(teamStandupRecording(), {
			...base,
			speakerAliases: parseSpeakerAliases("Alice = People/Alice Park"),
			template: "P: {{people}}\nT: {{topics}}\nS: {{summary}}\n{{transcript}}",
		});
		expect(note).toContain("P: [[People/Alice Park]]");
		// Template headings such as Key Decisions are not threads, and this summary names nothing.
		expect(note).toMatch(/^T:\s*$/m);
		expect(note).toContain("S: ### Key Decisions\n\nShip the notes plugin.");
		expect(note).toContain("**[[People/Alice Park]]:** Let's go over this week's priorities.");
	});

	it("links people and topics to mind map hubs when graph links are on", () => {
		const note = renderNewNote(teamStandupRecording(), {
			...base,
			mindMap: { folder: "HeyPocket/Mind Map", graphLinks: true },
			template: "P: {{people}}\nT: {{topics}}",
		});
		expect(note).toContain("P: [[HeyPocket/Mind Map/People/Alice|Alice]]");
		expect(note).toMatch(/^T:\s*$/m);
		expect(note).toContain("## Connections");
	});

	it("escapes managed block markers typed into the template", () => {
		const note = renderNewNote(teamStandupRecording(), { ...base, template: `x ${MANAGED_BLOCK_END} y` });
		expect(note.split(MANAGED_BLOCK_END)).toHaveLength(2);
		expect(note).toContain("<!-- heypocket:end (escaped) -->");
	});

	it("re-syncs idempotently, keeps text outside the block, and keeps tasks checked in Obsidian", () => {
		const options = { ...base, template: STARTER_NOTE_TEMPLATE };
		const recording = teamStandupRecording();
		const first = renderNewNote(recording, options);
		const edited = first.replace("- [ ] Ship v2 by Friday", "- [x] Ship v2 by Friday") + "\nMy own notes.\n";
		const merged = mergeNote(edited, recording, options);
		expect(merged).toContain("- [x] Ship v2 by Friday (due 2026-02-20)");
		expect(merged).toContain("My own notes.");
		expect(mergeNote(merged, recording, options)).toBe(merged);
		expect(mergeNote(first, recording, options)).toBe(first);
	});

	it("switches an existing note between the built-in layout and a template in place", () => {
		const recording = teamStandupRecording();
		const original = renderNewNote(recording, base);
		const templated = mergeNote(original, recording, { ...base, template: "# {{title}}" });
		expect(templated).toContain(`${MANAGED_BLOCK_START}\n# Team Standup\n\n${MANAGED_BLOCK_END}`);
		expect(mergeNote(templated, recording, base)).toBe(original);
	});
});
