import type { LocalClock } from "../clock.ts";

interface Timer {
	due: number;
	callback: () => void;
}

/** A computer clock that only moves when told to. */
export class ManualClock implements LocalClock {
	#wall: number;
	#monotonic = 0;
	readonly #timers = new Set<Timer>();

	constructor(wall: number) {
		this.#wall = wall;
	}

	get pendingTimers(): number {
		return this.#timers.size;
	}

	wallNow(): number {
		return this.#wall;
	}

	monotonicNow(): number {
		return this.#monotonic;
	}

	after(ms: number, callback: () => void): () => void {
		const timer = { due: this.#monotonic + ms, callback };
		this.#timers.add(timer);
		return () => {
			this.#timers.delete(timer);
		};
	}

	/** Lets time pass and runs the timers that become due, in order. */
	advance(ms: number): void {
		const end = this.#monotonic + ms;
		for (;;) {
			const [next] = [...this.#timers].filter(({ due }) => due <= end).sort((left, right) => left.due - right.due);
			if (!next) break;
			this.#move(Math.max(0, next.due - this.#monotonic));
			this.#timers.delete(next);
			next.callback();
		}
		this.#move(end - this.#monotonic);
	}

	/** Someone changes the system time. */
	shiftWall(ms: number): void {
		this.#wall += ms;
	}

	#move(ms: number): void {
		this.#monotonic += ms;
		this.#wall += ms;
	}
}
