// @vitest-environment jsdom

import { HttpRequestError } from "@nktkas/hyperliquid";
import { AbstractWalletError } from "@nktkas/hyperliquid/signing";
import { LegalActionNotAllowedError, WalletAccountMismatchError } from "@sairn/hl-react";
import { useInfo } from "@sairn/hl-react/hooks/useInfo";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act, createContext, Suspense, startTransition, use, useContext, useState } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiWalletActionModal } from "@/components/api-wallet/api-wallet-action-modal";
import { useApiWalletController } from "@/components/api-wallet/use-api-wallet-controller";
import { recordExplicitApprovalDelivery } from "@/hooks/wallet/explicit-approval-delivery";
import { createActionError } from "@/lib/errors/action-error";
import { createI18nRoot } from "./harness/react";

const OWNER = "0x1111111111111111111111111111111111111111";
const OTHER_OWNER = "0x9999999999999999999999999999999999999999";
const AGENT = "0x2222222222222222222222222222222222222222";
const PRIVATE_KEY = `0x${"11".repeat(32)}` as const;
const MAY_HAVE_SUCCEEDED = "may have succeeded";
const EXCHANGE_REJECTED = "Hyperliquid rejected the request";
const PREFLIGHT_UNAVAILABLE = "Fresh API wallet data could not be verified before signing.";
const SESSION_CHANGED = "The active wallet or network changed. Review the account and try again.";
const SIGNING_FAILED = "The wallet could not sign the request. Try again.";
const EMAIL_SIGNING = "Signing with your email wallet";
const WALLET_SIGNING = "Waiting for wallet signature";

type Env = "Mainnet" | "Testnet";

interface WalletSessionFixture {
	authenticated: boolean;
	address: string | undefined;
	walletAddress: string | undefined;
	connectedWalletAddress: string | undefined;
	walletConnected: boolean;
	hasWalletAccess: boolean;
	isConnected: boolean;
	isResolving: boolean;
	sessionMode: "wallet" | "agent-only" | "disconnected";
	walletIntent: "embedded" | "external" | "unavailable";
}

const state = vi.hoisted(() => ({
	activeOwner: null as null | { env: "Mainnet" | "Testnet"; address: string },
	approve: vi.fn(),
	downloadCredential: vi.fn(),
	env: "Mainnet" as "Mainnet" | "Testnet",
	read: vi.fn(),
	wallet: {} as Record<string, unknown>,
	useSessionFixture: (() => ({})) as () => unknown,
}));

vi.mock("@sairn/hl-react", async (importOriginal) => ({
	...(await importOriginal<typeof import("@sairn/hl-react")>()),
	useActiveAgentOwner: () => state.activeOwner,
}));
vi.mock("@sairn/hl-react/transport-provider", () => ({
	useHyperliquidTransport: () => ({ env: state.env, info: { extraAgents: state.read } }),
}));
vi.mock("@/lib/hyperliquid", async () => {
	const { infoQueryOptions } = await import("@sairn/hl-react/query/info");
	return {
		infoQueryOptions,
		useInfo,
		useHyperliquid: () => ({ env: state.env, info: { extraAgents: state.read } }),
	};
});
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useReconnectWallet: () => ({ reconnectWallet: vi.fn() }),
	useWalletSession: () => state.useSessionFixture(),
}));
vi.mock("@/hooks/wallet/use-explicit-agent-approval", () => ({
	useExplicitAgentApproval: () => ({ isPending: false, mutateAsync: state.approve }),
}));
vi.mock("@/hooks/trade/use-master-wallet-action-reason", () => ({
	useMasterWalletActionReason: () => null,
}));
vi.mock("@/components/api-wallet/api-wallet-credentials", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/components/api-wallet/api-wallet-credentials")>()),
	downloadApiWalletCredential: state.downloadCredential,
}));
vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
	Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
	Button: ({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick?: () => void }) => (
		<button type="button" disabled={disabled} onClick={onClick}>
			{children}
		</button>
	),
	Checkbox: () => <input type="checkbox" />,
	ModalContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
	ModalDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
	ModalFooter: ({ children }: { children: ReactNode }) => <footer>{children}</footer>,
	ModalHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
	ModalTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/api-wallet/api-wallet-copy-button", () => ({
	ApiWalletCopyButton: ({ value }: { value: string }) => <span data-copy={value} />,
}));

