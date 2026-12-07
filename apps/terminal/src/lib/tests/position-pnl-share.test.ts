// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	buildPositionPnlShareUrl,
	createPositionPnlShareQrDataUrl,
	downloadPositionPnlSharePng,
	layoutPositionPnlSharePrices,
	type PositionPnlShareImageModel,
	type PositionPnlSharePalette,
	readPositionPnlSharePalette,
	renderPositionPnlSharePng,
	sanitizePositionPnlShareFilename,
} from "@/lib/trade/position-pnl-share";

const paletteVariables = {
	"--position-share-card": "#1a2330",
	"--position-share-fg": "#ffffff",
	"--position-share-muted": "#8fa0b0",
	"--position-share-profit": "#2fc482",
	"--position-share-loss": "#f0665e",
	"--position-share-long": "#1f8a5a",
	"--position-share-short": "#d6453d",
	"--position-share-divider": "#ffffff1f",
	"--position-share-logo-signal": "#86e5d3",
	"--position-share-logo-choice": "#e6b766",
} as const;

const palette: PositionPnlSharePalette = {
	card: "#1a2330",
	foreground: "#ffffff",
	muted: "#8fa0b0",
	profit: "#2fc482",
	loss: "#f0665e",
	long: "#1f8a5a",
	short: "#d6453d",
	divider: "#ffffff1f",
	logoSignal: "#86e5d3",
	logoChoice: "#e6b766",
};

const imageModel: PositionPnlShareImageModel = {
	timestamp: "2026-08-05 10:30",
	symbol: "BTC-PERP",
	directionLabel: "Long 10x",
	directionTone: "long",
	roeLabel: "ROE",
	roeValue: "+12.3%",
	pnlValue: "+$123.45",
	pnlTone: "profit",
	entryLabel: "Entry Price",
	entryValue: "$100,000.00",
	markLabel: "Mark Price",
	markValue: "$101,000.00",
	fontFamily: "Inter, sans-serif",
};

describe("position PNL share URL", () => {
	it("builds the target market URL from the current origin", () => {
		expect(buildPositionPnlShareUrl("https://trade.example.com/trade/BTC?tab=chart#orders", "xyz:ORCL")).toBe(
			"https://trade.example.com/trade/xyz:ORCL",
		);
		expect(buildPositionPnlShareUrl("http://127.0.0.1:3006/trade/BTC", "PURR/USDC")).toBe(
			"http://127.0.0.1:3006/trade/PURR/USDC",
		);
	});

	it("preserves only an explicit scope=all query value", () => {
		expect(
			buildPositionPnlShareUrl("https://trade.example.com/trade/BTC?account=0x123&scope=all&scope=spot#orders", "ETH"),
		).toBe("https://trade.example.com/trade/ETH?scope=all");
		expect(buildPositionPnlShareUrl("https://trade.example.com/trade/BTC?scope=spot&foo=bar", "ETH")).toBe(
			"https://trade.example.com/trade/ETH",
		);
	});

	it("rejects invalid, non-HTTP, and empty inputs", () => {
		expect(buildPositionPnlShareUrl("not a URL", "BTC")).toBeNull();
		expect(buildPositionPnlShareUrl("file:///tmp/trade.html", "BTC")).toBeNull();
		expect(buildPositionPnlShareUrl("javascript:alert(1)", "BTC")).toBeNull();
		expect(buildPositionPnlShareUrl("https://trade.example.com/trade/BTC", "   ")).toBeNull();
	});
});

describe("position PNL share filename", () => {
	it("returns a portable PNG filename", () => {
		expect(sanitizePositionPnlShareFilename(" SAIRN / BTC:* PNL.png ")).toBe("SAIRN-BTC-PNL.png");
		expect(sanitizePositionPnlShareFilename("CON")).toBe("position-CON.png");
		expect(sanitizePositionPnlShareFilename("\u0000\n")).toBe("position-pnl.png");
	});

	it("caps the filename without splitting Unicode characters", () => {
		const result = sanitizePositionPnlShareFilename("🚀".repeat(120));
		expect([...result.replace(/\.png$/, "")]).toHaveLength(96);
		expect(result.endsWith(".png")).toBe(true);
	});
});

