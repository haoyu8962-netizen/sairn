// The pages that existed before the multilingual work (shared contract §2): the English home, the four legal pages,
// /blog/ with every route below it, and the 404 page. Registered so that the sitemap, the manifests and the built-site
// tests read one list; their own behavior does not change.

import type { PageProvider, ProvidedPage } from "../types.ts";

type ExistingPage = Pick<ProvidedPage, "key" | "path" | "title" | "indexable"> & { subtree?: boolean };

export const EXISTING_PAGES: readonly ExistingPage[] = [
	{ key: "home", path: "/", title: "Home", indexable: true },
	{ key: "terms", path: "/terms/", title: "Terms of Use", indexable: true },
	{ key: "privacy", path: "/privacy/", title: "Privacy Policy", indexable: true },
	{ key: "risk", path: "/risk/", title: "Risk Disclosure", indexable: true },
	{ key: "support", path: "/support/", title: "Support", indexable: true },
	{ key: "blog", path: "/blog/", title: "Blog", indexable: false, subtree: true },
	{ key: "404", path: "/404.html", title: "Page not found", indexable: false },
];

export const provider: PageProvider = {
	id: "existing",
	pages: () =>
		EXISTING_PAGES.map((page) => ({
			key: page.key,
			type: "existing",
			locale: "en",
			path: page.path,
			title: page.title,
			indexable: page.indexable,
			eligible: true,
			ineligibleReason: null,
			revision: null,
			translatedFrom: null,
			fingerprint: null,
			answers: [],
			hreflangGroup: null,
			...(page.subtree ? { subtree: true } : {}),
		})),
};
