/**
 * An exclusive-only `LockManager` for tests. A request for a free name runs its callback at once, synchronously, as
 * another process that wins the lock would; a request for a held name waits until every earlier holder settled. So a
 * second tab started inside the first tab's critical section (for example from a storage spy) runs its own critical
 * section in that window only when the lock does not exclude it.
 */
export function createFakeLockManager(): LockManager {
	const held = new Set<string>();
	const queues = new Map<string, Array<() => void>>();
	function release(name: string) {
		held.delete(name);
		queues.get(name)?.shift()?.();
	}
	function request(name: string, ...rest: unknown[]): Promise<unknown> {
		const callback = (typeof rest[0] === "function" ? rest[0] : rest[1]) as (lock: Lock | null) => unknown;
		const options = (typeof rest[0] === "function" ? {} : rest[0]) as LockOptions;
		return new Promise((resolve, reject) => {
			function start() {
				if (options.signal?.aborted) {
					reject(options.signal.reason);
					queues.get(name)?.shift()?.();
					return;
				}
				held.add(name);
				let result: unknown;
				try {
					result = callback({ name, mode: options.mode ?? "exclusive" } as Lock);
				} catch (error) {
					release(name);
					reject(error);
					return;
				}
				Promise.resolve(result).then(
					(value) => {
						release(name);
						resolve(value);
					},
					(error: unknown) => {
						release(name);
						reject(error);
					},
				);
			}
			if (held.has(name)) {
				const queue = queues.get(name) ?? [];
				queue.push(start);
				queues.set(name, queue);
			} else start();
		});
	}
	return {
		request: request as LockManager["request"],
		query: async () => ({ held: [], pending: [] }),
	};
}

export function installFakeLockManager(manager: LockManager = createFakeLockManager()): () => void {
	const descriptor = Object.getOwnPropertyDescriptor(navigator, "locks");
	Object.defineProperty(navigator, "locks", { configurable: true, value: manager });
	return () => {
		if (descriptor) Object.defineProperty(navigator, "locks", descriptor);
		else Reflect.deleteProperty(navigator, "locks");
	};
}