describe("position PNL share palette", () => {
	beforeEach(() => {
		for (const [name, value] of Object.entries(paletteVariables)) {
			document.documentElement.style.setProperty(name, value);
		}
	});

	afterEach(() => {
		for (const name of Object.keys(paletteVariables)) {
			document.documentElement.style.removeProperty(name);
		}
	});

	it("reads every share-card color from CSS variables", () => {
		expect(readPositionPnlSharePalette()).toEqual(palette);
	});

	it("fails with the missing token name instead of inventing a color", () => {
		document.documentElement.style.removeProperty("--position-share-profit");
		expect(() => readPositionPnlSharePalette()).toThrow(
			"Missing position PNL share palette variable: --position-share-profit",
		);
	});
});

describe("position PNL share price layout", () => {
	it("keeps the mark price in its usual column while both prices fit there", () => {
		expect(layoutPositionPnlSharePrices(80, 80)).toEqual({ entryWidth: 102, markX: 144, markWidth: 138 });
		expect(layoutPositionPnlSharePrices(102, 138)).toEqual({ entryWidth: 102, markX: 144, markWidth: 138 });
	});

	it("moves the mark price instead of narrowing a price that still fits on the row", () => {
		expect(layoutPositionPnlSharePrices(112, 112)).toEqual({ entryWidth: 112, markX: 154, markWidth: 128 });
		expect(layoutPositionPnlSharePrices(60, 170)).toEqual({ entryWidth: 70, markX: 112, markWidth: 170 });
		expect(layoutPositionPnlSharePrices(120, 120)).toEqual({ entryWidth: 120, markX: 162, markWidth: 120 });
	});

	it("gives both prices their measured width whenever the two fit, fractions included", () => {
		for (const [entry, mark] of [
			[120.4, 119.5],
			[0.1, 239.9],
			[239.9, 0.1],
			[101.7, 138.3],
			[111.4, 118.2],
		]) {
			const layout = layoutPositionPnlSharePrices(entry, mark);
			expect(layout.entryWidth).toBeGreaterThanOrEqual(entry);
			expect(layout.markWidth).toBeGreaterThanOrEqual(mark);
			expect(26 + entry + 16).toBeLessThanOrEqual(layout.markX + 1e-9);
			expect(layout.markX + mark).toBeLessThanOrEqual(282 + 1e-9);
		}
	});

	it("narrows only what does not fit and never past half the row", () => {
		expect(layoutPositionPnlSharePrices(130, 130)).toEqual({ entryWidth: 120, markX: 162, markWidth: 120 });
		expect(layoutPositionPnlSharePrices(40, 300)).toEqual({ entryWidth: 40, markX: 82, markWidth: 200 });
		expect(layoutPositionPnlSharePrices(300, 40)).toEqual({ entryWidth: 200, markX: 242, markWidth: 40 });
		expect(layoutPositionPnlSharePrices(300, 300)).toEqual({ entryWidth: 120, markX: 162, markWidth: 120 });
	});

	it("treats a width it cannot use as an empty field", () => {
		const empty = { entryWidth: 102, markX: 144, markWidth: 138 };
		expect(layoutPositionPnlSharePrices(Number.NaN, Number.NaN)).toEqual(empty);
		expect(layoutPositionPnlSharePrices(-1, Number.POSITIVE_INFINITY)).toEqual(empty);
		expect(layoutPositionPnlSharePrices(Number.NaN, 250)).toEqual({ entryWidth: 0, markX: 42, markWidth: 240 });
	});
});

