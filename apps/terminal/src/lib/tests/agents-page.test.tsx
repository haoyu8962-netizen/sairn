// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { i18n } from "@lingui/core";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	isRedirect,
	Outlet,
	RouterProvider,
} from "@tanstack/react-router";
import { act, type ComponentType } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsClientSetup } from "@/components/agents/agents-client-setup";
import { AgentsView } from "@/components/agents/agents-view";
import { AGENT_CLIENTS, type AgentClientConfig, getAgentsConnectionUrl, getVisibleAgentClients } from "@/config/agents";
import { createI18nRoot } from "./harness/react";

const testState = vi.hoisted(() => ({
	agents: { enabled: false, autoEnabled: false },
	boot: vi.fn(() => Promise.resolve()),
	tradeRestricted: false,
	resolving: false,
	writeText: vi.fn(async (_text: string) => {}),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-router")>()),
	createFileRoute: () => (options: unknown) => options,
}));
vi.mock("@/config/agents-features", () => ({ AGENTS_FEATURES: testState.agents }));
vi.mock("@/lib/navigation/boot-dashboard-route", () => ({ bootDashboardRoute: testState.boot }));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({
		tradeRestricted: testState.tradeRestricted,
		actionsBlocked: testState.tradeRestricted || testState.resolving,
	}),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/agents/agents-page", () => ({
	AgentsPage: ({ available }: { available: boolean }) => <div data-agents-route={available ? "page" : "unavailable"} />,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const brand = JSON.parse(readFileSync(resolve(__dirname, "../../../../../brand/brand.json"), "utf8")) as {
	domains: { primary: { apex: string } };
	name: { lowercase: string };
};
const MAINNET_URL = `https://mcp.${brand.domains.primary.apex}/v1/mainnet`;

function withVerified(ids: readonly string[]): AgentClientConfig[] {
	return AGENT_CLIENTS.map((client) => ({ ...client, verified: ids.includes(client.id) }));
}

describe("AI trading client list", () => {
	it("derives the connection address of each network from the primary domain", () => {
		expect(getAgentsConnectionUrl("mainnet")).toBe(MAINNET_URL);
		expect(getAgentsConnectionUrl("testnet")).toBe(`https://mcp.${brand.domains.primary.apex}/v1/testnet`);
	});

	it("writes the documented add commands with the user scope and at most three steps", () => {
		const commands = Object.fromEntries(
			AGENT_CLIENTS.flatMap((client) =>
				client.setup.kind === "command" ? [[client.id, client.setup.command(MAINNET_URL)]] : [],
			),
		);
		expect(commands).toEqual({
			"claude-code": `claude mcp add --transport http ${brand.name.lowercase} --scope user ${MAINNET_URL}`,
			codex: `codex mcp add ${brand.name.lowercase} --url ${MAINNET_URL}`,
		});
		for (const client of AGENT_CLIENTS) {
			expect(client.steps.length, client.id).toBeGreaterThan(0);
			expect(client.steps.length, client.id).toBeLessThanOrEqual(3);
		}
	});

	it("shows only the generic entry until a client is recorded as tested", () => {
		expect(AGENT_CLIENTS.filter((client) => client.verified)).toEqual([]);
		expect(getVisibleAgentClients().map((client) => client.id)).toEqual(["other"]);
		expect(getVisibleAgentClients(withVerified(["codex"])).map((client) => client.id)).toEqual(["codex", "other"]);
	});
});

