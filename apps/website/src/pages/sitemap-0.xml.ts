// /sitemap-0.xml: the one sitemap file of the site before the locale sitemaps (the @astrojs/sitemap output, which
// listed every page there was, all English). Kept reachable for anyone who submitted it directly: it serves the
// sitemap index, byte for byte the same as /sitemap-index.xml, so a reader of the old address reaches every locale's
// file rather than the English one alone (shared contract §8; review of the integration branch, 2026-11-29). Not
// listed in the index, not linked from any page.

import type { APIRoute } from "astro";
import { getSitemaps } from "@/lib/publication/site-sitemaps";

export const prerender = true;

export const GET: APIRoute = async () =>
	new Response((await getSitemaps()).index.xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
