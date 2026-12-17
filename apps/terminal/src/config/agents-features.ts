import { type AgentsFeatureEnv, resolveAgentsFeatureFlags } from "./agents-flags";

export const AGENTS_FEATURES = resolveAgentsFeatureFlags(import.meta.env as AgentsFeatureEnv);
