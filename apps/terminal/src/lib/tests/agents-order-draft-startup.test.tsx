// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ts from "typescript";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const SRC = resolve(__dirname, "../..");
const HL_CORE_SRC = resolve(SRC, "../../../packages/hl-core/src");
const TRADE_PAGE_ENTRIES = [
	"components/trade/trade-terminal-page.tsx",
	"components/trade/tradebox/trade-panel.tsx",
	"components/trade/mobile/mobile-trade-view.tsx",
	"stores/use-order-entry-store.ts",
];
const PANEL_FILES = ["components/trade/tradebox/trade-panel.tsx", "components/trade/mobile/mobile-trade-view.tsx"];
const LINK_CODE_PACKAGES = [/^@noble\/hashes(\/|$)/];
const LINK_CODE_MODULES = ["order-link.ts", "draft-check.ts", "market-ids.ts", "cloid.ts"].map((name) =>
	join(HL_CORE_SRC, name),
);
const LAZY_AGENT_MODULES = [
	"components/agents/order-draft/agent-draft-host.tsx",
	"components/agents/order-draft/agent-draft-hint.tsx",
	"components/agents/order-draft/agent-draft-surface.tsx",
	"components/agents/order-draft/agent-draft-bridge-impl.ts",
	"components/agents/order-draft/agent-draft-commands.ts",
	"components/agents/agents-order-view.tsx",
	"domain/agents/order-draft.ts",
	"lib/agents/agent-draft-submit.ts",
	"lib/agents/draft-claim-journal.ts",
	"lib/agents/draft-claims.ts",
	"lib/agents/order-link-network.ts",
	"stores/use-agent-draft-store.ts",
];
/**
 * What the trade page may load at startup for AI drafts: the flag, the session record and its review watch, the
 * form watch, the bridge, the slot and its failure row. None of them holds draft logic.
 */
const STARTUP_AGENT_MODULES = [
	"components/agents/order-draft/agent-draft-host-mount.tsx",
	"components/agents/order-draft/agent-draft-loader.ts",
	"components/agents/order-draft/agent-draft-slot.tsx",
	"components/agents/order-draft/agent-draft-hint-row.tsx",
	"config/agents-features.ts",
	"config/agents-flags.ts",
	"lib/agents/order-draft-bridge.ts",
	"lib/agents/order-draft-form-watch.ts",
	"lib/agents/order-draft-session.ts",
];

const state = vi.hoisted(() => ({
	agents: { enabled: false, autoEnabled: false },
	load: vi.fn(async () => ({ AgentDraftHost: () => null })),
	loaded: null as unknown,
	loadState: "idle" as "idle" | "loading" | "loaded" | "failed",
	listeners: new Set<() => void>(),
}));

vi.mock("@/config/agents-features", () => ({ AGENTS_FEATURES: state.agents }));
vi.mock("@/components/agents/order-draft/agent-draft-loader", () => ({
	loadAgentDraftModules: state.load,
	getLoadedAgentDraftModules: () => state.loaded,
	getAgentDraftLoadState: () => state.loadState,
	subscribeAgentDraftLoadState: (listener: () => void) => {
		state.listeners.add(listener);
		return () => state.listeners.delete(listener);
	},
}));
vi.mock("@/components/agents/agents-page", () => ({ AgentsPage: () => null }));
vi.mock("@/lib/navigation/boot-dashboard-route", () => ({ bootDashboardRoute: () => undefined }));

function resolveLocal(from: string, specifier: string): string | null {
	let base: string;
	if (specifier.startsWith("@/")) base = join(SRC, specifier.slice(2));
	else if (specifier.startsWith("@sairn/hl-core/")) base = join(HL_CORE_SRC, specifier.slice("@sairn/hl-core/".length));
	else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
	else return null;
	for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
		if (existsSync(candidate) && candidate.match(/\.tsx?$/)) return candidate;
	}
	return null;
}

function isTypeOnly(statement: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
	if (ts.isExportDeclaration(statement)) {
		if (statement.isTypeOnly) return true;
		const clause = statement.exportClause;
		return !!clause && ts.isNamedExports(clause) && clause.elements.every((element) => element.isTypeOnly);
	}
	const clause = statement.importClause;
	if (!clause) return false;
	if (clause.isTypeOnly) return true;
	const bindings = clause.namedBindings;
	return (
		!clause.name &&
		!!bindings &&
		ts.isNamedImports(bindings) &&
		bindings.elements.length > 0 &&
		bindings.elements.every((element) => element.isTypeOnly)
	);
}

