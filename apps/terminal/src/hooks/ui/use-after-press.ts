import { useEffect, useRef } from "react";

export function useAfterPress() {
	const pressedRef = useRef(false);
	const pendingRef = useRef<(() => void) | null>(null);

	useEffect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;

		function handlePress(event: MouseEvent) {
			if (event.button === 0) pressedRef.current = true;
		}

		function runPending() {
			const run = pendingRef.current;
			pendingRef.current = null;
			run?.();
		}

		function handleRelease() {
			pressedRef.current = false;
			clearTimeout(timer);
			timer = setTimeout(runPending, 0);
		}

		window.addEventListener("pointerdown", handlePress, true);
		window.addEventListener("mousedown", handlePress, true);
		window.addEventListener("pointerup", handleRelease, true);
		window.addEventListener("pointercancel", handleRelease, true);
		window.addEventListener("mouseup", handleRelease, true);
		return () => {
			clearTimeout(timer);
			window.removeEventListener("pointerdown", handlePress, true);
			window.removeEventListener("mousedown", handlePress, true);
			window.removeEventListener("pointerup", handleRelease, true);
			window.removeEventListener("pointercancel", handleRelease, true);
			window.removeEventListener("mouseup", handleRelease, true);
		};
	}, []);

	return function runAfterPress(run: () => void) {
		if (pressedRef.current) pendingRef.current = run;
		else run();
	};
}
