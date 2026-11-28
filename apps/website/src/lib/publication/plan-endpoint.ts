// Served only during `node scripts/publication-plan.mjs`, which injects this route into a throwaway build and copies
// the response to .release/plan.json; the normal build has no such route.

import type { APIRoute } from "astro";
import { getPublication } from "./site.ts";

export const prerender = true;

export const GET: APIRoute = async () => {
	const publication = await getPublication("plan");
	return new Response(`${JSON.stringify(publication.plan(null), null, "\t")}\n`, {
		headers: { "content-type": "application/json" },
	});
};
