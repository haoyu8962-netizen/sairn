import { STORAGE_KEYS } from "@/config/app";

const STORE = "claims";

/**
 * The Web Lock orders callers but a different process can still see a stale localStorage snapshot.
 * A readwrite transaction observes the previous commit. Never grant a claim on a request's success alone.
 * Only the lazy AI draft path opens this database, and no network call runs inside the transaction.
 */
export function updateClaimJournal<T>(
	signal: AbortSignal,
	edit: (raw: unknown) => { next: string | null; value: T },
): Promise<T> {
	let cancel: () => void;
	return new Promise<T>((resolve, reject) => {
		let transaction: IDBTransaction | undefined;
		let stopped = false;
		function fail(error?: unknown) {
			stopped = true;
			// A successful storage write that lost its readback is transient. Other storage errors fail closed.
			reject(
				error instanceof DOMException && error.name === "AbortError"
					? error
					: new DOMException("Cannot keep the draft claim", "NotSupportedError"),
			);
		}
		cancel = () => {
			stopped = true;
			reject(signal.reason);
			try {
				transaction?.abort();
			} catch {
				// A transaction that is already committing may leave a pending record. Do not send.
			}
		};
		signal.throwIfAborted();
		signal.addEventListener("abort", cancel, { once: true });
		let open: IDBOpenDBRequest;
		try {
			open = indexedDB.open(STORAGE_KEYS.AGENT_DRAFT_CLAIMS, 1);
		} catch {
			fail();
			return;
		}
		open.onerror = open.onblocked = fail;
		open.onupgradeneeded = () => {
			if (stopped) open.transaction?.abort();
			else open.result.createObjectStore(STORE);
		};
		open.onsuccess = () => {
			const db = open.result;
			try {
				if (stopped || signal.aborted) return;
				const tx = db.transaction(STORE, "readwrite");
				transaction = tx;
				tx.onabort = fail;
				const store = tx.objectStore(STORE);
				const read = store.get(1);
				read.onsuccess = () => {
					if (stopped) return;
					try {
						const { next, value } = edit(read.result);
						if (next !== (read.result ?? null)) store.put(next, 1);
						tx.oncomplete = () => resolve(value);
					} catch (error) {
						fail(error);
						tx.abort();
					}
				};
			} catch {
				fail();
			} finally {
				// close() permits an existing transaction to finish, then releases the connection.
				db.close();
			}
		};
	}).finally(() => signal.removeEventListener("abort", cancel));
}
