import { describe, expect, it } from "vitest";
import { resolveAgentsFeatureFlags } from "@/config/agents-flags";

describe("AI trading feature gate", () => {
	it("fails closed when configuration is absent", () => {
		expect(resolveAgentsFeatureFlags({})).toEqual({ enabled: false, autoEnabled: false });
	});

	it("only accepts an exact true value", () => {
		for (const value of ["TRUE", "1", "yes", " true", ""]) {
			expect(resolveAgentsFeatureFlags({ VITE_AGENTS_ENABLED: value, VITE_AGENTS_AUTO_ENABLED: "true" })).toEqual({
				enabled: false,
				autoEnabled: false,
			});
			expect(resolveAgentsFeatureFlags({ VITE_AGENTS_ENABLED: "true", VITE_AGENTS_AUTO_ENABLED: value })).toEqual({
				enabled: true,
				autoEnabled: false,
			});
		}
		expect(resolveAgentsFeatureFlags({ VITE_AGENTS_ENABLED: "true" })).toEqual({ enabled: true, autoEnabled: false });
	});

	it("opens automatic trading only together with stage 1", () => {
		expect(resolveAgentsFeatureFlags({ VITE_AGENTS_AUTO_ENABLED: "true" })).toEqual({
			enabled: false,
			autoEnabled: false,
		});
		expect(resolveAgentsFeatureFlags({ VITE_AGENTS_ENABLED: "true", VITE_AGENTS_AUTO_ENABLED: "true" })).toEqual({
			enabled: true,
			autoEnabled: true,
		});
	});
});
