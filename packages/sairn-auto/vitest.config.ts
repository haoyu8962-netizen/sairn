import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		environment: "node",
		// Real files and real syncs: a busy disk makes them slow, not wrong.
		testTimeout: 60_000,
		setupFiles: ["./src/tests/setup.ts"],
	},
});
