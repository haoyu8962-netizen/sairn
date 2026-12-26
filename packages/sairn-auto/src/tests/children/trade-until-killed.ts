import { closeSync, existsSync, openSync, readFileSync, writeSync } from "node:fs";
import type { SpotIocOrder } from "../../exchange-port.ts";
import { Executor } from "../../executor.ts";
import { FAKE_ACCOUNT, FakeExchange } from "../../testing/fake-exchange.ts";
import { ManualClock } from "../../testing/manual-clock.ts";

// Buys and buys, always starting again with the first request ID, until the process is killed. What the exchange
// received is kept in a file, which is the only thing about it that survives.
const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 5);
const [directory, exchangeLog, run] = process.argv.slice(2);
const clock = new ManualClock(START + Number(run) * 30 * DAY);
const exchange = new FakeExchange(clock);
exchange.balances.set(0, { total: "100000000", hold: "0" });
exchange.permissions.agentValidUntil = START + 100_000 * DAY;

if (existsSync(exchangeLog)) {
	for (const line of readFileSync(exchangeLog, "utf8").split("\n").filter(Boolean)) {
		const request = JSON.parse(line) as SpotIocOrder;
		const { side, limitPrice, size: originalSize } = request;
		const found = { oid: 1, coin: `@${request.assetId - 10_000}`, side, limitPrice, originalSize };
		exchange.orders.push({
			request,
			found: { ...found, state: "filled", filledSize: originalSize, averagePrice: "95000" },
			time: request.sentAt,
		});
	}
}
const log = openSync(exchangeLog, "a");
exchange.onPlace = (order) => writeSync(log, `${JSON.stringify(order)}\n`);

const executor = await Executor.open({ directory, port: exchange, clock });
if (executor.status().buying === "not-authorized") {
	await executor.authorize({ account: FAKE_ACCOUNT, agent: `0x${"b".repeat(40)}` });
}
process.stdout.write("trading\n");
for (let index = 0; index < 100_000; index += 1) {
	clock.advance(DAY / 40);
	const requestId = `k-${index}`;
	const answer = await executor.submit({ requestId, market: "spot:BTC/USDC", side: "buy", notional: "20" });
	if (answer.kind === "refused") throw new Error(`${requestId}: ${answer.refusal.code}`);
	if (answer.order.state === "unknown") {
		await executor.settleByHand({ requestId, verdict: "not-executed", reason: "killed before it was sent" });
	}
	if (!answer.isRepeat) process.stdout.write(`${requestId} ${answer.order.state}\n`);
}
closeSync(log);
