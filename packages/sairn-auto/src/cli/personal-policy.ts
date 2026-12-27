import Big from "big.js";
import { ensure, MARKETS, type Market } from "../personal/contract.ts";
import { MIN_OPENING_STOP_USDC, openingLimitWarning } from "../personal/plan.ts";
import {
	fitsPolicyAmount,
	MAX_ORDER_LIMIT,
	MAX_TOTAL_LIMIT,
	MIN_ORDER_LIMIT,
	type Policy,
	readPolicy,
	type SessionAmounts,
} from "../personal/profile.ts";
import type { Prompt } from "./prompt.ts";

function marketName(market: Market) {
	const [kind, symbol] = market.split(":");
	return `${symbol} ${kind === "perp" ? "永续" : "现货"}`;
}

export function describePolicy(policy: Policy) {
	const lines = [
		`允许的市场 · ${policy.markets.map(marketName).join("、")}`,
		`单笔上限 ${policy.maxOrder} USDC · 滚动 24 小时上限 ${policy.maxDaily} USDC`,
		`永续总仓位上限 ${policy.maxPosition} USDC · 最高杠杆 ${policy.maxLeverage} 倍`,
	];
	const warning = openingLimitWarning(policy);
	if (warning) lines.push(warning);
	return lines.join("\n");
}

export async function askSessionAmounts(prompt: Prompt, write: (line: string) => void): Promise<SessionAmounts> {
	write(
		"只改本次运行的金额上限，单位 USDC。单笔按名义金额计算，不代表保证金或最大亏损。\n" +
			"填一个数时，单笔和永续总仓位均取该数，滚动 24 小时上限为该数的两倍。以金额计，可能不止两笔。\n" +
			"也可填三个数，依次为单笔、滚动 24 小时、永续总仓位。历史用量照常计入，平仓不返还额度。",
	);
	for (;;) {
		const raw = (
			await prompt.ask(`本次单笔上限（${MIN_ORDER_LIMIT}–${MAX_ORDER_LIMIT}），或三个上限用空格分隔，q 退出 > `)
		).trim();
		ensure(!/^(q|退出)$/i.test(raw), "DECLINED", "已取消，原绑定和限额不变。");
		const fields = raw.split(/\s+/);
		const [maxOrder, daily, position] = fields;
		if ((fields.length === 1 || fields.length === 3) && fitsPolicyAmount(maxOrder, MIN_ORDER_LIMIT, MAX_ORDER_LIMIT)) {
			const maxDaily = daily ?? Big(maxOrder).times(2).toFixed();
			const maxPosition = position ?? maxOrder;
			if (
				fitsPolicyAmount(maxDaily, maxOrder, MAX_TOTAL_LIMIT) &&
				fitsPolicyAmount(maxPosition, maxOrder, MAX_TOTAL_LIMIT)
			)
				return { maxOrder, maxDaily, maxPosition };
		}
		write(`请输入一个或三个有效金额。后两项各不低于单笔，最高 ${MAX_TOTAL_LIMIT} USDC。没有默认金额。`);
	}
}

/** Retry only local input. No wallet, account lookup or saved defaults here. */
export async function askPolicy(prompt: Prompt, write: (line: string) => void): Promise<Policy> {
	async function ask(label: string) {
		const value = (await prompt.ask(`${label} > `)).trim();
		ensure(!/^(q|退出)$/i.test(value), "DECLINED", "已退出设置，未创建 API 钱包。");
		return value;
	}

	write("请本人设置允许的市场和上限。没有默认值，输入 q 可退出。");
	write(MARKETS.map((market, i) => `${i + 1} ${marketName(market)}`).join("  "));
	let markets: Policy["markets"];
	for (;;) {
		const choices = (await ask("输入开放市场编号，多个用空格分隔")).split(/\s+/);
		if (
			choices.every((v) => /^[1-9]\d*$/.test(v) && Number(v) <= MARKETS.length) &&
			new Set(choices).size === choices.length
		) {
			markets = choices.map((v) => MARKETS[Number(v) - 1]);
			break;
		}
		write(`请输入 1 至 ${MARKETS.length} 的市场编号，不要重复。`);
	}

	write(`已选 ${markets.map(marketName).join("、")}。金额按订单或仓位总价值估算，不代表保证金或最大亏损。`);
	if (markets.some((market) => market.startsWith("perp:"))) {
		write(`永续开仓还需逐仓并设置止损，止损价乘以数量须达到 ${MIN_OPENING_STOP_USDC} USDC。设置限额不会开仓。`);
	}
	write("每次输入一个数字并按回车。若不确定，可输入 q 退出，不必提高额度。");
	const orderLabel = `1/4 每笔订单的金额上限（${MIN_ORDER_LIMIT}–${MAX_ORDER_LIMIT} USDC）`;
	let fields: string[];
	for (;;) {
		fields = (await ask(orderLabel)).split(/\s+/);
		// Keep the original one-line format, but never guess the order of a partial row.
		if ((fields.length === 1 || fields.length === 4) && fitsPolicyAmount(fields[0], MIN_ORDER_LIMIT, MAX_ORDER_LIMIT))
			break;
		write("未设置单笔上限。请在范围内输入金额，杠杆在第 4 项设置。");
	}
	const [maxOrder, daily, position, leverage] = fields;
	const totalRange = `（${maxOrder}–${MAX_TOTAL_LIMIT} USDC，不低于单笔上限）`;
	async function total(label: string, value?: string) {
		while (value === undefined || !fitsPolicyAmount(value, maxOrder, MAX_TOTAL_LIMIT)) {
			if (value !== undefined) write("金额无效，请只重填这一项。");
			value = await ask(label + totalRange);
		}
		return value;
	}
	const maxDaily = await total("2/4 本机滚动 24 小时内现货买入和永续开仓的累计金额上限", daily);
	const maxPosition = await total("3/4 开仓后主交易所全部永续仓位的总价值上限，含已有仓位", position);
	let multiple = leverage;
	while (multiple === undefined || !/^[1-3]$/.test(multiple)) {
		if (multiple !== undefined) write("杠杆上限只能是整数 1、2 或 3。");
		multiple = await ask("4/4 允许的最高杠杆倍数（1、2 或 3，不会调整当前杠杆）");
	}
	return readPolicy({ markets, maxOrder, maxDaily, maxPosition, maxLeverage: Number(multiple) });
}
