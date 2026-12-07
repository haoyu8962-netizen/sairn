import type { Locator } from "@playwright/test";
import { contrastRatio, parseCssColor, type RgbaColor } from "../../src/lib/tests/harness/color-contrast";

/** One element between the opaque surface and the text, outermost first. */
export interface PaintLayer {
	background: string;
	opacity: number;
}

export interface CtaLabelReading {
	text: string;
	/** The glyph colour: the computed `-webkit-text-fill-color`, which is `color` unless a rule sets it. */
	glyph: string;
	/** Every element below the surface down to the element that holds the text, outermost first. */
	layers: PaintLayer[];
}

export interface CtaReading {
	surface: string;
	/** The layers from below the surface down to the button itself, outermost first. */
	buttonLayers: PaintLayer[];
	labels: CtaLabelReading[];
}

export interface PaintedCta {
	ratio: number;
	fill: RgbaColor;
	opacity: number;
}

/**
 * Reads a CTA where its label is painted. A label is a text node with at least one rendered box of non-zero
 * size and `visibility: visible` (so `hidden`, `display: none`, `visibility: hidden` and empty boxes do not
 * count; `aria-hidden` text that is drawn does), never the text of an SVG `<title>` or `<desc>`. A button with
 * no painted label fails. The glyph colour is `-webkit-text-fill-color`; a label drawn through
 * `background-clip: text` or over a background image anywhere between the surface and the text fails, because
 * its glyph colour cannot be read, and so does an ancestor at or above the surface with an opacity below 1.
 */
export function readCtaLocator(button: Locator): Promise<CtaReading> {
	return button.evaluate((element) => {
		let surface = element.parentElement;
		while (surface && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
		if (!surface) throw new Error("No opaque surface behind the CTA");
		for (let node: Element | null = surface; node; node = node.parentElement) {
			if (Number(getComputedStyle(node).opacity) !== 1) throw new Error("An element at or above the surface is translucent");
		}
		const layersDownTo = (target: Element) => {
			const chain: Element[] = [];
			for (let node: Element | null = target; node && node !== surface; node = node.parentElement) chain.unshift(node);
			return chain.map((node) => {
				const style = getComputedStyle(node);
				if (style.backgroundImage !== "none") throw new Error(`A background image under the label: ${style.backgroundImage}`);
				if (style.backgroundClip === "text" || style.getPropertyValue("-webkit-background-clip") === "text") {
					throw new Error("A label drawn through background-clip: text");
				}
				return { background: style.backgroundColor, opacity: Number(style.opacity) };
			});
		};
		const labels = [];
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent?.trim() ?? "";
			const holder = node.parentElement;
			if (!text || !holder) continue;
			if (holder.closest("title, desc") && holder.closest("svg")) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			const painted = [...range.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0);
			if (!painted || getComputedStyle(holder).visibility !== "visible") continue;
			labels.push({ text, glyph: getComputedStyle(holder).webkitTextFillColor, layers: layersDownTo(holder) });
		}
		if (labels.length === 0) throw new Error("The CTA has no painted label text");
		return { surface: getComputedStyle(surface).backgroundColor, buttonLayers: layersDownTo(element), labels };
	});
}

type Premultiplied = [number, number, number, number];

function premultiply(color: RgbaColor): Premultiplied {
	return [color.red * color.alpha, color.green * color.alpha, color.blue * color.alpha, color.alpha];
}

function over(top: Premultiplied, bottom: Premultiplied): Premultiplied {
	return top.map((channel, index) => channel + bottom[index] * (1 - top[3])) as Premultiplied;
}

/**
 * The pixel CSS paints: each element's background and content form a group over a transparent layer, and the
 * group is composited onto its parent at the element's opacity (source-over, premultiplied).
 */
function paintPixel(surface: string, layers: PaintLayer[], glyph?: string): RgbaColor {
	let content: Premultiplied = glyph ? premultiply(parseCssColor(glyph)) : [0, 0, 0, 0];
	for (const layer of [...layers].reverse()) {
		const group = over(content, premultiply(parseCssColor(layer.background)));
		content = group.map((channel) => channel * layer.opacity) as Premultiplied;
	}
	const [red, green, blue, alpha] = over(content, premultiply(parseCssColor(surface)));
	if (Math.abs(alpha - 1) > 1e-9) throw new Error("The painted pixel is not opaque");
	return { red, green, blue, alpha: 1 };
}

/** The lowest contrast of any painted label against the pixels painted next to it. */
export function paintedCta(reading: CtaReading): PaintedCta {
	let ratio = Number.POSITIVE_INFINITY;
	for (const label of reading.labels) {
		ratio = Math.min(
			ratio,
			contrastRatio(paintPixel(reading.surface, label.layers, label.glyph), paintPixel(reading.surface, label.layers)),
		);
	}
	return {
		ratio,
		fill: paintPixel(reading.surface, reading.buttonLayers),
		opacity: reading.buttonLayers.reduce((product, layer) => product * layer.opacity, 1),
	};
}
