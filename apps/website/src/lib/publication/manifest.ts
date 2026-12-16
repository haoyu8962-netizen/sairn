// What the build hands to the release manifests (shared contract §7). The registry part is computed here, inside the
// Astro build; integrations/release-files.mjs adds the URL, the file and its SHA-256 after the pages are written.

import { distFile } from "./paths.ts";
import type { ExcludedEntry, PageAnswer, PageType, Publication } from "./types.ts";

export interface ManifestPageData {
	key: string;
	type: PageType;
	locale: string;
	path: string;
	file: string;
	publishedAt: string | null;
	modifiedAt: string | null;
	revision: number | null;
	translatedFrom: number | null;
	stale: boolean;
	answers: readonly PageAnswer[];
	alternates: string[];
}

export interface ManifestData {
	mode: Publication["mode"];
	pages: ManifestPageData[];
	excluded: ExcludedEntry[];
	notices: { key: string; locale: string; path: string; file: string; target: string }[];
	/**
	 * Every page a fixture provider (`fixture: true`) reports or declares, in every status: what an ordinary build must
	 * not contain. Written to the release directory as fixture-pages.json by a fixture build only (integrations/
	 * publication.mjs), never part of published.json; an ordinary build runs no fixture provider, so it is empty.
	 */
	fixtures: { key: string; locale: string; path: string; provider: string }[];
}

/** The generated, indexable pages (the sitemaps' set), the excluded pages and the notices of a publication. */
export function manifestData(publication: Publication): ManifestData {
	return {
		mode: publication.mode,
		pages: publication.indexablePages().map((page) => ({
			key: page.key,
			type: page.type,
			locale: page.locale,
			path: page.path,
			file: distFile(page.path),
			publishedAt: page.publishedAt,
			modifiedAt: page.modifiedAt,
			revision: page.revision,
			translatedFrom: page.translatedFrom,
			stale: page.stale,
			answers: page.answers,
			alternates: publication.alternates(page.key, page.locale).map((alternate) => alternate.locale),
		})),
		excluded: publication.excluded(),
		notices: publication.notices().map((notice) => ({ ...notice, file: distFile(notice.path) })),
		fixtures: publication.pages
			.filter((page) => page.fixture)
			.map((page) => ({ key: page.key, locale: page.locale, path: page.path, provider: page.provider })),
	};
}
