// Where the H1 of an article may break (LearnContentPage.astro). `text-wrap-style: balance` evens out line lengths and
// may break between any two Han characters, so 「A 和 B 有什么区别？一张表看懂」 broke inside 什么 at 375 and 1280px.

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
