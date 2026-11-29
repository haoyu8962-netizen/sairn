import { useLingui } from "@lingui/react/macro";
import type { HistoricalOrdersResponse, UserFillsResponse, UserFundingResponse } from "@nktkas/hyperliquid";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { downloadCsv } from "@/lib/csv";
import { getInfoClient } from "@/lib/hyperliquid";
import { getNetwork } from "@/lib/network";
import { isValidHistoricalOrderHistoryItem } from "@/lib/trade/historical-orders";
import {
	fetchHistoryPageWithRetry,
	fetchTimeRangeHistory,
	MalformedHistoryPageError,
} from "@/lib/trade/history-pagination";
import {
	getHistoryWalkPacer,
	HISTORY_WALK_RATE_LIMIT_FALLBACK_MS,
	requestPacedItemWeightedPage,
} from "@/lib/trade/history-walk-pacer";
import { buildHistoricalOrderEntries, type OrdinaryOrderHistoryEntry } from "@/lib/trade/order-history";
import { ORDER_HISTORY_API_LIMIT } from "@/lib/trade/order-history-page";
import { getUserFillKey, isValidUserFillHistoryItem } from "@/lib/trade/user-fills";
import {
	getUserFundingKey,
	isValidUserFunding,
	normalizeUserFundingResponse,
	type UserFunding,
} from "@/lib/trade/user-funding";
import { useIsTestnet } from "@/stores/use-global-settings-store";

const USER_FILLS_API_PAGE_LIMIT = 2_000;
const USER_FILLS_EXPORT_LIMIT = 10_000;
const USER_FUNDING_API_PAGE_LIMIT = 500;

interface CsvExportOptions<T> {
	buildRows: (items: T[]) => readonly (readonly string[])[];
	filename: string;
}

interface CsvExportResult {
	exportCsv: () => Promise<void>;
	isExporting: boolean;
}

interface FundingCsvExportOptions extends CsvExportOptions<UserFunding> {
	address?: `0x${string}`;
}

interface AccountCsvExportOptions<T> extends CsvExportOptions<T> {
	address?: `0x${string}`;
}

interface HistoryLoadResult<T> {
	items: T[];
	truncated: boolean;
}

export function isHistoryAbortError(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	return error.name === "AbortError" || (error.cause !== error && isHistoryAbortError(error.cause));
}

export function useHistoryExportRunner(requestedAddress?: `0x${string}`) {
	const { address: walletAddress, isConnected } = useWalletSession();
	const isTestnet = useIsTestnet();
	const address = requestedAddress ?? (isConnected ? walletAddress : undefined);
	const identity = address ? `${isTestnet ? "testnet" : "mainnet"}:${address.toLowerCase()}` : null;
	const identityRef = useRef(identity);
	const controllerRef = useRef<AbortController | null>(null);
	const mountedRef = useRef(false);
	const [isExporting, setIsExporting] = useState(false);
	identityRef.current = identity;

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			controllerRef.current?.abort();
		};
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: an owner or network change ends the running export
	useEffect(() => {
		controllerRef.current?.abort();
	}, [identity]);

	async function run<T>(load: (address: `0x${string}`, signal: AbortSignal) => Promise<T>): Promise<T | null> {
		if (!address || !identity || controllerRef.current) return null;
		const capturedIdentity = identity;
		const controller = new AbortController();
		controllerRef.current = controller;
		setIsExporting(true);

		try {
			const result = await load(address, controller.signal);
			if (controller.signal.aborted || identityRef.current !== capturedIdentity) return null;
			return result;
		} finally {
			if (controllerRef.current === controller) {
				controllerRef.current = null;
				if (mountedRef.current) setIsExporting(false);
			}
		}
	}

	return { isExporting, run };
}

export function useFundingHistoryCsvExport(options: FundingCsvExportOptions): CsvExportResult {
	const { t } = useLingui();
	const { isExporting, run } = useHistoryExportRunner(options.address);

	async function exportCsv() {
		const toastId = toast.loading(t`Exporting funding payments...`);
		try {
			const result = await run<HistoryLoadResult<UserFunding>>(async (address, signal) => {
				const client = getInfoClient();
				const pacer = getHistoryWalkPacer(getNetwork());
				const endTime = Date.now();
				return fetchTimeRangeHistory({
					endTime,
					fetchPage: async (startTime, pageEndTime, pageSignal) => {
						const response = await fetchHistoryPageWithRetry(
							(requestSignal) =>
								requestPacedItemWeightedPage(
									pacer,
									USER_FUNDING_API_PAGE_LIMIT,
									(pacedSignal) => client.userFunding({ endTime: pageEndTime, startTime, user: address }, pacedSignal),
									requestSignal,
								),
							{ rateLimitFallbackMs: HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, signal: pageSignal },
						);
						return normalizeUserFundingResponse(response as UserFundingResponse);
					},
					getKey: getUserFundingKey,
					getTime: (funding) => funding.time,
					pageLimit: USER_FUNDING_API_PAGE_LIMIT,
					requireAscending: true,
					signal,
					validateItem: isValidUserFunding,
				});
			});
			if (!result) {
				toast.dismiss(toastId);
				return;
			}
			downloadCsv(options.filename, options.buildRows(result.items));
			if (result.truncated) {
				toast.warning(t`CSV export reached the history limit. Some records were not included.`, {
					id: toastId,
				});
			} else {
				toast.success(t`CSV exported.`, { id: toastId });
			}
		} catch (error) {
			if (isHistoryAbortError(error)) toast.dismiss(toastId);
			else toast.error(t`Failed to export funding payments.`, { id: toastId });
		}
	}

	return { exportCsv, isExporting };
}

