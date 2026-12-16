// Served only inside the build: integrations/publication.mjs injects this route (not in the plan build), and its
// build-done hook reads the file, deletes it from dist/ and turns it into .release/published.json (shared contract
// §7) once the pages are on disk and can be fingerprinted. It is never uploaded.

import type { APIRoute } from "astro";
import { manifestData } from "./manifest.ts";
import { getPublication } from "./site.ts";

export const prerender = true;

export const GET: APIRoute = async () =>
	new Response(`${JSON.stringify(manifestData(await getPublication()))}\n`, { headers: { "content-type": "application/json" } });
