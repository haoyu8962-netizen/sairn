// Which generated pages the article, term and directory routes build (contract §15: "路由按 page.provider 只取自己的提供者").
// Pure, so node tests run it; routes.ts calls it with the build's publication and documents.
//
// A page is this work package's when its provider is `learn` (articles, terms and the two directory pages, which
// that provider declares) or `learn-fixtures`. B's second step adds `provider` to ResolvedPage; on this branch's base
// the field is not there yet, and a page without it is taken as before (by type and file). Once merged, every page
// has it, and another provider's page is never built here even when its key and locale match a file of ours.

import type { Publication, ResolvedPage } from "../publication/types.ts";
import { GLOSSARY_CATALOG_KEY, LEARN_CATALOG_KEY } from "./catalog.ts";

export const CONTENT_PROVIDERS: ReadonlySet<string> = new Set(["learn", "learn-fixtures"]);

export function ownedByContent(page: ResolvedPage): boolean {
	const provider = (page as ResolvedPage & { provider?: unknown }).provider;
	return provider === undefined || (typeof provider === "string" && CONTENT_PROVIDERS.has(provider));
}

/** Generated articles or terms of our providers that have a file in the collections (`<key>|<locale>`). */
export function contentPages(
	publication: Publication,
	documents: { has(key: string): boolean },
	type: "learn" | "glossary",
): ResolvedPage[] {
	return publication
		.generatedPages()
		.filter((page) => page.type === type && ownedByContent(page) && documents.has(`${page.key}|${page.locale}`));
}

/** The generated directory page `learn` or `glossary`, in each language, that our provider declares. */
export function catalogPages(publication: Publication, key: typeof LEARN_CATALOG_KEY | typeof GLOSSARY_CATALOG_KEY): ResolvedPage[] {
	return publication.generatedPages().filter((page) => page.type === "derived" && page.key === key && ownedByContent(page));
}
