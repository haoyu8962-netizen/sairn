// The loader of the learn, glossary, facts, market-qa and glossary-pointers collections: Astro's glob loader over each
// directory files.ts names (src/content/<collection>/, and the fixture directory only while the fixture switch is
// on), so an ordinary build never reads a fixture file. Entries keep the file they came from (`filePath`, relative to
// the website root); pages.ts tells real files from fixtures by it. Two
// files with the same id in different directories fail the build.

import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { glob, type Loader } from "astro/loaders";
import { contentBases } from "./files.ts";

interface ContentLoaderOptions {
	directory: string;
	pattern: string;
	/** The entry id from its path relative to the base: `what-is-x/zh-hans.md` → `what-is-x/zh-hans`. */
	generateId: (entry: string) => string;
}

function posix(path: string): string {
	return path.split("\\").join("/");
}

export function contentLoader(options: ContentLoaderOptions): Loader {
	return {
		name: "website-content-loader",
		load: async (context) => {
			const root = fileURLToPath(context.config.root);
			const bases = contentBases(options.directory).map((base) => resolve(root, base));
			const prefixes = bases.map((base) => `${posix(relative(root, base))}/`);
			const own = (prefix: string) => (id: string) => (context.store.get(id)?.filePath ?? "").startsWith(prefix);
			for (const [index, base] of bases.entries()) {
				if (!existsSync(base)) continue;
				const mine = own(prefixes[index] as string);
				// The glob loader deletes every stored id it did not see; let it see only the ids of its own directory.
				const store = new Proxy(context.store, {
					get(target, property) {
						if (property === "keys") return () => [...target.keys()].filter(mine);
						if (property === "set") {
							return (entry: { id: string; filePath?: string }) => {
								const existing = target.get(entry.id)?.filePath;
								const active = existing !== undefined && prefixes.some((prefix) => existing.startsWith(prefix));
								if (active && !mine(entry.id) && entry.filePath !== existing) {
									throw new Error(`${entry.filePath} has the id "${entry.id}" of ${existing}`);
								}
								return target.set(entry as Parameters<typeof target.set>[0]);
							};
						}
						const value = Reflect.get(target, property, target);
						return typeof value === "function" ? value.bind(target) : value;
					},
				});
				await glob({
					pattern: options.pattern,
					base,
					generateId: ({ entry }) => options.generateId(posix(entry)),
				}).load({ ...context, store });
			}
			for (const id of [...context.store.keys()]) {
				const filePath = context.store.get(id)?.filePath ?? "";
				if (!prefixes.some((prefix) => filePath.startsWith(prefix))) context.store.delete(id);
			}
		},
	};
}
