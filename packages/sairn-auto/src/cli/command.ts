import { join } from "node:path";
import { defaultDirectory } from "../journal/directory.ts";

/** The program of a command line, with absolute paths so that it can be started from anywhere and without a PATH. */
export function programOf(entry: "cli" | "mcp", args: readonly string[], directory: string): string[] {
	const flags = ["--experimental-strip-types", "--disable-warning=ExperimentalWarning"];
	const path = join(import.meta.dirname, "..", entry, "main.ts");
	const isDefault = directory === defaultDirectory("testnet");
	return [process.execPath, ...flags, path, ...args, ...(isDefault ? [] : ["--directory", directory])];
}

/** Written so that a shell reads the same words back. */
export function shellLine(words: readonly string[]): string {
	return words.map((word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`)).join(" ");
}

export function commandLine(command: "authorize" | "run" | "connect", directory: string): string {
	return shellLine(programOf("cli", [command], directory));
}