describe("AI trading page", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		testState.tradeRestricted = false;
		testState.resolving = false;
		testState.agents.enabled = false;
		testState.agents.autoEnabled = false;
		testState.boot.mockClear();
		sessionStorage.clear();
		testState.writeText.mockClear();
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: testState.writeText } });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function setupValue() {
		return container.querySelector<HTMLElement>("[data-agents-setup-value]");
	}

	function copyButtonFor(element: HTMLElement | null) {
		return container.querySelector<HTMLButtonElement>(`button[aria-describedby="${element?.id}"]`);
	}

	it("offers the connection address and the generic steps without a picker or empty slots", async () => {
		act(() => root.render(<AgentsClientSetup network="mainnet" />));
		expect(container.querySelector('[role="radiogroup"]')).toBeNull();
		expect(setupValue()?.textContent).toBe(MAINNET_URL);
		expect(setupValue()?.getAttribute("dir")).toBe("ltr");
		expect(container.textContent).toContain("Connection address");
		expect(container.querySelectorAll("ol > li")).toHaveLength(3);
		expect(container.textContent).not.toContain("Claude Code");
		expect(container.textContent).not.toContain("Codex");
		expect(container.querySelector("[data-agents-local-control]")?.textContent).toMatch(
			/^If your AI can run programs on your computer or control your browser, confirm orders on your phone/,
		);

		await act(async () => copyButtonFor(setupValue())?.click());
		expect(testState.writeText).toHaveBeenLastCalledWith(MAINNET_URL);
	});

	it("lets the user pick a tested client and copies its whole command", async () => {
		act(() => root.render(<AgentsClientSetup network="mainnet" clients={withVerified(["claude-code", "codex"])} />));
		const radios = [...container.querySelectorAll<HTMLElement>('[role="radio"]')];
		expect(radios).toHaveLength(3);
		expect(container.querySelector('[role="radiogroup"]')?.getAttribute("aria-label")).toBe("Your AI");
		expect(setupValue()?.textContent).toBe(
			`claude mcp add --transport http ${brand.name.lowercase} --scope user ${MAINNET_URL}`,
		);
		expect(container.querySelector("[data-agents-local-control]")?.textContent).toMatch(
			/^An AI like this can run programs/,
		);

		act(() => radios[1]?.click());
		const command = `codex mcp add ${brand.name.lowercase} --url ${MAINNET_URL}`;
		expect(setupValue()?.textContent).toBe(command);
		expect(setupValue()?.className).not.toMatch(/\btruncate\b|\bline-clamp|\bnowrap\b/);
		await act(async () => copyButtonFor(setupValue())?.click());
		expect(testState.writeText).toHaveBeenLastCalledWith(command);
		expect(copyButtonFor(setupValue())?.textContent).toBe("Copied");

		act(() => radios[2]?.click());
		expect(setupValue()?.textContent).toBe(MAINNET_URL);
		expect(copyButtonFor(setupValue())?.textContent).toBe("Copy");
		expect(container.querySelector("[data-agents-local-control]")?.textContent).toMatch(/^If your AI can/);
	});

	it("drops the copied state when the language changes the copied prompt", async () => {
		act(() => root.render(<AgentsView network="mainnet" />));
		const prompt = () => container.querySelectorAll<HTMLElement>("li p")[1] ?? null;
		await act(async () => copyButtonFor(prompt())?.click());
		expect(copyButtonFor(prompt())?.textContent).toBe("Copied");

		const id = createHash("sha256")
			.update("How far are my positions from liquidation?\x1f")
			.digest("base64")
			.slice(0, 6);
		act(() => i18n.loadAndActivate({ locale: "zh", messages: { [id]: "我的仓位离强平还有多远？" } }));
		expect(prompt()?.textContent).toBe("我的仓位离强平还有多远？");
		expect(copyButtonFor(prompt())?.textContent).toBe("Copy");
	});

	it("writes the draft prompt's amount and percentage with the number formatters", () => {
		act(() => root.render(<AgentsView network="mainnet" />));
		expect(container.querySelectorAll<HTMLElement>("li p")[2]?.textContent).toBe(
			"Draft a limit order to buy 100 USDC of BTC spot, 2% below the current price.",
		);
	});

	it("explains why a market draft can show a different value before confirmation", () => {
		act(() => root.render(<AgentsView network="mainnet" />));
		expect(container.textContent).toContain("mark price for size (rounded down) and Order Value");
		expect(container.textContent).toContain("AI estimates use the mid price when available");
		expect(container.textContent).toContain("The fill value may exceed your USDC amount.");
		expect(container.textContent).toContain("Sharing your address tells the AI provider it's yours.");
	});

	it("renders the stage 1 blocks for a visitor without a wallet", async () => {
		act(() => root.render(<AgentsView network="mainnet" />));
		expect(container.querySelector("h1")?.textContent).toBe("AI Trading");
		expect([...container.querySelectorAll("h2")].map((heading) => heading.textContent)).toEqual([
			"Connect your AI",
			"What your AI can see",
			"Try asking",
			"Questions",
		]);
		expect(container.querySelector("[data-agents-region-note]")).toBeNull();
		expect(container.textContent).not.toMatch(/coming soon/i);
		expect(container.querySelectorAll("li button")).toHaveLength(3);

		const prompt = container.querySelector<HTMLElement>("li p");
		await act(async () => copyButtonFor(prompt)?.click());
		expect(testState.writeText).toHaveBeenLastCalledWith(prompt?.textContent);

		const triggers = [...container.querySelectorAll<HTMLButtonElement>("[data-slot='collapsible-trigger']")];
		expect(triggers).toHaveLength(6);
		expect(triggers[0]?.getAttribute("aria-expanded")).toBe("false");
		act(() => triggers[0]?.click());
		expect(triggers[0]?.getAttribute("aria-expanded")).toBe("true");
		act(() => triggers[1]?.click());
		expect(container.textContent).toContain("Not through this connection.");
		expect(container.textContent).toContain("sends AI-drafted orders only after confirmation");
		expect(container.textContent).toContain("can't tell who clicked Confirm");
	});

	it("says above the connection steps that orders are unavailable in a restricted region", () => {
		testState.tradeRestricted = true;
		testState.agents.autoEnabled = true;
		act(() => root.render(<AgentsView network="mainnet" />));
		const note = container.querySelector("[data-agents-region-note]");
		expect(note?.textContent).toContain("Your AI can still look up markets.");
		expect(note?.compareDocumentPosition(setupValue() as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		expect(container.textContent).not.toContain("Personal executor");
	});

	it("waits for the regional decision before offering a personal connection", () => {
		testState.agents.enabled = testState.agents.autoEnabled = true;
		testState.resolving = true;
		act(() => root.render(<AgentsView network="mainnet" />));
		expect(container.textContent).not.toContain("Personal executor");
		expect(setupValue()?.textContent).toBe(MAINNET_URL);
	});

	it.each(["mainnet", "testnet"] as const)(
		"keeps %s public drafts distinct from personal setup and copies a read-only check",
		async (network) => {
			testState.agents.enabled = testState.agents.autoEnabled = true;
			const page = createRootRoute({ component: () => <AgentsView network={network} /> });
			const router = createRouter({ routeTree: page, history: createMemoryHistory({ initialEntries: ["/"] }) });
			await act(async () => {
				await router.load();
				root.render(<RouterProvider router={router} />);
			});
			const radios = container.querySelectorAll<HTMLButtonElement>('[role="radio"]');
			expect(radios.length).toBe(2);
			// At 320px the Russian and Vietnamese options wrap. Preserve room for the 44px touch targets.
			expect(radios[0].closest('[role="radiogroup"]')?.classList.contains("gap-y-7")).toBe(true);
			expect(setupValue()?.textContent).toBe(getAgentsConnectionUrl(network));
			expect(container.querySelector("[data-personal-setup]")).toBeNull();
			act(() => radios[1].click());
			const setup = container.querySelector("[data-personal-setup]");
			expect(setup?.textContent).toContain(network);
			expect(setup?.querySelector('a[href="/api-wallet"]')).toBeTruthy();
			expect(setup?.querySelector('a[target="_blank"]')?.getAttribute("rel")).toContain("noreferrer");
			expect(setupValue()).toBeNull();
			expect(container.textContent).not.toContain("tell it your account address");
			const prompt = container.querySelector<HTMLElement>("li p");
			await act(async () => copyButtonFor(prompt)?.click());
			expect(testState.writeText).toHaveBeenLastCalledWith(expect.stringContaining(`get_status on ${network}`));
			const id = createHash("sha256").update("Personal executor\x1f").digest("base64").slice(0, 6);
			act(() => i18n.loadAndActivate({ locale: "zh", messages: { [id]: "个人执行器" } }));
			expect(container.textContent).toContain("个人执行器");
			expect(container.querySelector("[data-personal-setup]")).toBe(setup);
			act(() => radios[0].click());
			expect(setupValue()?.textContent).toBe(getAgentsConnectionUrl(network));
			expect(container.querySelector("[data-personal-setup]")).toBeNull();
		},
	);

	it.each([
		[false, "unavailable"],
		[true, "page"],
	])("serves /agents behind the gate (enabled %s)", async (enabled, expected) => {
		testState.agents.enabled = enabled;
		vi.resetModules();
		const { Route } = (await import("@/routes/agents.index")) as unknown as {
			Route: { component: ComponentType; beforeLoad: () => unknown };
		};
		const Component = Route.component;
		act(() => root.render(<Component />));
		expect(container.querySelector("[data-agents-route]")?.getAttribute("data-agents-route")).toBe(expected);
	});

	it.each([false, true])(
		"erases an order link fragment before /agents/order renders and keeps it only in this tab when on (gate %s)",
		async (enabled) => {
			testState.agents.enabled = enabled;
			vi.resetModules();
			const { Route } = (await import("@/routes/agents.order")) as unknown as {
				Route: { component: ComponentType; beforeLoad: (context: { location: { hash: string } }) => unknown };
			};
			let thrown: unknown;
			try {
				Route.beforeLoad({ location: { hash: "v=1&net=testnet&id=0x5341" } });
			} catch (error) {
				thrown = error;
			}
			expect(isRedirect(thrown)).toBe(true);
			const options = (thrown as { options: { to?: string; hash?: unknown; replace?: boolean } }).options;
			expect(options).toMatchObject({ to: "/agents/order", replace: true });
			expect(options.hash).toBeUndefined();
			expect(testState.boot).not.toHaveBeenCalled();
			const stored = sessionStorage.getItem("agents-order-draft-v1");
			expect(stored === null ? null : JSON.parse(stored).fragment).toBe(enabled ? "v=1&net=testnet&id=0x5341" : null);

			expect(Route.beforeLoad({ location: { hash: "" } })).toBeInstanceOf(Promise);
			expect(testState.boot).toHaveBeenCalledTimes(1);
			const Component = Route.component;
			act(() => root.render(<Component />));
			expect(container.querySelector("[data-agents-route]")?.getAttribute("data-agents-route")).toBe(
				enabled ? "page" : "unavailable",
			);
		},
	);

	async function loadOrderRoute(enabled: boolean) {
		testState.agents.enabled = enabled;
		vi.resetModules();
		return (
			(await import("@/routes/agents.order")) as unknown as {
				Route: {
					component: ComponentType;
					beforeLoad: (context: { location: { hash: string; searchStr: string } }) => unknown;
				};
			}
		).Route;
	}

	it.each([
		["/agents/order#v=1&net=testnet&acct=0x0000000000000000000000000000000000000001"],
		["/agents/order?acct=demo"],
		["/agents/order?acct=demo&net=testnet#v=1&id=0x5341"],
	])("replaces %s with the bare path in the real router history before rendering", async (entry) => {
		vi.spyOn(window, "scrollTo").mockImplementation(() => {});
		const orderRoute = await loadOrderRoute(true);
		const rendered: string[] = [];
		let router: ReturnType<typeof createRouter> | undefined;
		const rootRoute = createRootRoute({ component: Outlet });
		const routes = [
			createRoute({ getParentRoute: () => rootRoute, path: "/", component: () => <main data-page="/" /> }),
			createRoute({
				getParentRoute: () => rootRoute,
				path: "/agents/order",
				beforeLoad: ({ location }) => orderRoute.beforeLoad({ location }),
				component: () => {
					rendered.push(router?.state.location.href ?? "");
					const Component = orderRoute.component;
					return <Component />;
				},
			}),
		];
		const history = createMemoryHistory({ initialEntries: ["/", entry], initialIndex: 1 });
		router = createRouter({ routeTree: rootRoute.addChildren(routes), history, defaultPendingMinMs: 0 });
		await act(async () => {
			await router.load();
			root.render(<RouterProvider router={router} />);
		});

		expect(history.location.href).toBe("/agents/order");
		expect(router.state.location.href).toBe("/agents/order");
		expect(router.state.location.searchStr).toBe("");
		expect(router.state.location.hash).toBe("");
		expect(history.length).toBe(2);
		expect(container.querySelector("[data-agents-route]")?.getAttribute("data-agents-route")).toBe("page");

		await act(async () => {
			history.back();
			await router.load();
		});
		expect(history.location.href).toBe("/");
		await act(async () => {
			history.forward();
			await router.load();
		});
		expect(history.location.href).toBe("/agents/order");
		expect(rendered.length).toBeGreaterThan(0);
		expect(new Set(rendered)).toEqual(new Set(["/agents/order"]));
	});
});
