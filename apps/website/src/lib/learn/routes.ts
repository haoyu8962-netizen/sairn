// getStaticPaths of the article, term and directory routes under src/pages/[...locale]/: the generated pages of the
// registry (getPublication(), the same result as the plan in a plan build) that have a file in the collections, of
// this work package's providers only (route-pages.ts). English pages have no locale segment (`locale` is
// undefined), the others take the locale table's directory.

import { getLocale } from "../../i18n/locales.ts";
import { getPublication } from "../publication/site.ts";
import type { ResolvedPage } from "../publication/types.ts";
import { contentDocuments, loadContent, VALUE_SOURCE } from "./collections.ts";
import { catalogPages, contentPages } from "./route-pages.ts";
import type { ViewContext } from "./view.ts";

export async function viewContext(): Promise<ViewContext> {
	const [publication, documents, content] = await Promise.all([getPublication(), contentDocuments(), loadContent()]);
	return {
		publication,
		documents,
		pointers: content.pointers.map((entry) => ({ id: entry.id, data: entry.data })),
		values: VALUE_SOURCE,
	};
}

function segment(page: ResolvedPage): string | undefined {
	return getLocale(page.locale).segment ?? undefined;
}

export async function contentPaths(type: "learn" | "glossary", param: "slug" | "term") {
	const context = await viewContext();
	return contentPages(context.publication, context.documents, type).map((page) => ({
		params: { locale: segment(page), [param]: page.key.slice(type.length + 1) },
		props: { page },
	}));
}

export async function catalogPaths(key: "learn" | "glossary") {
	const context = await viewContext();
	return catalogPages(context.publication, key).map((page) => ({ params: { locale: segment(page) }, props: { page } }));
}
