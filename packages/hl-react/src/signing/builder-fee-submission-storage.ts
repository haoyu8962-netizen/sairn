import { BuilderFeeApprovalUnavailableError } from "../internal/exchange/builder-fee-approval-errors";

export function readPendingBuilderFee(key: string): string | null {
	try {
		const serialized = window.localStorage.getItem(key);
		if (serialized === null) return null;
		const record: unknown = JSON.parse(serialized);
		if (!record || typeof record !== "object" || !("id" in record) || typeof record.id !== "string" || !record.id) {
			throw new Error("Invalid pending builder fee approval");
		}
		return record.id;
	} catch (error) {
		throw new BuilderFeeApprovalUnavailableError({ cause: error });
	}
}

export function writePendingBuilderFee(key: string, id: string | null): void {
	try {
		const storage = window.localStorage;
		const serialized = id === null ? null : JSON.stringify({ id });
		if (serialized === null) storage.removeItem(key);
		else storage.setItem(key, serialized);
		if (storage.getItem(key) !== serialized) throw new Error("Pending builder fee approval readback failed");
	} catch (error) {
		throw new BuilderFeeApprovalUnavailableError({ cause: error });
	}
}
