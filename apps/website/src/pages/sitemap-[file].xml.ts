// /sitemap-<locale file>.xml (shared contract §8): the generated, indexable pages of one locale. A locale without
// such a page has no file. The names come from the locale table, without a sequence number.

import type { APIRoute, GetStaticPaths } from "astro";
import { getSitemaps } from "@/lib/publication/site-sitemaps";

export const prerender = true;

export const getStaticPaths = (async () =>
	(await getSitemaps()).files.map(({ file, xml }) => ({
		params: { file: file.slice("sitemap-".length, -".xml".length) },
		props: { xml },
	}))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
	new Response((props as { xml: string }).xml, { headers: { "content-type": "application/xml; charset=utf-8" } });
