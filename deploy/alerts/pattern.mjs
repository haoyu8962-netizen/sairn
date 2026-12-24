// Runs a CloudWatch Logs filter pattern on a line, for the tests: only the parts of the syntax that `config.mjs` uses,
// and anything else throws. AWS itself has the last word (`operate.mjs check-filters`).
const TOKEN = /\s*(&&|\|\||\(|\)|!=|=|>|IS TRUE|IS FALSE|\$\.[A-Za-z]+(?:\[\*\]\.[A-Za-z]+)?|"[^"]*"|\d+)/y;

function readJson(line) {
	try {
		return JSON.parse(line);
	} catch {
		return null;
	}
}

function valuesOf(record, selector) {
	const [name, item] = selector.slice(2).split("[*].");
	const value = record?.[name];
	if (item === undefined) return value === undefined ? [] : [value];
	return Array.isArray(value) ? value.map((entry) => entry?.[item]).filter((entry) => entry !== undefined) : [];
}

function matchesJson(source, line) {
	const record = readJson(line);
	if (record === null || typeof record !== "object") return false;
	const tokens = [];
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < source.length) {
		const from = TOKEN.lastIndex;
		const token = TOKEN.exec(source)?.[1];
		if (token === undefined) throw new Error(`the pattern has a part this test helper does not know: ${source.slice(from)}`);
		tokens.push(token);
	}
	const take = (expected) => {
		const token = tokens.shift();
		if (token === undefined || (expected && token !== expected)) throw new Error(`the pattern is broken near ${token}`);
		return token;
	};
	function comparison() {
		if (tokens[0] === "(") {
			take("(");
			const inner = either();
			take(")");
			return inner;
		}
		const values = valuesOf(record, take());
		const operator = take();
		if (operator === "IS TRUE") return values.includes(true);
		if (operator === "IS FALSE") return values.includes(false);
		const operand = JSON.parse(take());
		if (operator === "=") return values.includes(operand);
		if (operator === "!=") return values.some((value) => value !== operand);
		if (operator === ">") return values.some((value) => typeof value === "number" && value > operand);
		throw new Error(`the pattern has an operator this test helper does not know: ${operator}`);
	}
	function both() {
		let result = comparison();
		while (tokens[0] === "&&") {
			take();
			const next = comparison();
			result = result && next;
		}
		return result;
	}
	function either() {
		let result = both();
		while (tokens[0] === "||") {
			take();
			const next = both();
			result = result || next;
		}
		return result;
	}
	const result = either();
	if (tokens.length > 0) throw new Error(`the pattern goes on after its end: ${tokens.join(" ")}`);
	return result;
}

export function matches(pattern, line) {
	const json = /^\{ (.*) \}$/.exec(pattern);
	if (json) return matchesJson(json[1], line);
	if (!/^"[^"?]+"(?: "[^"?]+")*$/.test(pattern)) throw new Error(`the pattern is neither JSON nor quoted words: ${pattern}`);
	return [...pattern.matchAll(/"([^"]+)"/g)].every(([, words]) => line.includes(words));
}
