export const NOTIFICATION_LANE_PROPERTY = "--top-notification-lane";
export const NOTIFICATION_LANE_PENDING_ATTRIBUTE = "data-notification-lane-pending";

const TOP_STACK_SELECTOR = ':scope > [data-sonner-toaster][data-y-position="top"]';
const TAP_CLICK_WAIT_MS = 600;

// Mobile frames reserve the height of the top notification stack below their header, so a
// receipt pushes the workspace down instead of covering it. The lane never changes size while
// a pointer is pressed: content must not move between the press and the click it produces. A tap's
// click follows its pointerup as a separate task, so after a touch or pen release the lane waits for
// that click (or, when none comes, a long press for instance, a short fallback). A press that starts
// during that wait ends it, because the earlier click can no longer arrive, and holds the lane itself.
// Until the lane catches up, the stack lets presses through to the controls they started on; only
// the last pointer released waits for its click. While the stack lets presses through, one whose
// point lies on the stack counts as started on it, so the stack takes pointers again and a tap's
// click reaches the receipt the user saw. A pointer that presses again has lost its release, and so
// has every pointer of the type whose new primary press starts: neither holds the lane any longer.
export function observeNotificationLane(section: HTMLElement | null) {
	if (!section) return;
	const document = section.ownerDocument;
	const view = document.defaultView;
	const style = document.documentElement.style;
	const pressed = new Map<number, string>();
	const pressedInStack = new Set<number>();
	let stack: Element | null = null;
	let lane = 0;
	let awaitingClick = false;
	let deferred: ReturnType<typeof setTimeout> | undefined;
	const resizes = typeof ResizeObserver === "function" ? new ResizeObserver(update) : undefined;
	const mutations = new MutationObserver(update);

	function apply() {
		const height = stack?.isConnected ? stack.getBoundingClientRect().height : 0;
		if (pressed.size > 0 || awaitingClick) {
			section?.toggleAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE, pressedInStack.size === 0 && height > lane);
			return;
		}
		section?.removeAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE);
		lane = height;
		if (height > 0) style.setProperty(NOTIFICATION_LANE_PROPERTY, `${height}px`);
		else style.removeProperty(NOTIFICATION_LANE_PROPERTY);
	}
	function update() {
		const next = section?.querySelector(TOP_STACK_SELECTOR) ?? null;
		if (next !== stack) {
			if (stack) resizes?.unobserve(stack);
			if (next) resizes?.observe(next, { box: "border-box" });
			stack = next;
		}
		apply();
	}
	function press(event: PointerEvent) {
		for (const [pointerId, pointerType] of pressed) {
			if (pointerId === event.pointerId || (event.isPrimary && pointerType === event.pointerType)) {
				pressed.delete(pointerId);
				pressedInStack.delete(pointerId);
			}
		}
		if (pressed.size === 0) {
			clearTimeout(deferred);
			deferred = undefined;
			awaitingClick = false;
			pressedInStack.clear();
		}
		const onStack = startsOnStack(event);
		pressed.set(event.pointerId, event.pointerType);
		if (onStack) pressedInStack.add(event.pointerId);
		apply();
	}
	function startsOnStack(event: PointerEvent) {
		if (!stack) return false;
		if (event.target instanceof Node && stack.contains(event.target)) return true;
		if (!section?.hasAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE)) return false;
		const box = stack.getBoundingClientRect();
		return (
			event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
		);
	}
	function catchUp() {
		deferred = undefined;
		awaitingClick = false;
		for (const pointerId of pressedInStack) if (!pressed.has(pointerId)) pressedInStack.delete(pointerId);
		apply();
	}
	function schedule(delay: number) {
		clearTimeout(deferred);
		deferred = setTimeout(catchUp, delay);
	}
	function release(event: PointerEvent) {
		const tapped = event.type === "pointerup" && event.pointerType !== "mouse";
		pressed.delete(event.pointerId);
		if (!tapped || pressed.size > 0) pressedInStack.delete(event.pointerId);
		if (pressed.size > 0) {
			apply();
			return;
		}
		awaitingClick = tapped;
		schedule(tapped ? TAP_CLICK_WAIT_MS : 0);
	}
	function clicked() {
		if (awaitingClick && pressed.size === 0) schedule(0);
	}
	function reset() {
		clearTimeout(deferred);
		pressed.clear();
		catchUp();
	}

	mutations.observe(section, { childList: true });
	document.addEventListener("pointerdown", press, true);
	document.addEventListener("pointerup", release, true);
	document.addEventListener("pointercancel", release, true);
	document.addEventListener("click", clicked, true);
	view?.addEventListener("blur", reset);
	update();
	return () => {
		mutations.disconnect();
		resizes?.disconnect();
		clearTimeout(deferred);
		document.removeEventListener("pointerdown", press, true);
		document.removeEventListener("pointerup", release, true);
		document.removeEventListener("pointercancel", release, true);
		document.removeEventListener("click", clicked, true);
		view?.removeEventListener("blur", reset);
		section.removeAttribute(NOTIFICATION_LANE_PENDING_ATTRIBUTE);
		style.removeProperty(NOTIFICATION_LANE_PROPERTY);
	};
}
