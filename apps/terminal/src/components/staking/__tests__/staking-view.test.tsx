// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exchangeActionFailure } from "@/lib/errors/action-error";
import { formatDateTime, shortenAddress } from "@/lib/format";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { createI18nRoot } from "@/lib/tests/harness/react";
import type { StakingValidatorView } from "../domain/staking";
import { StakingView, type StakingViewProps } from "../staking-view";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const OTHER_OWNER = "0x5555555555555555555555555555555555555555" as const;
const ACTIVE = "0x2222222222222222222222222222222222222222" as const;
const JAILED = "0x3333333333333333333333333333333333333333" as const;
const INACTIVE = "0x4444444444444444444444444444444444444444" as const;
const HASH = `0x${"ab".repeat(32)}` as const;
const SYSTEM_FINALIZATION_HASH = `0x${"0".repeat(64)}` as const;

const toastMocks = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const numberFormatSetting = vi.hoisted(() => ({ locale: "en-US" }));
const scopedOutcomes = vi.hoisted(() => vi.fn(() => toastMocks));
vi.mock("@/components/funds-action/account-outcome-toast", () => ({ accountOutcomeToast: scopedOutcomes }));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => numberFormatSetting.locale,
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));

function validator(
	address: `0x${string}`,
	name: string,
	status: "active" | "jailed" | "inactive",
): StakingValidatorView {
	const isJailed = status === "jailed";
	const isActive = status === "active";
	const stats = { uptimeFraction: "0.99", predictedApr: "0.03", nSamples: 70 };
	return {
		validator: address,
		signer: OWNER,
		name,
		description: `${name} description`,
		nRecentBlocks: 10,
		stakeRaw: 100_000_000,
		stakeApproximateHype: "1",
		isJailed,
		unjailableAfter: isJailed ? 1_800_000_000_000 : null,
		isActive,
		commission: "0.03",
		status,
		stats: { day: stats, week: stats, month: stats },
		delegatedAmount: status === "active" ? "4" : "0",
		lockedUntilTimestamp: status === "active" ? 1_700_000_000_000 : null,
		selectedStats: stats,
	};
}

function props(overrides: Partial<StakingViewProps> = {}): StakingViewProps {
	const validators = [
		validator(ACTIVE, "Active Validator", "active"),
		validator(JAILED, "Jailed Validator", "jailed"),
		validator(INACTIVE, "Inactive Validator", "inactive"),
	];
	return {
		env: "Mainnet",
		pageState: "normal",
		publicState: "ready",
		accountState: "ready",
		ownerAddress: OWNER,
		hasExactMasterSigner: true,
		agentOnlySession: false,
		validators,
		validatorViews: validators,
		period: "week",
		setPeriod: vi.fn(),
		networkStakeApproximate: "3",
		weightedApr: "0.03",
		account: {
			summary: {
				delegated: "4",
				undelegated: "2",
				totalPendingWithdrawal: "1.5",
				nPendingWithdrawals: 2,
			},
			delegations: [{ validator: ACTIVE, amount: "4", lockedUntilTimestamp: 1_700_000_000_000 }],
			rewards: [{ time: 1_700_000_000_000, source: "delegation", totalAmount: "0.1" }],
			history: [
				{
					time: 1_700_000_000_000,
					hash: HASH,
					action: { type: "undelegate", validator: ACTIVE, amount: "1" },
				},
				{
					time: 1_700_000_000_001,
					hash: HASH,
					action: { type: "withdrawalInitiated", amount: "1" },
				},
				{
					time: 1_700_000_000_002,
					hash: SYSTEM_FINALIZATION_HASH,
					action: { type: "withdrawalFinalized", amount: "0.5" },
				},
			],
			spotHypeAvailable: "8",
			stakingLink: null,
		},
		isReconnecting: false,
		retryPublic: vi.fn(),
		retryAccount: vi.fn(),
		connectMasterWallet: vi.fn(),
		onActionSubmit: vi.fn(),
		...overrides,
	};
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
	const match = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);
	if (!(match instanceof HTMLButtonElement)) throw new Error(`Missing button: ${label}`);
	return match;
}

