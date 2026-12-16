/** @vitest-environment jsdom */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PositionPnlShareData } from "@/components/trade/positions/position-dialog-types";
import { createI18nRoot } from "@/lib/tests/harness/react";

const mocks = vi.hoisted(() => ({ moduleLoads: 0 }));

vi.mock("@/components/trade/positions/position-pnl-share-modal", () => {
	mocks.moduleLoads += 1;
	return {
		PositionPnlShareModal: ({
			position,
			onOpenChange,
		}: {
			position: PositionPnlShareData | null;
			onOpenChange: (open: boolean) => void;
		}) => (
			<button type="button" data-testid="share-dialog" onClick={() => onOpenChange(false)}>
				{position?.coin ?? "closing"}
			</button>
		),
	};
});

import {
	PositionPnlShareHost,
	positionPnlShareIntentProps,
} from "@/components/trade/positions/position-pnl-share-host";

const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const position = { coin: "BTC" } as PositionPnlShareData;

function listSourceFiles(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return entry.name === "tests" || entry.name === "__tests__" ? [] : listSourceFiles(path);
		return /\.tsx?$/.test(entry.name) ? [path] : [];
	});
}

describe("PositionPnlShareHost", () => {
	let container: HTMLDivElement;
	let root: ReturnType<typeof createI18nRoot>;
	const onOpenChange = vi.fn<(open: boolean) => void>();

	function render(value: PositionPnlShareData | null) {
		return act(async () => {
			root.render(<PositionPnlShareHost position={value} onOpenChange={onOpenChange} />);
		});
	}

	beforeEach(() => {
		onOpenChange.mockClear();
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("requests the dialog code on intent, not on mount, and opens without a loading shell once it is warm", async () => {
		await render(null);
		expect(mocks.moduleLoads).toBe(0);
		expect(container.innerHTML).toBe("");

		await act(() => positionPnlShareIntentProps.onPointerEnter());
		expect(mocks.moduleLoads).toBe(1);

		await render(position);
		const dialog = container.querySelector<HTMLButtonElement>('[data-testid="share-dialog"]');
		expect(dialog?.textContent).toBe("BTC");
		act(() => dialog?.click());
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);

		await render(null);
		expect(container.querySelector('[data-testid="share-dialog"]')).toBe(dialog);
		expect(mocks.moduleLoads).toBe(1);
	});

	it.each(["positions/position-row.tsx", "mobile/mobile-position-card.tsx"])(
		"is warmed by the share button of %s only while that button can open it",
		(file) => {
			const source = readFileSync(join(SOURCE_ROOT, "components/trade", file), "utf8");
			expect(source.match(/positionPnlShareIntentProps : null/g)).toHaveLength(1);
			expect(source).toMatch(/disabled=\{!canShare\}\s+\{\.\.\.\(canShare \? positionPnlShareIntentProps : null\)\}/);
		},
	);

	it("is the only module that reaches the dialog, so the dialog stays out of the trade startup closure", () => {
		const importers = listSourceFiles(SOURCE_ROOT)
			.filter((file) => /["'][^"'\n]*\/position-pnl-share-modal["']/.test(readFileSync(file, "utf8")))
			.map((file) => relative(SOURCE_ROOT, file));
		expect(importers).toEqual(["components/trade/positions/position-pnl-share-host.tsx"]);

		const host = readFileSync(join(SOURCE_ROOT, importers[0] ?? ""), "utf8");
		expect(host).toContain('() => import("./position-pnl-share-modal")');
		expect(host).not.toMatch(/from\s+["'][^"'\n]*position-pnl-share-modal["']/);
	});
});