function connectedSession(owner: string): WalletSessionFixture {
	return {
		authenticated: true,
		address: owner,
		walletAddress: owner,
		connectedWalletAddress: owner,
		walletConnected: true,
		hasWalletAccess: true,
		isConnected: true,
		isResolving: false,
		sessionMode: "wallet",
		walletIntent: "external",
	};
}

/** A reconnect of the same wallet: wagmi still reports its address while the session resolves. */
function resolvingSession(reportedAddress: string | undefined = OWNER): WalletSessionFixture {
	return {
		authenticated: true,
		address: undefined,
		walletAddress: undefined,
		connectedWalletAddress: reportedAddress,
		walletConnected: false,
		hasWalletAccess: false,
		isConnected: false,
		isResolving: true,
		sessionMode: "disconnected",
		walletIntent: "external",
	};
}

/** docs/wallet-session-reconnect-practice.md E2: signed in, the wallet left the directory, not resolving. */
function walletLeftSession(): WalletSessionFixture {
	return {
		authenticated: true,
		address: undefined,
		walletAddress: undefined,
		connectedWalletAddress: undefined,
		walletConnected: false,
		hasWalletAccess: false,
		isConnected: false,
		isResolving: false,
		sessionMode: "disconnected",
		walletIntent: "external",
	};
}

function agentOnlySession(): WalletSessionFixture {
	return {
		authenticated: true,
		address: AGENT,
		walletAddress: undefined,
		connectedWalletAddress: undefined,
		walletConnected: false,
		hasWalletAccess: false,
		isConnected: true,
		isResolving: false,
		sessionMode: "agent-only",
		walletIntent: "unavailable",
	};
}

function approvedAgents(agentName: string) {
	return [{ name: "grid-bot", address: AGENT, validUntil: Number(agentName.split(" ").at(-1)) }];
}

/** What `useExplicitAgentApproval` records about an error raised before or after its transport was asked to send. */
function raisedBeforeSending<T>(error: T): T {
	recordExplicitApprovalDelivery(error, "not-sent");
	return error;
}

function raisedAfterSending<T>(error: T): T {
	recordExplicitApprovalDelivery(error, "maybe-sent");
	return error;
}

function walletWrapped(error: unknown) {
	return new AbstractWalletError("Failed to sign the typed data using the wallet", { cause: error });
}

function reconcileAfterApproval() {
	state.approve.mockImplementation(async ({ agentName }: { agentName: string }) => {
		state.read.mockResolvedValue(approvedAgents(agentName));
		return { status: "ok", response: { type: "default" } };
	});
}

/** A session kept in React state, so a transition can render another one without committing it. */
const SessionContext = createContext<WalletSessionFixture | undefined>(undefined);
state.useSessionFixture = function useSessionFixture() {
	return useContext(SessionContext) ?? state.wallet;
};

let controller: ReturnType<typeof useApiWalletController> | undefined;

function Host() {
	const current = useApiWalletController({ createCredential: () => ({ address: AGENT, privateKey: PRIVATE_KEY }) });
	controller = current;
	if (!current.action) return null;
	return (
		<ApiWalletActionModal
			action={current.action}
			onClose={current.onCloseAction}
			onConfirm={() => void current.onConfirmAction()}
			onVerifyAgain={() => void current.onVerifyAgain()}
			onTogglePrivateKey={current.onTogglePrivateKey}
			onDownloadCredential={current.onDownloadCredential}
			onCredentialSavedChange={current.onCredentialSavedChange}
			onFinish={current.onFinishAction}
		/>
	);
}

