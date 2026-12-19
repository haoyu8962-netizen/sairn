// The images of an article's or a term's body (content-format §6.1). A body image is a file under public/, written with
// its path from the site root (`![下单面板](/learn-images/buy-panel.png)`): the content security policy allows images
// from this origin only, and Astro copies public/ as it is. The build reads each file once (pages.ts, through
// readBodyImages()), fails when one is missing (its name compared letter case and all, as the site's storage compares
// it) or is not a PNG, JPEG or WebP whose size it can read, and the template writes the size, async decoding and, from
// the second image on, lazy loading on the <img> (sizeBodyImages(), view.ts), so the page does not move while images
// load. Sizes come from the files' own headers, without a new dependency.
//
// Image quality (imageQualityProblems()): flatter than 1:4, or narrower than twice the content column, is a warning of
// the build and a problem of F's checker, which gates a draft before it is published (scripts/content-rules/README.md).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { tokenizeHtml } from "./html.ts";

export interface ImageSize {
	width: number;
	height: number;
}

/** The article column's widest content box: max-w-2xl (672px) less the sm:px-6 padding (LearnContentPage.astro). */
export const CONTENT_COLUMN_WIDTH = 624;
/**
 * Twice the column's 672px box: a little over two device pixels per CSS pixel at the 624px content width, so sharp on
 * a high-density screen. Kept at 1344, the figure the writing rules give screenshots, rather than 2 × 624.
 */
export const MIN_IMAGE_WIDTH = 1344;
/** Width to height: an image flatter than 1:4 is a thin strip in the column, under 90 px tall on a phone. */
export const MAX_IMAGE_FLATNESS = 4;

