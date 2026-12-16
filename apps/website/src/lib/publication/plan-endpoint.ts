// Served only during `node scripts/publication-plan.mjs`, which injects this route into a throwaway build and copies
// the response to .release/plan.json; the normal build has no such route.

import type { APIRoute } from "astro";
import { getPublication } from "./site.ts";

export const prerender = true;

export const GET: APIRoute = async () => {
	// Routes call getPublication() without a mode; in the plan build that must be this very plan-mode result, or the
	// pages rendered in the throwaway build and the plan would come from two resolutions.
	const publication = await getPublication();
	if (publication.mode !== "plan" || publication !== (await getPublication("plan"))) {
		throw new Error("publication plan: getPublication() does not resolve the plan mode in the plan build");
	}
	return new Response(`${JSON.stringify(publication.plan(null), null, "\t")}\n`, {
		headers: { "content-type": "application/json" },
	});
};