function staticImportGraph(entries: readonly string[]) {
	const files = new Set<string>();
	const packages = new Map<string, string>();
	const queue = entries.map((entry) => join(SRC, entry));
	while (queue.length > 0) {
		const file = queue.pop() as string;
		if (files.has(file)) continue;
		files.add(file);
		const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
		for (const statement of source.statements) {
			if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
			if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
			if (isTypeOnly(statement)) continue;
			const specifier = statement.moduleSpecifier.text;
			const local = resolveLocal(file, specifier);
			if (local) queue.push(local);
			else if (!specifier.startsWith(".") && !specifier.startsWith("@/")) {
				packages.set(specifier, relative(SRC, file));
			}
		}
	}
	return { files: [...files].map((file) => relative(SRC, file)), absolute: [...files], packages };
}

describe("AI drafts stay off the trade page's startup path", () => {
	it("keeps the link decoder, the market directory and the hashing library out of the static imports", () => {
		const { files, absolute, packages } = staticImportGraph(TRADE_PAGE_ENTRIES);
		expect(absolute.some((file) => file.startsWith(HL_CORE_SRC))).toBe(true);
		expect(absolute.filter((file) => LINK_CODE_MODULES.includes(file))).toEqual([]);
		expect(files.length).toBeGreaterThan(50);
		const linkCode = [...packages].filter(([specifier]) =>
			LINK_CODE_PACKAGES.some((pattern) => pattern.test(specifier)),
		);
		expect(linkCode).toEqual([]);
		expect(files.filter((file) => LAZY_AGENT_MODULES.includes(file))).toEqual([]);
		const agentFiles = files.filter((file) => /(^|\/)agents?[-/]|order-draft/.test(file)).sort();
		expect(agentFiles).toEqual([...STARTUP_AGENT_MODULES].sort());
	});

	it("renders the draft slot and asks the bridge only behind the feature flag", () => {
		for (const file of PANEL_FILES) {
			const source = ts.createSourceFile(file, readFileSync(join(SRC, file), "utf8"), ts.ScriptTarget.Latest, true);
			const guarded: string[] = [];
			function isGuarded(node: ts.Node): boolean {
				for (let parent = node.parent; parent; parent = parent.parent) {
					if (
						(ts.isBinaryExpression(parent) || ts.isConditionalExpression(parent)) &&
						/^AGENTS_FEATURES\.enabled\b/.test(
							(ts.isBinaryExpression(parent) ? parent.left : parent.condition).getText(source),
						)
					)
						return true;
				}
				return false;
			}
			function visit(node: ts.Node) {
				if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === "AgentDraftSlot") {
					guarded.push(`slot:${isGuarded(node)}`);
				}
				if (ts.isCallExpression(node) && node.expression.getText(source) === "prepareAgentDraftOrder") {
					guarded.push(`bridge:${isGuarded(node)}`);
				}
				ts.forEachChild(node, visit);
			}
			visit(source);
			expect(guarded, file).toEqual(["bridge:true", "slot:true"]);
		}
	});
});

