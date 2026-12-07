import { expect, type Page, test } from "@playwright/test";

interface Measured {
	name: string;
	context: string;
	control: boolean;
	logical: string;
	visual: string;
	logicalCore: string;
	visualCore: string;
}

const DIRECTION_CONTROLS = [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069];

async function measure(page: Page): Promise<Measured[]> {
	return page.evaluate((controls) => {
		const isDigit = (character: string) => character >= "0" && character <= "9";
		return [...document.querySelectorAll<HTMLElement>("[data-sample]")].map((element) => {
			const node = element.firstChild;
			if (!(node instanceof Text)) throw new Error(`Sample ${element.dataset.sample} has no text`);
			const text = node.data;
			const characters: { character: string; x: number }[] = [];
			for (let index = 0; index < text.length; index += 1) {
				if (controls.includes(text.charCodeAt(index))) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				characters.push({ character: text[index] ?? "", x: box.left + box.width / 2 });
			}
			const visualOrder = [...characters].sort((left, right) => left.x - right.x);
			const logical = characters.map((entry) => entry.character).join("");
			const visual = visualOrder.map((entry) => entry.character).join("");
			const first = characters.findIndex((entry) => isDigit(entry.character));
			let last = characters.length - 1;
			while (last >= 0 && !isDigit(characters[last]?.character ?? "")) last -= 1;
			const core = characters.slice(first, last + 1);
			const coreSet = new Set(core);
			return {
				name: element.dataset.sample ?? "",
				context: element.dataset.context ?? "",
				control: element.dataset.control === "true",
				logical,
				visual,
				logicalCore: core.map((entry) => entry.character).join(""),
				visualCore: visualOrder
					.filter((entry) => coreSet.has(entry))
					.map((entry) => entry.character)
					.join(""),
			};
		});
	}, DIRECTION_CONTROLS);
}

async function open(page: Page, numberFormat: string, locale: "ar" | "en") {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto(`/number-bidi.html?numberFormat=${numberFormat}&locale=${locale}`);
	await expect(page.locator(`main[data-ready="true"][data-format="${numberFormat}"]`)).toBeVisible();
	await page.evaluate(async () => {
		await document.fonts.load("14px 'IBM Plex Sans Variable'", "0123456789,.$%-+");
		await document.fonts.ready;
	});
	const usesPlex = await page.evaluate(() =>
		document.fonts.check("14px 'IBM Plex Sans Variable'", `1${String.fromCodePoint(0xa0)}234`),
	);
	expect(usesPlex).toBe(true);
	expect(errors).toEqual([]);
}

const SURFACES = [
	{ label: "desktop dark", viewport: { width: 1440, height: 900 }, colorScheme: "dark" as const, hasTouch: false },
	{ label: "phone light coarse", viewport: { width: 320, height: 640 }, colorScheme: "light" as const, hasTouch: true },
];

for (const surface of SURFACES) {
	test.describe(surface.label, () => {
		test.use({ viewport: surface.viewport, colorScheme: surface.colorScheme, hasTouch: surface.hasTouch });

		for (const numberFormat of ["en-US", "de-DE", "fr-FR"]) {
			test(`lays out every ${numberFormat} number in logical order in an Arabic line`, async ({ page }) => {
				await open(page, numberFormat, "ar");
				const samples = await measure(page);
				expect(samples.filter((sample) => !sample.control)).toHaveLength(20);

				for (const sample of samples) {
					if (sample.control) continue;
					if (sample.context === "bare") {
						expect(sample.visual, `${sample.name} ${JSON.stringify(sample.logical)}`).toBe(sample.logical);
					} else {
						expect(sample.visualCore, `${sample.name} in a sentence`).toBe(sample.logicalCore);
					}
				}

				const control = samples.find((sample) => sample.control && sample.context === "bare");
				expect(control?.visual, "an ASCII space still splits the digits, so the measurement can see a split").toBe("000 10");
			});

			test(`keeps every ${numberFormat} number unchanged in an English line`, async ({ page }) => {
				await open(page, numberFormat, "en");
				for (const sample of await measure(page)) {
					if (sample.control) continue;
					if (sample.context === "bare") expect(sample.visual, sample.name).toBe(sample.logical);
					else expect(sample.visualCore, `${sample.name} in a sentence`).toBe(sample.logicalCore);
				}
			});
		}
	});
}