function activeTableScrollRegion(container: HTMLElement): HTMLElement | null {
	const activeTab = container.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
	const panelId = activeTab?.getAttribute("aria-controls");
	if (!panelId) return null;
	return (
		container.ownerDocument
			.getElementById(panelId)
			?.querySelector<HTMLElement>('[data-slot="table-scroll-container"]') ?? null
	);
}

function ltrValues(container: HTMLElement): string[] {
	return [...container.querySelectorAll('bdi[dir="ltr"]')].map((element) => element.textContent?.trim() ?? "");
}

describe("StakingView", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		numberFormatSetting.locale = "en-US";
		Object.defineProperty(window, "matchMedia", {
			configurable: true,
			value: vi.fn().mockReturnValue({
				addEventListener: vi.fn(),
				matches: false,
				removeEventListener: vi.fn(),
			}),
		});
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
		vi.restoreAllMocks();
		toastMocks.error.mockReset();
		toastMocks.success.mockReset();
	});

	function settledSession(result: "success" | "rejected" | "apiError" | "unknown"): StakingViewProps["actionSession"] {
		return {
			submission: { request: { kind: "cDeposit" }, amount: "1", wei: 100_000_000 },
			identityKey: "mainnet:owner",
			state: { stage: "done", result },
			errorMessage: result === "success" || result === "unknown" ? null : result,
			failure: null,
			match: result === "success" ? { hash: HASH, time: 1 } : null,
			reference: null,
			recoveredFromMarker: false,
		} as StakingViewProps["actionSession"];
	}

	it("reports a verified staking operation once through a notification and closes the dialog", () => {
		const onActionClose = vi.fn();
		const onActionRetry = vi.fn();
		const viewProps = props({ actionSession: settledSession("success"), onActionClose, onActionRetry });
		act(() => root.render(<StakingView {...viewProps} />));
		act(() => root.render(<StakingView {...viewProps} />));

		expect(scopedOutcomes).toHaveBeenCalledWith({ env: "Mainnet", owner: OWNER });
		expect(toastMocks.success).toHaveBeenCalledExactlyOnceWith("Moved 1 HYPE to staking", expect.anything());
		expect(onActionClose).toHaveBeenCalledOnce();
		expect(onActionRetry).not.toHaveBeenCalled();
		expect(document.body.textContent).not.toContain("Operation in progress");
	});

	it.each([
		["rejected", "rejected", "Authorization rejected", "No operation was submitted."],
		["apiError", "apiError", "Request rejected", "No changes were made."],
		[
			"apiError",
			"preflightFailed",
			"Request not submitted",
			"Fresh eligibility or account data could not be verified. Review and try again.",
		],
	] as const)(
		"reports a %s (%s) staking request and returns to the review step",
		(result, code, title, description) => {
			const onActionClose = vi.fn();
			const onActionRetry = vi.fn();
			const actionSession = { ...settledSession(result), errorMessage: code } as StakingViewProps["actionSession"];
			act(() => root.render(<StakingView {...props({ actionSession, onActionClose, onActionRetry })} />));

			expect(toastMocks.error).toHaveBeenCalledExactlyOnceWith(title, expect.objectContaining({ description }));
			expect(onActionRetry).toHaveBeenCalledOnce();
			expect(onActionClose).not.toHaveBeenCalled();
		},
	);

	it("shows the exchange's own rejection text in the failure notice", () => {
		const text = `Staking request rejected: ${"insufficient balance for the requested amount ".repeat(4).trim()}`;
		const actionSession = {
			...settledSession("apiError"),
			failure: exchangeActionFailure(text),
		} as StakingViewProps["actionSession"];
		act(() => root.render(<StakingView {...props({ actionSession })} />));

		expect(toastMocks.error).toHaveBeenCalledExactlyOnceWith(
			"Request rejected",
			expect.objectContaining({ description: text }),
		);
	});

	it("leaves an unconfirmed staking operation to the in-dialog verification path", () => {
		const onActionClose = vi.fn();
		const onActionRetry = vi.fn();
		act(() =>
			root.render(
				<StakingView {...props({ actionSession: settledSession("unknown"), onActionClose, onActionRetry })} />,
			),
		);

		expect(toastMocks.success).not.toHaveBeenCalled();
		expect(toastMocks.error).not.toHaveBeenCalled();
		expect(onActionClose).not.toHaveBeenCalled();
		expect(onActionRetry).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain("Status not confirmed");
		expect(document.body.textContent).toContain("Verify again");
	});

	it("renders official validator states, aggregate pending data, and four distinct action entry points", () => {
		act(() => root.render(<StakingView {...props()} />));

		expect(container.textContent).toContain("Active Validator");
		expect(container.textContent).toContain("Jailed Validator");
		expect(container.textContent).toContain("Inactive Validator");
		expect(ltrValues(container)).toContain("1.5 HYPE");
		expect(ltrValues(container)).toContain("2/5");
		const count = [...container.querySelectorAll('bdi[dir="ltr"]')].find((element) => element.textContent === "2/5");
		expect(count?.parentElement?.className).toContain("gap-x-2");
		expect(count?.className).not.toMatch(/\bm[se]-/);
		expect(container.textContent).toContain("Transfers to Spot use a seven-day queue");
		expect(container.textContent).toContain("no individual unlock time or progress is inferred");
		expect(button(container, "Spot to staking").disabled).toBe(false);
		expect(button(container, "Staking to Spot").disabled).toBe(false);
		expect(button(container, "Delegate").disabled).toBe(false);
		expect(button(container, "Undelegate").disabled).toBe(false);

		const allDelegateButtons = [...container.querySelectorAll("button")].filter(
			(candidate) => candidate.textContent?.trim() === "Delegate",
		) as HTMLButtonElement[];
		expect(allDelegateButtons).toHaveLength(3);
		expect(allDelegateButtons.slice(1).every((candidate) => candidate.disabled)).toBe(true);
		expect(container.querySelector("table")?.className).toContain("min-w-[var(--staking-validator-table-min)]");
		expect(container.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe("Staking detail views");
	});

	it.each([
		["amount entry", "owner", { ownerAddress: OTHER_OWNER }],
		["local review", "owner", { ownerAddress: OTHER_OWNER }],
		["amount entry", "network", { env: "Testnet" }],
		["local review", "network", { env: "Testnet" }],
	] as const)("discards a delegation draft in %s when the %s changes", (stage, _identity, change) => {
		const initial = props();
		const next = { ...initial, ...change, onActionSubmit: vi.fn() };
		act(() => root.render(<StakingView {...initial} />));
		act(() => button(container, "Delegate").click());
		act(() => button(document.body, "Max").click());
		expect(document.body.querySelector<HTMLInputElement>('[role="dialog"] input[inputmode="decimal"]')?.value).toBe(
			"2.00",
		);
		if (stage === "local review") {
			act(() => button(document.body, "Review").click());
			expect(button(document.body, "Continue securely").disabled).toBe(false);
		}

		act(() => root.render(<StakingView {...next} />));
		const oldDialog = document.body.querySelector('[role="dialog"]');
		if (oldDialog) {
			if (stage === "amount entry") act(() => button(document.body, "Review").click());
			act(() => button(document.body, "Continue securely").click());
		}
		expect(next.onActionSubmit).not.toHaveBeenCalled();
		expect(oldDialog).toBeNull();

		act(() => root.render(<StakingView {...initial} />));
		expect(document.body.querySelector('[role="dialog"]')).toBeNull();
		expect(initial.onActionSubmit).not.toHaveBeenCalled();

		act(() => root.render(<StakingView {...next} />));
		act(() => button(container, "Delegate").click());
		expect(document.body.querySelector<HTMLInputElement>('[role="dialog"] input[inputmode="decimal"]')?.value).toBe("");
		act(() => button(document.body, "Max").click());
		act(() => button(document.body, "Review").click());
		act(() => button(document.body, "Continue securely").click());
		expect(next.onActionSubmit).toHaveBeenCalledExactlyOnceWith({
			request: expect.objectContaining({ kind: "delegate", validator: ACTIVE }),
			amount: "2",
			wei: 200_000_000,
		});
	});

	it("keeps the current owner's draft mounted when the language changes", () => {
		act(() => root.render(<StakingView {...props()} />));
		act(() => button(container, "Delegate").click());
		act(() => button(document.body, "Max").click());
		const amountInput = document.body.querySelector<HTMLInputElement>('[role="dialog"] input[inputmode="decimal"]');
		expect(amountInput?.value).toBe("2.00");

		act(() => i18n.loadAndActivate({ locale: "fr", messages: {} }));
		expect(document.body.querySelector('[role="dialog"] input[inputmode="decimal"]')).toBe(amountInput);
		expect(amountInput?.value).toBe("2.00");
	});

	it("isolates account, validator, HYPE, ratio, reward, and transaction values from RTL copy", () => {
		act(() => root.render(<StakingView {...props()} />));

		expect(ltrValues(container)).toEqual(
			expect.arrayContaining([shortenAddress(OWNER, 6, 6), "≈ 3 HYPE", "4 HYPE", "1.5 HYPE", "2/5", "≈ 1 HYPE", "99%"]),
		);

		act(() => button(container, "Staking rewards").click());
		expect(ltrValues(container)).toContain("+0.1 HYPE");

		act(() => button(container, "Staking actions").click());
		expect(ltrValues(container)).toEqual(expect.arrayContaining(["1 HYPE", shortenAddress(HASH, 6, 6)]));
	});

	it("writes HYPE amounts and ratios with the number-format separators, keeping their truncation", () => {
		const active = {
			...validator(ACTIVE, "Active Validator", "active"),
			stakeApproximateHype: "1234567.89",
			delegatedAmount: "12345.67891234",
			commission: "0.035",
			selectedStats: { uptimeFraction: "0.99", predictedApr: "0.0312345", nSamples: 70 },
		};
		const base = props();
		const viewProps = props({
			validators: [active],
			validatorViews: [active],
			networkStakeApproximate: "1234567.89",
			weightedApr: "0.12345",
			account: base.account
				? {
						...base.account,
						summary: { ...base.account.summary, delegated: "12345.67891234", totalPendingWithdrawal: "1500.5" },
						rewards: [{ time: 1_700_000_000_000, source: "delegation", totalAmount: "1234.12345678" }],
					}
				: null,
		});
		act(() => root.render(<StakingView {...viewProps} />));
		const table = container.querySelector("table");
		expect(ltrValues(container)).toEqual(
			expect.arrayContaining(["≈ 1,234,567 HYPE", "12,345.6789 HYPE", "1,500.5 HYPE", "2/5", "99%", "3.12%", "3.5%"]),
		);
		expect(container.textContent).toContain("Estimated APR 12.34%");

		numberFormatSetting.locale = "de-DE";
		act(() => notifyNumberFormatChange());

		expect(container.querySelector("table")).toBe(table);
		expect(ltrValues(container)).toEqual(
			expect.arrayContaining(["≈ 1.234.567 HYPE", "12.345,6789 HYPE", "1.500,5 HYPE", "2/5", "99%", "3,12%", "3,5%"]),
		);
		expect(container.textContent).toContain("Estimated APR 12,34%");
		expect(container.textContent).toContain("12.345,6789 HYPE");

		act(() => button(container, "Staking rewards").click());
		expect(ltrValues(container)).toContain("+1.234,12345678 HYPE");

		numberFormatSetting.locale = "fr-FR";
		act(() => notifyNumberFormatChange());
		expect(ltrValues(container)).toContain("+1\u00a0234,12345678 HYPE");
	});

	it("formats the staking success notification with the number format active when it opens", () => {
		numberFormatSetting.locale = "de-DE";
		const session = settledSession("success");
		if (session) session.submission = { ...session.submission, amount: "1234.5" };
		act(() => root.render(<StakingView {...props({ actionSession: session, onActionClose: vi.fn() })} />));

		expect(toastMocks.success).toHaveBeenCalledExactlyOnceWith("Moved 1.234,5 HYPE to staking", expect.anything());
	});

	it("names and makes the validator table scroll region keyboard reachable only when it overflows", () => {
		mockValidatorTableWidths({ clientWidth: 320, scrollWidth: 960 });
		act(() => root.render(<StakingView {...props()} />));

		let scrollRegion = activeTableScrollRegion(container);
		expect(scrollRegion?.getAttribute("role")).toBe("region");
		expect(scrollRegion?.getAttribute("aria-label")).toBe("Validator performance table");
		expect(scrollRegion?.tabIndex).toBe(0);

		act(() => button(container, "Staking rewards").click());
		scrollRegion = activeTableScrollRegion(container);
		expect(scrollRegion?.getAttribute("aria-label")).toBe("Staking rewards table");
		expect(scrollRegion?.tabIndex).toBe(0);

		act(() => button(container, "Staking actions").click());
		scrollRegion = activeTableScrollRegion(container);
		expect(scrollRegion?.getAttribute("aria-label")).toBe("Staking action history table");
		expect(scrollRegion?.tabIndex).toBe(0);
	});

	it("does not add a keyboard stop when the validator table fits", () => {
		mockValidatorTableWidths({ clientWidth: 960, scrollWidth: 960 });
		act(() => root.render(<StakingView {...props()} />));

		const scrollRegion = container.querySelector<HTMLElement>('[data-slot="table-scroll-container"]');
		expect(scrollRegion?.hasAttribute("role")).toBe(false);
		expect(scrollRegion?.hasAttribute("aria-label")).toBe(false);
		expect(scrollRegion?.tabIndex).toBe(-1);
	});

	it("describes automatic compounding without offering a reward collection control", () => {
		act(() => root.render(<StakingView {...props()} />));
		act(() => button(container, "Staking rewards").click());
		expect(container.textContent).toContain("automatically redelegated");
		expect(container.textContent).not.toMatch(/\bclaim\b/iu);
		expect(container.textContent).toContain("Reward source");
		expect(container.textContent).toContain("Delegation");
		expect(container.textContent).not.toContain(ACTIVE);
	});

	it.each(["Staking rewards", "Staking actions"])(
		"rewrites the %s times in the active language without remounting the table",
		(tabLabel) => {
			act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
			act(() => root.render(<StakingView {...props()} />));
			act(() => button(container, tabLabel).click());
			const table = activeTableScrollRegion(container);
			expect(container.textContent).toContain(formatDateTime(1_700_000_000_000, { locale: "en" }));

			act(() => i18n.loadAndActivate({ locale: "zh", messages: {} }));

			expect(activeTableScrollRegion(container)).toBe(table);
			expect(container.textContent).toContain(formatDateTime(1_700_000_000_000, { locale: "zh" }));
			expect(container.textContent).not.toContain(formatDateTime(1_700_000_000_000, { locale: "en" }));
		},
	);

	it("keeps undelegation and the Mainnet Spot transfer as separate history semantics", () => {
		act(() => root.render(<StakingView {...props()} />));
		act(() => button(container, "Staking actions").click());

		expect(container.textContent).toContain("Undelegated from Active Validator");
		expect(container.textContent).toContain("Staking to Spot · initiated");
		expect(container.textContent).toContain("Staking to Spot · finalized");
		expect(container.textContent).toContain("System finalization · hash unavailable");
		const explorerLink = container.querySelector(`a[href*="${HASH}"]`) as HTMLAnchorElement | null;
		expect(explorerLink?.target).toBe("_blank");
		expect(explorerLink?.rel).toBe("noopener");
		expect(container.querySelector(`a[href*="${SYSTEM_FINALIZATION_HASH}"]`)).toBeNull();
	});

	it("shows the approximately five-minute queue throughout the Testnet view and modal", () => {
		act(() => root.render(<StakingView {...props({ env: "Testnet" })} />));

		expect(container.textContent).toContain("Testnet queue, which takes approximately five minutes");
		expect(container.textContent).toContain("approximately five-minute queue on Testnet");
		expect(container.textContent).not.toContain("seven-day queue");

		act(() => button(container, "Staking to Spot").click());
		expect(document.body.textContent).toContain(
			"Starts the approximately five-minute Testnet transfer queue from staking balance to Spot.",
		);
		expect(document.body.textContent).toContain("Testnet queue: approximately five minutes");
		expect(document.body.textContent).toContain(
			"Only this transfer starts the Testnet queue, which takes approximately five minutes.",
		);
	});

	it("shows an Agent-only owner as read-only and disables every funding action", () => {
		act(() =>
			root.render(
				<StakingView
					{...props({
						pageState: "nonSigning",
						hasExactMasterSigner: false,
					})}
				/>,
			),
		);

		expect(container.textContent).toContain("Agent/API wallet is never used as the staking owner or signer");
		expect(button(container, "Spot to staking").disabled).toBe(true);
		expect(button(container, "Staking to Spot").disabled).toBe(true);
		expect(
			[...container.querySelectorAll("button")]
				.filter((candidate) => ["Delegate", "Undelegate"].includes(candidate.textContent?.trim() ?? ""))
				.every((candidate) => candidate.disabled),
		).toBe(true);
	});

	it("explains an Agent-only phone session with the one desktop-required reason and no reconnect action", () => {
		const connectMasterWallet = vi.fn();
		act(() =>
			root.render(
				<StakingView
					{...props({
						pageState: "nonSigning",
						hasExactMasterSigner: false,
						agentOnlySession: true,
						connectMasterWallet,
					})}
				/>,
			),
		);

		const reason = "This phone uses a desktop-approved trading key. This action needs the master wallet on desktop.";
		expect(container.textContent).toContain(reason);
		expect(container.textContent).not.toContain("Reconnect master wallet");
		expect(container.textContent).not.toContain("Master wallet required");
		const actions = [...container.querySelectorAll<HTMLButtonElement>("button")].filter((candidate) =>
			["Spot to staking", "Staking to Spot", "Delegate", "Undelegate"].includes(candidate.textContent?.trim() ?? ""),
		);
		expect(actions.length).toBeGreaterThanOrEqual(4);
		for (const action of actions) {
			expect(action.disabled || action.getAttribute("aria-disabled") === "true").toBe(true);
			const reasonId = action.getAttribute("aria-describedby");
			expect(reasonId ? document.getElementById(reasonId)?.textContent : null).toContain(reason);
		}
		expect(connectMasterWallet).not.toHaveBeenCalled();
	});

	it("fails closed on account errors with only a neutral retry while preserving verified public validators", () => {
		const retryAccount = vi.fn();
		act(() =>
			root.render(
				<StakingView
					{...props({
						pageState: "error",
						accountState: "failed",
						account: null,
						weightedApr: null,
						retryAccount,
					})}
				/>,
			),
		);

		expect(container.textContent).toContain("Active Validator");
		expect(container.textContent).not.toContain("Balances remain unknown");
		expect(container.textContent).not.toContain("unavailable");
		expect(container.textContent).not.toContain("0 HYPE");
		expect(container.textContent).toContain("Estimated APR --");
		expect(button(container, "Spot to staking").disabled).toBe(true);
		expect(
			[...container.querySelectorAll("button")]
				.filter((candidate) => candidate.textContent?.trim() === "Delegate")
				.every((candidate) => candidate.disabled),
		).toBe(true);
		const retry = [...container.querySelectorAll("button")].find((candidate) =>
			candidate.textContent?.includes("Retry"),
		);
		act(() => (retry as HTMLButtonElement | undefined)?.click());
		expect(retryAccount).toHaveBeenCalledOnce();
	});

	it("wraps validator names and descriptions instead of truncating them, and adds press feedback to explorer links", () => {
		const onActionClose = vi.fn();
		act(() => root.render(<StakingView {...props({ actionSession: settledSession("success"), onActionClose })} />));

		const firstCell = container.querySelector("tbody tr td:first-child");
		const paragraphs = [...(firstCell?.querySelectorAll("p") ?? [])];
		expect(paragraphs).toHaveLength(2);
		for (const paragraph of paragraphs) {
			expect(paragraph.className).not.toContain("truncate");
			expect(paragraph.className).toContain("break-words");
		}

		const toastOptions = toastMocks.success.mock.calls[0]?.[1] as { description?: { props?: { className?: string } } };
		expect(toastOptions?.description?.props?.className).toMatch(/active:(opacity-60|bg-fill-weak)/);

		act(() => button(container, "Staking actions").click());
		const explorerLink = container.querySelector<HTMLAnchorElement>(`a[href*="${HASH}"]`);
		expect(explorerLink?.className).toMatch(/active:(opacity-60|bg-fill-weak)/);
	});
});

function mockValidatorTableWidths({ clientWidth, scrollWidth }: { clientWidth: number; scrollWidth: number }) {
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
		return this.dataset.slot === "table-scroll-container" ? clientWidth : 0;
	});
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
		return this.dataset.slot === "table-scroll-container" ? scrollWidth : 0;
	});
}
