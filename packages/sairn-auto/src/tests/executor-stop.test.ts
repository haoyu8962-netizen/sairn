import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { describeRefusal, describeStatus } from "../cli/text.ts";
import { readPermit } from "../journal/permit.ts";
import { observeStatus, stopFromOutside } from "../observer.ts";
import {
	ACCOUNT,
	agent,
	Bench,
	DAY,
	HOUR,
	PERMIT,
	resultOf,
	startBench,
	temporaryDirectory,
	writeAll,
} from "./harness.ts";

const isRoot = process.getuid?.() === 0;

describe("stopping", () => {
	it("needs no reason", async () => {
		const bench = await startBench();
		expect(bench.executor.stop("ai", undefined as never)).toMatchObject({ isDurable: true });
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { reason: "unspecified" } });
	});

	it("is recorded as the AI's when nobody else is named", async () => {
		const bench = await startBench();
		expect(bench.executor.stop("user" as never, "enough")).toMatchObject({ isDurable: true });
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "ai", reason: "enough" } });
	});

	it("ends buying, not selling, and survives a restart", async () => {
		const bench = await startBench();
		expect(bench.executor.stop("ai", "enough")).toEqual({
			isDurable: true,
			mayOthersBuy: false,
			buyInFlight: null,
			seesOrders: true,
		});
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
		const readMarkets = bench.exchange.readMarkets.bind(bench.exchange);
		bench.exchange.readMarkets = (coins, signal) => {
			bench.executor.stop("person", "");
			return readMarkets(coins, signal);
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

	it("reaches an order at the last look even when it cannot be recorded any more", async () => {
		const bench = new Bench();
		let isStopping = false;
		let isBroken = false;
		await bench.open({
			fileOperations: {
				write: (descriptor, bytes) => (isBroken ? 0 : writeAll(descriptor, bytes)),
				sync: () => {
					if (!isStopping) return;
					unlinkSync(bench.paths.permit);
					isBroken = true;
				},
			},
		});
		await bench.authorize();
		isStopping = true;
		expect(await bench.buy()).toMatchObject({
			refusal: { code: "NOT_SENT", detail: { reason: "stopped", isRecorded: "false" } },
		});
		expect(bench.exchange.orders).toHaveLength(0);
		expect(bench.entryTypes.at(-1)).toBe("sending");
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "outside" } });
	});

	it("says which buy it could not take back", async () => {
		const bench = await startBench();
		let answer: unknown;
		bench.exchange.onPlace = () => {
			answer = bench.executor.stop("person", "");
		};
		await bench.buy("100", { requestId: "sent" });
		expect(answer).toEqual({ isDurable: true, mayOthersBuy: false, buyInFlight: "sent", seesOrders: true });
		await bench.sell();
		expect(answer).toEqual({ isDurable: true, mayOthersBuy: false, buyInFlight: null, seesOrders: true });
		await bench.authorize(2);
		bench.exchange.onPlace = null;
		await bench.buy();
		expect(bench.executor.stop("person", "").buyInFlight).toBeNull();
	});

	it("names a buy whose outcome is unknown: it may still execute", async () => {
		const bench = await startBench();
		bench.exchange.placeFault = "request-lost";
		await bench.buy("100", { requestId: "lost" });
		expect(bench.executor.stop("person", "")).toEqual({
			isDurable: true,
			mayOthersBuy: false,
			buyInFlight: "lost",
			seesOrders: true,
		});
	});

	it("works from another process while an executor runs, and that executor records it", async () => {
		const bench = await startBench();
		const observed = () => observeStatus(bench.directory, bench.clock.wallNow());
		expect(observed()).toMatchObject({
			buying: "allowed",
			isStopDurable: null,
			mayOthersBuy: null,
			shouldRevoke: false,
		});
		expect(stopFromOutside(bench.directory)).toEqual({ kind: "stopped" });
		expect(stopFromOutside(bench.directory)).toEqual({ kind: "none" });
		expect(observed()).toMatchObject({ buying: "stopped", stop: null, isStopDurable: null, shouldRevoke: true });
		expect(bench.executor.status().buying).toBe("stopped");
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(bench.executor.status().stop).toMatchObject({ by: "outside" });
		bench.putPermitBack();
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("is recorded also when the executor only notices it directly before it sends", async () => {
		const bench = await startBench();
		const readMarkets = bench.exchange.readMarkets.bind(bench.exchange);
		bench.exchange.readMarkets = (coins, signal) => {
			stopFromOutside(bench.directory);
			return readMarkets(coins, signal);
		};
		expect(await bench.buy()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "stopped" } } });
		expect(bench.executor.status().stop).toMatchObject({ by: "outside" });
		bench.exchange.readMarkets = readMarkets;
		bench.putPermitBack();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(bench.exchange.orders).toHaveLength(0);
	});

	it("is recorded also when only the status is asked, and putting the file back changes nothing", async () => {
		const bench = await startBench();
		stopFromOutside(bench.directory);
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "outside" } });
		bench.putPermitBack();
		expect(bench.executor.status().buying).toBe("stopped");
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("is not undone, and nothing is authorized, for somebody who gave up while the approval was checked", async () => {
		const bench = await startBench();
		const before = bench.entries.length;
		bench.exchange.permissions.agentValidUntil = bench.exchange.now() + 30 * DAY;
		const { readApproval } = bench.exchange;
		const authorize = async (number: number) => {
			const giving = new AbortController();
			bench.exchange.readApproval = (...input) => {
				giving.abort();
				return readApproval.apply(bench.exchange, input);
			};
			return bench.executor.authorize({ account: ACCOUNT, agent: agent(number), signal: giving.signal });
		};
		const givenUp = { kind: "refused", refusal: { code: "NOT_AUTHORIZED", detail: { reason: "given-up" } } };
		expect(await authorize(2)).toEqual(givenUp);
		expect(bench.entries).toHaveLength(before);
		expect(bench.executor.authorization?.agent).toBe(agent(1));
		expect(resultOf(await bench.buy())).toBe("executed");
		bench.executor.stop("person", "enough");
		expect(await authorize(3)).toEqual(givenUp);
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		bench.exchange.readApproval = readApproval;
		const answer = await bench.executor.authorize({
			account: ACCOUNT,
			agent: agent(3),
			signal: new AbortController().signal,
		});
		expect(answer).toMatchObject({ kind: "authorized", buying: "allowed" });
	});

	it.each<[string, (bench: Bench) => unknown]>([
		["another process", (bench) => expect(stopFromOutside(bench.directory).kind).toBe("stopped")],
		["this process", (bench) => bench.executor.stop("person", "enough")],
	])("by %s ends an authorization that has begun, whenever it comes", async (_, stop) => {
		const bench = new Bench();
		await bench.open();
		const refused = { kind: "refused", refusal: { code: "STOPPED" } };
		const { readApproval } = bench.exchange;

		expect(await bench.executor.prepareAuthorization()).toBeNull();
		expect(await bench.executor.checkAccount(ACCOUNT)).toBeNull();
		stop(bench);
		expect(await bench.executor.checkAccount(ACCOUNT)).toMatchObject({ code: "STOPPED" });
		expect(await bench.authorize(1)).toMatchObject(refused);
		expect(await bench.authorize(1)).toMatchObject(refused);

		expect(await bench.executor.prepareAuthorization()).toBeNull();
		bench.exchange.permissions.agentValidUntil = null;
		const early = await bench.executor.authorize({ account: ACCOUNT, agent: agent(2) });
		expect(early).toMatchObject({ refusal: { code: "NOT_AUTHORIZED" } });
		stop(bench);
		// Told at once, not only when the key has been approved.
		expect(await bench.executor.authorize({ account: ACCOUNT, agent: agent(2) })).toMatchObject(refused);
		expect(await bench.authorize(2)).toMatchObject(refused);

		bench.exchange.readApproval = (...input) => {
			stop(bench);
			return readApproval.apply(bench.exchange, input);
		};
		expect(await bench.authorize(3)).toMatchObject(refused);
		bench.exchange.readApproval = readApproval;
		expect(await bench.authorize(3)).toMatchObject(refused);

		expect(bench.executor.authorization).toBeNull();
		expect(await bench.authorize(4)).toMatchObject({ kind: "authorized", buying: "allowed" });
		expect(resultOf(await bench.buy())).toBe("executed");
	});

	it("before an authorization begins does not end it, and one that is prepared does not stop buying", async () => {
		const bench = await startBench();
		expect(await bench.executor.prepareAuthorization()).toBeNull();
		expect(resultOf(await bench.buy())).toBe("executed");
		stopFromOutside(bench.directory);
		expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "STOPPED" } });
		expect(bench.entryTypes.at(-1)).toBe("stopped");
		expect(await bench.executor.prepareAuthorization()).toBeNull();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(await bench.authorize(3)).toMatchObject({ kind: "authorized", buying: "allowed" });
		// With the key in use the authorization is over, and a stop says nothing about the account.
		bench.executor.stop("person", "enough");
		expect(await bench.executor.checkAccount(ACCOUNT)).toBeNull();
	});

	it("is recorded also when the status then fails because of the settings", async () => {
		const bench = await startBench();
		writeFileSync(bench.paths.config, "{", { mode: 0o600 });
		stopFromOutside(bench.directory);
		expect(() => bench.executor.status()).toThrow("not-json");
		rmSync(bench.paths.config);
		bench.putPermitBack();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(bench.executor.status()).toMatchObject({ stop: { by: "outside" } });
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

	it.each<[string, (bench: Bench) => unknown]>([
		["an order that needs no permit", (bench) => bench.sell()],
		["an order that makes no sense", (bench) => bench.submit({ side: "hold" })],
		["a refused authorization", (bench) => bench.authorize(1)],
		["a verdict", (bench) => bench.executor.settleByHand({ requestId: "x", verdict: "executed", reason: "" })],
		["closing", (bench) => bench.executor.close()],
	])("is recorded with the next call, whatever that is: %s", async (_, call) => {
		const bench = await startBench();
		expect(stopFromOutside(bench.directory)).toEqual({ kind: "stopped" });
		await call(bench);
		bench.putPermitBack();
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(bench.executor.status()).toMatchObject({ stop: { by: "outside" } });
	});

	it("is not called uncertain by the call during which it came, and is recorded by the next one", async () => {
		const bench = await startBench();
		bench.exchange.readMarkets = async () => {
			expect(stopFromOutside(bench.directory)).toEqual({ kind: "stopped" });
			throw new Error("down");
		};
		const refusal = { code: "DATA_UNAVAILABLE", detail: { source: "market" } };
		expect(await bench.sell()).toEqual({ kind: "refused", refusal });
		expect(bench.entryTypes).not.toContain("stopped");
		expect(resultOf(await bench.submit({ side: "hold" }))).toBe("INVALID_REQUEST");
		expect(bench.entryTypes).toContain("stopped");
	});

	it("does nothing where there is nothing", () => {
		const bench = new Bench();
		expect(stopFromOutside(`${bench.directory}/missing`)).toEqual({ kind: "none" });
		expect(existsSync(`${bench.directory}/missing`)).toBe(false);
		expect(observeStatus(`${bench.directory}/missing`, 0)).toBeNull();
		const link = `${temporaryDirectory()}/link`;
		symlinkSync(`${bench.directory}/missing`, link);
		expect(stopFromOutside(link)).toEqual({ kind: "none" });
	});

	it("works through a link and in a directory that is open to others, whose status is refused", async () => {
		const bench = await startBench();
		const link = `${temporaryDirectory()}/link`;
		symlinkSync(bench.directory, link);
		expect(() => observeStatus(link, 0)).toThrow("not a plain directory");
		expect(stopFromOutside(link)).toEqual({ kind: "stopped" });
		await bench.authorize(2);
		chmodSync(bench.directory, 0o755);
		expect(() => observeStatus(bench.directory, 0)).toThrow("other users");
		expect(stopFromOutside(bench.directory)).toEqual({ kind: "stopped" });
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it("means the directory that an executor opens under the same name, also beside a link", async () => {
		const bench = new Bench();
		const link = `${temporaryDirectory()}/link`;
		const target = `${temporaryDirectory()}/target`;
		mkdirSync(target);
		symlinkSync(target, link);
		const directory = `${link}/../data`;
		await bench.open({ directory });
		await bench.authorize();
		expect(stopFromOutside(directory)).toEqual({ kind: "stopped" });
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});

	it.skipIf(isRoot)("says when it failed or is not certain, and never that all is well", async () => {
		const bench = await startBench();
		chmodSync(bench.directory, 0o500);
		const failed = stopFromOutside(bench.directory);
		chmodSync(bench.directory, 0o700);
		expect(failed).toMatchObject({ kind: "failed", error: { code: "EACCES" } });
		expect(resultOf(await bench.buy())).toBe("executed");
		// The permit can be removed, but the directory cannot be opened to flush that.
		chmodSync(bench.directory, 0o300);
		const atRisk = [stopFromOutside(bench.directory), stopFromOutside(bench.directory)];
		chmodSync(bench.directory, 0o700);
		const expected = { kind: "at-risk", error: { code: "EACCES" } };
		expect(atRisk).toMatchObject([expected, expected]);
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		chmodSync(bench.directory, 0o000);
		const unknown = stopFromOutside(bench.directory);
		chmodSync(bench.directory, 0o700);
		expect(unknown).toMatchObject({ kind: "failed", error: { code: "EACCES" } });
	});

	it("does not buy when it cannot tell whether it may, and does not record a stop for it", async () => {
		const bench = await startBench();
		rmSync(bench.paths.permit);
		mkdirSync(bench.paths.permit);
		expect(resultOf(await bench.buy())).toBe("PERMIT_UNREADABLE");
		expect(resultOf(await bench.sell())).toBe("executed");
		expect(bench.executor.status()).toMatchObject({ buying: "permit-unreadable", stop: null, shouldRevoke: false });
		rmSync(bench.paths.permit, { recursive: true });
		bench.putPermitBack();
		expect(resultOf(await bench.buy())).toBe("executed");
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
			expect(bench.executor.stop("ai", "")).toEqual({
				isDurable: false,
				mayOthersBuy: false,
				buyInFlight: null,
				seesOrders: true,
			});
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
			expect(bench.executor.stop("person", "")).toEqual({
				isDurable: true,
				mayOthersBuy: false,
				buyInFlight: null,
				seesOrders: true,
			});
		} finally {
			process.chdir(home);
		}
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "person" } });
	});

	it.each([
		["authorized", true],
		["never authorized", false],
	])("is not certain once another directory lies where its own was, %s", async (_, isAuthorized) => {
		const bench = new Bench();
		await bench.open();
		if (isAuthorized) await bench.authorize();
		renameSync(bench.directory, `${bench.directory}.moved`);
		mkdirSync(bench.directory, { mode: 0o700 });
		try {
			expect(bench.executor.stop("person", "")).toEqual({
				isDurable: false,
				mayOthersBuy: true,
				buyInFlight: null,
				seesOrders: false,
			});
			expect(resultOf(await bench.buy())).toBe("JOURNAL_UNAVAILABLE");
		} finally {
			rmSync(bench.directory, { recursive: true });
			renameSync(`${bench.directory}.moved`, bench.directory);
		}
	});

	it("leaves another executor's directory alone that lies where its own was", async () => {
		const [bench, other] = [await startBench(), await startBench()];
		await other.executor.close();
		const aside = `${bench.directory}.moved`;
		const exchange = () => {
			renameSync(bench.directory, aside);
			renameSync(other.directory, bench.directory);
		};
		const restore = () => {
			renameSync(bench.directory, other.directory);
			renameSync(aside, bench.directory);
		};
		exchange();
		expect(bench.executor.stop("person", "")).toEqual({
			isDurable: false,
			mayOthersBuy: true,
			buyInFlight: null,
			seesOrders: false,
		});
		expect(existsSync(bench.paths.permit)).toBe(true);
		expect(bench.executor.status().buying).toBe("journal-unavailable");
		restore();
		await bench.open();
		stopFromOutside(other.directory);
		exchange();
		expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "JOURNAL_UNAVAILABLE" } });
		expect(existsSync(bench.paths.permit)).toBe(false);
		restore();
		await other.open();
		expect(resultOf(await other.buy())).toBe("STOPPED");
	});

	it.each(["buy", "sell"] as const)(
		"and everything else ends for a %s when a directory with the same agent takes the place while it is written down",
		async (side) => {
			const [bench, other] = [await startBench(), await startBench()];
			await other.executor.close();
			const aside = `${bench.directory}.moved`;
			let isSending = false;
			await bench.open({
				fileOperations: {
					write: (descriptor, bytes) => {
						isSending = Buffer.from(bytes).includes('"sending"');
						return writeAll(descriptor, bytes);
					},
					sync: () => {
						if (!isSending) return;
						isSending = false;
						expect(stopFromOutside(bench.directory)).toEqual({ kind: "stopped" });
						renameSync(bench.directory, aside);
						renameSync(other.directory, bench.directory);
					},
				},
			});
			expect(await bench[side]()).toMatchObject({ refusal: { code: "NOT_SENT", detail: { reason: "journal" } } });
			expect(bench.exchange.orders).toHaveLength(0);
			expect(existsSync(bench.paths.permit)).toBe(true);
			renameSync(bench.directory, other.directory);
			renameSync(aside, bench.directory);
		},
	);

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
		expect(bench.executor.stop("ai", "")).toEqual({
			isDurable: true,
			mayOthersBuy: false,
			buyInFlight: null,
			seesOrders: true,
		});
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "outside" } });
	});
});

