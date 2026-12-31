import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	statSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeArgs, connection, tunnelArgs, tunnelCommand } from "../cli/personal-connect.ts";
import { checkSession, offerSession } from "../cli/personal-session.ts";
import { listenOnSocket } from "../socket/server.ts";
import { temporaryDirectory } from "./harness.ts";
import { Fixture } from "./personal-fixture.ts";

describe("a second operator window connects only to the active binding", () => {
	it.each(["mainnet", "testnet"] as const)(
		"checks the %s socket without sharing account data or reading the venue",
		async (network) => {
			const f = new Fixture(network);
			const socket = await listenOnSocket(f.directory, (body, signal) => f.service.answer(body, signal));
			const file = join(f.directory, "client-session");
			const scope = { network, profileId: f.profileId };
			try {
				const active = f.book.active;
				if (!active) throw Error("missing fixture");
				const release = offerSession(f.directory, active, false);
				expect(statSync(file).mode & 0o777).toBe(0o600);
				expect(readFileSync(file, "utf8")).toBe([network, f.profileId, "local"].join(" "));
				await expect(checkSession(f.directory, network, false)).resolves.toEqual(scope);
				await expect(checkSession(f.directory, network, true)).rejects.toMatchObject({ code: "PREVIEW_DISABLED" });
				await expect(
					checkSession(f.directory, network === "mainnet" ? "testnet" : "mainnet", false),
				).rejects.toMatchObject({ code: "SESSION_CHANGED" });
				release();
				await expect(checkSession(f.directory, network, false)).rejects.toMatchObject({ code: "NO_SESSION" });
				offerSession(f.directory, { network, profileId: randomUUID() }, true);
				await expect(checkSession(f.directory, network, true)).rejects.toMatchObject({ code: "SESSION_CHANGED" });
				const cleanup = offerSession(f.directory, scope, true);
				await expect(checkSession(f.directory, network, true)).resolves.toEqual(scope);
				f.start(false);
				await expect(checkSession(f.directory, network, true)).rejects.toMatchObject({ code: "PREVIEW_DISABLED" });
				f.service.stop();
				await expect(checkSession(f.directory, network, false)).rejects.toMatchObject({ code: "STOPPED" });
				expect(f.reads).toEqual([]);
				expect(f.promptTexts).toEqual([]);
				expect(f.calls).toBe(0);
				cleanup();
				expect(existsSync(file)).toBe(false);
			} finally {
				await socket.close();
			}
		},
	);
	it("cannot use a stale, redirected, world-readable or malformed descriptor", async () => {
		const f = new Fixture();
		const file = join(f.directory, "client-session");
		offerSession(f.directory, f, true);
		await expect(checkSession(f.directory, f.network, false)).rejects.toMatchObject({ code: "EXECUTOR_NOT_RUNNING" });
		chmodSync(file, 0o644);
		await expect(checkSession(f.directory, f.network, false)).rejects.toMatchObject({ code: "UNSAFE_PATH" });
		unlinkSync(file);
		const other = join(f.directory, "unrelated");
		writeFileSync(other, "keep", { mode: 0o600 });
		symlinkSync(other, file);
		expect(() => offerSession(f.directory, f, true)).toThrow();
		await expect(checkSession(f.directory, f.network, false)).rejects.toMatchObject({ code: "UNSAFE_PATH" });
		expect(readFileSync(other, "utf8")).toBe("keep");
		unlinkSync(file);
		for (const text of ["mainnet bad local", `mainnet ${f.profileId} local extra`, `mainnet ${f.profileId} both`]) {
			writeFileSync(file, text, { mode: 0o600 });
			await expect(checkSession(f.directory, f.network, false)).rejects.toThrow();
		}
	});
	it("pins both Claude clients, keeps the tunnel on private drafts, and never includes the owner or agent", () => {
		const f = new Fixture();
		const args = claudeArgs(f);
		expect(args[args.indexOf("--tools") + 1]).toBe("");
		expect(args).toEqual(
			expect.arrayContaining(["--no-chrome", "--restricted", "--strict-mcp-config", "--permission-mode", "manual"]),
		);
		const config = JSON.parse(args[args.indexOf("--mcp-config") + 1]);
		expect(config).toEqual(JSON.parse(connection(f, "desktop")));
		expect(Object.keys(config.mcpServers)).toEqual(["sairn-personal-mainnet"]);
		expect(config.mcpServers["sairn-personal-mainnet"].args.slice(-6)).toEqual([
			"--network",
			"mainnet",
			"--profile",
			f.profileId,
			"--access",
			"local",
		]);
		expect(tunnelCommand(f)).toMatch(/^\/usr\/bin\/env -i .* --access preview$/);
		for (const text of [args.join(" "), tunnelCommand(f)]) {
			expect(text).not.toContain(f.owner);
			expect(text).not.toContain(f.agent);
			expect(text).not.toContain(f.directory);
		}
	});
});

