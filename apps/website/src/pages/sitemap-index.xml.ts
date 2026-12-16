// /sitemap-index.xml (shared contract §8): lists /sitemap-<locale file>.xml for each locale with indexable pages.

import type { APIRoute } from "astro";
import { getSitemaps } from "@/lib/publication/site-sitemaps";

export const prerender = true;

export const GET: APIRoute = async () =>
	new Response((await getSitemaps()).index.xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
