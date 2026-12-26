import { chmodSync, readFileSync, renameSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { createAgentKey, deleteAgentKey, listAgents, readAgentKey } from "../keys/agent-key.ts";
import { agent, temporaryDirectory } from "./harness.ts";

const fileOf = (directory: string, address: string) => join(directory, `agent-${address}.key`);

describe("an agent's key file", () => {
	it("is new every time, belongs to this user only and signs for the address in its name", () => {
		const directory = temporaryDirectory();
		const [first, second] = [createAgentKey(directory), createAgentKey(directory)];
		expect(first).toMatch(/^0x[0-9a-f]{40}$/);
		expect(second).not.toBe(first);
		expect(statSync(fileOf(directory, first)).mode & 0o777).toBe(0o600);
		expect(readAgentKey(directory, first)?.address.toLowerCase()).toBe(first);
		const text = readFileSync(fileOf(directory, first), "utf8");
		expect(privateKeyToAccount(text.trim() as `0x${string}`).address.toLowerCase()).toBe(first);
		expect(readAgentKey(directory, agent(1))).toBeNull();
	});

	it("is listed by its address and can be deleted", () => {
		const directory = temporaryDirectory();
		const [first, second] = [createAgentKey(directory), createAgentKey(directory)];
		for (const name of ["journal.jsonl", "agent-0x12.key", `${fileOf("", first)}.bak`]) {
			writeFileSync(join(directory, name), "");
		}
		expect(listAgents(directory).sort()).toEqual([first, second].sort());
		deleteAgentKey(directory, first);
		expect(listAgents(directory)).toEqual([second]);
		expect(readAgentKey(directory, first)).toBeNull();
	});

	it("is refused when it holds another key or none, without telling what it holds", () => {
		const directory = temporaryDirectory();
		const address = createAgentKey(directory);
		const path = fileOf(directory, address);
		const key = readFileSync(path, "utf8");
		renameSync(path, fileOf(directory, agent(1)));
		const problems: unknown[] = [];
		const collect = (name: string) => {
			try {
				readAgentKey(directory, name);
			} catch (error) {
				problems.push(error);
			}
		};
		collect(agent(1));
		for (const text of ["", "secret text", key.toUpperCase(), `${key}${key}`, `0x${"0".repeat(64)}\n`]) {
			writeFileSync(path, text, { mode: 0o600 });
			collect(address);
		}
		expect(problems).toHaveLength(6);
		for (const problem of problems as Error[]) {
			expect(problem.name).toBe("KeyFileError");
			expect(`${problem.stack}${problem.cause}`.toLowerCase()).not.toContain(key.trim().slice(2, 20));
			expect(`${problem.stack}${problem.cause}`).not.toContain("secret text");
		}
	});

	it("is refused when others could have read or replaced it", () => {
		const directory = temporaryDirectory();
		const address = createAgentKey(directory);
		const path = fileOf(directory, address);
		chmodSync(path, 0o640);
		expect(() => readAgentKey(directory, address)).toThrow("other users");
		chmodSync(path, 0o600);
		renameSync(path, join(directory, "elsewhere"));
		symlinkSync(join(directory, "elsewhere"), path);
		expect(() => readAgentKey(directory, address)).toThrow("not a plain file");
	});
});
