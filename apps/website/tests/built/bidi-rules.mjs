// The assertions of the Arabic mixed-direction browser test (tests/built/bidi-ar.test.mjs), as a pure function over
// the measurements the page reports, so tests/bidi-rules.test.mjs can prove that each one fails when it should
// without a browser. `section` is one half of the test page: its left-to-right values with their character boxes,
// the left edges of its table header cells, its list items and its inline sentence's closing full stop.

/** The table of the test page has three columns; fewer measured header cells means the table check did not run. */
export const TABLE_COLUMNS = 3;

export function bidiFailures({ values, headers, items, stop, lastValueLeft }) {
	const failed = [];
	if (values.length === 0) failed.push("no left-to-right values were measured");
	for (const value of values) {
		const where = `${value.position}/${value.name}`;
		if (value.own.length === 0) {
			failed.push(`${where}: no characters were measured`);
			continue;
		}
		const visual = [...value.own].sort((a, b) => a.left - b.left).map((box) => box.char).join("");
		if (visual !== value.logical) failed.push(`${where}: drawn as "${visual}", written as "${value.logical}"`);
		const left = Math.min(...value.own.map((box) => box.left));
		const right = Math.max(...value.own.map((box) => box.right));
		const top = Math.min(...value.own.map((box) => box.top));
		const bottom = Math.max(...value.own.map((box) => box.bottom));
		const intruders = value.others.filter((box) => {
			const centre = (box.left + box.right) / 2;
			return centre > left + 0.5 && centre < right - 0.5 && box.bottom > top && box.top < bottom;
		});
		if (intruders.length > 0) failed.push(`${where}: split by "${intruders.map((box) => box.char).join("")}"`);
	}
	if (headers.length !== TABLE_COLUMNS) failed.push(`table: ${headers.length} header columns measured, expected ${TABLE_COLUMNS}`);
	for (let index = 1; index < headers.length; index += 1) {
		if (!(headers[index - 1] > headers[index])) failed.push(`table: column ${index + 1} is not to the left of column ${index}`);
	}
	if (items.length === 0) failed.push("list: no items measured");
	for (const [index, item] of items.entries()) {
		if (!(item.label > item.value)) failed.push(`list item ${index + 1}: the label is not to the right of its value`);
	}
	if (stop === null || !(stop < lastValueLeft)) failed.push("inline: the closing full stop is not at the left end of the sentence");
	return failed;
}
