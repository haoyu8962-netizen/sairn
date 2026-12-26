import { createExecutorPairing, EXECUTOR_AGENT_NAME, EXECUTOR_APPROVAL_DAYS } from "@sairn/hl-core/executor-pairing";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";

/** Display only in the person's local authorization prompt. No URL contains the request or an address. */
export function describeExecutorApproval(
	network: DraftNetwork,
	page: string,
	account: string,
	agent: string,
	kind: "dedicated" | "personal" = "dedicated",
): string {
	const { request, check } = createExecutorPairing(network, account, agent, Date.now());
	const label = network === "mainnet" ? "主网" : "测试网";
	const wallet = kind === "personal" ? "本次绑定的主钱包" : " B 的钱包";
	return `
请在另一台设备上用${wallet}打开 Sairn ${label} ${page}
  1. 选择「连接本机执行器」。没有这个入口就先停止，不要填入其他表单。
     如已有命名授权，先核对列表，确认可以移除旧授权再继续。
  2. 复制下面的连接请求，在另一台设备上输入这里显示的校验码。两台设备都要校准时间。不要把请求或校验码发给 AI 或别人。
连接请求（10 分钟内有效）
${request}
校验码
${check}
  3. 核对网页上的网络为${label}，名称为 ${EXECUTOR_AGENT_NAME}，有效期为 ${EXECUTOR_APPROVAL_DAYS[network]} 天。
     逐位核对两个完整地址。任何一处不符都不要签名。
${kind === "personal" ? "本人主账户" : "账户 B"}
${account}
执行器地址
${agent}
  4. 确认无误后由${wallet}签名。结果未明时只重新核对，切勿重复签名。
     请求过期且确认未批准时按 Ctrl-C 退出，再重新授权。私钥始终留在这台电脑上。
`;
}
