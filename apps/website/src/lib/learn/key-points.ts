// The one inline syntax a key point may use (content-format §2.2): `**bold**`. The template prints a key point as text,
// each `**…**` run in a <strong> (LearnContentPage.astro through view.ts), so any other Markdown or HTML would reach the
// page as written. keyPointProblems() is the format check: C's schema fails the build with it and F's checker reports it
// as front-matter, the same function in both places. No new dependency: the bold runs are the text between pairs of
// `**`; a raw HTML tag is judged by rawHtmlIn(), the judgment of an article's body.

import { rawHtmlIn } from "./html.ts";
import { tokensIn } from "./markdown.ts";

export interface KeyPointPart {
	text: string;
	strong: boolean;
}

const BOLD = "**";
/** A CommonMark autolink (`<https://…>`, `<name@host>`): no HTML node to rawHtmlIn(), but syntax all the same. */
const AUTOLINK = /<[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>|<[^\s<>@]+@[^\s<>]+>/;
/** A character reference the template would print as written (`&amp;`, `&#82;`); `S&P` is no reference. */
const REFERENCE = /&(?:#[0-9]+|#[xX][0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);/;

/** The syntax a key point may not hold, outside its `**` pairs, with how the problem names it. */
const FORBIDDEN: readonly { pattern: RegExp; what: string }[] = [
	{ pattern: /!?\[[^\]]*\](?:\(|\[)/, what: "a link or image ([text](…), [text][…])" },
	{ pattern: /`/, what: "a backtick (code)" },
	{ pattern: /\*/, what: "a single * (emphasis or a list marker)" },
	{ pattern: /_/, what: "an _ (emphasis)" },
	{ pattern: /#/, what: "a # (heading)" },
	{ pattern: /~~/, what: "~~ (strikethrough)" },
	{ pattern: /\\/, what: "a backslash (an escape)" },
	{ pattern: AUTOLINK, what: "an autolink (<https://…>)" },
	{ pattern: REFERENCE, what: "a character reference (&…;)" },
];

/** The key point cut at its `**` pairs; a point with an unpaired `**` is one plain part (keyPointProblems() reports it). */
export function keyPointParts(point: string): KeyPointPart[] {
	const pieces = point.split(BOLD);
	if (pieces.length % 2 === 0) return [{ text: point, strong: false }];
	return pieces.map((text, index) => ({ text, strong: index % 2 === 1 })).filter((part) => part.text !== "");
}

/** The text a reader sees: the key point without its bold markers. */
export function keyPointText(point: string): string {
	return keyPointParts(point)
		.map((part) => part.text)
		.join("");
}

/** What is wrong with a key point's syntax; empty when it is plain text with well-formed `**bold**` runs only. */
export function keyPointProblems(point: string): string[] {
	const problems: string[] = [];
	const pieces = point.split(BOLD);
	if (pieces.length % 2 === 0) problems.push("a ** without its pair");
	else {
		for (const [index, piece] of pieces.entries()) {
			if (index % 2 === 0) continue;
			if (piece.trim() === "") problems.push("an empty **…** run");
			else if (/^\s|\s$/.test(piece)) problems.push(`bold text "${piece.trim()}" starts or ends with a space inside its **`);
		}
	}
	// A value token cut by a ** (`{{value:**brand.name**}}`, `{**{value:x}}**`): the build reads the point's tokens as
	// written and the template formats each run apart, while the checker reads the point without its markers, where
	// the token is whole again. The two would judge one point differently, so it is a problem in both.
	if (pieces.length % 2 === 1 && tokensIn(pieces.join("")).tokens.join("\n") !== pieces.flatMap((piece) => tokensIn(piece).tokens).join("\n")) {
		problems.push("a ** inside a value token ({{value:…}}); put the ** around the whole token");
	}
	const rest = pieces.join(" ");
	for (const { pattern, what } of FORBIDDEN) if (pattern.test(rest)) problems.push(what);
	const tag = rawHtmlIn(rest);
	if (tag !== null) problems.push(`raw HTML ${JSON.stringify(tag.slice(0, 40))}`);
	return problems;
}

/** The problem text of one key point, for the schema and the checker. */
export function keyPointProblem(point: string, problems: readonly string[]): string {
	const shown = point.length > 60 ? `${point.slice(0, 57)}...` : point;
	return `key point "${shown}": ${problems.join("; ")}; a key point is plain text, with **bold** as its only markup`;
}
