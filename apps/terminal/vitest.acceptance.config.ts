import { defineConfig, mergeConfig } from "vitest/config";
import baseConfig from "./vitest.config";

// Acceptance tests of the task at hand (ADR 0069): written before the task and failing until it is done. Their
// suffix keeps them out of the ordinary Vitest run; scripts/check.sh runs them when a branch carries any.
export default mergeConfig(
	baseConfig,
	defineConfig({ test: { include: ["tests/acceptance/**/*.acceptance.{ts,tsx}"] } }),
);