describe("the AI draft host mount", () => {
	let root: Root;
	let container: HTMLDivElement;

	beforeEach(() => {
		sessionStorage.clear();
		state.agents.enabled = false;
		state.load.mockReset();
		state.load.mockImplementation(async () => ({ AgentDraftHost: () => null }));
		state.loaded = null;
		state.loadState = "idle";
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	async function mount() {
		const { AgentDraftHostMount } = await import("@/components/agents/order-draft/agent-draft-host-mount");
		await act(async () => root.render(<AgentDraftHostMount orderEntryDraftReady />));
	}

	function storeRecord() {
		sessionStorage.setItem(
			"agents-order-draft-v1",
			JSON.stringify({
				version: 1,
				fragment: "v=1",
				instance: "0123456789abcdef0123456789abcdef",
				openedAt: 1,
				acceptedAt: 1,
			}),
		);
	}

	it("loads nothing while the feature is off, even with a stored link", async () => {
		storeRecord();
		await mount();
		expect(state.load).not.toHaveBeenCalled();
		expect(container.innerHTML).toBe("");
	});

	it("loads nothing when the tab holds no link", async () => {
		state.agents.enabled = true;
		await mount();
		expect(state.load).not.toHaveBeenCalled();
	});

	it("loads the draft code only when the feature is on and the tab holds a link", async () => {
		state.agents.enabled = true;
		storeRecord();
		await mount();
		expect(state.load).toHaveBeenCalledTimes(1);
	});

	it("leaves a record past its retention to the host, which says why it was dropped", async () => {
		state.agents.enabled = true;
		storeRecord();
		const seen: Array<string | null> = [];
		function SeeingHost() {
			seen.push(sessionStorage.getItem("agents-order-draft-v1"));
			return null;
		}
		state.load.mockImplementation(async () => {
			state.loaded = { AgentDraftHost: SeeingHost };
			state.loadState = "loaded";
			for (const listener of state.listeners) listener();
			return { AgentDraftHost: SeeingHost };
		});
		await mount();
		expect(state.load).toHaveBeenCalledTimes(1);
		expect(seen.length).toBeGreaterThan(0);
		expect(seen.every((raw) => raw !== null)).toBe(true);
	});

	describe("watching for anything that rules out the automatic review, before the draft code loads", () => {
		const INSTANCE = "0123456789abcdef0123456789abcdef";
		let setSize: ((size: string) => void) | null = null;

		async function mountWithForm() {
			const { AgentDraftHostMount } = await import("@/components/agents/order-draft/agent-draft-host-mount");
			const { useOrderEntryActions } = await import("@/stores/use-order-entry-store");
			function FormProbe() {
				setSize = useOrderEntryActions().setSize;
				return null;
			}
			await act(async () =>
				root.render(
					<>
						<FormProbe />
						<AgentDraftHostMount orderEntryDraftReady />
					</>,
				),
			);
		}

		beforeEach(async () => {
			const session = await import("@/lib/agents/order-draft-session");
			session.resetOrderDraftSessionForTests();
			state.load.mockImplementation(() => new Promise(() => {}));
		});

		afterEach(async () => {
			act(() => setSize?.(""));
			const session = await import("@/lib/agents/order-draft-session");
			session.resetOrderDraftSessionForTests();
		});

		function storeFreshRecord() {
			sessionStorage.setItem(
				"agents-order-draft-v1",
				JSON.stringify({
					version: 1,
					fragment: "v=1",
					instance: INSTANCE,
					openedAt: Date.now(),
					acceptedAt: Date.now(),
				}),
			);
		}

		it("counts an edit changed back from the trade page's mount after a reload", async () => {
			state.agents.enabled = true;
			storeFreshRecord();
			await mountWithForm();
			const session = await import("@/lib/agents/order-draft-session");
			expect(session.getAutoOpenWatch()?.instance).toBe(INSTANCE);
			act(() => setSize?.("2"));
			act(() => setSize?.(""));
			expect(session.isAutoOpenBlocked(INSTANCE)).toBe(true);
			expect(JSON.parse(sessionStorage.getItem("agents-order-draft-v1") ?? "null").autoOpenBlocked).toBe(true);
		});

		it("leaves a record past its retention in place when an edit rules out the review", async () => {
			state.agents.enabled = true;
			sessionStorage.setItem(
				"agents-order-draft-v1",
				JSON.stringify({ version: 1, fragment: "v=1", instance: INSTANCE, openedAt: 1, acceptedAt: 1, expiresAt: 1 }),
			);
			await mountWithForm();
			act(() => setSize?.("2"));
			expect(sessionStorage.getItem("agents-order-draft-v1")).not.toBeNull();
		});

		it("creates no watch while the feature is off or the tab holds no link", async () => {
			storeFreshRecord();
			await mountWithForm();
			const session = await import("@/lib/agents/order-draft-session");
			expect(session.getAutoOpenWatch()).toBeNull();
			act(() => setSize?.("2"));
			expect(session.isAutoOpenBlocked(INSTANCE)).toBe(false);
			act(() => root.render(null));
			sessionStorage.clear();
			state.agents.enabled = true;
			await mountWithForm();
			expect(session.getAutoOpenWatch()).toBeNull();
		});
	});

	it("mounts the host again when the trade page comes back after the link was used, so a filled form stays under review", async () => {
		state.agents.enabled = true;
		const rendered = vi.fn(() => null);
		state.loaded = { AgentDraftHost: rendered };
		state.loadState = "loaded";
		await mount();
		expect(rendered).toHaveBeenCalled();
		expect(state.load).not.toHaveBeenCalled();
	});
});

describe("the AI draft slot", () => {
	let root: Root;
	let container: HTMLDivElement;

	beforeAll(async () => {
		await import("@/components/agents/order-draft/agent-draft-slot");
		await import("@lingui/react");
	}, 120_000);

	beforeEach(() => {
		state.loadState = "failed";
		state.load.mockReset();
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	async function mountSlot(variant: "desktop" | "mobile") {
		const { I18nProvider } = await import("@lingui/react");
		const { i18n } = await import("@lingui/core");
		if (!i18n.locale) i18n.loadAndActivate({ locale: "en", messages: {} });
		const { AgentDraftSlot } = await import("@/components/agents/order-draft/agent-draft-slot");
		await act(async () =>
			root.render(
				<I18nProvider i18n={i18n}>
					<AgentDraftSlot
						variant={variant}
						readAutoOpenInput={() => ({
							active: true,
							surfaceDialogOpen: false,
							stage: "submit",
							isMarkReady: true,
							canSubmit: true,
						})}
						openReview={() => undefined}
					/>
				</I18nProvider>,
			),
		);
	}

	it.each(["desktop", "mobile"] as const)(
		"says on %s that the draft could not load and retries without the lazy module",
		async (variant) => {
			state.load.mockImplementation(async () => {
				state.loadState = "loaded";
				for (const listener of state.listeners) listener();
				return { AgentDraftHost: () => null };
			});
			await mountSlot(variant);
			expect(container.textContent).toContain("Couldn't load the AI draft. You can still place orders yourself.");
			const retry = [...container.querySelectorAll("button")].find((button) => button.textContent === "Retry");
			expect(retry).toBeDefined();
			await act(async () => retry?.click());
			expect(state.load).toHaveBeenCalledTimes(1);
			expect(container.textContent).toBe("");
		},
	);

	it("renders nothing while the code is idle or loading", async () => {
		state.loadState = "loading";
		await mountSlot("desktop");
		expect(container.innerHTML).toBe("");
	});
});

describe("the order link route", () => {
	beforeEach(() => {
		sessionStorage.clear();
		window.history.replaceState(null, "", "/agents/order#v=1&net=mainnet");
	});

	async function runBeforeLoad(searchStr = "") {
		const { Route } = await import("@/routes/agents.order");
		const beforeLoad = Route.options.beforeLoad as unknown as (context: unknown) => unknown;
		try {
			beforeLoad({ location: { hash: "v=1&net=mainnet", searchStr } });
		} catch (error) {
			return error;
		}
		return null;
	}

	it("keeps the fragment in this tab and redirects to the bare address before the first render", async () => {
		state.agents.enabled = true;
		const thrown = (await runBeforeLoad()) as { options?: { to?: string; replace?: boolean } } | null;
		expect(thrown?.options).toMatchObject({ to: "/agents/order", replace: true });
		expect(JSON.parse(sessionStorage.getItem("agents-order-draft-v1") ?? "null")).toMatchObject({
			version: 1,
			fragment: "v=1&net=mainnet",
		});
	});

	it("rules out the automatic review for a link reopened after a network switch, and reads nothing else from the query", async () => {
		state.agents.enabled = true;
		await runBeforeLoad("?review=manual&sz=5");
		expect(JSON.parse(sessionStorage.getItem("agents-order-draft-v1") ?? "null")).toMatchObject({
			fragment: "v=1&net=mainnet",
			autoOpenBlocked: true,
		});
		await runBeforeLoad("?sz=5");
		expect(JSON.parse(sessionStorage.getItem("agents-order-draft-v1") ?? "null").autoOpenBlocked).toBeUndefined();
	});

	it("redirects and reports the failure when the tab cannot keep the link", async () => {
		state.agents.enabled = true;
		const { didOrderLinkOpenFail, resetOrderDraftSessionForTests } = await import("@/lib/agents/order-draft-session");
		resetOrderDraftSessionForTests();
		const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("quota");
		});
		const thrown = (await runBeforeLoad()) as { options?: { to?: string } } | null;
		setItem.mockRestore();
		expect(thrown?.options?.to).toBe("/agents/order");
		expect(didOrderLinkOpenFail()).toBe(true);
		resetOrderDraftSessionForTests();
	});

	it("only erases the address while the feature is off", async () => {
		state.agents.enabled = false;
		const thrown = (await runBeforeLoad()) as { options?: { to?: string } } | null;
		expect(thrown?.options?.to).toBe("/agents/order");
		expect(sessionStorage.getItem("agents-order-draft-v1")).toBeNull();
	});
});
