export interface CssAtRule {
	name: string;
	params: string;
	block: boolean;
	depth: number;
	index: number;
}

export interface CssRule {
	selector: string;
	declarations: { property: string; value: string }[];
	depth: number;
}

export interface ParsedCss {
	atRules: CssAtRule[];
	rules: CssRule[];
}

function skipString(source: string, start: number): number {
	const quote = source[start];
	for (let index = start + 1; index < source.length; index += 1) {
		if (source[index] === "\\") index += 1;
		else if (source[index] === quote) return index;
		else if (source[index] === "\n") throw new Error(`Unterminated CSS string at ${start}`);
	}
	throw new Error(`Unterminated CSS string at ${start}`);
}

export function stripCssComments(source: string): string {
	let output = "";
	for (let index = 0; index < source.length; index += 1) {
		const character = source[index];
		if (character === '"' || character === "'") {
			const end = skipString(source, index);
			output += source.slice(index, end + 1);
			index = end;
		} else if (character === "/" && source[index + 1] === "*") {
			const end = source.indexOf("*/", index + 2);
			if (end === -1) throw new Error("Unterminated CSS comment");
			output += " ".repeat(end + 2 - index);
			index = end + 1;
		} else {
			output += character;
		}
	}
	return output;
}

function removeNestedBlocks(body: string): string {
	let output = "";
	let depth = 0;
	for (let index = 0; index < body.length; index += 1) {
		const character = body[index];
		if (character === '"' || character === "'") {
			const end = skipString(body, index);
			if (depth === 0) output += body.slice(index, end + 1);
			index = end;
		} else if (character === "{") {
			if (depth === 0) output = output.slice(0, Math.max(0, output.lastIndexOf(";") + 1));
			depth += 1;
		} else if (character === "}") {
			depth -= 1;
		} else if (depth === 0) {
			output += character;
		}
	}
	return output;
}

function parseDeclarations(body: string) {
	return body
		.split(";")
		.map((part) => part.trim())
		.filter((part) => part.length > 0 && !part.includes("{"))
		.map((part) => {
			const colon = part.indexOf(":");
			return { property: part.slice(0, colon).trim(), value: part.slice(colon + 1).trim() };
		})
		.filter(({ property }) => property.length > 0);
}

/** A small CSS reader: comments are removed, strings are respected, every at-rule and style rule is listed in source order. */
export function parseCss(source: string): ParsedCss {
	const text = stripCssComments(source);
	const atRules: CssAtRule[] = [];
	const rules: CssRule[] = [];
	const stack: { prelude: string; start: number }[] = [];
	let start = 0;
	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];
		if (character === '"' || character === "'") {
			index = skipString(text, index);
		} else if (character === "{") {
			const ownPrelude = text.slice(start, index).trim();
			if (ownPrelude.startsWith("@")) {
				const name = /^@([\w-]+)/.exec(ownPrelude)?.[1] ?? "";
				atRules.push({
					name,
					params: ownPrelude.slice(name.length + 1).trim(),
					block: true,
					depth: stack.length,
					index: start,
				});
			}
			stack.push({ prelude: ownPrelude, start: index + 1 });
			start = index + 1;
		} else if (character === "}") {
			const open = stack.pop();
			if (!open) throw new Error(`Unbalanced CSS braces at ${index}`);
			if (!open.prelude.startsWith("@")) {
				const body = removeNestedBlocks(text.slice(open.start, index));
				rules.push({ selector: open.prelude, declarations: parseDeclarations(body), depth: stack.length });
			}
			start = index + 1;
		} else if (character === ";") {
			const statement = text.slice(start, index).trim();
			if (statement.startsWith("@")) {
				const name = /^@([\w-]+)/.exec(statement)?.[1] ?? "";
				atRules.push({
					name,
					params: statement.slice(name.length + 1).trim(),
					block: false,
					depth: stack.length,
					index: start,
				});
			}
			start = index + 1;
		}
	}
	if (stack.length > 0) throw new Error("Unbalanced CSS braces at end of file");
	return { atRules, rules };
}
