/**
 * How far a failed explicit Agent approval got. The approval reaches Hyperliquid only through the transport that
 * `useExplicitAgentApproval` builds for it, so an error raised before that transport was asked to send proves that
 * nothing was sent (`not-sent`), whatever the error is; once it was asked, the request may have been executed
 * (`maybe-sent`), whatever the error says.
 */
export type ExplicitApprovalDelivery = "not-sent" | "maybe-sent";

const deliveries = new WeakMap<object, ExplicitApprovalDelivery>();

/** Records how far the approval that raised `error` got. `maybe-sent` is never downgraded. */
export function recordExplicitApprovalDelivery(error: unknown, delivery: ExplicitApprovalDelivery): void {
	if (typeof error !== "object" || error === null || deliveries.get(error) === "maybe-sent") return;
	deliveries.set(error, delivery);
}

/** How far the approval that raised `error` got, or undefined when it was not raised by an explicit approval. */
export function getExplicitApprovalDelivery(error: unknown): ExplicitApprovalDelivery | undefined {
	return typeof error === "object" && error !== null ? deliveries.get(error) : undefined;
}
