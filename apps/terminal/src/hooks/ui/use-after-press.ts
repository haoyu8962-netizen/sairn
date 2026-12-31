import { useEffect, useRef } from "react";

type Press = number | "mouse";

function getPress(event: MouseEvent): Press {
	return event.type.startsWith("mouse") ? "mouse" : (event as PointerEvent).pointerId;
}

/** Runs a callback once nothing is pressed any more: at once from the keyboard, after the click from a pointer. */
export function useAfterPress() {
	const heldRef = useRef<Set<Press>>(new Set());
	const pendingRef = useRef<(() => void) | null>(null);

	useEffect(() => {
		const held = heldRef.current;
		let timer: ReturnType<typeof setTimeout> | undefined;

		function runPending() {
			if (held.size > 0) return;
			const run = pendingRef.current;
			pendingRef.current = null;
			run?.();
		}

		function scheduleRun() {
			clearTimeout(timer);
			timer = setTimeout(runPending, 0);
		}

		function handlePress(event: MouseEvent) {
			if (event.button !== 0) return;
			const press = getPress(event);
			if (press !== "mouse" || held.size === 0) held.add(press);
		}

		function handleRelease(event: MouseEvent) {
			held.delete(getPress(event));
			scheduleRun();
		}

		function handleMove(event: PointerEvent) {
			if (event.buttons !== 0) return;
			const pointerWasHeld = held.delete(event.pointerId);
			if (held.delete("mouse") || pointerWasHeld) scheduleRun();
		}

		function releaseAll() {
			held.clear();
			scheduleRun();
		}

		function handleVisibility() {
			if (document.visibilityState === "hidden") releaseAll();
		}

		window.addEventListener("pointerdown", handlePress, true);
		window.addEventListener("mousedown", handlePress, true);
		window.addEventListener("pointerup", handleRelease, true);
		window.addEventListener("pointercancel", handleRelease, true);
		window.addEventListener("mouseup", handleRelease, true);
		window.addEventListener("pointermove", handleMove, true);
		window.addEventListener("blur", releaseAll);
		document.addEventListener("visibilitychange", handleVisibility);
		return () => {
			clearTimeout(timer);
			held.clear();
			pendingRef.current = null;
			window.removeEventListener("pointerdown", handlePress, true);
			window.removeEventListener("mousedown", handlePress, true);
			window.removeEventListener("pointerup", handleRelease, true);
			window.removeEventListener("pointercancel", handleRelease, true);
			window.removeEventListener("mouseup", handleRelease, true);
			window.removeEventListener("pointermove", handleMove, true);
			window.removeEventListener("blur", releaseAll);
			document.removeEventListener("visibilitychange", handleVisibility);
		};
	}, []);

	return function runAfterPress(run: () => void) {
		if (heldRef.current.size > 0) pendingRef.current = run;
		else run();
	};
}