describe("a closed executor", () => {
	it("does not claim to know which buy is in flight in the directory that another one uses", async () => {
		const bench = await startBench();
		const closed = bench.executor;
		bench.exchange.placeFault = "answer-lost";
		await bench.buy("100", { requestId: "old" });
		await bench.open();
		expect(bench.executor.status().unresolved).toEqual([]);
		expect(closed.stop("person", "")).toEqual({
			isDurable: true,
			mayOthersBuy: false,
			buyInFlight: "old",
			seesOrders: false,
		});
		const second = bench.executor;
		await bench.open();
		await bench.authorize(2);
		let answer: unknown;
		bench.exchange.onPlace = () => {
			answer = second.stop("person", "");
		};
		expect(resultOf(await bench.buy())).toBe("executed");
		expect(answer).toEqual({ isDurable: true, mayOthersBuy: false, buyInFlight: null, seesOrders: false });
	});

	it("still names its own buy when the directory was taken from it meanwhile", async () => {
		const bench = await startBench();
		let answer: unknown;
		bench.exchange.onPlace = () => {
			unlinkSync(bench.paths.lock);
			answer = bench.executor.stop("person", "");
		};
		await bench.buy("100", { requestId: "sent" });
		expect(answer).toEqual({ isDurable: true, mayOthersBuy: false, buyInFlight: "sent", seesOrders: false });
	});

	it("leaves the directory to the next one when it is asked for its status", async () => {
		const bench = await startBench();
		const closed = bench.executor;
		await bench.open();
		await bench.authorize(2);
		expect(closed.status().buying).toBe("journal-unavailable");
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", stop: null });
	});

	it.skipIf(isRoot).each([
		["that it stopped", true],
		["that nothing was authorized", false],
	])("does not claim a stop from what it remembers: %s", async (_, wasAuthorized) => {
		const bench = new Bench();
		await bench.open();
		if (wasAuthorized) await bench.authorize();
		const old = bench.executor;
		old.stop("ai", "");
		await bench.open();
		await bench.authorize(2);
		chmodSync(bench.directory, 0o500);
		try {
			expect(old.stop("ai", "")).toMatchObject({ isDurable: false, mayOthersBuy: true });
		} finally {
			chmodSync(bench.directory, 0o700);
		}
		// Nothing was stopped, and it does not say so either.
		expect(resultOf(await bench.buy())).toBe("executed");
		const told = "不能确认买入已经停止，别的执行器可能还在买入";
		expect(describeStatus(old.status(), "/d").join("\n")).toContain(`注意：${told}`);
		const answer = await old.submit({ requestId: "x", market: "spot:BTC/USDC", side: "sell", size: "0.001" });
		expect(answer).toMatchObject({
			refusal: { code: "CLOSED", detail: { isStopDurable: "false", mayOthersBuy: "true" } },
		});
		if (answer.kind === "refused") expect(describeRefusal(answer.refusal)).toContain(told);
		expect(old.stop("ai", "")).toMatchObject({ isDurable: true, mayOthersBuy: false });
		expect(resultOf(await bench.buy())).toBe("STOPPED");
	});
});

