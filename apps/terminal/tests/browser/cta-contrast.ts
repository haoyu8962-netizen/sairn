import { inflateSync } from "node:zlib";
import type { Locator, Page } from "@playwright/test";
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
 * Reads a CTA's label at the style level (the enumeration in `design-tokens.md`, Market / Trading Extensions,
 * lists what it counts, what it refuses and what it does not cover). A label is a text node with a box of
 * non-zero size, `visibility: visible` and a non-zero effective alpha (glyph alpha times every opacity down to
 * it), outside an SVG `<title>` or `<desc>`; with none the read fails. The glyph colour is
 * `-webkit-text-fill-color`. It refuses `background-clip: text` and a background image on any element from the
 * surface (included) down to the text, and a translucent surface or ancestor of the surface. Only in the chain
 * that `layersDownTo` walks, from the layer below the chosen surface to the element holding the text (ancestors
 * of the button below the surface included), an element with `display: contents` paints no box, so its
 * background, opacity, background image and `background-clip` are skipped; the choice of the surface and the
 * check of the surface and its ancestors do not skip it.
 */
export function readCtaLocator(button: Locator): Promise<CtaReading> {
	return button.evaluate((element) => {
		let surface = element.parentElement;
		while (surface && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
		if (!surface) throw new Error("No opaque surface behind the CTA");
		for (let node: Element | null = surface; node; node = node.parentElement) {
			if (Number(getComputedStyle(node).opacity) !== 1) throw new Error("An element at or above the surface is translucent");
		}
		const surfaceImage = getComputedStyle(surface).backgroundImage;
		if (surfaceImage !== "none") throw new Error(`The surface behind the CTA has a background image: ${surfaceImage}`);
		const surfaceStyle = getComputedStyle(surface);
		if (surfaceStyle.backgroundClip === "text" || surfaceStyle.getPropertyValue("-webkit-background-clip") === "text") {
			throw new Error("The surface behind the CTA is drawn through background-clip: text");
		}
		const layersDownTo = (target: Element) => {
			const chain: Element[] = [];
			for (let node: Element | null = target; node && node !== surface; node = node.parentElement) chain.unshift(node);
			return chain.map((node) => {
				const style = getComputedStyle(node);
				if (style.display === "contents") return { background: "rgba(0, 0, 0, 0)", opacity: 1 };
				if (style.backgroundClip === "text" || style.getPropertyValue("-webkit-background-clip") === "text") {
					throw new Error("A label drawn through background-clip: text");
				}
				if (style.backgroundImage !== "none") throw new Error(`A background image under the label: ${style.backgroundImage}`);
				return { background: style.backgroundColor, opacity: Number(style.opacity) };
			});
		};
		const alphaOf = (color: string) => {
			const match = /rgba?\([^)]*[,/]\s*([\d.]+)\s*\)$/.exec(color);
			return match && color.startsWith("rgba") ? Number(match[1]) : color === "transparent" ? 0 : 1;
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
			const sized = [...range.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0);
			if (!sized || getComputedStyle(holder).visibility !== "visible") continue;
			const layers = layersDownTo(holder);
			const glyph = getComputedStyle(holder).webkitTextFillColor;
			const alpha = layers.reduce((product, layer) => product * layer.opacity, alphaOf(glyph));
			if (alpha === 0) continue;
			labels.push({ text, glyph, layers });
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
 * The colour the style model expects: each element's background and content form a group over a transparent
 * layer, and the group is composited onto its parent at the element's opacity (source-over, premultiplied).
 */
function paintPixel(surface: string, layers: PaintLayer[], glyph?: string): RgbaColor {
	let content: Premultiplied = glyph ? premultiply(parseCssColor(glyph)) : [0, 0, 0, 0];
	for (const layer of [...layers].reverse()) {
		const group = over(content, premultiply(parseCssColor(layer.background)));
		content = group.map((channel) => channel * layer.opacity) as Premultiplied;
	}
	const [red, green, blue, alpha] = over(content, premultiply(parseCssColor(surface)));
	if (Math.abs(alpha - 1) > 1e-9) throw new Error("The composited colour is not opaque");
	return { red, green, blue, alpha: 1 };
}

/** The lowest contrast of any label against the colour composited next to it, from the style model. */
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

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paethPredictor(a: number, b: number, c: number) {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	if (pa <= pb && pa <= pc) return a;
	if (pb <= pc) return b;
	return c;
}

/** The PNG decoder of `mobile-trade-all-orders.pw.ts`, copied (8-bit RGB / RGBA, not interlaced). */
function decodePng(buffer: Buffer): { width: number; height: number; channels: 3 | 4; pixels: Uint8Array } {
	if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error("Invalid PNG screenshot buffer");
	let width = 0;
	let height = 0;
	let bitDepth = 0;
	let colorType = 0;
	let interlace = 0;
	const idatChunks: Buffer[] = [];
	let offset = 8;
	while (offset + 8 <= buffer.length) {
		const length = buffer.readUInt32BE(offset);
		const type = buffer.toString("ascii", offset + 4, offset + 8);
		const dataStart = offset + 8;
		if (type === "IHDR") {
			width = buffer.readUInt32BE(dataStart);
			height = buffer.readUInt32BE(dataStart + 4);
			bitDepth = buffer[dataStart + 8];
			colorType = buffer[dataStart + 9];
			interlace = buffer[dataStart + 12];
		} else if (type === "IDAT") {
			idatChunks.push(buffer.subarray(dataStart, dataStart + length));
		} else if (type === "IEND") {
			break;
		}
		offset = dataStart + length + 4;
	}
	if (width <= 0 || height <= 0 || bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
		throw new Error(`Unsupported PNG format (${width}x${height}, bitDepth=${bitDepth}, colorType=${colorType})`);
	}
	const channels: 3 | 4 = colorType === 6 ? 4 : 3;
	const stride = width * channels;
	const raw = inflateSync(Buffer.concat(idatChunks));
	const pixels = new Uint8Array(height * stride);
	for (let y = 0; y < height; y += 1) {
		const srcRow = y * (stride + 1);
		const dstRow = y * stride;
		const filter = raw[srcRow];
		for (let i = 0; i < stride; i += 1) {
			const val = raw[srcRow + 1 + i];
			const a = i >= channels ? pixels[dstRow + i - channels] : 0;
			const b = y > 0 ? pixels[dstRow - stride + i] : 0;
			const c = y > 0 && i >= channels ? pixels[dstRow - stride + i - channels] : 0;
			let reconstructed = val;
			if (filter === 1) reconstructed = (val + a) & 0xff;
			else if (filter === 2) reconstructed = (val + b) & 0xff;
			else if (filter === 3) reconstructed = (val + ((a + b) >> 1)) & 0xff;
			else if (filter === 4) reconstructed = (val + paethPredictor(a, b, c)) & 0xff;
			else if (filter !== 0) throw new Error(`Unsupported PNG filter ${filter}`);
			pixels[dstRow + i] = reconstructed;
		}
	}
	return { width, height, channels, pixels };
}

/**
 * Counts the ink in a CTA's label box, as `mobile-trade-all-orders.pw.ts` does for the order-type labels: a
 * screenshot of the smallest box holding every non-empty intersection of a text box with the button box, and
 * every pixel whose RGB distance from the expected fill is at least 24. Zero when no text box intersects the
 * button. It counts pixels unlike the fill inside that box, which a coloured child fill there would also be.
 */
export async function ctaLabelInkPixels(page: Page, button: Locator, fill: RgbaColor): Promise<number> {
	await button.scrollIntoViewIfNeeded();
	const box = await button.evaluate((element) => {
		const outer = element.getBoundingClientRect();
		let left = Number.POSITIVE_INFINITY;
		let top = Number.POSITIVE_INFINITY;
		let right = Number.NEGATIVE_INFINITY;
		let bottom = Number.NEGATIVE_INFINITY;
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (!node.textContent?.trim()) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			for (const rect of range.getClientRects()) {
				const clipped = {
					left: Math.max(rect.left, outer.left),
					top: Math.max(rect.top, outer.top),
					right: Math.min(rect.right, outer.right),
					bottom: Math.min(rect.bottom, outer.bottom),
				};
				if (clipped.right <= clipped.left || clipped.bottom <= clipped.top) continue;
				left = Math.min(left, clipped.left);
				top = Math.min(top, clipped.top);
				right = Math.max(right, clipped.right);
				bottom = Math.max(bottom, clipped.bottom);
			}
		}
		return { x: Math.floor(left), y: Math.floor(top), width: Math.ceil(right) - Math.floor(left), height: Math.ceil(bottom) - Math.floor(top) };
	});
	if (!(box.width > 0 && box.height > 0)) return 0;
	const decoded = decodePng(await page.screenshot({ animations: "disabled", scale: "css", clip: box }));
	let ink = 0;
	for (let index = 0; index < decoded.pixels.length; index += decoded.channels) {
		const distance =
			Math.abs(decoded.pixels[index] - fill.red) +
			Math.abs(decoded.pixels[index + 1] - fill.green) +
			Math.abs(decoded.pixels[index + 2] - fill.blue);
		if (distance >= 24) ink += 1;
	}
	return ink;
}
