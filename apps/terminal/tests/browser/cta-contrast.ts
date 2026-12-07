import type { Locator } from "@playwright/test";
import { compositeOver, contrastRatio, parseCssColor, type RgbaColor } from "../../src/lib/tests/harness/color-contrast";

export interface CtaLabelReading {
	text: string;
	color: string;
	/** Product of the opacities from the element holding the text up to, not including, the button. */
	innerOpacity: number;
	/** Background colours between the button and the text, outermost first, each with its own inner opacity. */
	innerFills: { color: string; opacity: number }[];
}

export interface CtaReading {
	background: string;
	surface: string;
	/** Product of the button's opacity and every ancestor's. */
	opacity: number;
	labels: CtaLabelReading[];
}

export interface PaintedCta {
	ratio: number;
	fill: RgbaColor;
	opacity: number;
}

/**
 * Reads a CTA where its label is painted: every non-blank text node inside the button is read from the element
 * that holds it, with the opacities and fills of the elements between that element and the button. A button
 * without label text fails instead of passing.
 */
export function readCtaLocator(button: Locator): Promise<CtaReading> {
	return button.evaluate((element) => {
		const opacityOf = (node: Element) => Number(getComputedStyle(node).opacity);
		let opacity = 1;
		for (let node: Element | null = element; node; node = node.parentElement) opacity *= opacityOf(node);
		let surface = element.parentElement;
		while (surface && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
		if (!surface) throw new Error("No opaque surface behind the CTA");
		const labels = [];
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent?.trim() ?? "";
			if (!text) continue;
			const holder = node.parentElement as Element;
			const between: Element[] = [];
			for (let current: Element | null = holder; current && current !== element; current = current.parentElement) {
				between.unshift(current);
			}
			let innerOpacity = 1;
			for (const node of between) innerOpacity *= opacityOf(node);
			const innerFills = between.map((node, index) => ({
				color: getComputedStyle(node).backgroundColor,
				opacity: between.slice(index).reduce((product, inner) => product * opacityOf(inner), 1),
			}));
			labels.push({ text, color: getComputedStyle(holder).color, innerOpacity, innerFills });
		}
		if (labels.length === 0) throw new Error("The CTA has no label text");
		return { background: getComputedStyle(element).backgroundColor, surface: getComputedStyle(surface).backgroundColor, opacity, labels };
	});
}

/** The lowest contrast of any label against what is painted behind it, after every opacity. */
export function paintedCta(reading: CtaReading): PaintedCta {
	const base = parseCssColor(reading.surface);
	const fill = compositeOver(parseCssColor(reading.background), base);
	const group = (color: RgbaColor) => compositeOver({ ...color, alpha: reading.opacity }, base);
	const finalFill = group(fill);
	let ratio = Number.POSITIVE_INFINITY;
	for (const label of reading.labels) {
		let behind = fill;
		for (const inner of label.innerFills) {
			const color = parseCssColor(inner.color);
			behind = compositeOver({ ...color, alpha: color.alpha * inner.opacity }, behind);
		}
		const textColor = parseCssColor(label.color);
		const text = compositeOver({ ...textColor, alpha: textColor.alpha * label.innerOpacity }, behind);
		ratio = Math.min(ratio, contrastRatio(group(text), group(behind)));
	}
	return { ratio, fill: finalFill, opacity: reading.opacity };
}
