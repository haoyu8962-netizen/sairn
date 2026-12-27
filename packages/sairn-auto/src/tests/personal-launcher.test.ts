import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { temporaryDirectory } from "./harness.ts";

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
		expect(output.match(/dispatch .+/g)).toEqual([expect.stringMatching(/personal\.ts setup --network mainnet$/)]);
	});

	it.each([
		["mainnet", "2", "setup --allow-preview --network mainnet"],
		["testnet", "1", "setup --network testnet"],
		["T", "3", "status --network testnet"],
		["主网", "4", "disconnect --network mainnet"],
		["M", "5", "session --network mainnet"],
		["T", "5", "session --network testnet"],
	])("keeps %s and action %s explicit", (network, choice, expected) => {
		expect(launch(`${network}\n${choice}\n`).trimEnd()).toMatch(`personal.ts ${expected}`);
	});

	it.each(["", "\n1\n", "0\nM\n1\n", "M\n", "T\n\n0\n1\n"])("never dispatches on exit or EOF (%#)", (input) => {
		expect(launch(input)).not.toContain("dispatch ");
	});
});
