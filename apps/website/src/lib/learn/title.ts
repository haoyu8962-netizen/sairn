// Where the H1 of an article (LearnContentPage.astro), the same title on its card in the directory
// (LearnCatalogPage.astro) and the Chinese section headings (view.ts) may break.
// `text-wrap-style: balance` evens out line lengths and may break between any two Han characters, so
// 「A 和 B 有什么区别？一张表看懂」 broke inside 什么 at 375 and 1280px.

import { tokenizeHtml } from "./html.ts";

/**
 * The longest tail after 「？」 that is kept in one run, in characters. A title with a longer one (「X 是什么？X 的用途、总量
 * 和风险讲清楚」) stays whole: it already breaks well, and cut in two it would take a third line on a phone.
 */
const SHORT_TAIL = 10;
const QUESTION_WITH_SHORT_TAIL = new RegExp(`^(.+？)([^？]{1,${SHORT_TAIL}})$`, "su");

/** A title in the runs that stay together: the question and its short tail, or the whole title. Joined, they are the title. */
export function titleParts(title: string): string[] {
	const match = QUESTION_WITH_SHORT_TAIL.exec(title);
	return match ? [match[1] as string, match[2] as string] : [title];
}

const SECTION_HEADING = /(<h([23])(?:\s[^>]*)?>)([\s\S]*?)(<\/h\2>)/g;
/** A full-width mark with more of the heading after it: not another mark or a closing bracket, which may not start a line. */
const MARK_BEFORE_TEXT = /[？！，。：；、](?=[^\s\p{Pe}\p{Pf}？！，。：；、…])/gu;

/**
 * The body HTML with a `<wbr>` after each full-width mark inside a Chinese H2 or H3, where global.css sets `word-break:
 * keep-all`: Chromium breaks after such a mark by itself, WebKit's keep-all at spaces and `<wbr>` only, and without
 * them 「HYPE 总量有多少？流通量为什么各网站不一样？」 broke inside 流通量 on an iPhone. The text and the ids stay as they
 * are. Not for the H1, whose runs titleParts() keeps: with it a title took a third line at 375 and 1280px.
 */
export function withHeadingBreaks(html: string): string {
	return html.replace(SECTION_HEADING, (_, open: string, _depth: string, inner: string, close: string) => {
		const broken = tokenizeHtml(inner).map((part) => (part.kind === "text" ? part.raw.replace(MARK_BEFORE_TEXT, "$&<wbr>") : part.raw));
		return `${open}${broken.join("")}${close}`;
	});
}
