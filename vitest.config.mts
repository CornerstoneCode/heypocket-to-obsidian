import { defineConfig } from "vitest/config";

// Tests pin the time zone so dates are the same on every machine and in CI.
// Local time zone handling has its own tests that pass a zone explicitly.
export default defineConfig({
	test: {
		env: { TZ: "UTC" },
	},
});
