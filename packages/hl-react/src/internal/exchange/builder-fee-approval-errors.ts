export class BuilderFeeApprovalInProgressError extends Error {
	constructor() {
		super("A builder fee approval is still pending. Check the wallet or browser tab where you started it.");
		this.name = "BuilderFeeApprovalInProgressError";
	}
}

export class BuilderFeeApprovalUnavailableError extends Error {
	constructor(options?: ErrorOptions) {
		super(
			"This browser cannot safely coordinate builder fee approvals across tabs. Check site storage or use a supported browser.",
			options,
		);
		this.name = "BuilderFeeApprovalUnavailableError";
	}
}
