// Front matter of a Markdown draft (shared contract §4.1). The website has no YAML dependency, so this reads the
// subset the contract writes and refuses anything else, which the checker reports as a front-matter problem:
//
//   key: scalar            plain, "double" or 'single' quoted; true/false, null, integers; a " #" starts a comment
//   key: [a, b, "c"]       a flow list of scalars
//   key:                   a block list of scalars ...
//     - scalar
//   key:                   ... or of one-level maps
//     - group: x
//       anchor: y

export class FrontMatterError extends Error {
	constructor(message, line) {
		super(message);
		this.line = line;
	}
}

/**
 * Splits a Markdown file into front matter and body. `bodyLine` is the 1-based line of the file on which the body
 * starts. Returns `{ data: null, ... }` when the file does not open with a `---` fence.
 */
export function splitFrontMatter(text) {
	const normalized = text.replace(/\r\n?/g, "\n");
	if (!normalized.startsWith("---\n")) return { data: null, raw: null, body: normalized, bodyLine: 1 };
	const end = normalized.indexOf("\n---", 3);
	if (end < 0 || (normalized[end + 4] !== "\n" && end + 4 !== normalized.length)) {
		throw new FrontMatterError("front matter has no closing --- line", 1);
	}
	const raw = normalized.slice(4, end + 1);
	const bodyStart = Math.min(normalized.length, end + 5);
	const bodyLine = raw.split("\n").length + 2;
	return { data: parseFrontMatter(raw, 2), raw, body: normalized.slice(bodyStart), bodyLine };
}

/** Parses the front matter text; `firstLine` is the file line of its first line, for error positions. */
export function parseFrontMatter(raw, firstLine = 1) {
	const lines = raw.split("\n");
	const data = {};
	let index = 0;
	while (index < lines.length) {
		const line = lines[index];
		const lineNo = firstLine + index;
		if (isBlank(line)) {
			index += 1;
			continue;
		}
		if (/^\s/.test(line)) throw new FrontMatterError(`unexpected indentation: "${line.trim()}"`, lineNo);
		const match = /^([A-Za-z_][A-Za-z0-9_]*):(?:\s+(.*))?$/.exec(line);
		if (!match) throw new FrontMatterError(`not a "key: value" line: "${line.trim()}"`, lineNo);
		const [, key, rest = ""] = match;
		if (Object.hasOwn(data, key)) throw new FrontMatterError(`"${key}" appears twice`, lineNo);
		const value = stripComment(rest);
		index += 1;
		if (value !== "") {
			data[key] = parseInline(value, lineNo);
			continue;
		}
		const items = [];
		while (index < lines.length && (isBlank(lines[index]) || /^\s+-(?:\s|$)/.test(lines[index]) || /^\s{2,}\S/.test(lines[index]))) {
			const itemLine = lines[index];
			const itemNo = firstLine + index;
			if (isBlank(itemLine)) {
				index += 1;
				continue;
			}
			const item = /^(\s+)-(?:\s+(.*))?$/.exec(itemLine);
			if (!item) throw new FrontMatterError(`expected a "- " list item under "${key}"`, itemNo);
			const indent = item[1].length + 2;
			const content = stripComment(item[2] ?? "");
			index += 1;
			const pair = /^([A-Za-z_][A-Za-z0-9_]*):(?:\s+(.*))?$/.exec(content);
			if (!pair) {
				if (content === "") throw new FrontMatterError(`empty list item under "${key}"`, itemNo);
				items.push(parseInline(content, itemNo));
				continue;
			}
			const map = {};
			addPair(map, pair, itemNo);
			while (index < lines.length && !isBlank(lines[index])) {
				const next = lines[index];
				const nextIndent = /^(\s*)/.exec(next)[1].length;
				if (nextIndent !== indent || /^\s*-(?:\s|$)/.test(next)) break;
				const nextPair = /^\s+([A-Za-z_][A-Za-z0-9_]*):(?:\s+(.*))?$/.exec(next);
				if (!nextPair) throw new FrontMatterError(`not a "key: value" line: "${next.trim()}"`, firstLine + index);
				addPair(map, nextPair, firstLine + index);
				index += 1;
			}
			items.push(map);
		}
		data[key] = items.length > 0 ? items : null;
	}
	return data;
}

function addPair(map, [, key, rest = ""], lineNo) {
	if (Object.hasOwn(map, key)) throw new FrontMatterError(`"${key}" appears twice in one list item`, lineNo);
	const value = stripComment(rest);
	if (value === "") throw new FrontMatterError(`"${key}" has no value; nested lists are not supported`, lineNo);
	map[key] = parseInline(value, lineNo);
}

function isBlank(line) {
	return /^\s*(?:#.*)?$/.test(line);
}

/** Drops a trailing ` # comment` outside quotes. */
function stripComment(text) {
	let quote = null;
	for (let i = 0; i < text.length; i += 1) {
		const char = text[i];
		if (quote) {
			if (char === quote) quote = null;
			continue;
		}
		if (char === '"' || char === "'") quote = char;
		else if (char === "#" && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).trim();
	}
	return text.trim();
}

function parseInline(value, lineNo) {
	if (value.startsWith("[")) {
		if (!value.endsWith("]")) throw new FrontMatterError(`unclosed list: ${value}`, lineNo);
		const inner = value.slice(1, -1).trim();
		if (inner === "") return [];
		return splitFlow(inner, lineNo).map((part) => parseScalar(part, lineNo));
	}
	if (value.startsWith("{")) throw new FrontMatterError(`flow maps are not supported: ${value}`, lineNo);
	return parseScalar(value, lineNo);
}

function splitFlow(inner, lineNo) {
	const parts = [];
	let quote = null;
	let current = "";
	for (const char of inner) {
		if (quote) {
			current += char;
			if (char === quote) quote = null;
		} else if (char === '"' || char === "'") {
			quote = char;
			current += char;
		} else if (char === ",") {
			parts.push(current.trim());
			current = "";
		} else if (char === "[" || char === "{") {
			throw new FrontMatterError("nested flow collections are not supported", lineNo);
		} else current += char;
	}
	if (quote) throw new FrontMatterError("unclosed quote in a list", lineNo);
	parts.push(current.trim());
	if (parts.some((part) => part === "")) throw new FrontMatterError("empty item in a list", lineNo);
	return parts;
}

function parseScalar(text, lineNo) {
	if (text.startsWith('"')) {
		if (!text.endsWith('"') || text.length < 2) throw new FrontMatterError(`unclosed quote: ${text}`, lineNo);
		try {
			return JSON.parse(text);
		} catch {
			throw new FrontMatterError(`bad double-quoted string: ${text}`, lineNo);
		}
	}
	if (text.startsWith("'")) {
		if (!text.endsWith("'") || text.length < 2) throw new FrontMatterError(`unclosed quote: ${text}`, lineNo);
		return text.slice(1, -1).replaceAll("''", "'");
	}
	if (text === "true") return true;
	if (text === "false") return false;
	if (text === "null" || text === "~") return null;
	if (/^-?(?:0|[1-9]\d*)$/.test(text)) return Number(text);
	if (/^[&*!|>%@`]/.test(text)) throw new FrontMatterError(`unsupported YAML syntax: ${text}`, lineNo);
	if (/:\s/.test(text)) throw new FrontMatterError(`quote a value that contains ": ": ${text}`, lineNo);
	return text;
}