describe("an executor whose lock file was deleted", () => {
	/** What another executor leaves in the directory that then opens it and is authorized there. */
	function takeOver(bench: Bench): void {
		unlinkSync(bench.paths.lock);
		writeFileSync(bench.paths.permit, "another");
	}

	it.each([false, true])(
		"leaves the permit of another one alone when it only looks, stopped before: %s",
		async (wasStopped) => {
			const bench = await startBench();
			if (wasStopped) bench.executor.stop("person", "");
			takeOver(bench);
			const refusal = { code: "JOURNAL_UNAVAILABLE", detail: { reason: "the lock file was removed or replaced" } };
			expect(bench.executor.status()).toMatchObject({ isStopDurable: true, mayOthersBuy: false });
			expect(await bench.sell()).toEqual({ kind: "refused", refusal });
			await bench.executor.close();
			expect(readFileSync(bench.paths.permit, "utf8")).toBe("another");
		},
	);

	it("does not take an order of another one for a gap in the journal, and stops nobody for it", async () => {
		const [bench, other] = [await startBench(), await startBench()];
		await other.buy("100", { requestId: "x" });
		const findOrder = bench.exchange.findOrder.bind(bench.exchange);
		bench.exchange.findOrder = (...input) => {
			takeOver(bench);
			bench.exchange.orders.push(...other.exchange.orders);
			return findOrder(...input);
		};
		expect(await bench.buy("100", { requestId: "x" })).toMatchObject({ refusal: { code: "JOURNAL_UNAVAILABLE" } });
		expect(readFileSync(bench.paths.permit, "utf8")).toBe("another");
	});
});