describe("position PNL share drawing", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("draws both long prices whole and starts the mark price after the entry price it measured", async () => {
		const drawn = await drawShareCard({ entryValue: "0.00001234 USDC", markValue: "0.00001198 USDT0" });
		const entryWidth = "0.00001234 USDC".length * 13 * GLYPH_WIDTH;

		expect(entryWidth).toBeGreaterThan(102);
		expect(drawn).toContainEqual({ text: "0.00001234 USDC", x: 26, y: 224, font: "600 13px Inter, sans-serif" });
		expect(drawn).toContainEqual({
			text: "0.00001198 USDT0",
			x: 26 + entryWidth + 16,
			y: 224,
			font: "600 13px Inter, sans-serif",
		});
		expect(drawn).toContainEqual({
			text: "Mark Price",
			x: 26 + entryWidth + 16,
			y: 203,
			font: "500 10px Inter, sans-serif",
		});
	});

	it("makes room for a label that is wider than its price", async () => {
		const drawn = await drawShareCard({ entryLabel: "Average entry price", entryValue: "1 USDC", markValue: "2 USDC" });
		const labelWidth = "Average entry price".length * 10 * GLYPH_WIDTH;

		expect(labelWidth).toBeGreaterThan(102);
		expect(drawn).toContainEqual({ text: "Average entry price", x: 26, y: 203, font: "500 10px Inter, sans-serif" });
		expect(drawn).toContainEqual({
			text: "2 USDC",
			x: 26 + labelWidth + 16,
			y: 224,
			font: "600 13px Inter, sans-serif",
		});
	});

	it("keeps short prices in the two usual columns", async () => {
		const drawn = await drawShareCard({ entryValue: "151.13 USDC", markValue: "140.17 USDC" });

		expect(drawn).toContainEqual({ text: "151.13 USDC", x: 26, y: 224, font: "600 13px Inter, sans-serif" });
		expect(drawn).toContainEqual({ text: "140.17 USDC", x: 144, y: 224, font: "600 13px Inter, sans-serif" });
	});

	it("draws an extreme ROE whole in a smaller size instead of ending it in an ellipsis", async () => {
		const drawn = await drawShareCard({ roeValue: "-987,654,321.0%" });
		const roe = drawn.find((call) => call.y === 140);

		expect("-987,654,321.0%".length * 40 * GLYPH_WIDTH).toBeGreaterThan(308);
		expect(roe?.text).toBe("-987,654,321.0%");
		const size = Number.parseFloat(roe?.font.split(" ")[1] ?? "");
		expect(size).toBeLessThan(40);
		expect("-987,654,321.0%".length * size * GLYPH_WIDTH).toBeLessThanOrEqual(308);
	});

	it("keeps the ROE and PNL amounts whole for every length that fits at the smallest size", async () => {
		for (let length = 1; length <= 46; length += 1) {
			const value = "9".repeat(length);
			const drawn = await drawShareCard({ roeValue: value, pnlValue: value });
			const amounts = drawn.filter((call) => call.y === 140 || call.y === 163);
			expect(
				amounts.map((call) => call.text),
				`length ${length}`,
			).toEqual([value, value]);
			for (const call of amounts) {
				const size = Number.parseFloat(call.font.split(" ")[1] ?? "");
				expect(length * size * GLYPH_WIDTH, `length ${length} at ${call.font}`).toBeLessThanOrEqual(308);
				expect(size).toBeLessThanOrEqual(call.y === 140 ? 40 : 14);
			}
			vi.restoreAllMocks();
		}
	});

	// The longest amounts the card is expected to carry: a ROE of +99,999,999.9% (about a 20,000x price move
	// at 50x leverage) and a PNL of -1,000,000,000,000.00 USDC (more than the USDC in circulation).
	// docs/layout-integrity.md records what 12px holds in the real font.
	it("draws the longest expected ROE and PNL whole", async () => {
		const drawn = await drawShareCard({ roeValue: "+99,999,999.9%", pnlValue: "-1,000,000,000,000.00 USDC" });

		expect(drawn.find((call) => call.y === 140)?.text).toBe("+99,999,999.9%");
		expect(drawn.find((call) => call.y === 163)?.text).toBe("-1,000,000,000,000.00 USDC");
	});

	it("shrinks a grouped amount with its unit on both rows and draws it whole", async () => {
		const value = "-123,456,789,012,345,678,901,234,567.89 USDC";
		const drawn = await drawShareCard({ roeValue: value, pnlValue: value });
		const roe = drawn.find((call) => call.y === 140);
		const pnl = drawn.find((call) => call.y === 163);

		expect(roe?.text).toBe(value);
		expect(pnl?.text).toBe(value);
		expect(roe?.font).toBe("700 12px Inter, sans-serif");
		expect(pnl?.font).toBe("600 12px Inter, sans-serif");
	});

	it("stops at 12px and ends an amount in an ellipsis when it does not fit even there", async () => {
		const value = `-${"9".repeat(43)} USDC`;
		const drawn = await drawShareCard({ roeValue: value, pnlValue: value });
		const amounts = drawn.filter((call) => call.y === 140 || call.y === 163);

		expect(amounts.map((call) => call.font)).toEqual(["700 12px Inter, sans-serif", "600 12px Inter, sans-serif"]);
		for (const call of amounts) {
			expect(call.text.endsWith("…")).toBe(true);
			expect(call.text.length).toBeLessThan(value.length);
		}
	});

	it("ends a price in an ellipsis only when the two do not fit on the row", async () => {
		const drawn = await drawShareCard({ entryValue: "0.0000123456789 USDT0", markValue: "0.0000119876543 USDT0" });
		const prices = drawn.filter((call) => call.y === 224);

		expect(prices.map((call) => call.x)).toEqual([26, 162]);
		for (const call of prices) {
			expect(call.text.endsWith("…")).toBe(true);
			expect(call.text.length * 13 * GLYPH_WIDTH).toBeLessThanOrEqual(120);
		}
	});
});