describe("API wallet action outcomes", () => {
	let container: HTMLDivElement;
	let root: Root;
	let queryClient: QueryClient;

	beforeEach(async () => {
		vi.useFakeTimers();
		state.activeOwner = null;
		state.env = "Mainnet";
		state.wallet = { ...connectedSession(OWNER) };
		state.read.mockReset().mockResolvedValue([]);
		state.approve.mockReset().mockResolvedValue({ status: "ok", response: { type: "default" } });
		state.downloadCredential.mockReset();
		queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false, gcTime: Infinity, refetchOnWindowFocus: false } },
		});
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		render();
		await act(async () => vi.advanceTimersByTimeAsync(1));
		expect(current().pageState).toBe("empty");
		state.read.mockClear();
	});

	afterEach(() => {
		act(() => root.unmount());
		onlineManager.setOnline(true);
		queryClient.clear();
		container.remove();
		vi.useRealTimers();
	});

	function current() {
		if (!controller) throw new Error("Controller was not captured");
		return controller;
	}

	function render() {
		act(() =>
			root.render(
				<QueryClientProvider client={queryClient}>
					<Host />
				</QueryClientProvider>,
			),
		);
	}

	function setSession(session: WalletSessionFixture, env: Env = state.env) {
		state.wallet = { ...session };
		state.env = env;
		render();
	}

	function prepareAuthorization() {
		act(() => current().onNameChange("grid-bot"));
		act(() => current().onGenerate());
		act(() => current().onAuthorize());
		expect(current().action?.stage).toBe("review");
	}

	async function confirm() {
		await act(async () => {
			const submission = current().onConfirmAction();
			await vi.runAllTimersAsync();
			await submission;
		});
	}

	async function authorizeSuccessfully() {
		prepareAuthorization();
		reconcileAfterApproval();
		await confirm();
		expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		act(() => current().onTogglePrivateKey());
		expect(container.textContent).toContain(PRIVATE_KEY);
		state.read.mockClear();
	}

	function approvedAgentName(): string {
		const params = state.approve.mock.calls[0]?.[0] as { agentName?: string } | undefined;
		if (!params?.agentName) throw new Error("The approval was not requested");
		return params.agentName;
	}

	function currentStepText() {
		return container.querySelector('[aria-current="step"]')?.textContent ?? "";
	}

	function confirmButton() {
		const button = [...container.querySelectorAll("button")].find(
			(candidate) => candidate.textContent === "Sign and authorize",
		);
		if (!button) throw new Error("The confirm button is not rendered");
		return button;
	}

	describe("approval errors raised before the request was sent (N-02)", () => {
		const wrap = (error: unknown) =>
			new AbstractWalletError("Failed to sign the typed data using the wallet", { cause: error });
		const cases: { label: string; error: () => unknown; message: string }[] = [
			{
				label: "terms not accepted",
				error: () => new LegalActionNotAllowedError("terms_required"),
				message: "Accept the Hyperliquid terms before continuing.",
			},
			{
				label: "a blocked owner",
				error: () => new LegalActionNotAllowedError("blocked"),
				message: "This account is not currently permitted to perform trading actions on Hyperliquid.",
			},
			{
				label: "a legal check that timed out",
				error: () => new LegalActionNotAllowedError("status_unavailable", { statusReason: "timeout" }),
				message: "Unable to verify regional availability. Trading is temporarily unavailable.",
			},
			{
				label: "a legal check that was offline",
				error: () => new LegalActionNotAllowedError("status_unavailable", { statusReason: "network" }),
				message: "Unable to verify regional availability. Trading is temporarily unavailable.",
			},
			{
				label: "a rate-limited legal check",
				error: () => new LegalActionNotAllowedError("status_unavailable", { statusReason: "rate_limited" }),
				message: "Unable to verify regional availability. Trading is temporarily unavailable.",
			},
			{
				label: "a legal refusal after signing, wrapped by the SDK",
				error: () => wrap(new LegalActionNotAllowedError("terms_required")),
				message: "Accept the Hyperliquid terms before continuing.",
			},
			{
				label: "a recovered signer that is not the owner",
				error: () => new WalletAccountMismatchError(),
				message: "Selected wallet does not match the connected account. Reconnect your wallet and try again.",
			},
			{
				label: "a recovered signer mismatch wrapped by the SDK",
				error: () => wrap(new WalletAccountMismatchError()),
				message: "Selected wallet does not match the connected account. Reconnect your wallet and try again.",
			},
			{
				label: "a recovered signer mismatch wrapped twice",
				error: () => wrap(wrap(new WalletAccountMismatchError())),
				message: "Selected wallet does not match the connected account. Reconnect your wallet and try again.",
			},
			{
				label: "the approval's own stop for a session that changed after signing",
				error: () => raisedBeforeSending(wrap(createActionError("identity-changed"))),
				message: SESSION_CHANGED,
			},
			{
				label: "a signer failure the transport never saw",
				error: () => raisedBeforeSending(wrap(new Error("Unexpected signer state"))),
				message: SIGNING_FAILED,
			},
		];

		it.each(cases)("returns $label to review with its reason and never reconciles", async ({ error, message }) => {
			prepareAuthorization();
			state.approve.mockRejectedValueOnce(error());

			await confirm();

			expect(state.approve).toHaveBeenCalledOnce();
			expect(state.read).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ stage: "review", locked: false, errorMessage: message });
			expect(current().action?.result).toBeUndefined();
			expect(container.textContent).toContain(message);
			expect(container.textContent).not.toContain(MAY_HAVE_SUCCEEDED);
			expect(container.textContent).not.toContain(EXCHANGE_REJECTED);
			expect(container.textContent).not.toContain("Completed");
			expect(currentStepText()).toContain("Review");
		});

		it("signs the same reviewed key again after a not-sent refusal", async () => {
			prepareAuthorization();
			state.approve.mockRejectedValueOnce(new LegalActionNotAllowedError("terms_required"));
			await confirm();
			expect(current().action?.stage).toBe("review");

			reconcileAfterApproval();
			await confirm();

			expect(state.approve).toHaveBeenCalledTimes(2);
			expect(state.approve.mock.calls[1]?.[0]).toEqual(state.approve.mock.calls[0]?.[0]);
			expect(state.approve.mock.calls[1]?.[0]).toMatchObject({ agentAddress: AGENT });
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		});

		it("reconciles a request that reached the transport even when its error reads like a wallet rejection", async () => {
			prepareAuthorization();
			state.approve.mockImplementationOnce(async ({ agentName }: { agentName: string }) => {
				state.read.mockResolvedValue(approvedAgents(agentName));
				throw raisedAfterSending(new HttpRequestError({ detail: "502 Bad Gateway - user rejected the request" }));
			});

			await confirm();

			expect(state.approve).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
			act(() => current().onDownloadCredential());
			expect(state.downloadCredential).toHaveBeenCalledOnce();
		});

		it("still reconciles an ambiguous failure that carries a not-sent error only as a plain cause", async () => {
			prepareAuthorization();
			state.approve.mockRejectedValueOnce(
				new Error("transport failed", { cause: new LegalActionNotAllowedError("terms_required") }),
			);

			await confirm();

			expect(state.read).toHaveBeenCalledTimes(9);
			expect(current().action).toMatchObject({ stage: "done", result: "unknown" });
		});
	});

	describe("a brief reconnect of the same owner (N-03)", () => {
		it("keeps an unsaved key through a resolving reconnect and a wallet that left, then saves it for the owner", async () => {
			await authorizeSuccessfully();

			setSession(resolvingSession());
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });

			setSession(walletLeftSession());
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });

			setSession(connectedSession(OWNER));
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
			act(() => current().onDownloadCredential());
			act(() => current().onCredentialSavedChange(true));
			act(() => current().onFinishAction());

			expect(state.downloadCredential).toHaveBeenCalledExactlyOnceWith({
				accountAddress: OWNER,
				agentAddress: AGENT,
				agentName: "grid-bot",
				privateKey: PRIVATE_KEY,
			});
			expect(current().action).toBeNull();
		});

		it("lets the key be downloaded and confirmed while the wallet is away", async () => {
			await authorizeSuccessfully();
			setSession(walletLeftSession());

			act(() => current().onDownloadCredential());
			act(() => current().onCredentialSavedChange(true));
			expect(current().action).toMatchObject({ result: "success", credentialSaved: true, privateKey: PRIVATE_KEY });
			act(() => current().onFinishAction());
			await act(async () => vi.runAllTimersAsync());

			expect(state.downloadCredential).toHaveBeenCalledExactlyOnceWith({
				accountAddress: OWNER,
				agentAddress: AGENT,
				agentName: "grid-bot",
				privateKey: PRIVATE_KEY,
			});
			expect(current().action).toBeNull();
			expect(state.read).not.toHaveBeenCalled();
		});

		it("keeps a key saved while the wallet was away open for the returning owner until Finish", async () => {
			await authorizeSuccessfully();
			setSession(walletLeftSession());
			act(() => current().onDownloadCredential());
			act(() => current().onCredentialSavedChange(true));

			setSession(connectedSession(OWNER));
			expect(current().action).toMatchObject({ result: "success", credentialSaved: true });
			act(() => current().onFinishAction());

			expect(current().action).toBeNull();
		});

		it("ends a key saved while the wallet was away when another account appears", async () => {
			await authorizeSuccessfully();
			setSession(walletLeftSession());
			act(() => current().onDownloadCredential());
			act(() => current().onCredentialSavedChange(true));

			setSession({ ...walletLeftSession(), walletConnected: true, connectedWalletAddress: OTHER_OWNER });
			expect(current().action).toBeNull();
			setSession(connectedSession(OWNER));
			expect(current().action).toBeNull();
		});

		it("does not keep a saved but unfinished authorization when the wallet leaves", async () => {
			await authorizeSuccessfully();
			act(() => current().onDownloadCredential());
			act(() => current().onCredentialSavedChange(true));

			setSession(walletLeftSession());

			expect(current().action).toBeNull();
		});

		it("does not keep a key saved while away across a second departure", async () => {
			await authorizeSuccessfully();
			setSession(walletLeftSession());
			act(() => current().onDownloadCredential());
			act(() => current().onCredentialSavedChange(true));
			setSession(connectedSession(OWNER));
			expect(current().action?.credentialSaved).toBe(true);

			setSession(walletLeftSession());

			expect(current().action).toBeNull();
		});

		it.each([
			{ label: "another owner connects directly", steps: [connectedSession(OTHER_OWNER)] },
			{
				label: "another owner connects after the wallet left",
				steps: [walletLeftSession(), connectedSession(OTHER_OWNER)],
			},
			{
				label: "another account is observed while resolving",
				steps: [{ ...resolvingSession(OTHER_OWNER), walletConnected: true }],
			},
			{
				label: "another account is observed after the wallet left",
				steps: [
					walletLeftSession(),
					{ ...walletLeftSession(), walletConnected: true, connectedWalletAddress: OTHER_OWNER },
				],
			},
			{ label: "the same owner returns as an Agent-only session", steps: [agentOnlySession()], agentOwner: true },
		])("clears an unsaved key at once when $label", async ({ steps, agentOwner }) => {
			await authorizeSuccessfully();
			if (agentOwner) state.activeOwner = { env: "Mainnet", address: OWNER };

			for (const step of steps) setSession(step);

			expect(current().action).toBeNull();
			expect(container.textContent).not.toContain(PRIVATE_KEY);
			setSession(connectedSession(OWNER));
			expect(current().action).toBeNull();
			act(() => current().onDownloadCredential());
			expect(state.downloadCredential).not.toHaveBeenCalled();
		});

		it("clears an unsaved key at once when the user signs out", async () => {
			await authorizeSuccessfully();

			setSession({ ...walletLeftSession(), authenticated: false });

			expect(current().action).toBeNull();
			expect(container.textContent).not.toContain(PRIVATE_KEY);
			setSession(connectedSession(OWNER));
			expect(current().action).toBeNull();
		});

		it.each([
			{ label: "directly", steps: [connectedSession(OWNER)] },
			{ label: "after the wallet left", steps: [walletLeftSession(), connectedSession(OWNER)] },
		])("clears an unsaved key at once when the network changes $label", async ({ steps }) => {
			await authorizeSuccessfully();

			for (const step of steps) {
				setSession(step, "Testnet");
				expect(current().action).toBeNull();
				expect(container.textContent).not.toContain(PRIVATE_KEY);
			}

			setSession(connectedSession(OWNER), "Mainnet");
			expect(current().action).toBeNull();
		});

		it("does not keep a review across a wallet that left", async () => {
			prepareAuthorization();

			setSession(walletLeftSession());
			expect(current().action).toBeNull();
			setSession(connectedSession(OWNER));
			expect(current().action).toBeNull();
		});

		it("does not keep an unknown outcome across a wallet that left", async () => {
			prepareAuthorization();
			state.approve.mockRejectedValueOnce(new Error("network response lost"));
			await confirm();
			expect(current().action?.result).toBe("unknown");

			setSession(walletLeftSession());
			expect(current().action).toBeNull();
		});

		it("keeps the review and its key through a resolving reconnect", async () => {
			prepareAuthorization();

			setSession(resolvingSession());
			expect(current().action).toMatchObject({ stage: "review", locked: false });
			setSession(connectedSession(OWNER));
			reconcileAfterApproval();
			await confirm();

			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		});

		it("disables confirm while the session resolves, refuses a click that lands first and keeps the review", async () => {
			prepareAuthorization();
			expect(confirmButton().disabled).toBe(false);
			setSession(resolvingSession());

			expect(confirmButton().disabled).toBe(true);
			await confirm();

			expect(state.approve).not.toHaveBeenCalled();
			expect(state.read).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ stage: "review", errorMessage: PREFLIGHT_UNAVAILABLE });
			setSession(connectedSession(OWNER));
			expect(confirmButton().disabled).toBe(false);
			reconcileAfterApproval();
			await confirm();
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		});

		it("delivers an approval that was awaiting the wallet during a reconnect once the session settles again", async () => {
			prepareAuthorization();
			let answerWallet!: () => void;
			state.approve.mockImplementationOnce(async ({ agentName }: { agentName: string }) => {
				await new Promise<void>((resolve) => {
					answerWallet = resolve;
				});
				state.read.mockResolvedValue(approvedAgents(agentName));
				return { status: "ok", response: { type: "default" } };
			});
			let submission!: Promise<void>;
			await act(async () => {
				submission = current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(1);
			});
			expect(current().action?.stage).toBe("awaiting");

			setSession(resolvingSession());
			expect(current().action?.stage).toBe("awaiting");
			setSession(connectedSession(OWNER));
			await act(async () => {
				answerWallet();
				await vi.runAllTimersAsync();
				await submission;
			});

			const readsAfterPreflight = state.read.mock.calls.slice(1).map(([params]) => params);
			expect(readsAfterPreflight.length).toBeGreaterThan(0);
			expect(readsAfterPreflight.every((params) => params.user === OWNER)).toBe(true);
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		});

		it("returns to review when the wallet answers before the reconnect settles, then signs the same key again", async () => {
			prepareAuthorization();
			let answerWallet!: () => void;
			state.approve.mockImplementationOnce(async () => {
				await new Promise<void>((resolve) => {
					answerWallet = resolve;
				});
				throw raisedBeforeSending(walletWrapped(createActionError("identity-changed")));
			});
			let submission!: Promise<void>;
			await act(async () => {
				submission = current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(1);
			});
			expect(current().action?.stage).toBe("awaiting");

			setSession(resolvingSession());
			await act(async () => {
				answerWallet();
				await vi.runAllTimersAsync();
				await submission;
			});

			expect(state.read).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ stage: "review", locked: false, errorMessage: SESSION_CHANGED });
			expect(container.textContent).not.toContain(MAY_HAVE_SUCCEEDED);
			setSession(connectedSession(OWNER));
			reconcileAfterApproval();
			await confirm();
			expect(state.approve).toHaveBeenCalledTimes(2);
			expect(state.approve.mock.calls[1]?.[0]).toEqual(state.approve.mock.calls[0]?.[0]);
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		});

		it("does not sign when a reconnect starts while the preflight reads", async () => {
			prepareAuthorization();
			let answerRead!: (agents: unknown) => void;
			state.read.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						answerRead = resolve;
					}),
			);
			let submission!: Promise<void>;
			await act(async () => {
				submission = current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(1);
			});
			expect(current().action?.locked).toBe(true);

			setSession(resolvingSession());
			await act(async () => {
				answerRead([]);
				await vi.runAllTimersAsync();
				await submission;
			});

			expect(state.approve).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ stage: "review", locked: false, errorMessage: PREFLIGHT_UNAVAILABLE });
			setSession(connectedSession(OWNER));
			reconcileAfterApproval();
			await confirm();
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		});

		it("keeps the email-wallet signing copy while the session resolves", async () => {
			setSession({ ...connectedSession(OWNER), walletIntent: "embedded" });
			prepareAuthorization();
			let answerWallet!: () => void;
			state.approve.mockImplementationOnce(async ({ agentName }: { agentName: string }) => {
				await new Promise<void>((resolve) => {
					answerWallet = resolve;
				});
				state.read.mockResolvedValue(approvedAgents(agentName));
				return { status: "ok", response: { type: "default" } };
			});
			let submission!: Promise<void>;
			await act(async () => {
				submission = current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(1);
			});
			expect(container.textContent).toContain(EMAIL_SIGNING);

			setSession({ ...resolvingSession(), walletIntent: "unavailable" });
			expect(current().action?.stage).toBe("awaiting");
			expect(container.textContent).toContain(EMAIL_SIGNING);
			expect(container.textContent).not.toContain(WALLET_SIGNING);

			setSession({ ...connectedSession(OWNER), walletIntent: "embedded" });
			await act(async () => {
				answerWallet();
				await vi.runAllTimersAsync();
				await submission;
			});
			expect(current().action).toMatchObject({ stage: "done", result: "success" });
		});

		it("verifies an unknown outcome again while the session resolves", async () => {
			prepareAuthorization();
			state.approve.mockRejectedValueOnce(new Error("network response lost"));
			await confirm();
			expect(current().action?.result).toBe("unknown");
			state.read.mockReset().mockResolvedValue(approvedAgents(approvedAgentName()));

			setSession(resolvingSession());
			await act(async () => {
				void current().onVerifyAgain();
				await vi.runAllTimersAsync();
			});

			expect(state.read).toHaveBeenCalledWith({ user: OWNER }, expect.any(AbortSignal));
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		});
	});

	describe("reads that do not pause (G3-05)", () => {
		it("reaches the unknown outcome when the network drops during reconciliation", async () => {
			prepareAuthorization();
			state.approve.mockImplementationOnce(async () => {
				onlineManager.setOnline(false);
				state.read.mockRejectedValue(new TypeError("Failed to fetch"));
				return { status: "ok", response: { type: "default" } };
			});

			await act(async () => {
				void current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(120_000);
			});

			expect(current().action).toMatchObject({ stage: "done", result: "unknown", locked: false });
			expect(state.read).toHaveBeenCalledTimes(9);
			expect(container.textContent).toContain(MAY_HAVE_SUCCEEDED);
		});

		it("reaches the unknown outcome again when Verify again runs offline", async () => {
			prepareAuthorization();
			state.approve.mockImplementationOnce(async () => {
				onlineManager.setOnline(false);
				state.read.mockRejectedValue(new TypeError("Failed to fetch"));
				return { status: "ok", response: { type: "default" } };
			});
			await act(async () => {
				void current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(120_000);
			});
			expect(current().action?.result).toBe("unknown");
			state.read.mockClear();

			await act(async () => {
				void current().onVerifyAgain();
				await vi.advanceTimersByTimeAsync(120_000);
			});

			expect(current().action).toMatchObject({ stage: "done", result: "unknown", locked: false });
			expect(state.read).toHaveBeenCalledTimes(8);
			expect(state.approve).toHaveBeenCalledOnce();
		});

		it("stops waiting for a preflight read after ten seconds without signing", async () => {
			prepareAuthorization();
			state.read.mockImplementation(() => new Promise(() => undefined));

			await act(async () => {
				void current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(9_999);
			});
			expect(current().action?.locked).toBe(true);
			await act(async () => vi.advanceTimersByTimeAsync(1));

			expect(state.approve).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ stage: "review", locked: false, errorMessage: PREFLIGHT_UNAVAILABLE });
		});

		it("reads fresh data even after the device clock moved back", async () => {
			vi.setSystemTime(Date.now() - 120_000);
			prepareAuthorization();
			reconcileAfterApproval();

			await confirm();

			expect(current().action).toMatchObject({ stage: "done", result: "success" });
			expect(state.read.mock.calls.length).toBeGreaterThanOrEqual(2);
		});

		it("writes a verified read back to the page list", async () => {
			await authorizeSuccessfully();

			expect(current().agents.map((agent) => agent.address)).toEqual([AGENT]);
			expect(state.read).not.toHaveBeenCalled();
		});

		it("drops a page fetch that started before a verified read and answers after it", async () => {
			prepareAuthorization();
			let answerPage!: (agents: unknown) => void;
			state.read.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						answerPage = resolve;
					}),
			);
			await act(async () => {
				current().onRetry();
				await vi.advanceTimersByTimeAsync(1);
			});
			reconcileAfterApproval();

			await confirm();
			expect(current().action).toMatchObject({ stage: "done", result: "success" });
			await act(async () => {
				answerPage([]);
				await vi.advanceTimersByTimeAsync(1);
			});

			expect(current().agents.map((agent) => agent.address)).toEqual([AGENT]);
		});

		it("keeps a newer page list that arrived while the preflight read", async () => {
			prepareAuthorization();
			let answerPreflight!: (agents: unknown) => void;
			state.read.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						answerPreflight = resolve;
					}),
			);
			state.approve.mockImplementationOnce(() => new Promise(() => undefined));
			await act(async () => {
				void current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(1);
			});
			state.read.mockResolvedValueOnce(approvedAgents("grid-bot 4102444800000"));
			await act(async () => {
				current().onRetry();
				await vi.advanceTimersByTimeAsync(1);
			});
			expect(current().agents.map((agent) => agent.address)).toEqual([AGENT]);

			await act(async () => {
				answerPreflight([]);
				await vi.advanceTimersByTimeAsync(1);
			});

			expect(state.approve).toHaveBeenCalledTimes(1);
			expect(current().agents.map((agent) => agent.address)).toEqual([AGENT]);
		});

		it("stops the read in flight when the identity changes", async () => {
			prepareAuthorization();
			let readSignal: AbortSignal | undefined;
			state.read.mockImplementationOnce((_params: unknown, signal: AbortSignal) => {
				readSignal = signal;
				return new Promise(() => undefined);
			});
			await act(async () => {
				void current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(1);
			});
			expect(readSignal?.aborted).toBe(false);

			setSession(connectedSession(OTHER_OWNER));

			expect(readSignal?.aborted).toBe(true);
			expect(current().action).toBeNull();
			await act(async () => vi.runAllTimersAsync());
			expect(state.approve).not.toHaveBeenCalled();
		});

		it("lets a preflight finish while a render for another account is suspended and then abandoned", async () => {
			let setLiveSession!: (session: WalletSessionFixture) => void;
			let suspendedBy: Promise<void> | undefined;
			function SuspendWhilePending() {
				if (suspendedBy) use(suspendedBy);
				return null;
			}
			function SessionHost() {
				const [session, setSession] = useState(connectedSession(OWNER));
				setLiveSession = setSession;
				return (
					<SessionContext.Provider value={session}>
						<Suspense fallback={null}>
							<Host />
							<SuspendWhilePending />
						</Suspense>
					</SessionContext.Provider>
				);
			}
			act(() =>
				root.render(
					<QueryClientProvider client={queryClient}>
						<SessionHost />
					</QueryClientProvider>,
				),
			);
			await act(async () => vi.advanceTimersByTimeAsync(1));
			prepareAuthorization();
			reconcileAfterApproval();
			let answerRead!: (agents: unknown) => void;
			state.read.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						answerRead = resolve;
					}),
			);
			let submission!: Promise<void>;
			await act(async () => {
				submission = current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(1);
			});

			suspendedBy = new Promise<void>(() => undefined);
			await act(async () => {
				startTransition(() => setLiveSession(connectedSession(OTHER_OWNER)));
				await vi.advanceTimersByTimeAsync(1);
			});
			await act(async () => {
				answerRead([]);
				await vi.advanceTimersByTimeAsync(1);
			});
			suspendedBy = undefined;
			await act(async () => {
				startTransition(() => setLiveSession(connectedSession(OWNER)));
				await vi.runAllTimersAsync();
				await submission;
			});

			expect(state.approve).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ stage: "done", result: "success", privateKey: PRIVATE_KEY });
		});

		it("bounds every reconciliation read that never answers", async () => {
			prepareAuthorization();
			state.approve.mockImplementationOnce(async () => {
				state.read.mockImplementation(() => new Promise(() => undefined));
				return { status: "ok", response: { type: "default" } };
			});

			await act(async () => {
				void current().onConfirmAction();
				await vi.advanceTimersByTimeAsync(8 * 10_000 + 7 * 1_000 - 1);
			});
			expect(current().action?.stage).toBe("reconciling");
			await act(async () => vi.advanceTimersByTimeAsync(1));

			expect(current().action).toMatchObject({ stage: "done", result: "unknown", locked: false });
			expect(state.read).toHaveBeenCalledTimes(9);
		});
	});
});
