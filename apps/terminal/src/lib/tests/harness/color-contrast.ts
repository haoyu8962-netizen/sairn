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
	return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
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

export function readCssBlockVariable(source: string, selector: string, variable: string): string | undefined {
	const selectorStart = source.indexOf(`${selector} {`);
	if (selectorStart === -1) return undefined;
	const blockStart = source.indexOf("{", selectorStart);
	const blockEnd = source.indexOf("}", blockStart);
	if (blockStart === -1 || blockEnd === -1) return undefined;
	const declaration = new RegExp(`(?:^|[;{\\s])${variable}:\\s*([^;]+);`).exec(source.slice(blockStart, blockEnd));
	return declaration?.[1]?.trim();
}

export function resolveCssVariable(sources: readonly string[], selector: string, variable: string): string {
	let name = variable;
	for (let depth = 0; depth < 8; depth += 1) {
		const value = sources
			.map((source) => readCssBlockVariable(source, selector, name))
			.find((found) => found !== undefined);
		if (value === undefined) throw new Error(`${name} is not declared in ${selector}`);
		const reference = /^var\((--[\w-]+)\)$/.exec(value);
		if (!reference) return value;
		name = reference[1];
	}
	throw new Error(`${variable} in ${selector} does not resolve within eight references`);
}