describe("the permit", () => {
	it("is there only with exactly the text of its authorization", () => {
		const path = `${temporaryDirectory()}/file`;
		for (const [text, state] of [
			["", "missing"],
			[PERMIT.replace("8", "9"), "missing"],
			[PERMIT.slice(0, -1), "missing"],
			[`${PERMIT}\n`, "missing"],
			[PERMIT, "present"],
		]) {
			writeFileSync(path, text);
			expect(readPermit(path, PERMIT)).toBe(state);
		}
		expect(readPermit(path, null)).toBe("missing");
	});

	it("of an earlier authorization, or of another executor with the same agent, does not count", async () => {
		const [bench, other] = [await startBench(), await startBench()];
		copyFileSync(other.paths.permit, bench.paths.permit);
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		await bench.authorize(2);
		bench.putPermitBack(1);
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(bench.executor.status()).toMatchObject({ stop: { by: "outside", reason: "permit-missing" } });
	});

	it("is missing only when the file system says so", () => {
		const directory = temporaryDirectory();
		writeFileSync(`${directory}/file`, PERMIT);
		expect(readPermit(`${directory}/none`, PERMIT)).toBe("missing");
		expect(readPermit(`${directory}/file/below`, PERMIT)).toBe("unreadable");
		expect(readPermit(directory, PERMIT)).toBe("unreadable");
		symlinkSync(`${directory}/file`, `${directory}/link`);
		expect(readPermit(`${directory}/link`, PERMIT)).toBe("unreadable");
	});
});

