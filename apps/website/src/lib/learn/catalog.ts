// The two directory pages of work package C (shared contract §2, §3): /learn/ and /glossary/, declared through the
// registry's derived-page mechanism. A directory exists in a language when at least one of its articles or terms
// is generated there; only pages from the learn and glossary collections count (the registry's own fixture pages of
// the same types do not, so the directories list what they can render).

import type { DerivedDeclaration } from "../publication/types.ts";

export const LEARN_CATALOG_KEY = "learn";
export const GLOSSARY_CATALOG_KEY = "glossary";

export function catalogDeclarations(contentKeys: ReadonlySet<string>): DerivedDeclaration[] {
	return [
		{
			key: LEARN_CATALOG_KEY,
			path: "/learn/",
			title: "Learn",
			includes: (page) => page.type === "learn" && contentKeys.has(page.key),
		},
		{
			key: GLOSSARY_CATALOG_KEY,
			path: "/glossary/",
			title: "Glossary",
			includes: (page) => page.type === "glossary" && contentKeys.has(page.key),
		},
	];
}