describe("position PNL share browser failures", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it("rejects a non-HTTP QR target before loading the QR renderer", async () => {
		await expect(createPositionPnlShareQrDataUrl("file:///tmp/share", palette)).rejects.toThrow(
			"Cannot create a QR code for a non-HTTP share URL",
		);
		await expect(createPositionPnlShareQrDataUrl("not a URL", palette)).rejects.toThrow(
			"Cannot create a QR code for an invalid share URL",
		);
	});

	it("fails predictably when Canvas 2D rendering is unavailable", async () => {
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
		await expect(renderPositionPnlSharePng(imageModel, palette, "data:image/png;base64,AA==")).rejects.toThrow(
			"Canvas rendering is unavailable",
		);
	});

	it("sanitizes the filename used by the browser download", () => {
		let downloadedFilename = "";
		const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
			downloadedFilename = this.download;
		});
		const createObjectUrl = vi.fn(() => "blob:position-pnl");
		const revokeObjectUrl = vi.fn();
		const createObjectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
		const revokeObjectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
		Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectUrl });
		Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectUrl });
		vi.useFakeTimers();

		try {
			downloadPositionPnlSharePng(new Blob(["png"], { type: "image/png" }), "SAIRN/BTC?.png");

			expect(click).toHaveBeenCalledOnce();
			expect(downloadedFilename).toBe("SAIRN-BTC.png");
			expect(createObjectUrl).toHaveBeenCalledOnce();
			expect(document.querySelector("a[download]")).toBeNull();
			vi.runAllTimers();
			expect(revokeObjectUrl).toHaveBeenCalledWith("blob:position-pnl");
		} finally {
			restoreProperty(URL, "createObjectURL", createObjectUrlDescriptor);
			restoreProperty(URL, "revokeObjectURL", revokeObjectUrlDescriptor);
		}
	});
});

function restoreProperty(
	target: typeof URL,
	key: "createObjectURL" | "revokeObjectURL",
	descriptor?: PropertyDescriptor,
) {
	if (descriptor) Object.defineProperty(target, key, descriptor);
	else Reflect.deleteProperty(target, key);
}

const GLYPH_WIDTH = 0.55;

interface DrawnText {
	text: string;
	x: number;
	y: number;
	font: string;
}

async function drawShareCard(overrides: Partial<PositionPnlShareImageModel>): Promise<DrawnText[]> {
	const drawn: DrawnText[] = [];
	const context = {
		font: "",
		fillStyle: "",
		textAlign: "left",
		textBaseline: "alphabetic",
		measureText(text: string) {
			return { width: text.length * Number.parseFloat(this.font.split(" ")[1]) * GLYPH_WIDTH };
		},
		fillText(text: string, x: number, y: number) {
			drawn.push({ text, x, y, font: this.font });
		},
	};
	const canvasContext = new Proxy(context, {
		get: (target, property) => (property in target ? target[property as keyof typeof target] : () => undefined),
	});
	vi.stubGlobal("Path2D", class {});
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
		canvasContext as unknown as CanvasRenderingContext2D,
	);
	vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob(["png"])));

	await renderPositionPnlSharePng({ ...imageModel, ...overrides }, palette, null);
	return drawn;
}
