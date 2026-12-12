export interface CssAtRule {
	name: string;
	params: string;
	block: boolean;
	depth: number;
	index: number;
	/** Names of the enclosing at-rules, outermost first (for example `["media"]`). */
	ancestors: string[];
}

export interface CssDeclaration {
	property: string;
	value: string;
}

export interface CssRule {
	/** The rule's prelude: a selector list, or `@name params` for an at-rule block that holds declarations. */
	selector: string;
	/** The selector list split on top-level commas and trimmed. */
	selectors: string[];
	declarations: CssDeclaration[];
	depth: number;
	ancestors: string[];
}

export interface ParsedCss {
	atRules: CssAtRule[];
	rules: CssRule[];
}

/** Thrown for any CSS this reader does not understand; contracts built on it fail instead of skipping. */
export class UnreadableCssError extends Error {}

const CANONICAL_AT_RULE = /^@([a-z][a-z-]*)(?=[\s;{"'(]|$)/;

function skipString(source: string, start: number): number {
	const quote = source[start];
	for (let index = start + 1; index < source.length; index += 1) {
		if (source[index] === "\\") index += 1;
		else if (source[index] === quote) return index;
		else if (source[index] === "\n") throw new UnreadableCssError(`Unterminated CSS string at ${start}`);
	}
	throw new UnreadableCssError(`Unterminated CSS string at ${start}`);
}

/** Whether the character can be part of a CSS identifier: ASCII word characters, `-`, and any non-ASCII code point. */
function isIdentifierCharacter(character: string | undefined): boolean {
	return character !== undefined && (/[\w-]/.test(character) || character.charCodeAt(0) > 0x7f);
}

export function stripCssComments(source: string): string {
	let output = "";
	for (let index = 0; index < source.length; index += 1) {
		const character = source[index];
		if (character === '"' || character === "'") {
			const end = skipString(source, index);
			output += source.slice(index, end + 1);
			index = end;
		} else if (
			/^url\(/i.test(source.slice(index, index + 4)) &&
			!isIdentifierCharacter(source[index - 1]) &&
			!/^\s*["']/.test(source.slice(index + 4))
		) {
			let cursor = index + 4;
			for (; cursor < source.length && source[cursor] !== ")"; cursor += 1) {
				if (source[cursor] === "\\") cursor += 1;
				else if (source[cursor] === "/" && source[cursor + 1] === "*") {
					throw new UnreadableCssError(`A comment opener inside an unquoted url( at ${cursor}`);
				}
			}
			output += source.slice(index, cursor + 1);
			index = cursor;
		} else if (character === "/" && source[index + 1] === "*") {
			const end = source.indexOf("*/", index + 2);
			if (end === -1) throw new UnreadableCssError("Unterminated CSS comment");
			output += " ".repeat(end + 2 - index);
			index = end + 1;
		} else {
			output += character;
		}
	}
	return output;
}

/**
 * When `index` starts an unquoted `url(` token, returns the index of its closing `)`: the contents are read as
 * one opaque piece up to the first unescaped `)`, as the CSS url token is, so `;`, `[` and an escaped `)` inside
 * do not count. Comments are stripped before this runs, so `stripCssComments` refuses a `/*` inside an unquoted
 * url instead of removing it. Returns -1 when no unquoted url starts there; an unquoted url left open fails.
 */
function skipUnquotedUrl(text: string, index: number): number {
	if (!/^url\(/i.test(text.slice(index, index + 4)) || isIdentifierCharacter(text[index - 1])) return -1;
	let cursor = index + 4;
	while (/\s/.test(text[cursor] ?? "")) cursor += 1;
	if (text[cursor] === '"' || text[cursor] === "'") return -1;
	for (; cursor < text.length; cursor += 1) {
		if (text[cursor] === "\\") cursor += 1;
		else if (text[cursor] === ")") return cursor;
		else if (/["'(]/.test(text[cursor]))
			throw new UnreadableCssError(`Invalid character in an unquoted url at ${cursor}`);
	}
	throw new UnreadableCssError(`Unclosed url( at ${index}`);
}

/** Splits on `separator` outside strings, parentheses and brackets. */
export function splitTopLevel(text: string, separator: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];
		const url = skipUnquotedUrl(text, index);
		if (url !== -1) index = url;
		else if (character === '"' || character === "'") index = skipString(text, index);
		else if (character === "(" || character === "[") depth += 1;
		else if (character === ")" || character === "]") depth -= 1;
		else if (character === separator && depth === 0) {
			parts.push(text.slice(start, index));
			start = index + 1;
		}
	}
	parts.push(text.slice(start));
	return parts;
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
			if (depth === 0) {
				const lastStatement = splitTopLevel(output, ";");
				lastStatement.pop();
				output = lastStatement.length > 0 ? `${lastStatement.join(";")};` : "";
			}
			depth += 1;
		} else if (character === "}") {
			depth -= 1;
		} else if (depth === 0) {
			output += character;
		}
	}
	return output;
}

function parseDeclarations(body: string): CssDeclaration[] {
	return splitTopLevel(body, ";")
		.map((part) => part.trim())
		.filter((part) => part.length > 0 && !part.startsWith("@"))
		.map((part) => {
			const head = splitTopLevel(part, ":");
			if (head.length < 2) throw new UnreadableCssError(`A declaration without a colon: ${part.slice(0, 40)}`);
			const colon = head[0].length;
			const property = part.slice(0, colon).trim();
			if (!/^(--[a-zA-Z_][\w-]*|-?[a-zA-Z][\w-]*)$/.test(property)) {
				throw new UnreadableCssError(`Not a property name: ${property.slice(0, 40)}`);
			}
			return { property, value: part.slice(colon + 1).trim() };
		});
}

function readAtRule(prelude: string, index: number) {
	const match = CANONICAL_AT_RULE.exec(prelude);
	if (!match) throw new UnreadableCssError(`Unreadable at-rule at ${index}: ${prelude.slice(0, 40)}`);
	return { name: match[1], params: prelude.slice(match[0].length).trim() };
}

/**
 * A small, strict CSS reader. Comments are removed and strings respected; every at-rule and every block's
 * declarations are listed in source order. Anything it does not read in canonical form fails with
 * `UnreadableCssError`: an at-rule name that is not lowercase ASCII (`@IMPORT`, `@\69mport`) or that starts
 * with a vendor prefix (`@-webkit-keyframes`), an escape inside an at-rule, a statement left without its
 * terminating `;` at the end of the file, unbalanced braces, a `(` or `[` left open or closed by the wrong
 * bracket, a custom property whose value is a `{}` block, unterminated strings or comments. Nested style rules
 * are listed as their own rules; a parent rule keeps only its own declarations.
 */
export function parseCss(source: string): ParsedCss {
	const text = stripCssComments(source);
	const atRules: CssAtRule[] = [];
	const rules: CssRule[] = [];
	const stack: { prelude: string; start: number; atRule?: string }[] = [];
	const ancestors = () => stack.filter((entry) => entry.atRule).map((entry) => entry.atRule as string);
	const brackets: string[] = [];
	const requireClosedBrackets = (index: number) => {
		if (brackets.length > 0) throw new UnreadableCssError(`Unclosed "${brackets.at(-1)}" before ${index}`);
	};
	let start = 0;
	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];
		const url = skipUnquotedUrl(text, index);
		if (url !== -1) {
			index = url;
		} else if (character === '"' || character === "'") {
			index = skipString(text, index);
		} else if (character === "\\" && text.slice(start, index).trim().startsWith("@")) {
			throw new UnreadableCssError(`Escape inside an at-rule at ${index}`);
		} else if (character === "(" || character === "[") {
			brackets.push(character);
		} else if (character === ")" || character === "]") {
			const open = brackets.pop();
			if (open !== (character === ")" ? "(" : "[")) {
				throw new UnreadableCssError(`Mismatched "${character}" at ${index}`);
			}
		} else if (character === "{") {
			requireClosedBrackets(index);
			const prelude = text.slice(start, index).trim();
			if (/^--[\w-]*\s*:/.test(prelude)) {
				throw new UnreadableCssError(`A custom property with a {} block value is not supported at ${start}`);
			}
			let atRule: string | undefined;
			if (prelude.startsWith("@")) {
				const { name, params } = readAtRule(prelude, start);
				atRules.push({ name, params, block: true, depth: stack.length, index: start, ancestors: ancestors() });
				atRule = name;
			}
			stack.push({ prelude, start: index + 1, atRule });
			start = index + 1;
		} else if (character === "}") {
			requireClosedBrackets(index);
			const open = stack.pop();
			if (!open) throw new UnreadableCssError(`Unbalanced CSS braces at ${index}`);
			const trailing = text.slice(start, index).trim();
			if (trailing.startsWith("@")) throw new UnreadableCssError(`Unterminated at-rule before ${index}`);
			const declarations = parseDeclarations(removeNestedBlocks(text.slice(open.start, index)));
			if (!open.atRule || declarations.length > 0) {
				rules.push({
					selector: open.prelude,
					selectors: open.atRule ? [open.prelude] : splitTopLevel(open.prelude, ",").map((part) => part.trim()),
					declarations,
					depth: stack.length,
					ancestors: ancestors(),
				});
			}
			start = index + 1;
		} else if (character === ";") {
			requireClosedBrackets(index);
			const statement = text.slice(start, index).trim();
			if (statement.startsWith("@")) {
				const { name, params } = readAtRule(statement, start);
				atRules.push({ name, params, block: false, depth: stack.length, index: start, ancestors: ancestors() });
			}
			start = index + 1;
		}
	}
	requireClosedBrackets(text.length);
	if (stack.length > 0) throw new UnreadableCssError("Unbalanced CSS braces at end of file");
	const rest = text.slice(start).trim();
	if (rest.length > 0) throw new UnreadableCssError(`Unterminated statement at end of file: ${rest.slice(0, 40)}`);
	return { atRules, rules };
}
