import obsidianmd from "eslint-plugin-obsidianmd";
import globals from "globals";
import { globalIgnores, defineConfig } from "eslint/config";

export default defineConfig(
	globalIgnores([
		"node_modules",
		"dist",
		"esbuild.config.mjs",
		"version-bump.mjs",
		"versions.json",
		"main.js",
		"package.json",
		"package-lock.json",
		"tsconfig.json",
		"coverage",
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
				...globals.node,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ["eslint.config.mts", "manifest.json"],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: [".json"],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		rules: {
			"obsidianmd/ui/sentence-case": [
				"warn",
				{
					brands: ["HeyPocket", "Pocket", "Obsidian", "Daily Notes", "Bases", "Tasks", "Graph View"],
					acronyms: ["API", "UTC", "YYYY", "MM", "DD", "HH"],
					ignoreWords: ["Mind", "Map", "Canvas"],
				},
			],
		},
	},
	{
		files: ["src/core/**/*.ts"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					paths: ["obsidian"],
					patterns: ["obsidian/*"],
				},
			],
			// Core is also imported by tests and a future CLI, so it cannot call window.setTimeout.
			"obsidianmd/prefer-window-timers": "off",
		},
	},
	{
		files: ["tests/**/*.ts"],
		rules: {
			"obsidianmd/no-nodejs-modules": "off",
			"obsidianmd/prefer-window-timers": "off",
		},
	},
);