const IMAGE_FILE = /\.(?:png|jpe?g|webp)$/i;
/** A `.` or `..` segment, written or percent-encoded: the browser resolves it away, so the source would not show the file. */
const DOT_SEGMENT = /(?:^|\/)(?:\.|%2e){1,2}(?:[/?#]|$)/i;
const ORIGIN = "https://site.invalid";

function u16be(bytes: Uint8Array, at: number): number {
	return ((bytes[at] as number) << 8) | (bytes[at + 1] as number);
}

function u32be(bytes: Uint8Array, at: number): number {
	return u16be(bytes, at) * 0x10000 + u16be(bytes, at + 2);
}

function u24le(bytes: Uint8Array, at: number): number {
	return (bytes[at] as number) | ((bytes[at + 1] as number) << 8) | ((bytes[at + 2] as number) << 16);
}

function ascii(bytes: Uint8Array, at: number, length: number): string {
	return String.fromCharCode(...bytes.subarray(at, at + length));
}

function pngSize(bytes: Uint8Array): ImageSize | null {
	const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	if (bytes.length < 24 || signature.some((byte, index) => bytes[index] !== byte) || ascii(bytes, 12, 4) !== "IHDR") return null;
	return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
}

/** SOF markers carry the frame size; C4 (DHT), C8 (JPG) and CC (DAC) share the range but are not frames. */
function isFrameMarker(marker: number): boolean {
	return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

function jpegSize(bytes: Uint8Array): ImageSize | null {
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
	let at = 2;
	while (at + 3 < bytes.length) {
		if (bytes[at] !== 0xff) return null;
		const marker = bytes[at + 1] as number;
		if (marker === 0xff) {
			at += 1;
			continue;
		}
		if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			at += 2;
			continue;
		}
		if (marker === 0xd9 || marker === 0xda) return null;
		const length = u16be(bytes, at + 2);
		if (length < 2) return null;
		if (isFrameMarker(marker)) {
			if (at + 8 >= bytes.length) return null;
			return { width: u16be(bytes, at + 7), height: u16be(bytes, at + 5) };
		}
		at += 2 + length;
	}
	return null;
}

function webpSize(bytes: Uint8Array): ImageSize | null {
	if (bytes.length < 30 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") return null;
	const chunk = ascii(bytes, 12, 4);
	if (chunk === "VP8 ") {
		if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
		return { width: (bytes[26] as number) | (((bytes[27] as number) & 0x3f) << 8), height: (bytes[28] as number) | (((bytes[29] as number) & 0x3f) << 8) };
	}
	if (chunk === "VP8L") {
		if (bytes[20] !== 0x2f) return null;
		const bits = (bytes[21] as number) | ((bytes[22] as number) << 8) | ((bytes[23] as number) << 16) | ((bytes[24] as number) << 24);
		return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
	}
	if (chunk === "VP8X") return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
	return null;
}

/** The pixel size a PNG, JPEG or WebP file declares in its header; null for anything else or a damaged header. */
export function imageSize(bytes: Uint8Array): ImageSize | null {
	const size = pngSize(bytes) ?? jpegSize(bytes) ?? webpSize(bytes);
	return size !== null && size.width > 0 && size.height > 0 ? size : null;
}

/** The `src` of every <img> in a body, in order, each once, as the browser decodes the attribute. */
export function bodyImageSources(html: string): string[] {
	const sources: string[] = [];
	for (const part of tokenizeHtml(html)) {
		if (part.kind !== "tag" || part.closing || part.name !== "img") continue;
		const src = part.attributes.find((attribute) => attribute.name === "src")?.value ?? "";
		if (!sources.includes(src)) sources.push(src);
	}
	return sources;
}

/** The path segments under public/ a body image's `src` names, or why it names none. */
export function publicImagePath(src: string): { segments: string[] } | { problem: string } {
	const local = `image "${src}": write the file's path from the site root (/learn-images/<name>.png); the page loads images from this site only, so an address on another site or a relative path is not allowed`;
	if (!src.startsWith("/") || src.startsWith("//") || DOT_SEGMENT.test(src)) return { problem: local };
	let url: URL;
	try {
		url = new URL(src, ORIGIN);
	} catch {
		return { problem: local };
	}
	if (url.origin !== ORIGIN || url.search !== "" || url.hash !== "") return { problem: local };
	let segments: string[];
	try {
		segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
	} catch {
		return { problem: local };
	}
	if (segments.length === 0 || segments.some((segment) => segment === "." || segment === ".." || segment.includes("\\"))) return { problem: local };
	if (!IMAGE_FILE.test(segments.at(-1) as string)) return { problem: `image "${src}": write a PNG, JPEG or WebP file (.png, .jpg, .jpeg, .webp)` };
	return { segments };
}

export interface BodyImages {
	/** `src` → pixel size, for every image the build could read. */
	sizes: Map<string, ImageSize>;
	/** What fails the build: a missing, unreadable or non-local image, with its `src`. */
	problems: { src: string; message: string }[];
}

/**
 * The file at `segments` under `root`, each name matched letter case and all: on a file system that ignores case
 * (macOS) `existsSync()` finds `Panel.PNG` for `panel.png`, and the build would pass while the site's storage, which
 * tells case apart, answers 404.
 */
function exactFile(root: string, segments: readonly string[]): string | undefined {
	let path = root;
	for (const segment of segments) {
		let names: string[];
		try {
			names = readdirSync(path);
		} catch {
			return undefined;
		}
		if (!names.includes(segment)) return undefined;
		path = join(path, segment);
	}
	return statSync(path).isFile() ? path : undefined;
}

/** Reads every body image from the first of `roots` (absolute directories, public/ first) that holds its path. */
export function readBodyImages(html: string, roots: readonly string[]): BodyImages {
	const sizes = new Map<string, ImageSize>();
	const problems: BodyImages["problems"] = [];
	for (const src of bodyImageSources(html)) {
		const path = publicImagePath(src);
		if ("problem" in path) {
			problems.push({ src, message: path.problem });
			continue;
		}
		const file = roots.map((root) => exactFile(root, path.segments)).find((candidate) => candidate !== undefined);
		if (file === undefined) {
			const otherCase = roots.some((root) => existsSync(join(root, ...path.segments)));
			const hint = otherCase ? "; a file differs only in letter case, and the site's storage tells case apart" : "";
			problems.push({ src, message: `image "${src}": no such file under public/ (public/${path.segments.join("/")})${hint}` });
			continue;
		}
		const size = imageSize(readFileSync(file));
		if (size === null) {
			problems.push({ src, message: `image "${src}": not a PNG, JPEG or WebP file whose size can be read` });
			continue;
		}
		sizes.set(src, size);
	}
	return { sizes, problems };
}

/** A readable image's quality problems: flatter than 1:4, or narrower than twice the content column. */
export function imageQualityProblems(src: string, { width, height }: ImageSize): string[] {
	const problems: string[] = [];
	if (width > MAX_IMAGE_FLATNESS * height) {
		const tall = Math.round((CONTENT_COLUMN_WIDTH * height) / width);
		problems.push(
			`image "${src}" is ${width}×${height}, flatter than 1:${MAX_IMAGE_FLATNESS}: it shows ${tall} px tall across the ${CONTENT_COLUMN_WIDTH} px column and less on a phone; crop it closer or split it`,
		);
	}
	if (width < MIN_IMAGE_WIDTH) {
		problems.push(
			`image "${src}" is ${width} px wide, under ${MIN_IMAGE_WIDTH} (over twice the ${CONTENT_COLUMN_WIDTH} px column), so it is blurred on high-density screens; capture it larger`,
		);
	}
	return problems;
}

/**
 * `html` with the size and async decoding written on each <img> whose size is known, and lazy loading on all but the
 * body's first image: that one may be in the first screen on a desktop, where lazy loading would hold it back.
 */
export function sizeBodyImages(html: string, sizes: ReadonlyMap<string, ImageSize>): string {
	let first = true;
	return tokenizeHtml(html)
		.map((part) => {
			if (part.kind !== "tag" || part.closing || part.name !== "img") return part.raw;
			const isFirst = first;
			first = false;
			const size = sizes.get(part.attributes.find((attribute) => attribute.name === "src")?.value ?? "");
			if (size === undefined) return part.raw;
			const loading = isFirst ? "" : ' loading="lazy"';
			return part.raw.replace(/\s*\/?>$/, ` width="${size.width}" height="${size.height}"${loading} decoding="async">`);
		})
		.join("");
}
