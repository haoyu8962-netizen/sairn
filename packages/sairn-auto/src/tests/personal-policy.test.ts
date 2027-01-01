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
			async function resume() {
				const ui = input(`SHOW ${network}`);
				const { ask } = ui.prompt;
				let signed = 0;
				ui.prompt.ask = async (question) => {
					if (!question.includes("完成签名")) return ask(question);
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
			return { f, operator, saved, resume };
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
			expect(outcome).toMatchObject({ code: "BINDING_EXPIRED", message: expect.stringContaining("没有签名") });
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