// Simulate both external binaries. Nothing in the test can start a real AI or a tunnel.
describe.skipIf(!existsSync("/bin/zsh"))("interactive launcher argument boundaries", () => {
	function dispatch(choice: string, payload: string, finder = false) {
		const home = temporaryDirectory();
		const dir = join(home, "Sairn 私人 · test's");
		mkdirSync(join(dir, "node_modules"), { recursive: true });
		const path = join(dir, "Sairn.command");
		copyFileSync(join(import.meta.dirname, "../../Sairn.command"), path);
		writeFileSync(join(home, "args"), payload);
		// All child environments are synthetic. Only the official tunnel client inherits its runtime settings.
		const separate = '[ -z "$CONTROL_PLANE_TEST_MARKER$OPENAI_API_KEY" ] || exit 2\n';
		const tunnel = '[ "$CONTROL_PLANE_TEST_MARKER" = fixture ] && [ "$OPENAI_API_KEY" = placeholder ] || exit 3\n';
		writeFileSync(join(home, "node"), `#!/bin/sh\n${separate}[ "$1" = -e ] && exit 0\n/bin/cat "$HOME/args"\n`, {
			mode: 0o700,
		});
		const bin = finder ? join(home, ".local", "bin") : home;
		if (finder) mkdirSync(bin, { recursive: true });
		for (const client of ["claude", "tunnel-client"])
			writeFileSync(
				join(bin, client),
				`#!/bin/sh\n${client === "claude" ? separate : tunnel}printf "arg=%s\\n" "$@"\n`,
				{ mode: 0o700 },
			);
		const output = execFileSync("/bin/zsh", ["-f", path], {
			input: `M\n${choice}\n`,
			env: {
				HOME: home,
				PATH: home,
				LANG: "en_US.UTF-8",
				CONTROL_PLANE_TEST_MARKER: "fixture",
				OPENAI_API_KEY: "placeholder",
			},
			encoding: "utf8",
			timeout: 3000,
		});
		return output
			.split("\n")
			.filter((line) => line.startsWith("arg="))
			.map((line) => line.slice(4));
	}
	it("preserves empty --tools and config with spaces as individual arguments", () => {
		const f = new Fixture();
		const args = claudeArgs(f);
		args[args.length - 1] = args.at(-1)?.replace("personal-main", "new dir's 中文/personal-main") ?? "";
		expect(dispatch("C", args.join("\0"))).toEqual(args);
		expect(dispatch("C", args.join("\0"), true)).toEqual(args);
	});
	it("sends one stdio command to the private tunnel without interpretation", () => {
		const f = new Fixture();
		const args = tunnelArgs(f);
		expect(dispatch("G", args.join("\0"))).toEqual(["run", ...args]);
		expect(dispatch("G", args.join("\0"), true)).toEqual(["run", ...args]);
		expect(args[1]).toBe(`sairn-personal-mainnet-preview-${f.profileId}`);
		expect(args[3]).toBe(tunnelCommand(f));
		expect(args[1]).not.toBe(tunnelArgs(new Fixture())[1]);
		expect(connection(f, "chatgpt")).toContain(args[1]);
	});
});