export function useUserFillsCsvExport(options: AccountCsvExportOptions<UserFillsResponse[number]>): CsvExportResult {
	const { t } = useLingui();
	const { isExporting, run } = useHistoryExportRunner(options.address);

	async function exportCsv() {
		const toastId = toast.loading(t`Exporting trade history...`);
		try {
			const result = await run<HistoryLoadResult<UserFillsResponse[number]>>(async (address, signal) => {
				const client = getInfoClient();
				const pacer = getHistoryWalkPacer(getNetwork());
				const endTime = Date.now();
				const fillsResult = await fetchTimeRangeHistory({
					endTime,
					fetchPage: (startTime, pageEndTime, pageSignal) =>
						fetchHistoryPageWithRetry(
							(requestSignal) =>
								requestPacedItemWeightedPage(
									pacer,
									USER_FILLS_API_PAGE_LIMIT,
									(pacedSignal) =>
										client.userFillsByTime(
											{ aggregateByTime: true, endTime: pageEndTime, startTime, user: address },
											pacedSignal,
										),
									requestSignal,
								),
							{ rateLimitFallbackMs: HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, signal: pageSignal },
						),
					getKey: getUserFillKey,
					getTime: (fill) => fill.time,
					pageLimit: USER_FILLS_API_PAGE_LIMIT,
					retainLatestItems: USER_FILLS_EXPORT_LIMIT,
					retainItemsWhere: (fill) => fill.twapId === null,
					signal,
					validateItem: isValidUserFillHistoryItem,
				});
				return {
					items: fillsResult.items.sort((left, right) => left.time - right.time),
					truncated: fillsResult.truncated || fillsResult.items.length >= USER_FILLS_EXPORT_LIMIT,
				};
			});
			if (!result) {
				toast.dismiss(toastId);
				return;
			}
			downloadCsv(options.filename, options.buildRows(result.items));
			if (result.truncated) {
				toast.warning(t`CSV export reached the history limit. Some records were not included.`, {
					id: toastId,
				});
			} else {
				toast.success(t`CSV exported.`, { id: toastId });
			}
		} catch (error) {
			if (isHistoryAbortError(error)) toast.dismiss(toastId);
			else toast.error(t`Failed to export trade history.`, { id: toastId });
		}
	}

	return { exportCsv, isExporting };
}

export function useHistoricalOrdersCsvExport(
	options: AccountCsvExportOptions<OrdinaryOrderHistoryEntry>,
): CsvExportResult {
	const { t } = useLingui();
	const { isExporting, run } = useHistoryExportRunner(options.address);

	async function exportCsv() {
		const toastId = toast.loading(t`Exporting order history...`);
		try {
			const result = await run<{ items: OrdinaryOrderHistoryEntry[]; reachedLimit: boolean }>(
				async (address, signal) => {
					const client = getInfoClient();
					const orders = await fetchHistoryPageWithRetry(
						(requestSignal) => client.historicalOrders({ user: address }, requestSignal),
						{ signal },
					);
					if (
						!Array.isArray(orders) ||
						orders.length > ORDER_HISTORY_API_LIMIT ||
						orders.some((entry) => !isValidHistoricalOrderHistoryItem(entry))
					) {
						throw new MalformedHistoryPageError();
					}
					return {
						items: buildHistoricalOrderEntries(orders as HistoricalOrdersResponse),
						reachedLimit: orders.length === ORDER_HISTORY_API_LIMIT,
					};
				},
			);
			if (!result) {
				toast.dismiss(toastId);
				return;
			}
			downloadCsv(options.filename, options.buildRows(result.items));
			if (result.reachedLimit) {
				toast.warning(t`Up to ${ORDER_HISTORY_API_LIMIT} most recent ordinary orders`, {
					id: toastId,
				});
			} else {
				toast.success(t`CSV exported.`, { id: toastId });
			}
		} catch (error) {
			if (isHistoryAbortError(error)) toast.dismiss(toastId);
			else toast.error(t`Failed to export order history.`, { id: toastId });
		}
	}

	return { exportCsv, isExporting };
}
