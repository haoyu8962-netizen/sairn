import { parseCss } from "./css-source";

export interface RgbaColor {
	red: number;
	green: number;
	blue: number;
	alpha: number;
}

const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_FUNCTION = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i;

export function parseCssColor(value: string): RgbaColor {
	const trimmed = value.trim();
	const hex = HEX_COLOR.exec(trimmed)?.[1];
	if (hex) {
		const digits = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
		const channel = (offset: number) => Number.parseInt(digits.slice(offset, offset + 2), 16);
		return {
			red: channel(0),
			green: channel(2),
			blue: channel(4),
			alpha: digits.length === 8 ? channel(6) / 255 : 1,
		};
	}
	const rgb = RGB_FUNCTION.exec(trimmed);
	if (rgb) {
		const alphaText = rgb[4];
		let alpha = 1;
		if (alphaText !== undefined) {
			alpha = alphaText.endsWith("%") ? Number(alphaText.slice(0, -1)) / 100 : Number(alphaText);
		}
		return { red: Number(rgb[1]), green: Number(rgb[2]), blue: Number(rgb[3]), alpha };
	}
	throw new Error(`Unsupported CSS color: ${value}`);
}

export function compositeOver(foreground: RgbaColor, background: RgbaColor): RgbaColor {
	if (background.alpha !== 1) throw new Error("Composite onto an opaque background");
	const mix = (top: number, bottom: number) => top * foreground.alpha + bottom * (1 - foreground.alpha);
	return {
		red: mix(foreground.red, background.red),
		green: mix(foreground.green, background.green),
		blue: mix(foreground.blue, background.blue),
		alpha: 1,
	};
}

function linearChannel(channel: number): number {
	const value = channel / 255;
	return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(color: RgbaColor): number {
	if (color.alpha !== 1) throw new Error("Relative luminance needs an opaque color");
	return 0.2126 * linearChannel(color.red) + 0.7152 * linearChannel(color.green) + 0.0722 * linearChannel(color.blue);
}

export function contrastRatio(first: RgbaColor, second: RgbaColor): number {
	const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a);
	return (lighter + 0.05) / (darker + 0.05);
}

export function textContrastOnFill(text: RgbaColor, fill: RgbaColor, surface: RgbaColor): number {
	const paintedFill = compositeOver(fill, surface);
	return contrastRatio(compositeOver(text, paintedFill), paintedFill);
}

/**
 * Reads a custom property from the style rules whose selector is exactly `selector`, anywhere in the given
 * stylesheets. A property declared more than once under that selector is refused: the cascade would pick the
 * later one, and a contract that silently read the first could pass on a value the page never shows.
 */
export function readThemeVariable(sources: readonly string[], selector: string, variable: string): string | undefined {
	for (const source of sources) {
		for (const rule of parseCss(source).rules) {
			if (!rule.declarations.some(({ property }) => property === variable)) continue;
			for (const item of rule.selectors) {
				const known = targetsThemeRoot(item, ":root") || targetsThemeRoot(item, ".dark");
				if (!known && /:root|\bhtml\b|\.light\b|\.dark\b/.test(item)) {
					throw new Error(`${variable} is declared under a selector this reader cannot place: ${item}`);
				}
			}
		}
	}
	const values = sources.flatMap((source) =>
		parseCss(source)
			.rules.filter((rule) => rule.selectors.some((item) => targetsThemeRoot(item, selector)))
			.flatMap((rule) => rule.declarations.filter(({ property }) => property === variable).map(({ value }) => value)),
	);
	if (values.length > 1) throw new Error(`${variable} is declared ${values.length} times under ${selector}`);
	return values[0];
}

const LIGHT_ROOT = /^(?::root|html)?(?:\.light|:not\(\.dark\))*$/;
const DARK_ROOT = /^(?::root|html)?\.dark$/;

/**
 * Whether a selector-list item (or a Tailwind `@theme` block) sets custom properties on the root element in
 * the given theme. Any such rule counts as a declaration of the theme's tokens, so a second one, even in a
 * selector list or inside a condition, is refused instead of being silently ignored.
 */
function targetsThemeRoot(item: string, theme: string): boolean {
	const compact = item.replace(/\s+/g, "");
	if (compact.startsWith("@theme")) return true;
	if (theme === ".dark") return DARK_ROOT.test(compact);
	return compact.length > 0 && LIGHT_ROOT.test(compact);
}

export function resolveCssVariable(sources: readonly string[], selector: string, variable: string): string {
	let name = variable;
	for (let depth = 0; depth < 8; depth += 1) {
		const value = readThemeVariable(sources, selector, name);
		if (value === undefined) throw new Error(`${name} is not declared in ${selector}`);
		const reference = /^var\((--[\w-]+)\)$/.exec(value);
		if (!reference) return value;
		name = reference[1];
	}
	throw new Error(`${variable} in ${selector} does not resolve within eight references`);
}
