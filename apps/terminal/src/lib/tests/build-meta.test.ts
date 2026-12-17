import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILD_META_PATH } from "@/config/api-paths";
import { APP_NAME } from "@/config/app";
import { createBuildMeta } from "@/config/build-meta";
import { createBuildMetaForMode, createBuildMetaPlugin, resolveChartLibraryHashForCommand } from "../../../vite.config";

const terminalPackage = JSON.parse(
	readFileSync(fileURLToPath(new URL("../../../package.json", import.meta.url)), "utf8"),
) as {
	version: string;
};

describe("build metadata", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("describes the build identity with the fail-closed pairing, AI trading, deposit and card funding gates", () => {
		expect(
			createBuildMeta({
				version: "1.2.3",
				commit: "abc123",
				release: "release-1",
				builtAt: "2026-09-13T00:00:00.000Z",
				pairing: { enabled: true },
				agents: { enabled: true, autoEnabled: false },
				cctpDeposits: { mainnetSponsoredWallet: true, testnetExternalWallet: false, testnetSponsoredWallet: true },
				privyFiatFunding: { mainnet: false, testnet: true },
			}),
		).toEqual({
			name: APP_NAME,
			version: "1.2.3",
			commit: "abc123",
			release: "release-1",
			builtAt: "2026-09-13T00:00:00.000Z",
			chartLibraryScript: "/charting_library/charting_library.js?v=abc123",
			mobileSync: {
				enabled: true,
			},
			agents: {
				enabled: true,
				autoEnabled: false,
			},
			cctpDeposits: {
				mainnetSponsoredWallet: true,
				testnetExternalWallet: false,
				testnetSponsoredWallet: true,
			},
			privyFiatFunding: {
				mainnet: false,
				testnet: true,
			},
		});
	});

	it("derives the static build metadata from the package and the mode environment", () => {
		const meta = createBuildMetaForMode("production");
		expect(meta.name).toBe(APP_NAME);
		expect(meta.version).toBe(terminalPackage.version);
		expect(meta.commit).not.toBe("");
		expect(Object.keys(meta.mobileSync)).toEqual(["enabled"]);
		expect(typeof meta.mobileSync.enabled).toBe("boolean");
		expect(Object.keys(meta.agents)).toEqual(["enabled", "autoEnabled"]);
		expect(Object.keys(meta.cctpDeposits).sort()).toEqual([
			"mainnetSponsoredWallet",
			"testnetExternalWallet",
			"testnetSponsoredWallet",
		]);
		expect(Object.keys(meta.privyFiatFunding).sort()).toEqual(["mainnet", "testnet"]);
		expect(typeof meta.privyFiatFunding.mainnet).toBe("boolean");
	});

	it.each([
		["true", "false", { mainnet: true, testnet: false }],
		["false", "true", { mainnet: false, testnet: true }],
		["TRUE", "1", { mainnet: false, testnet: false }],
	])(
		"records the card funding flags of the build environment, mainnet %s and testnet %s",
		(mainnet, testnet, expected) => {
			vi.stubEnv("VITE_PRIVY_FIAT_FUNDING_MAINNET_ENABLED", mainnet);
			vi.stubEnv("VITE_PRIVY_FIAT_FUNDING_TESTNET_ENABLED", testnet);

			expect(createBuildMetaForMode("production").privyFiatFunding).toEqual(expected);
		},
	);

	it("never records automatic AI trading without stage 1", () => {
		const input = {
			version: "1.2.3",
			commit: "abc123",
			release: "release-1",
			builtAt: "2026-09-13T00:00:00.000Z",
			pairing: { enabled: false },
			cctpDeposits: { mainnetSponsoredWallet: false, testnetExternalWallet: false, testnetSponsoredWallet: false },
			privyFiatFunding: { mainnet: false, testnet: false },
		};
		expect(createBuildMeta({ ...input, agents: { enabled: false, autoEnabled: true } }).agents).toEqual({
			enabled: false,
			autoEnabled: false,
		});
		expect(createBuildMeta({ ...input, agents: { enabled: true, autoEnabled: true } }).agents).toEqual({
			enabled: true,
			autoEnabled: true,
		});
	});

	it.each([
		["true", "true", { enabled: true, autoEnabled: true }],
		["true", "false", { enabled: true, autoEnabled: false }],
		["false", "true", { enabled: false, autoEnabled: false }],
		["TRUE", "1", { enabled: false, autoEnabled: false }],
	])("records the AI trading flags of the build environment, stage 1 %s and stage 2a %s", (enabled, auto, expected) => {
		vi.stubEnv("VITE_AGENTS_ENABLED", enabled);
		vi.stubEnv("VITE_AGENTS_AUTO_ENABLED", auto);

		expect(createBuildMetaForMode("production").agents).toEqual(expected);
	});

	it("emits build-meta.json into the client output only", () => {
		const meta = createBuildMetaForMode("production");
		const plugin = createBuildMetaPlugin(meta);
		const applyToEnvironment = plugin.applyToEnvironment as (environment: { name: string }) => boolean;
		expect(applyToEnvironment({ name: "client" })).toBe(true);
		expect(applyToEnvironment({ name: "server" })).toBe(false);

		const emitFile = vi.fn();
		const generateBundle = plugin.generateBundle as unknown as (this: { emitFile: typeof emitFile }) => void;
		generateBundle.call({ emitFile });
		expect(emitFile).toHaveBeenCalledWith({
			type: "asset",
			fileName: BUILD_META_PATH.slice(1),
			source: `${JSON.stringify(meta)}\n`,
		});
	});

	it("names the hashed loader only for a build, so the dev server keeps the commit-versioned file", () => {
		expect(resolveChartLibraryHashForCommand("serve")).toBe("");
		expect(resolveChartLibraryHashForCommand("build")).toMatch(/^[0-9a-f]{16}$/);
	});

	it("emits the TradingView loader under its content hash next to the metadata that names it", () => {
		const meta = createBuildMetaForMode("production");
		const hash = /^\/charting_library\/charting_library\.([0-9a-f]{16})\.js$/.exec(meta.chartLibraryScript)?.[1];
		expect(hash).toBeDefined();

		const emitFile = vi.fn();
		const generateBundle = createBuildMetaPlugin(meta).generateBundle as unknown as (this: {
			emitFile: typeof emitFile;
		}) => void;
		generateBundle.call({ emitFile });
		const entry = emitFile.mock.calls
			.map(([file]) => file)
			.find((file) => file.fileName === meta.chartLibraryScript.slice(1));
		expect(entry?.type).toBe("asset");
		expect(createHash("sha256").update(entry.source).digest("hex").slice(0, 16)).toBe(hash);
	});
});
