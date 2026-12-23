import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { readPermit } from "../journal/permit.ts";
import { observeStatus, stopFromOutside } from "../observer.ts";
import { ACCOUNT, agent, Bench, DAY, HOUR, resultOf, startBench, temporaryDirectory, writeAll } from "./harness.ts";

const isRoot = process.getuid?.() === 0;

describe("stopping", () => {
	it("ends buying, not selling, and survives a restart", async () => {
		const bench = await startBench();
		expect(bench.executor.stop("ai", "enough")).toEqual({ isDurable: true, buyInFlight: null });
		for (let round = 0; round < 2; round += 1) {
			expect(resultOf(await bench.buy())).toBe("STOPPED");
			expect(resultOf(await bench.sell())).toBe("executed");
			expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "ai", reason: "enough" } });
			await bench.open();
		}
	});

	it("is recorded once", async () => {
		const bench = await startBench();
		bench.executor.stop("ai", "first");
		bench.executor.stop("person", "second");
		expect(bench.entryTypes.filter((type) => type === "stopped")).toHaveLength(1);
		expect(bench.executor.status().stop).toMatchObject({ by: "ai", reason: "first" });
	});

	it("reaches an order that is still being prepared", async () => {
		const bench = await startBench();
		const readMarket = bench.exchange.readMarket.bind(bench.exchange);
		bench.exchange.readMarket = (coin, signal) => {
			bench.executor.stop("person", "");
			return readMarket(coin, signal);
		};
		expect(await bench.buy()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "stopped" } } });
		expect(bench.exchange.orders).toHaveLength(0);
		expect(bench.entryTypes.slice(-3)).toEqual(["stopped", "sending", "not-sent"]);
	});

	it("reaches an order between its journal entry and its signature", async () => {
		const bench = new Bench();
		let syncs = 0;
		let stopAt = Number.POSITIVE_INFINITY;
		await bench.open({
			fileOperations: {
				write: (descriptor, bytes) => writeAll(descriptor, bytes),
				sync: () => {
					syncs += 1;
					if (syncs === stopAt) unlinkSync(bench.paths.permit);
				},
			},
		});
		await bench.authorize();
		stopAt = syncs + 1;
		expect(resultOf(await bench.buy())).toBe("NOT_SENT");
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it("says which buy it could not take back", async () => {
		const bench = await startBench();
		let answer: unknown;
		bench.exchange.onPlace = () => {
			answer = bench.executor.stop("person", "");
		};
		await bench.buy("100", { requestId: "sent" });
		expect(answer).toEqual({ isDurable: true, buyInFlight: "sent" });
		await bench.sell();
		expect(answer).toEqual({ isDurable: true, buyInFlight: null });
		await bench.authorize(2);
		bench.exchange.onPlace = null;
		await bench.buy();
		expect(bench.executor.stop("person", "").buyInFlight).toBeNull();
	});

	it("names a buy whose outcome is unknown: it may still execute", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "request-lost";
		await bench.buy("100", { requestId: "lost" });
		expect(bench.executor.stop("person", "")).toEqual({ isDurable: true, buyInFlight: "lost" });
	});

	it("works from another process while an executor runs, and that executor records it", async () => {
		const bench = await startBench();
		expect(stopFromOutside(bench.directory)).toBe(true);
		expect(stopFromOutside(bench.directory)).toBe(false);
		expect(observeStatus(bench.directory, bench.clock.wallNow())).toMatchObject({ buying: "stopped", stop: null });
		expect(bench.executor.status().buying).toBe("stopped");
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(bench.executor.status().stop).toMatchObject({ by: "outside" });
		writeFileSync(bench.paths.permit, "", { mode: 0o600 });
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("works while no executor runs, and the next one records it when it opens", async () => {
		const bench = await startBench();
		await bench.executor.close();
		stopFromOutside(bench.directory);
		await bench.open();
		expect(bench.entryTypes.at(-1)).toBe("stopped");
	});

	it("works with a journal that can no longer be read", async () => {
		const bench = await startBench();
		await bench.executor.close();
		writeFileSync(bench.paths.journal, "rubbish\n");
		stopFromOutside(bench.directory);
		expect(existsSync(bench.paths.permit)).toBe(false);
		expect(() => observeStatus(bench.directory, 0)).toThrow("line 1");
	});

	it("does nothing where there is nothing", () => {
		const bench = new Bench();
		expect(stopFromOutside(`${bench.directory}/missing`)).toBe(false);
		expect(existsSync(`${bench.directory}/missing`)).toBe(false);
		expect(observeStatus(`${bench.directory}/missing`, 0)).toBeNull();
	});

	it("does not buy when it cannot tell whether it may, and does not record a stop for it", async () => {
		const bench = await startBench();
		rmSync(bench.paths.permit);
		mkdirSync(bench.paths.permit);
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(resultOf(await bench.sell())).toBe("executed");
		expect(bench.executor.status().stop).toBeNull();
	});

	it.skipIf(isRoot)("holds in this process and says so when nothing on disk can be changed", async () => {
		let isBroken = false;
		const bench = new Bench();
		await bench.open({
			fileOperations: {
				write: (descriptor, bytes) => (isBroken ? 0 : writeAll(descriptor, bytes)),
				sync: () => undefined,
			},
		});
		await bench.authorize();
		isBroken = true;
		chmodSync(bench.directory, 0o500);
		try {
			expect(bench.executor.stop("ai", "")).toEqual({ isDurable: false, buyInFlight: null });
			expect(resultOf(await bench.buy())).toBe("JOURNAL_UNAVAILABLE");
		} finally {
			chmodSync(bench.directory, 0o700);
		}
	});

	it("reaches its own directory after the process has changed to another one", async () => {
		const bench = await startBench();
		const home = process.cwd();
		try {
			process.chdir(dirname(bench.directory));
			await bench.open({ directory: basename(bench.directory) });
			process.chdir(temporaryDirectory());
			expect(bench.executor.stop("person", "")).toEqual({ isDurable: true, buyInFlight: null });
		} finally {
			process.chdir(home);
		}
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "person" } });
	});

	it("is not certain once another directory lies where its own was", async () => {
		const bench = await startBench();
		renameSync(bench.directory, `${bench.directory}.moved`);
		mkdirSync(bench.directory, { mode: 0o700 });
		try {
			expect(bench.executor.stop("person", "")).toEqual({ isDurable: false, buyInFlight: null });
			expect(resultOf(await bench.buy())).toBe("JOURNAL_UNAVAILABLE");
		} finally {
			rmSync(bench.directory, { recursive: true });
			renameSync(`${bench.directory}.moved`, bench.directory);
		}
	});

	it("holds when only the journal cannot be written", async () => {
		let isBroken = false;
		const bench = new Bench();
		await bench.open({
			fileOperations: {
				write: (descriptor, bytes) => (isBroken ? 0 : writeAll(descriptor, bytes)),
				sync: () => undefined,
			},
		});
		await bench.authorize();
		isBroken = true;
		expect(bench.executor.stop("ai", "")).toEqual({ isDurable: true, buyInFlight: null });
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "outside" } });
	});
});

