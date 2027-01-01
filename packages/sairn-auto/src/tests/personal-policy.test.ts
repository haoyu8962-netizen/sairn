import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { bindAccount, removeAccount } from "../cli/personal-operator.ts";
import { askPolicy, askSessionAmounts, describePolicy } from "../cli/personal-policy.ts";
import { type Prompt, PromptClosedError } from "../cli/prompt.ts";
import { listAgents } from "../keys/agent-key.ts";
import { readPolicy, sessionPolicy } from "../personal/profile.ts";
import { Fixture, OWNER, POLICY } from "./personal-fixture.ts";

function input(...answers: string[]) {
	const questions: string[] = [];
	const output: string[] = [];
	const prompt: Prompt = {
		ended: new AbortController().signal,
		ask: async (question) => {
			questions.push(question);
			const answer = answers.shift();
			if (answer === undefined) throw new PromptClosedError();
			return answer;
		},
		close: () => {},
		during: (work) => work,
	};
	return { prompt, questions, output, write: (text: string) => output.push(text) };
}

/** Every file of the executor: its journal and its keys. */
const filesOf = (f: Fixture) =>
	readdirSync(f.directory, { withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map(({ name }) => [name, readFileSync(join(f.directory, name), "utf8")]);

describe("personal trading limits", () => {
	it("requires an explicit session amount and calculates a two-order budget with decimal arithmetic", async () => {
		const ui = input("", "0", "11e1", "10 13", "1000.000000000001", "17.100000000001");
		const limits = await askSessionAmounts(ui.prompt, ui.write);
		expect(limits).toEqual({
			maxOrder: "17.100000000001",
			maxDaily: "34.200000000002",
			maxPosition: "17.100000000001",
		});
		expect(ui.questions).toHaveLength(6);
		expect(ui.output[0]).toContain("历史用量照常计入");
		expect(ui.output[0]).toContain("两倍");
	});
	it("accepts custom session amounts only within the normal bounds, without changing scope", async () => {
		const ui = input("15 14 22", "15 30 14", "15 3001 55", "16 50 80 1", "16 40 30");
		const limits = await askSessionAmounts(ui.prompt, ui.write);
		expect(limits).toEqual({ maxOrder: "16", maxDaily: "40", maxPosition: "30" });
		const unexpected = { ...limits, markets: ["perp:BTC"], maxLeverage: 99 };
		expect(sessionPolicy(POLICY, unexpected)).toEqual({ ...POLICY, ...limits });
		expect(() => sessionPolicy(POLICY, { ...limits, maxDaily: "3001" })).toThrow();
	});
	it("cancels session setup on a quit or closed input", async () => {
		const ui = input("q");
		await expect(askSessionAmounts(ui.prompt, ui.write)).rejects.toMatchObject({ code: "DECLINED" });
		await expect(askSessionAmounts(ui.prompt, ui.write)).rejects.toBeInstanceOf(PromptClosedError);
	});
	it("keeps SOL perpetual selected after a stray 2 and waits for explicit binding", async () => {
		const f = new Fixture("mainnet", false);
		f.approved = false;
		const prepare = vi.spyOn(f.venue, "prepareOwner");
		const ui = input(OWNER, "7", "2", "31.5", "95", "63", "1", "no");
		await expect(bindAccount({ ...ui, book: f.book, venue: f.venue, directory: f.directory })).rejects.toMatchObject({
			code: "DECLINED",
		});
		expect(prepare).toHaveBeenCalledTimes(1);
		expect(ui.questions.filter((s) => s.includes("市场编号"))).toHaveLength(1);
		expect(ui.questions.filter((s) => s.startsWith("1/4"))).toHaveLength(2);
		expect(ui.questions.at(-1)).toContain("BIND mainnet");
		const summary = ui.output.at(-1);
		expect(summary).toContain("不代表最大亏损");
		expect(summary).toContain("账户级交易权限");
		for (const label of [
			"SOL 永续",
			"单笔上限 31.5 USDC",
			"24 小时上限 95 USDC",
			"总仓位上限 63 USDC",
			"最高杠杆 1 倍",
		])
			expect(summary).toContain(label);
		expect(f.book.current).toBeNull();
		expect(listAgents(f.directory)).toEqual([]);
		expect(f.submitted).toEqual([]);
	});

	it("explains a low perpetual cap without raising it or blocking setup", async () => {
		const ui = input("7", "13.00", "13.00", "13.00", "1");
		const policy = await askPolicy(ui.prompt, ui.write);
		expect(policy.maxOrder).toBe("13.00");
		expect(describePolicy(policy)).toContain("无法通过永续开多的止损检查");
		expect(describePolicy({ ...policy, markets: ["spot:SOL/USDC"] })).not.toContain("止损检查");
		expect(describePolicy({ ...POLICY, maxOrder: "13.000000000001" })).not.toContain("止损检查");
	});

	it("distinguishes impossible long and short entries without rounding the stop threshold", () => {
		const lower = describePolicy({ ...POLICY, maxOrder: "10.833333333333" });
		const upper = describePolicy({ ...POLICY, maxOrder: "10.833333333334" });
		expect(lower).toContain("开多和开空都无法满足");
		expect(upper).not.toContain("开多和开空都无法满足");
		expect(upper).toContain("无法通过永续开多的止损检查");
	});

	it("checks the total needed for both directions separately from a single order", () => {
		const policy = { ...POLICY, maxOrder: "14", maxDaily: "23.833333333333" };
		expect(describePolicy(policy)).toContain("开多、开空各一次");
		expect(describePolicy({ ...policy, maxDaily: "23.833333333334" })).not.toContain("开多、开空各一次");
	});

	it("reports impossible limits on a saved profile without fetching or touching the wallet", async () => {
		const caps = { ...POLICY, maxOrder: "10", maxDaily: "20" };
		const f = new Fixture("testnet", true, caps);
		f.restart();
		const status = await f.send("get_status");
		expect(status.data.policy).toEqual(caps);
		expect(status.data.openingLimitWarning).toContain("开多和开空都无法满足");
		expect(status.data.openingLimitWarning).toContain("开多、开空各一次");
		expect(describePolicy(caps)).toContain(status.data.openingLimitWarning);
		expect(f.reads).toHaveLength(0);
		expect(f.calls).toBe(0);
		const spot = new Fixture("testnet", true, { ...caps, markets: ["spot:BTC/USDC"] });
		expect((await spot.send("get_status")).data).not.toHaveProperty("openingLimitWarning");
		expect(describePolicy({ ...caps, markets: ["spot:BTC/USDC"] })).not.toContain("开多");
	});

	it("shows the saved limits before redisplaying a pending request without changing the wallet", async () => {
		const f = new Fixture("mainnet", false);
		f.approved = false;
		const operator = { book: f.book, directory: f.directory, venue: f.venue };
		const first = input(OWNER, "7", "25", "75", "60", "3", "BIND mainnet");
		await expect(bindAccount({ ...operator, ...first })).rejects.toBeInstanceOf(PromptClosedError);
		const saved = f.book.current;
		expect(saved).not.toBeNull();
		const cancel = input("no");
		await expect(bindAccount({ ...operator, ...cancel })).rejects.toMatchObject({ code: "DECLINED" });
		expect(cancel.questions).toEqual([expect.stringContaining("SHOW mainnet")]);
		expect(cancel.output.some((line) => line.includes("SOL 永续") && line.includes("单笔上限 25 USDC"))).toBe(true);
		expect(cancel.output.some((line) => line.includes("sairn-ai:"))).toBe(false);
		const show = input("SHOW mainnet");
		await expect(bindAccount({ ...operator, ...show })).rejects.toBeInstanceOf(PromptClosedError);
		expect(show.output.some((line) => line.includes("sairn-ai:"))).toBe(true);
		expect(f.book.current).toEqual(saved);
		expect(f.book.active).toBeNull();
		expect(listAgents(f.directory)).toHaveLength(1);
		expect(f.submitted).toEqual([]);
	});

	it("requires verified absence of the pending approval before starting over with new limits", async () => {
		const f = new Fixture("mainnet", false);
		f.approved = false;
		const operator = { book: f.book, directory: f.directory, venue: f.venue };
		const setup = (limit: string) =>
			bindAccount({ ...operator, ...input(OWNER, "7", limit, "75", "60", "3", "BIND mainnet") });
		await expect(setup("25")).rejects.toBeInstanceOf(PromptClosedError);
		const first = f.book.current;
		expect(first?.policy.maxOrder).toBe("25");
		f.agent = listAgents(f.directory)[0];
		f.approved = true;
		const disconnect = () => removeAccount({ ...operator, ...input("REMOVED mainnet") });
		await expect(disconnect()).rejects.toMatchObject({ code: "STILL_APPROVED" });
		expect(f.book.current).toEqual(first);
		expect(listAgents(f.directory)).toHaveLength(1);
		f.approved = false;
		await disconnect();
		expect(f.book.current).toBeNull();
		expect(listAgents(f.directory)).toHaveLength(0);
		await expect(setup("20")).rejects.toBeInstanceOf(PromptClosedError);
		expect(f.book.current?.policy.maxOrder).toBe("20");
		expect(f.book.current?.profileId).not.toBe(first?.profileId);
		expect(f.book.active).toBeNull();
		expect(f.submitted).toEqual([]);
	});

	describe("resuming an unfinished binding later", () => {
		const DAY = 86_400_000;
		async function unfinished(network: "mainnet" | "testnet") {
			const f = new Fixture(network, false);
			f.approved = false;
			const operator = { book: f.book, directory: f.directory, venue: f.venue };
			const first = input(OWNER, "7", "25", "75", "60", "3", `BIND ${network}`);
			await expect(bindAccount({ ...operator, ...first })).rejects.toBeInstanceOf(PromptClosedError);
			f.agent = listAgents(f.directory)[0];
			f.now += 60_001;
			const saved = f.book.current;
			/** Sairn grants its full term from the moment of signing, whatever this binding still allows. */
			async function resume(whileAsked = () => {}) {
				const ui = input(`SHOW ${network}`);
				const { ask } = ui.prompt;
				let signed = 0;
				ui.prompt.ask = async (question) => {
					if (!question.includes("完成签名")) {
						whileAsked();
						return ask(question);
					}
					signed++;
					f.approved = true;
					f.until = f.now + (network === "mainnet" ? 7 : 30) * DAY;
					return "";
				};
				const outcome = await bindAccount({ ...operator, ...ui }).then(
					() => "bound",
					(error) => error,
				);
				return { ui, outcome, signed };
			}
			/** Resumes where nothing may be shown, signed or recorded. `asked` is how often the person was asked. */
			async function refuses(expected: object, asked: 0 | 1, whileAsked?: () => void) {
				const files = filesOf(f);
				const { ui, outcome, signed } = await resume(whileAsked);
				expect(signed).toBe(0);
				expect(outcome).toMatchObject(expected);
				expect(ui.questions).toHaveLength(asked);
				expect(ui.output.join("\n")).not.toMatch(/sairn-ai:|校验码/);
				expect(filesOf(f)).toEqual(files);
				expect(f.book.current).toEqual(saved);
				expect(f.book.active).toBeNull();
			}
			return { f, operator, saved, resume, refuses };
		}
		it.each([
			["mainnet", 8],
			["mainnet", 6],
			["testnet", 31],
			["testnet", 29],
		] as const)("refuses on %s after %s days before asking for a signature", async (network, days) => {
			const { f, operator, saved, resume } = await unfinished(network);
			f.now += days * DAY;
			const { ui, outcome, signed } = await resume();
			expect(signed).toBe(0);
			expect(outcome).toMatchObject({
				code: "BINDING_EXPIRED",
				message: expect.stringMatching(/不再显示.*选项 4 清理/),
			});
			expect(outcome.message).not.toContain("没有签名");
			expect(ui.questions).toEqual([]);
			expect(ui.output.join("\n")).not.toContain("sairn-ai:");
			expect(f.book.current).toEqual(saved);
			f.now += 60_001;
			await removeAccount({ ...operator, ...input(`REMOVED ${network}`) });
			expect(f.book.current).toBeNull();
			expect(listAgents(f.directory)).toHaveLength(0);
		});
		it.each([
			["mainnet", 5],
			["testnet", 28],
		] as const)("still binds on %s after %s days with the original deadline", async (network, days) => {
			const { f, saved, resume } = await unfinished(network);
			f.now += days * DAY;
			expect(await resume()).toMatchObject({ outcome: "bound", signed: 1 });
			expect(f.book.active).toMatchObject({ ...saved, approvedUntil: f.until });
		});
		it.each([
			["MODE_CHANGED", { mode: "unifiedAccount" }],
			["ACCOUNT_MODE", { mode: "portfolioMargin" }],
			["LEGAL", { allowed: false }],
			["REGION", { region: false }],
		] as const)("refuses with %s before asking for a signature", async (code, change) => {
			const { f, saved, resume } = await unfinished("mainnet");
			Object.assign(f, change);
			const { ui, outcome, signed } = await resume();
			expect(signed).toBe(0);
			expect(outcome).toMatchObject({ code });
			expect(ui.questions).toEqual([]);
			expect(f.book.current).toEqual(saved);
		});
		it.each([
			["before any approval", false],
			["after the approval was signed", true],
		] as const)("says how to start over when the account mode changed %s", async (_, signedBefore) => {
			const { f, operator, resume } = await unfinished("mainnet");
			f.mode = "unifiedAccount";
			f.approved = signedBefore;
			f.until = f.now + 7 * DAY;
			const { outcome, signed } = await resume();
			expect(signed).toBe(0);
			expect(outcome).toMatchObject({ code: "MODE_CHANGED" });
			for (const step of ["移除 sairn-ai", "选项 4 清理", "选项 1 重新绑定"]) expect(outcome.message).toContain(step);
			f.approved = false;
			f.now += 60_001;
			await removeAccount({ ...operator, ...input("REMOVED mainnet") });
			expect(listAgents(f.directory)).toHaveLength(0);
			await expect(
				bindAccount({ ...operator, ...input(OWNER, "7", "25", "75", "60", "3", "BIND mainnet") }),
			).rejects.toBeInstanceOf(PromptClosedError);
			expect(f.book.current).toMatchObject({ mode: "unifiedAccount" });
		});
		it("says how to start over when the account mode changes while the wallet signs", async () => {
			const { f, operator } = await unfinished("mainnet");
			const ui = input("SHOW mainnet");
			const { ask } = ui.prompt;
			ui.prompt.ask = async (question) => {
				if (!question.includes("完成签名")) return ask(question);
				f.approved = true;
				f.until = f.now + 7 * DAY;
				f.mode = "unifiedAccount";
				return "";
			};
			await expect(bindAccount({ ...operator, ...ui })).rejects.toMatchObject({
				code: "MODE_CHANGED",
				message: expect.stringMatching(/移除 sairn-ai.*选项 4 清理.*选项 1 重新绑定/),
			});
			expect(f.book.active).toBeNull();
		});
		it("does not read a failed check as a missing approval", async () => {
			const { f, resume } = await unfinished("mainnet");
			let failed = false;
			f.infoOverride = (q) => {
				if (q.type !== "extraAgents" || failed) return undefined;
				failed = true;
				throw new Error("lost answer");
			};
			const { ui, outcome, signed } = await resume();
			expect(signed).toBe(0);
			expect(outcome).toMatchObject({ message: "lost answer" });
			expect(ui.questions).toEqual([]);
			f.now += 60_001;
			expect(await resume()).toMatchObject({ outcome: "bound", signed: 1 });
		});
		/** A shown request can be approved for ten minutes, and the start may then wait one more. */
		const TO_BIND = 11 * 60_000;
		const MODE_CHANGED = {
			code: "MODE_CHANGED",
			message: expect.stringMatching(/移除 sairn-ai.*选项 4 清理.*选项 1 重新绑定/),
		};
		/** An earlier request may have been approved elsewhere, so a failed clock check must not say that nothing was. */
		const UNVERIFIED_CLOCK = {
			code: "CLOCK",
			message: expect.stringMatching(/^(?!.*没有签名).*没有显示新的.*尚未核实授权状态.*不要直接重签/),
		};
		it.each([
			["mainnet", "arrives after 2,001 ms", 2_001, 0],
			["mainnet", "is 31 seconds behind this computer", 0, 31_000],
			["testnet", "is 31 seconds behind this computer", 0, 31_000],
		] as const)(
			"on %s does not deny an earlier request approved during SHOW when the exchange time %s",
			async (network, _, delay, behind) => {
				const { f, operator, refuses } = await unfinished(network);
				await refuses(UNVERIFIED_CLOCK, 1, () => {
					f.approved = true;
					f.until = f.now + (network === "mainnet" ? 7 : 30) * DAY;
					f.infoOverride = (q) =>
						q.type === "exchangeStatus"
							? new Promise((resolve) =>
									setTimeout(() => {
										f.now += delay;
										resolve({ time: f.now - behind });
									}, 10),
								)
							: undefined;
				});
				f.infoOverride = undefined;
				f.now += 60_001;
				await bindAccount({ ...operator, ...input(`RESUME ${network}`) });
				expect(f.book.active).toMatchObject({ agent: f.agent });
				expect(f.submitted).toEqual([]);
			},
		);
		it("refuses a mode that changed between the first check and the request", async () => {
			const { f, refuses } = await unfinished("mainnet");
			let reads = 0;
			f.infoOverride = (q) =>
				q.type === "userAbstraction" ? (++reads === 1 ? "disabled" : "unifiedAccount") : undefined;
			await refuses(MODE_CHANGED, 1);
		});
		it("stops before SHOW when the owner is no longer an ordinary account", async () => {
			const { f, refuses } = await unfinished("mainnet");
			f.infoOverride = (q) => (q.type === "userRole" && q.user === OWNER ? { role: "subAccount" } : undefined);
			await refuses({ code: "OWNER" }, 0);
		});
		it.each([2_001, 24_000])("refuses a start that is %i ms ahead of the exchange", async (ahead) => {
			for (const asked of [0, 1] as const) {
				const { f, saved, refuses } = await unfinished("mainnet");
				f.now = (saved?.issuedAt ?? 0) + 5_000;
				const behind = () => {
					f.infoOverride = (q) => (q.type === "exchangeStatus" ? { time: f.now - 5_000 - ahead } : undefined);
				};
				if (asked === 0) behind();
				await refuses(UNVERIFIED_CLOCK, asked, behind);
			}
		});
		it.each([
			["the exchange is behind and shows no approval yet", false, 7_001],
			["the exchange disagrees with this computer", true, 31_000],
		])("never says that nothing was signed once the person signed: %s", async (_, listed, behind) => {
			const { f, saved, resume } = await unfinished("mainnet");
			f.now = (saved?.issuedAt ?? 0) + 5_000;
			f.infoOverride = (q) => {
				if (!f.approved) return undefined;
				if (q.type === "exchangeStatus") return { time: f.now - behind };
				if (listed) return undefined;
				if (q.type === "extraAgents") return [];
				return q.type === "userRole" && q.user === f.agent ? { role: "missing" } : undefined;
			};
			const { outcome, signed } = await resume();
			expect(signed).toBe(1);
			expect(outcome).toMatchObject({ code: "CLOCK", message: expect.stringContaining("不要直接重签") });
			expect(outcome.message).not.toContain("没有签名");
			expect(f.book.current).toEqual(saved);
			expect(f.book.active).toBeNull();
			expect(f.submitted).toEqual([]);
			f.infoOverride = undefined;
			f.now += 60_001;
			const again = input("RESUME mainnet");
			await bindAccount({ ...again, book: f.book, venue: f.venue, directory: f.directory });
			expect(f.book.active).toMatchObject({ agent: f.agent });
		});
		it("still binds when the exchange is as far behind as a start may be", async () => {
			const { f, saved, resume } = await unfinished("mainnet");
			f.now = (saved?.issuedAt ?? 0) + 5_000;
			f.infoOverride = (q) => (q.type === "exchangeStatus" ? { time: f.now - 7_000 } : undefined);
			expect(await resume()).toMatchObject({ outcome: "bound", signed: 1 });
		});
		it.each([
			["the mode changed", MODE_CHANGED, (f: Fixture) => Object.assign(f, { mode: "unifiedAccount" })],
			["the terms were withdrawn", { code: "LEGAL" }, (f: Fixture) => Object.assign(f, { allowed: false })],
			["the region changed", { code: "REGION" }, (f: Fixture) => Object.assign(f, { region: false })],
			[
				"the first request was signed",
				{ code: "ALREADY_APPROVED", message: expect.stringContaining("请勿再次签名") },
				(f: Fixture) => Object.assign(f, { approved: true, until: f.now + 7 * DAY }),
			],
			[
				"another named wallet was added",
				{ code: "AGENT_EXISTS" },
				(f: Fixture) => {
					const other = { address: `0x${"d".repeat(40)}`, name: "other", validUntil: f.now + 7 * DAY };
					f.infoOverride = (q) => (q.type === "extraAgents" ? [other] : undefined);
				},
			],
		])("checks everything again after SHOW: %s", async (_, expected, change) => {
			const { f, refuses } = await unfinished("mainnet");
			await refuses(expected, 1, () => change(f));
		});
		it.each([
			["mainnet", 7, 1_000, 2_000],
			["mainnet", 7, 1_000, 1_000],
			["mainnet", 7, 3 * DAY, 4 * DAY],
			["testnet", 30, 1_000, 2_000],
		] as const)(
			"on %s refuses a term of %s days that ran short while SHOW waited (%#)",
			async (network, days, spare, wait) => {
				const { f, saved, refuses } = await unfinished(network);
				f.now = (saved?.issuedAt ?? 0) + (days - 1) * DAY - TO_BIND - spare;
				await refuses({ code: "BINDING_EXPIRED" }, 1, () => {
					f.now += wait;
				});
			},
		);
		it("still binds after a long wait that leaves time to sign before the last 24 hours", async () => {
			const { f, saved, resume } = await unfinished("mainnet");
			const wait = () => {
				f.now = (saved?.issuedAt ?? 0) + 6 * DAY - TO_BIND - 1;
			};
			expect(await resume(wait)).toMatchObject({ outcome: "bound", signed: 1 });
			expect(f.book.active).toMatchObject({ ...saved, approvedUntil: f.until });
		});
		it.each([
			["is lost", () => Promise.reject(new Error("lost answer")), { message: "lost answer" }],
			[
				"is lost after every other answer arrived",
				() => new Promise((_, reject) => setTimeout(() => reject(new Error("lost late")), 20)),
				{ message: "lost late" },
			],
			["is unreadable", () => ({ time: "soon" }), {}],
			["disagrees with this computer", (f: Fixture) => ({ time: f.now - 60_000 }), UNVERIFIED_CLOCK],
		] as const)("refuses when the exchange time after SHOW %s", async (_, answer, expected) => {
			const { f, refuses } = await unfinished("mainnet");
			await refuses(expected, 1, () => {
				f.infoOverride = (q) => (q.type === "exchangeStatus" ? answer(f) : undefined);
			});
		});
		const agentOf = (user: string) => ({ role: "agent", data: { user } });
		const contradictions: [string, (agent: string) => { role?: unknown; agents?: unknown }][] = [
			["the key is this owner's agent but is not listed", () => ({ role: agentOf(OWNER) })],
			["the key is another account's agent", () => ({ role: agentOf(`0x${"e".repeat(40)}`) })],
			["the key is an account of its own", () => ({ role: { role: "user" } })],
			["the key has an unknown role", () => ({ role: { role: "new kind" } })],
			["the role is unreadable", () => ({ role: [] })],
			["the key is listed but has no role", (address) => ({ agents: [{ address, name: "sairn-ai", validUntil: 1 }] })],
			["the name belongs to another key", () => ({ agents: [{ address: OWNER, name: "sairn-ai", validUntil: 1 }] })],
			["the list is unreadable", () => ({ agents: {} })],
		];
		const contradict = (f: Fixture, { role, agents }: { role?: unknown; agents?: unknown }) => {
			f.infoOverride = (q) => {
				if (q.type === "userRole" && q.user === f.agent) return role;
				return q.type === "extraAgents" ? agents : undefined;
			};
		};
		it.each(contradictions)("does not take it for a missing approval when %s", async (_, answers) => {
			const before = await unfinished("mainnet");
			contradict(before.f, answers(before.f.agent));
			await before.refuses({}, 0);
			const after = await unfinished("mainnet");
			await after.refuses({}, 1, () => contradict(after.f, answers(after.f.agent)));
		});
		it("stops at a contradiction even when the next answer no longer shows it", async () => {
			const { f, resume, refuses } = await unfinished("mainnet");
			let reads = 0;
			f.infoOverride = (q) =>
				q.type === "userRole" && q.user === f.agent && ++reads === 1 ? agentOf(OWNER) : undefined;
			await refuses({ code: "APPROVAL", message: expect.stringContaining("避免重复签名") }, 0);
			f.now += 60_001;
			expect(await resume()).toMatchObject({ outcome: "bound", signed: 1 });
		});
		it("names an approval that was already signed too late", async () => {
			const { f, resume } = await unfinished("mainnet");
			f.now += 8 * DAY;
			f.approved = true;
			f.until = f.now + 7 * DAY;
			const { outcome, signed } = await resume();
			expect(signed).toBe(0);
			expect(outcome).toMatchObject({ code: "EXPIRED" });
		});
	});

	describe("a first binding that waits for the person", () => {
		const DAY = 86_400_000;
		async function bind(whileAsked: (f: Fixture) => void) {
			const f = new Fixture("mainnet", false);
			f.approved = false;
			const ui = input(OWNER, "7", "25", "75", "60", "3", "BIND mainnet");
			const { ask } = ui.prompt;
			ui.prompt.ask = async (question) => {
				if (question.includes("BIND mainnet")) whileAsked(f);
				return ask(question);
			};
			const files = filesOf(f);
			const error = await bindAccount({ ...ui, book: f.book, venue: f.venue, directory: f.directory }).catch((e) => e);
			return { f, ui, error, files };
		}
		it("starts the term when the person has confirmed, not before", async () => {
			const { f, ui, error } = await bind((waiting) => {
				waiting.now += 8 * DAY;
			});
			expect(error).toBeInstanceOf(PromptClosedError);
			expect(ui.output.at(-1)).toContain("sairn-ai:");
			expect(f.book.current?.issuedAt).toBe(f.now);
		});
		it.each([
			["the mode changed", { mode: "unifiedAccount" }, { code: "MODE_CHANGED" }],
			["the mode is no longer supported", { mode: "portfolioMargin" }, { code: "ACCOUNT_MODE" }],
		])("creates no key and shows no request when %s meanwhile", async (_, change, expected) => {
			const { f, ui, error, files } = await bind((waiting) => Object.assign(waiting, change));
			expect(error).toMatchObject(expected);
			expect(ui.questions.at(-1)).toContain("BIND mainnet");
			expect(ui.output.join("\n")).not.toMatch(/sairn-ai:|校验码/);
			expect(filesOf(f)).toEqual(files);
			expect(f.book.current).toBeNull();
			expect(listAgents(f.directory)).toEqual([]);
		});
	});

	it("reprompts only the invalid field and compares all decimals exactly", async () => {
		const ui = input(
			"9",
			"7 7",
			"1 7",
			"",
			"10 20",
			"1e2",
			"1000.000000000001",
			"10.000000000001",
			"10",
			"3000",
			"3000.01",
			"10",
			"23",
			"2.0",
			"4",
			"2",
		);
		await expect(askPolicy(ui.prompt, ui.write)).resolves.toEqual({
			markets: ["spot:BTC/USDC", "perp:SOL"],
			maxOrder: "10.000000000001",
			maxDaily: "3000",
			maxPosition: "23",
			maxLeverage: 2,
		});
		expect(
			ui.questions
				.slice(3)
				.map((q) => q[0])
				.join(""),
		).toBe("1111122333444");
	});

	it("keeps the original four-value format and repairs individual invalid entries", async () => {
		const ui = input("8", "1000 999 3000 0", "1000", "3");
		await expect(askPolicy(ui.prompt, ui.write)).resolves.toEqual({
			markets: ["perp:HYPE"],
			maxOrder: "1000",
			maxDaily: "1000",
			maxPosition: "3000",
			maxLeverage: 3,
		});
		expect(ui.questions.slice(1).map((q) => q[0])).toEqual(["1", "2", "4"]);
	});

	it.each([["q"], ["7", "退出"], ["7", "10", "q"], ["7", "10", "10", "Q"], ["7", "10", "10", "10", "q"]])(
		"can quit setup before binding (%#)",
		async (...lines) => {
			const ui = input(...lines);
			await expect(askPolicy(ui.prompt, ui.write)).rejects.toMatchObject({ code: "DECLINED" });
		},
	);

	it("propagates closed input instead of inventing values or retrying", async () => {
		const ui = input("7", "2");
		await expect(askPolicy(ui.prompt, ui.write)).rejects.toBeInstanceOf(PromptClosedError);
	});

	it.each([
		{ maxOrder: "9.999999999999" },
		{ maxOrder: "1000.000000000001" },
		{ maxOrder: "10.000000000001", maxDaily: "10" },
		{ maxOrder: "30", maxPosition: "29.999999999999" },
		{ maxPosition: "3000.000000000001" },
		{ maxDaily: "3001" },
		{ maxLeverage: 1.5 },
		{ maxLeverage: 4 },
	])("also rejects invalid saved caps (%#)", (changes) => {
		expect(() => readPolicy({ ...POLICY, ...changes })).toThrow();
	});
});
