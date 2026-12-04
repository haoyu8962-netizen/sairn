// The environment of a build, plan or test run that a test starts. The tests drop the caller's fixture, mode and
// release switches so that a child sees only the switches the test sets itself. WEBSITE_PREFLIGHT=1 is the exception
// (shared contract §3): the content pipeline's preflight build sets it in a temporary worktree whose committed ledger
// holds `provisional: true` records, and every build, plan or ledger read in that run must accept them. The release
// script and CI never set it, so an ordinary run is unchanged.

import { preflightEnabled } from "../src/lib/publication/ledger.ts";

/** Every WEBSITE_ switch and NODE_TEST_CONTEXT (which would make a child test run report to this one). */
export const allSwitches = (name) => name.startsWith("WEBSITE_") || name === "NODE_TEST_CONTEXT";

/**
 * A copy of `base` without the variables `drop` names (an array of names, or a predicate), plus `extra`.
 * WEBSITE_PREFLIGHT stays when it is exactly `1` in `base` and is dropped otherwise, whatever `drop` says.
 */
export function childEnvironment(drop, extra = {}, base = process.env) {
	const dropped = typeof drop === "function" ? drop : (name) => drop.includes(name);
	const env = {};
	for (const [name, value] of Object.entries(base)) if (name !== "WEBSITE_PREFLIGHT" && !dropped(name)) env[name] = value;
	if (preflightEnabled(base)) env.WEBSITE_PREFLIGHT = "1";
	return { ...env, ...extra };
}