describe("authorizing", () => {
	it("takes the end from the exchange", async () => {
		const bench = new Bench();
		await bench.open();
		expect(resultOf(await bench.buy())).toBe("NOT_AUTHORIZED");
		expect(await bench.authorize(1, 7 * DAY)).toEqual({
			kind: "authorized",
			authorization: {
				account: ACCOUNT,
				agent: agent(1),
				validUntil: bench.exchange.now() + 7 * DAY,
				authorizedAt: bench.exchange.now(),
			},
			buying: "allowed",
		});
		expect(bench.executor.status()).toMatchObject({ buying: "allowed", shouldRevoke: false });
	});

	it("says what can be done under it, as the status does, now and after a restart", async () => {
		for (const [validFor, isUnknown, buying] of [
			[30 * DAY, false, "allowed"],
			[30 * DAY, true, "waiting-for-outcome"],
			[HOUR, false, "expiring"],
			[HOUR, true, "expiring"],
		] as const) {
			const bench = await startBench();
			if (isUnknown) {
				bench.exchange.placeFault = "request-lost";
				await bench.buy();
			}
			expect(await bench.authorize(2, validFor)).toMatchObject({ kind: "authorized", buying });
			expect(bench.executor.status().buying).toBe(buying);
			await bench.open();
			expect(bench.executor.status().buying).toBe(buying);
		}
	});

	it("is refused for good after a stop that somebody undid while the exchange was asked", async () => {
		const bench = await startBench();
		const { readApproval } = bench.exchange;
		bench.exchange.readApproval = async (...input) => {
			stopFromOutside(bench.directory);
			bench.putPermitBack();
			return readApproval.apply(bench.exchange, input);
		};
		expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "STOPPED" } });
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "outside" } });
		bench.putPermitBack();
		expect(resultOf(await bench.buy())).toBe("STOPPED");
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
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({
			refusal: { code: "NOT_AUTHORIZED", detail: { reason: "agent-not-listed" } },
		});
		bench.exchange.permissions.agentValidUntil = bench.exchange.now();
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({
			refusal: { code: "NOT_AUTHORIZED", detail: { reason: "approval-ended" } },
		});
		for (const end of [Number.NaN, 8_640_000_000_000_001]) {
			bench.exchange.permissions.agentValidUntil = end;
			expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		}
		bench.exchange.readApproval = async () => null as never;
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		bench.exchange.readFaults.set("permissions", "fails");
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		expect(bench.executor.status().authorization?.agent).toBe(agent(1));
		bench.exchange.readFaults.clear();
		Reflect.deleteProperty(bench.exchange, "readApproval");
		bench.exchange.permissions.agentValidUntil = 8_640_000_000_000_000;
		expect(resultOf(await bench.buy())).toBe("executed");
		expect(await authorize(ACCOUNT, agent(2))).toMatchObject({ kind: "authorized" });
	});

	describe.each<[string, (bench: Bench) => void, string]>([
		["buying is allowed", () => undefined, "STOPPED"],
		["buying is stopped", (bench) => bench.executor.stop("ai", ""), "STOPPED"],
		["another process has just stopped buying", (bench) => stopFromOutside(bench.directory), "STOPPED"],
		["nothing was ever authorized", (bench) => rmSync(bench.directory, { recursive: true }), "NOT_AUTHORIZED"],
	])("while %s", (_, before, after) => {
		it.each<[string, (bench: Bench) => void]>([
			["this process", (bench) => bench.executor.stop("person", "")],
			["another process", (bench) => expect(stopFromOutside(bench.directory)).toEqual({ kind: "stopped" })],
		])("records, and does not overrule, a stop by %s that comes while it asks the exchange", async (_name, stop) => {
			const bench = await startBench();
			before(bench);
			if (!existsSync(bench.directory)) await bench.open();
			const readApproval = bench.exchange.readApproval.bind(bench.exchange);
			bench.exchange.readApproval = (account, address, signal) => {
				stop(bench);
				return readApproval(account, address, signal);
			};
			expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "STOPPED" } });
			bench.putPermitBack();
			expect(resultOf(await bench.buy())).toBe(after);
			bench.exchange.readApproval = readApproval;
			expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "STOPPED" } });
			expect(await bench.authorize(3)).toMatchObject({ kind: "authorized" });
			expect(resultOf(await bench.buy())).toBe("executed");
		});
	});

	it("records a stop by another process also when the exchange then does not answer", async () => {
		const bench = await startBench();
		bench.exchange.readApproval = async () => {
			stopFromOutside(bench.directory);
			throw new Error("no answer");
		};
		expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "DATA_UNAVAILABLE" } });
		bench.putPermitBack();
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
		for (let round = 0; round < 2; round += 1) {
			expect(await bench.authorize(2)).toMatchObject({
				refusal: { code: "NOT_AUTHORIZED", detail: { reason: "no-permit", cause: "EISDIR" } },
			});
			bench.executor.stop("ai", "");
		}
	});

	it("keeps no file open afterwards, whether it was granted or refused", async () => {
		const bench = await startBench();
		const before = readdirSync("/dev/fd").length;
		for (let round = 0; round < 40; round += 1) {
			if (round % 2) bench.exchange.readFaults.set("permissions", "fails");
			else bench.exchange.readFaults.clear();
			expect(await bench.authorize(2 + round)).toMatchObject({ kind: round % 2 ? "refused" : "authorized" });
		}
		expect(readdirSync("/dev/fd").length - before).toBeLessThan(20);
	});

	it("ends by whichever clock gets there first", async () => {
		const bench = await startBench();
		bench.clock.shiftWall(2 * DAY);
		bench.exchange.timeOffset = -2 * DAY;
		expect(await bench.authorize(2, DAY)).toMatchObject({ refusal: { detail: { reason: "approval-ended" } } });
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
		expect(await bench.authorize(2)).toMatchObject({ kind: "authorized", buying: "stopped" });
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", stop: { by: "outside" } });
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(resultOf(await bench.sell())).toBe("executed");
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
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", authorization: { agent: agent(1) } });
	});

	it.skipIf(isRoot).each([
		["buying was stopped", true],
		["another key was in use", false],
	])("allows no buying when it is unknown whether it was recorded, although it was, while %s", async (_, isStopped) => {
		let isLastWrite = false;
		const bench = await startBench();
		await bench.open({
			fileOperations: {
				write: (descriptor, bytes) => {
					isLastWrite = Buffer.from(bytes).includes('"authorized"');
					return writeAll(descriptor, bytes);
				},
				sync: () => {
					if (!isLastWrite) return;
					chmodSync(bench.directory, 0o500);
					throw new Error("EIO");
				},
			},
		});
		if (isStopped) bench.executor.stop("person", "");
		expect(await bench.authorize(2)).toMatchObject({ refusal: { code: "JOURNAL_UNAVAILABLE" } });
		chmodSync(bench.directory, 0o700);
		expect(existsSync(bench.paths.permit)).toBe(true);
		await bench.open();
		expect(bench.executor.status()).toMatchObject({ buying: "stopped", authorization: { agent: agent(2) } });
		expect(resultOf(await bench.buy())).toBe("STOPPED");
		expect(resultOf(await bench.sell())).toBe("executed");
	});

	it("counts as ended, not as stopped, once both are true: sells are refused as well", async () => {
		const bench = await startBench();
		bench.executor.stop("person", "");
		bench.clock.advance(31 * DAY);
		expect(bench.executor.status()).toMatchObject({ buying: "expired", shouldRevoke: true });
		expect(resultOf(await bench.sell())).toBe("AUTH_EXPIRED");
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
