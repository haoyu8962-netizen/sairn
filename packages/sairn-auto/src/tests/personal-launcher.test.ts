import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { reportPersonalFailure } from "../cli/personal-operator.ts";
import { PromptClosedError } from "../cli/prompt.ts";
import { AlreadyRunningError } from "../journal/instance-lock.ts";
import { Refused } from "../personal/contract.ts";
import { temporaryDirectory } from "./harness.ts";

describe("personal launcher error dismissal", () => {
	function terminal() {
		const controller = new AbortController();
		return {
			ended: controller.signal,
			ask: vi.fn(async (_text: string) => "not a command"),
			close: () => controller.abort(),
			during: <T>(work: Promise<T>) => work,
		};
	}
	it.each([
		[new AlreadyRunningError(), "ALREADY_RUNNING"],
		[new Refused("NO_PROFILE", "请先核对网络。"), "NO_PROFILE"],
		[new Refused("DECLINED", "已取消。"), "DECLINED"],
		[new Refused("untrusted details", "已取消。"), "CHECK_FAILED"],
		[new Error("untrusted details"), "CHECK_FAILED"],
	] as const)("shows one shareable code and exits on any reply (%#)", async (err, code) => {
		const prompt = terminal(),
			write = vi.fn();
		expect(await reportPersonalFailure(err, write, prompt)).toBe(1);
		expect(write).toHaveBeenCalledOnce();
		expect(prompt.ask).toHaveBeenCalledOnce();
		expect(prompt.ask).toHaveBeenCalledWith(expect.stringContaining(`错误码 ${code}。`));
		expect(JSON.stringify([write.mock.calls, prompt.ask.mock.calls])).not.toContain("untrusted details");
	});
	it("drains queued input before asking for dismissal after lock contention", async () => {
		const prompt = terminal();
		const queuedInput = vi.fn();
		setImmediate(queuedInput);
		expect(await reportPersonalFailure(new AlreadyRunningError(), vi.fn(), prompt)).toBe(1);
		expect(queuedInput).toHaveBeenCalledBefore(prompt.ask);
		const closed = terminal();
		setImmediate(closed.close);
		expect(await reportPersonalFailure(new AlreadyRunningError(), vi.fn(), closed)).toBe(1);
		expect(closed.ask).not.toHaveBeenCalled();
	});
	it("never reopens closed input, and preserves failures even when dismissed by Ctrl-C", async () => {
		const prompt = terminal(),
			write = vi.fn();
		expect(await reportPersonalFailure(new PromptClosedError(), write, prompt)).toBe(0);
		expect(prompt.ask).not.toHaveBeenCalled();
		prompt.ask.mockRejectedValueOnce(new PromptClosedError());
		expect(await reportPersonalFailure(new AlreadyRunningError(), write, prompt)).toBe(1);
		prompt.close();
		expect(await reportPersonalFailure(new AlreadyRunningError(), write, prompt)).toBe(1);
		expect(prompt.ask).toHaveBeenCalledOnce();
	});
});

// Run the actual Mac menus in isolation. The only "node" here just reports arguments.
function launch(input: string) {
	const home = temporaryDirectory();
	const dir = join(home, "Sairn 测试");
	mkdirSync(join(dir, "node_modules"), { recursive: true });
	const script = join(dir, "Sairn.command");
	copyFileSync(join(import.meta.dirname, "../../Sairn.command"), script);
	writeFileSync(join(home, "node"), '#!/bin/sh\n[ "$1" = -e ] && exit 0\nprintf "dispatch %s\\n" "$*"\n', {
		mode: 0o700,
	});
	return execFileSync("/bin/zsh", ["-f", script], {
		input,
		encoding: "utf8",
		env: { HOME: home, PATH: home, LANG: "en_US.UTF-8" },
		timeout: 3000,
	});
}

describe.skipIf(!existsSync("/bin/zsh"))("Mac personal trading launcher", () => {
	it("repeats only the current menu and never echoes rejected input", () => {
		const output = launch("\nwrong-network\nM\n\nwrong-action\n1\n");
		expect(output).not.toContain("wrong-");
		expect(output.match(/未选择网络/g)).toHaveLength(2);
		expect(output.match(/未选择操作/g)).toHaveLength(2);
		expect(output.match(/已选主网 mainnet（真实资金）/g)).toHaveLength(1);
		expect(output.match(/dispatch .+/g)).toEqual([
			expect.stringMatching(/personal\.ts --wait-on-error setup --network mainnet$/),
		]);
	});

	it.each([
		["mainnet", "2", "setup --allow-preview --network mainnet"],
		["testnet", "1", "setup --network testnet"],
		["T", "3", "status --network testnet"],
		["主网", "4", "disconnect --network mainnet"],
		["M", "5", "session --network mainnet"],
		["T", "5", "session --network testnet"],
		["M", "6", "session --allow-preview --network mainnet"],
		["T", "6", "session --allow-preview --network testnet"],
	])("keeps %s and action %s explicit", (network, choice, expected) => {
		expect(launch(`${network}\n${choice}\n`).trimEnd()).toMatch(`personal.ts --wait-on-error ${expected}`);
	});

	it.each(["", "\n1\n", "0\nM\n1\n", "M\n", "T\n\n0\n1\n"])("never dispatches on exit or EOF (%#)", (input) => {
		expect(launch(input)).not.toContain("dispatch ");
	});
});