describe("a closed executor", () => {
	it.skipIf(isRoot)("does not claim a stop from what it remembers", async () => {
		const bench = await startBench();
		const old = bench.executor;
		old.stop("ai", "");
		await bench.open();
		await bench.authorize(2);
		chmodSync(bench.directory, 0o500);
		try {
			expect(old.stop("ai", "")).toMatchObject({ isDurable: false });
		} finally {
			chmodSync(bench.directory, 0o700);
		}
		expect(bench.executor.status().buying).toBe("allowed");
		expect(old.stop("ai", "")).toMatchObject({ isDurable: true });
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});
});

describe("the permit", () => {
	it("is missing only when the file system says so", () => {
		const directory = temporaryDirectory();
		expect(readPermit(`${directory}/none`)).toBe("missing");
		writeFileSync(`${directory}/file`, "");
		expect(readPermit(`${directory}/file`)).toBe("present");
		expect(readPermit(`${directory}/file/below`)).toBe("unreadable");
		expect(readPermit(directory)).toBe("unreadable");
	});
});

describe("authorizing", () => {
	it("takes the end from the exchange", async () => {
		const bench = new Bench();
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("NOT_AUTHORIZED");
		expect(await bench.authorize(1, 7 * DAY)).toEqual({
			kind: "authorized",
			authorization: { account: ACCOUNT, agent: agent(1), validUntil: bench.exchange.now() + 7 * DAY },
		});
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", shouldRevoke: false });
	});

	it("is the only way back after a stop, and needs an agent that was never used", async () => {
		const bench = await startBench();
		bench.executor.stop("ai", "");
		expect(await bench.authorize(1)).toMatchObject({ refusal: { code: "AGENT_REUSED" } });
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized" });
		expect(resultOf(await bench.buy())).toBe("executed");
		await bench.open();
		expect(await bench.authorize(1)).toMatchObject({ refusal: { code: "AGENT_REUSED" } });
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("ends the previous agent in the journal", async () => {
		const bench = await startBench();
		await bench.authorize(2);
		expect(bench.entryTypes).toEqual(["genesis", "authorized", "stopped", "authorized"]);
	});

	it("refuses another account, a malformed address and an agent the exchange does not list", async () => {
		const bench = await startBench();
		const authorize = (account: string, address: string) => bench.executor.authorize({ account, agent: address });
		expect(await authorize(agent(9), agent(2))).toMatchObject({ refusal: { code: "ACCOUNT_MISMATCH" } });
		for (const address of ["0x12", undefined, 12]) {
			expect(await authorize(ACCOUNT, address as string)).toMatchObject({ refusal: { code: "INVALID_REQUEST" } });
		}
		bench.exchange.permissions.agentValidUntil = null;
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ refusal: { code: "NOT_AUTHORIZED" } });
		bench.exchange.permissions.agentValidUntil = bench.exchange.now();
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ refusal: { code: "AUTH_EXPIRED" } });
		bench.exchange.permissions.agentValidUntil = Number.NaN;
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		bench.exchange.readPermissions = async () => null as never;
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		bench.exchange.readFaults.set("permissions", "fails");
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		expect(bench.executor.status().authorization?.agent).toBe(agent(1));
	});

	describe.each<[string, (bench: Bench) => void, string]>([
		["buying is allowed", () => undefined, "STOPPED"],
		["buying is stopped", (bench) => bench.executor.stop("ai", ""), "STOPPED"],
		["another process has just stopped buying", (bench) => stopFromOutside(bench.directory), "STOPPED"],
		["nothing was ever authorized", (bench) => rmSync(bench.directory, { recursive: true }), "NOT_AUTHORIZED"],
	])("while %s", (_, before, after) => {
		it.each<[string, (bench: Bench) => void]>([
			["this process", (bench) => bench.executor.stop("person", "")],
			["another process", (bench) => expect(stopFromOutside(bench.directory)).toBe(true)],
		])("records, and does not overrule, a stop by %s that comes while it asks the exchange", async (_name, stop) => {
			const bench = await startBench();
			before(bench);
			if (!existsSync(bench.directory)) await bench.open();
			const readPermissions = bench.exchange.readPermissions.bind(bench.exchange);
			bench.exchange.readPermissions = (account, address, signal) => {
				stop(bench);
				return readPermissions(account, address, signal);
			};
			expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "STOPPED" } });
			writeFileSync(bench.paths.permit, "", { mode: 0o600 });
			expect(resultOf(await bench.buy())).toBe(after);
			bench.exchange.readPermissions = readPermissions;
			expect(await bench.authorize(2)).toMatchObject({ kind: "authorized" });
			expect(resultOf(await bench.buy())).toBe("executed");
		});
	});

	it("records a stop by another process also when the exchange then does not answer", async () => {
		const bench = await startBench();
		bench.exchange.readPermissions = async () => {
			stopFromOutside(bench.directory);
			throw new Error("no answer");
		};
		expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		writeFileSync(bench.paths.permit, "", { mode: 0o600 });
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "outside" } });
	});

	it.skipIf(isRoot)("notices a second stop that could not take the permit away", async () => {
		const bench = await startBench();
		bench.executor.stop("ai", "");
		const authorizing = bench.authorize(2);
		chmodSync(bench.directory, 0o500);
		bench.executor.stop("person", "");
		chmodSync(bench.directory, 0o700);
		expect(await authorizing).toMatchObject({ refusal: { code: "STOPPED" } });
	});

	it("says so when the permit cannot be created", async () => {
		const bench = await startBench();
		rmSync(bench.paths.permit);
		mkdirSync(bench.paths.permit);
		expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "STOPPED" } });
		bench.executor.stop("ai", "");
		expect(await bench.authorize(2)).toMatchObject({
			refusal: { code: "JOURNAL_UNAVAILABLE", detail: { reason: "EISDIR" } },
		});
	});

	it("ends by whichever clock gets there first", async () => {
		const bench = await startBench();
		bench.clock.shiftWall(2 * DAY);
		bench.exchange.timeOffset = -2 * DAY;
		expect(await bench.authorize(2, DAY)).toMatchObject({ refusal: { code: "AUTH_EXPIRED" } });
	});

	it("leaves buying stopped when the permit is withdrawn before the authorization is recorded", async () => {
		const bench = await startBench();
		const operations = bench.exchange;
		await bench.open({
			fileOperations: {
				write: (descriptor, bytes) => {
					if (Buffer.from(bytes).includes('"authorized"')) unlinkSync(bench.paths.permit);
					return writeAll(descriptor, bytes);
				},
				sync: () => undefined,
			},
			port: operations,
		});
		await bench.authorize(2);
		expect(bench.executor.status().buying).toBe("stopped");
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("leaves buying stopped when it cannot be recorded", async () => {
		let isBroken = false;
		const bench = new Bench();
		await bench.open({
			fileOperations: {
				write: (descriptor, bytes) => {
					const written = writeAll(descriptor, bytes);
					return isBroken ? 0 : written;
				},
				sync: () => undefined,
			},
		});
		isBroken = true;
		expect(await bench.authorize()).toMatchObject({ refusal: { code: "JOURNAL_UNAVAILABLE" } });
		expect(existsSync(bench.paths.permit)).toBe(false);
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", authorization: { agent: agent(1) } });
	});

	it("reminds of the key at the exchange once it no longer trades here", async () => {
		const bench = await startBench();
		bench.executor.stop("ai", "");
		expect(bench.executor.status().shouldRevoke).toBe(true);
		await bench.authorize(2, 25 * HOUR);
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", shouldRevoke: false });
		bench.clock.advance(HOUR);
		expect(bench.executor.status()).toMatchObject({ buying: "expiring", shouldRevoke: false });
	});
});
