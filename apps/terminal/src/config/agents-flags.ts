export interface AgentsFeatureEnv {
	VITE_AGENTS_ENABLED?: string;
	VITE_AGENTS_AUTO_ENABLED?: string;
}

export interface AgentsFeatureFlags {
	enabled: boolean;
	autoEnabled: boolean;
}

/**
 * AI trading ships behind two fail-closed build-time gates: `enabled` exposes the stage 1 surfaces
 * (the `/agents` page, its menu entries and order links) and `autoEnabled` adds local executor
 * approval on both networks only while stage 1 is on. Only the exact string "true" opens a gate. This
 * module has no build-time environment access so the Vite config and the runtime can share it.
 */
export function resolveAgentsFeatureFlags(env: AgentsFeatureEnv): AgentsFeatureFlags {
	const enabled = env.VITE_AGENTS_ENABLED === "true";
	return { enabled, autoEnabled: enabled && env.VITE_AGENTS_AUTO_ENABLED === "true" };
}
