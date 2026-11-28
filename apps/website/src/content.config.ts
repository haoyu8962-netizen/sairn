import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { idWithoutExtension } from "./lib/learn/files.ts";
import { contentLoader } from "./lib/learn/loader.ts";
import {
	factsSchema,
	glossaryPointerSchema,
	glossarySchema,
	learnSchema,
	marketQaSchema,
} from "./lib/learn/schema.ts";

const blog = defineCollection({
	loader: glob({ pattern: "**/*.md", base: "./src/content/blog" }),
	schema: z.object({
		title: z.string(),
		description: z.string(),
		date: z.coerce.date(),
		updated: z.coerce.date().optional(),
		author: z.string().optional(),
		draft: z.boolean().optional(),
	}),
});

const legal = defineCollection({
	loader: glob({
		pattern: ["privacyPolicy.md", "riskDisclosure.md", "terms.md", "support.md"],
		base: "../../legal",
		generateId: ({ entry }) => entry.replace(/\.md$/, ""),
	}),
	schema: z.looseObject({}),
});

// Articles, terms, facts tables, market Q&A and glossary pointers: apps/website/docs/content-format.md.
const learn = defineCollection({
	loader: contentLoader({ directory: "learn", pattern: "**/*.md", generateId: idWithoutExtension }),
	schema: learnSchema,
});

const glossary = defineCollection({
	loader: contentLoader({ directory: "glossary", pattern: "**/*.md", generateId: idWithoutExtension }),
	schema: glossarySchema,
});

const facts = defineCollection({
	loader: contentLoader({ directory: "facts", pattern: "**/*.json", generateId: idWithoutExtension }),
	schema: factsSchema,
});

const marketQa = defineCollection({
	loader: contentLoader({ directory: "market-qa", pattern: "**/*.json", generateId: idWithoutExtension }),
	schema: marketQaSchema,
});

const glossaryPointers = defineCollection({
	loader: contentLoader({ directory: "glossary-pointers", pattern: "**/*.json", generateId: idWithoutExtension }),
	schema: glossaryPointerSchema,
});

export const collections = {
	blog,
	legal,
	learn,
	glossary,
	facts,
	"market-qa": marketQa,
	"glossary-pointers": glossaryPointers,
};
