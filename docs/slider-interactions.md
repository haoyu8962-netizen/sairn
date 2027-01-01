# Trading slider interactions

## Scope and reference

The trading quantity and leverage controls share `TradeSlider`, an application-only
single-thumb control. It uses Pointer Events and a native range input for keyboard
and assistive technology access. `TradeSizeSlider` and `LeverageSlider` are thin
business adapters. The shared `@sairn/ui` Slider remains available for other products;
no new dependency or alternate wallet/trading execution path is introduced.

The reference is the [Hyperliquid trading terminal](https://app.hyperliquid.xyz/trade/HYPE),
inspected through its authenticated UI and publicly served JavaScript in September
2026. The inspected slider was custom React code, not evidence of Base UI usage.
Observed behavior is a comparison baseline, not a public SDK contract.

| Surface | Application behavior |
| --- | --- |
| Desktop and mobile order size, including ordinary advanced orders | Integer requested percentages, actual size and percentage derived from quantity precision |
| Market and limit position close | Shared slider with existing `size`, `percent`, and explicit `max` intents, plus existing amount input and shortcuts |
| Position TP/SL | Slider and percentage input only while configuring a fixed quantity |
| Leverage and margin/leverage dialogs | Integer range from 1 to the market maximum; drag previews, release edits pending leverage, Confirm invokes the existing action |
| Slippage | Numeric draft with explicit Confirm/Cancel; input and blur never persist; existing 0.1–5% bounds and two decimal places remain |
| Portfolio history cursor | Separate indexed chart navigation; preserve index -1, Home/Escape clearing, and End selecting the latest sample |

The legacy `LeverageControl` remains unused by runtime callers and uses the same
adapter if rendered. Existing deposit, withdrawal, bridge, staking, and vault forms
have no quantity slider to migrate. Official repay, chase, and trailing-stop paths
are comparison inventory only: this work does not add those trading businesses.

Confirmation ownership, late order completion and shared limit-price prefill are
specified in [`order-draft-lifecycle.md`](./order-draft-lifecycle.md).

## Visual and input contract

- A 33px control contains an 8px track and an 18px thumb. Quantity controls have
  6px marks at 0/25/50/75/100; leverage has no percentage marks.
- Reuse `trading-panel-*` tokens in both themes and on both order sides. The
  44px native input target and thumb remain mounted while values change.
- Hover and press feedback scale to 1.7 and 2.2 over 200ms. Reduced-motion disables
  these scale transitions. Thumb geometry and input values do not depend on motion.
- Pointer position is continuous. Business requests and percentage text are
  integers. Actual quantity can yield a fractional underlying percentage, displayed
  as a rounded integer; this presentation never changes an order's size or intent.
- Horizontal geometry, keyboard arrows, fill origin, and marks follow direction.
  Arrow keys move one unit, Page keys ten, Home/End select the range endpoints.
- Retain requested keyboard/native-range intent while focused, independently of
  actual rounded quantity. An assistive technology range event is an absolute value,
  never an inferred delta. Blur restores the native value to the actual percentage.
- Locale/theme changes preserve mounted controls and drafts. Text drafts belong to
  their interaction identity; changing owner/market/order context clears old drafts.

## Scheduling and cleanup

Pointer movement schedules at most one RAF to paint transforms and marks. It arms
one **15ms preview timer** unless one is already pending; when the timer fires it
publishes the draft value of that moment, so consecutive business previews are at
least 15ms apart and a continuous stream of moves keeps publishing (a throttle).
RAF never dispatches financial calculations, and the timer never waits for RAF.
Moves dispatched inside one task cannot publish before that task ends. Release reads
its own final coordinate, cancels pending work, and synchronously commits that value
once. A stationary thumb press does not publish a value or commit.

Until 2026-09-20 the timer was reset on every move, as in the official terminal's
slider. On displays that deliver pointer moves faster than 15ms apart (120Hz and up)
a continuous drag then published nothing until the pointer paused or released, so
the size, percentage and order value froze while the thumb moved. The throttle is a
deliberate improvement over that behaviour, not an alignment with it.

While a pointer session is active, its draft owns both the thumb and the native
range value. Parent renders, including unchanged or quantity-rounded previews,
must not overwrite that position. Release accepts the actual business percentage;
only a cancellation restores the exact starting snapshot.
Changed commits trigger one local reconciliation render after the business callback,
even if lot rounding leaves the parent's value unchanged. Settling must not depend
on a later quote update. Stationary release uses the current actual percentage
without changing quantity or issuing a commit.

`onInteractionStart` records the exact business snapshot. `onInteractionEnd` runs
once after commit/cancel, including stationary release. Trading forms use these
boundaries to lock submission while a gesture is active, including the interval
before the first preview. Keyboard and native-range input commit synchronously.
The lock is a ref set in the gesture callback, so it takes effect at pointer down
without waiting for a render. The desktop and mobile order forms read it in
`handleCtaClick()`, which wraps every action of the submit button, and again in
`canExecuteOrder()`; Market Close, Limit Close and TP/SL read it in `handleSubmit()`;
the leverage and margin mode dialogs read a dedicated ref in `handleConfirm()` next to
the drag draft they display. Dialogs built on `TradingActionButton` also pass it as
`isActivationLocked`, which the button checks before its Enable step. The gesture
takes no part in a submit control's `disabled` state or appearance: a single pointer
cannot reach the button mid-drag, so greying it on every slider touch carried no
information, and the official terminal's submit conditions have no gesture term (ADR
0017 addendum, `docs/confirmation-surfaces.md`). Validity, availability and in-flight
conditions still disable the control as before. The lock ends with the gesture:
moving focus off the slider cancels the gesture and restores the starting value, so
a confirm after that acts on the restored value that is then on screen.

A resize cancels the gesture only when the control's layout width changes. The
observer compares each `contentRect.width` with the first one it reports for that
gesture, never with `getBoundingClientRect()`: an ancestor transform, such as the
`scale` of a dialog's 200 ms open animation, changes the visual width but not the
layout width, and comparing the two cancelled any drag that began during the
animation and snapped the thumb back to where it started.

Pointer cancellation, window blur, hidden document, a window resize,
a change of the control's layout width, unmount, `disabled`, invalid ranges, and
changed identity/direction cancel pending RAF/timers/listeners. Other pointer IDs
cannot replace the active gesture.

`lostpointercapture` is not a cancellation. With a real mouse in an embedded webview
the browser was observed to report it 6 to 11 ms before `pointerup` in most gestures
(14 of 23 recorded on 2026-09-20 in the Claude desktop browser pane, Chrome 152); the
slider treated it as a cancellation until then, so most real drags were thrown away
and the thumb went back to where it started. Mouse events injected through the
DevTools protocol never produce that order, which is why tool-driven and Playwright
drags passed. Losing capture now only marks the session. Moves, the release and
`pointercancel` are handled by document listeners for the life of the gesture, so a
drag keeps following without capture and the release that follows commits as usual.
If capture was lost and the release itself never reached the document, for example
because the button was let go over an iframe, the next move of that pointer with no
button pressed commits the last draft that was seen while the button was down. That
fallback applies only after a reported capture loss.

The control records how the last gesture ended in `data-gesture-end`: `commit`,
`unchanged` for a press that changed nothing, or `cancel:<reason>` with one of
`pointer-cancel`, `window-blur`, `window-resize`, `control-resize`,
`document-hidden`, `input-blur`, `escape`, `context-change`, `disabled`, `paused` and
`unmount`. The attribute is removed when the next gesture starts. It exists so that
a report of a thumb jumping back can be answered from the page instead of guessed:
read it on `[data-trade-slider-control]` right after the jump. What a cancellation restores belongs to the
caller, and a changed identity never receives an old snapshot. The order forms put
back the exact starting size string and its transient base-quantity source whenever
the identity still matches, whether or not the form is available at that moment.
This preserves a Reduce Only percentage selection across cancellation even when
its displayed quote amount was rounded; cancellation never reinterprets that amount
as a new base quantity. The close dialogs route the restore through
the same `canEdit` guard as every other edit, so a gesture cancelled while the
position data is unreadable keeps the last intent that was published before the pause
instead of the starting one; the thumb is repainted from that value. In both cases a
move made during a pause was never published and is simply dropped. No synthetic
pointerup, forced React flush, or duplicate Base UI gesture engine is used.

`disabled` and `paused` are different reasons and end a gesture differently. Both make
an idle slider unavailable: no gesture can start, keyboard and native-range input are
refused and the control is dimmed. `disabled` is for reasons that end the editing
context (closing or submitting dialog, disconnected wallet, a balance or position that
is really zero, a closed or flipped position) and cancels an active gesture at once.
`paused` is for value sources that are temporarily unreadable (balance or position data
loading, stale or failed, typically around a reconnect) and must not throw away a drag
the user is in the middle of: the gesture survives, the thumb keeps following the
pointer, no business preview is published and any pending preview timer is dropped.
When the source recovers, the slider publishes the held draft once through the same
15ms timer without waiting for another move, because the same percentage may now mean
a different quantity; a thumb that was only pressed publishes nothing. Releasing while
still paused cancels. The submit lock stays held for the whole gesture, paused or not.

While a gesture is held and the slider is unavailable, the hidden native range input
stays focusable with `aria-disabled="true"` instead of the native `disabled`
attribute, which the component writes back after every render and at the end of the
gesture. A natively disabled input would lose focus, and losing focus is one of the
cancellation paths. The component is the only writer of `disabled`: it is not a
React prop on the input, because React would set it during commit and the layout effect
would clear it a moment later, and the Chromium build CI uses (unlike current branded
Chrome) drops focus in that instant. `trade-size-slider-pointer-lifecycle` watches the
attribute with a `MutationObserver`; run the browser suite with `CI=1` to use that build. The desktop and mobile order forms pass `paused` for blocked
availability, Market Close and Limit Close for position data that is loading, stale or
failed; TP/SL and the leverage dialogs pass only `disabled`. The official terminal's
slider has no cancellation path and no disabled state at all, so a drag there always
ends by committing; `paused` keeps that for data hiccups without giving up the
cancellations that protect a changed editing context.

Unmount clears pending work during layout cleanup, before a replacement form can
run its layout effects. A disposed quantity hook cannot restore or commit into the
shared order-entry store. This covers keyed market replacements as well as identity
changes on a mounted form; an old BTC gesture must not undo a new market's form
reset. Interaction end still releases the gesture lock. StrictMode effect replay
must leave the next gesture usable without duplicate callbacks.

The official web implementation's missing touch-cancel cleanup and leverage
minimum positioning were not copied. Its vibration path required a native Android
Capacitor platform; Android browser emulation still reported platform `web` and no
vibration calls. This web/PWA implementation adds neither haptics nor a setting for it.

A surface must not move its slider under the pointer during a gesture. Business
previews now land while the pointer is still moving, so a message that appears or
disappears between the quantity field and the slider would shift the slider row in
the middle of a drag. The desktop order form therefore holds the presence and the
measured height of its size message row for the whole gesture and applies the current
validation result when the gesture ends (`docs/order-entry-surface-parity.md`). Holding the row is presentation
only: submit availability and execution checks keep using the real validation result.
The position TP/SL dialog does the same for the large-slippage notice below its amount
slider: the notice follows live position value and the tier table, and the centred modal
and the bottom drawer would move the slider row when it toggles, so the dialog keeps the
notice's presence from interaction start to interaction end
(`docs/position-tpsl-slippage-warning.md`). Since 2026-12-31 it holds all validation
messages of the form the same way (amount, trigger, limit price and plan), on the phone
sheet and in the desktop dialog: a drag to zero showed the amount message and lifted the
slider by 20px on a 430x932 phone and by 18px in a 1440x1200 window. Validation,
`aria-invalid` on the amount and the Confirm state stay live; `mobile-form-layout.pw.ts`
reads the slider's position every animation frame of such a drag at 393x852, 430x932,
1000x900 and 1440x1200 with protocol-injected mouse events.

Market Close and Limit Close hold their quantity message the same way since 2026-12-31.
In a position of fewer than a hundred lots a low percentage rounds to nothing, and the
"below market precision" message moved the slider during the drag. A position-status
message (closed, changed, data pending) is not held: it is about the position, not about
the previewed value, and it also ends the editing.

A press that starts a gesture must not move the slider either. Limit Close opens with the
empty price field focused, and pressing the slider blurred that field: the "Enter limit
price" message appeared between press and release and the centred dialog moved up by
29.8px, so the slider left the pointer (and a first press on × missed the button). The
message now waits until nothing is pressed any more (`useAfterPress`); a keyboard blur
still shows it at once, and the price is still normalized on blur. The hook tracks each
pointer separately, so a second finger lifted while the first still holds the slider does
not end the wait. Like the slider it treats a window blur, a hidden document and a move
with no button down as the release of a press whose `pointerup` never arrived. A mouse
press is recorded once, by its pointer: dragging selected text out of the field ends it
with `pointercancel` and no `mouseup`. Mouse events on their own count only after a tap.

The leverage editor's max position row (`docs/leverage-position-limit.md`) meets the
same rule by construction instead of by holding: whether it is mounted depends only on
the market's margin tiers, never on the previewed leverage, and it is a single
non-wrapping line, so a gesture changes only its text. That is a design argument, not a
measurement: its tests assert the node identity and class names in jsdom, which cannot
show that the slider keeps its coordinates, that narrow widths do not overflow or that
real pointer input behaves, so it stays unverified until a person drags the real
control in the desktop dialog and the mobile drawer. The high-leverage warning below it
is held for the gesture instead, as the next paragraph describes.

The shared `LeverageEditor` (the desktop Adjust leverage dialog and the mobile leverage sheet)
does the same for its high-leverage warning below the leverage field. The desktop dialog is
vertically centred and the sheet is anchored to the bottom, so a warning that appeared or
disappeared when a drag crossed 10x moved the slider up or down: by 34.5px in the desktop dialog
and 69px in the 375px sheet, measured on 2026-09-27 with protocol-injected mouse events in the
desktop app's browser pane. The editor keeps the warning's presence at the gesture's start and
applies the released value at the gesture end. The warning text is fixed, and a width change
cancels the gesture, so holding its presence also holds its height. Typed values, arrow keys and
native range input are not gestures and update the warning at once. The warning has no part in
Confirm, which keeps using the ref lock and the committed pending leverage.

Typing in the same field commits each valid number at once, so `125` from 10x under a 40x maximum first commits `1` and
`12`. As soon as the text is one the editor rejects, the editor commits the value it had before the edit again: the
slider, the max position row and the high-leverage warning show that value while the rejected text is still in the
field, and no leading digit stays behind as the pending leverage. An edit that began while the dialog followed the
account's own leverage returns to following it, also when the account's leverage changed meanwhile; only a leverage the
user had already chosen in the dialog comes back as a pending one. When the maximum changes the field starts again from
the pending leverage and Confirm judges that value, not the rejected text that is gone. Ending the edit (blur, Escape, or a slider press
taking the focus) then only clears the text. It must not change the leverage: a press blurs the field at pointer down,
and when the value was restored at that moment the warning came or went, the dialog moved by 34.5px under the pointer
and Cancel or × missed the click. Enter on a rejected text keeps it for correction.

## Quantity and execution boundaries

Quantity arithmetic stays in domain modules and uses Big.js. Multiply the precise
maximum size by the requested percentage, then round down to `szDecimals`. Generated
quote amounts and base-to-quote conversions round down to two decimal places. A
100% selection must never round a generated amount above the available maximum.
Follow the [SDK-facing tick and lot-size rules](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size).

The official HYPE sample had maximum 0.69 at price 84.292: requesting 35% produced
0.24 (display 35%); 63% produced 0.43 (display 62%); 1% produced zero; 100% produced
0.69. These are precision examples, not current market data or pricing assumptions.

The order forms freeze the percentage's basis for the life of a gesture. The
maximum size of a perp comes from `activeAssetData.maxTradeSzs` and the conversion
price from the mark price, and both tick several times a second; until 2026-10-12
every 15ms preview multiplied the requested percentage by the basis of that moment,
so a thumb that did not move produced different quantities as the maximum ticked,
and on markets whose lot is a few percent of the maximum (HYPE with a 0.01 lot and a
0.3 maximum) the displayed quantity flipped between neighbouring lots while the
pointer was still. `useOrderEntryData` now captures `maxSize`, the conversion price,
the spot balance, `szDecimals`, the size mode and the Reduce Only maximum at
`onInteractionStart` and uses that basis for every preview and for the commit;
`onInteractionEnd` releases it, so typed percentages, the Max button and the next
gesture use live data again. In quote denomination the frozen basis keeps the displayed quote
amount steady, and that amount is what the order commits to: `deriveOrderEntry`
converts it to base with the live price, exactly as for a typed quote amount, so the
size field, the order value and the submitted quantity always share one price. A
version that also pinned the base quantity of the gesture (2026-10-12, PR #102) was
withdrawn the same day: after release the field kept the old quote amount while the
order used the pinned base at the new price, so the displayed amount and the order
value drifted apart. Only Reduce Only keeps a base-quantity source, because its
quote text is presentation of a position-bounded base size. The committed quantity is exactly the previewed one;
validation and the execution guard still read the live maximum, so a maximum that
fell during a long drag is reported as insufficient balance after release, not
hidden by a silently smaller order. `order-entry-percent-basis` pins this with the
real hook and a ticking maximum.

Small maximum quantities make this rounding visible as large steps. With maximum
`0.003` and `szDecimals = 3`, requests from 63% through 66% still produce `0.001`
and an actual percentage of 33.33%; 67% produces `0.002`, and 20% produces zero.
Returning to 33% after release in this case is a successful rounded selection,
not a canceled gesture or an SDK rollback. Do not round quantity up or retain a
misleading requested percentage after release to hide the lot-size constraint.
A subsequent official HYPE check with maximum approximately `0.70` confirmed that
a 2% track press produced `0.01`, displayed 1%, and settled the thumb at 1.43%.

TP/SL uses the frozen, reviewed position snapshot as denominator. Configured 100%
is an explicit fixed size; whole-position protection still passes `null` and
produces protocol size `"0"`. Configured 0% or a rounded zero is invalid and cannot
remove protection or silently become whole-position protection. Preserve existing
PnL/ROE precedence, freshness and scope checks, operation locks, REST/SDK boundary
revalidation, cancel/replace ordering, and uncertain-result handling.

Position close preserves requested intent separately from its actual percentage.
A manually entered size whose actual percentage displays 100 must not become an
explicit Max selection. No slider can submit, sign, approve, change account mode,
or save leverage automatically. Those actions retain their existing confirmation
and identity checks.

## Implementation practices and verification

Keep gesture geometry and pending work in refs; React owns business drafts and
submission state. Layout effects synchronize DOM state and lifecycle boundaries,
not chains of derived financial state. Native input mode remains uncontrolled for
its lifetime with one DOM synchronization owner. See React's [input guidance](https://react.dev/reference/react-dom/components/input#optimizing-re-rendering-on-every-keystroke)
and [Pointer Events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events).

Regression coverage includes:

- Exact 14/15ms preview timing, continued publishing under moves faster than the
  preview interval, independent painting, final-coordinate flush,
  same-frame reversals, multiple pointers, stationary focus, and all cancellation
  boundaries, including resize and unmount.
- Held track presses across old-value and quantity-rounded parent renders, plus
  small-lot release and cancellation behavior in a real browser.
- Low-precision keyboard accumulation and absolute native input after a keyboard
  draft; invalid ranges, RTL, stable IDs, labels, error descriptions, and integer inputs.
- Large decimal quantities, quote rounding, spot/perp sizing, fixed TP/SL 100% versus
  dynamic full-position protection, zero rejection, identity changes, draft recovery,
  and blocking confirmation during a gesture.
- Slippage Confirm/Cancel/persistence and unchanged portfolio chart navigation.
- Held layout under a gesture: the desktop size message row (`trade-size-error-a11y`) and
  the high-leverage warning, which neither mounts nor unmounts while a drag crosses 10x in
  either direction or is cancelled, in the editor (`leverage-editor`) and in the real desktop
  dialog and mobile sheet driven through the real slider (`leverage-dialog-risk-warning`).
- The leverage max position row keeping one DOM node through slider previews,
  cancellation and typed values, in the editor and in the mobile leverage drawer
  without extra drawer-shell renders (`leverage-editor.test.tsx`,
  `margin-mode-modal.test.tsx`, `leverage-position-limit-row.test.tsx`; jsdom with
  script-invoked slider callbacks, not physical input).
- A rejected leverage text returning to the value before the edit, in the leverage dialog, the margin mode dialog and
  the phone leverage drawer, and Confirm staying locked when a slider press ends the edit
  (`leverage-rejected-text.test.tsx`; jsdom). `leverage-rejected-text.pw.ts` (in `test:browser:locale-dialogs`) presses
  Cancel and × near both edges from rejected text in the leverage dialog at 1440 and 390px, and Cancel in the phone
  leverage drawer at 390 and 320px, across the warning in both directions, and
  requires the control to stay put while held and the dialog to close (Chromium, Playwright mouse input).
- Real Chromium pointer/touch interactions, 390/1000/1001/1333/1920px layouts in both
  themes, exact geometry, no horizontal clipping, and the existing all-order-form
  desktop layout suite.
- Lost pointer capture reported before the release, moves followed without capture, a
  missed release after a capture loss, and the outcome every ending records in
  `data-gesture-end`. These pin the order of events that physical input produced; they
  cannot discover a new one (see "Changing the gesture lifecycle").

The browser fixture explicitly scans application CSS and uses the existing separate
`node_modules/.vite-browser` cache. Its performance attachment records callback
intervals, parent commits and timing. Bounds validate scheduling and final values;
they do not establish device-wide latency, mainnet execution, or a measured speedup
against the old implementation. Wallet/signature/real order actions are tested
through existing controlled test doubles, without creating live orders.

## Changing the gesture lifecycle

[ADR 0018](adr/0018-slider-gestures-end-on-release.md) records why these rules exist:
a cancellation on `lostpointercapture` was added three times as lifecycle hardening,
passed every test, and threw away most real mouse drags for weeks.

A gesture ends on `pointerup` (commit), on `pointercancel` (cancel), or when its
editing context ends (cancel). Browser bookkeeping such as `lostpointercapture` is not
an ending. Before adding or keeping any other cancellation path, write down all four:

1. the reason name it records in `data-gesture-end`;
2. a concrete situation in which a user would want the drag thrown away;
3. evidence from physical input that ordinary drags do not reach it;
4. the test that pins it.

If the third item cannot be produced, do not add the path. "More defensive" is not a
reason: every extra cancellation is a way to lose a drag the user meant.

Say which input path a verification used. They prove different things:

| Input path | Proves | Does not prove |
| --- | --- | --- |
| Script-dispatched events (jsdom, `dispatchEvent` in a page) | the behaviour for the order of events the test chose | which order a browser produces |
| Protocol-injected events (Playwright, DevTools `Input.dispatchMouseEvent`, the desktop app's browser tools) | real hit testing, layout, focus and timers in a real engine | operating-system mouse capture, the order of `lostpointercapture` and `pointerup`, embedder quirks |
| Physical input by a person | the event order, capture and focus behaviour of that browser, embedder and device | other browsers, embedders and devices |

A change to pointer capture, to the listeners that start or end a gesture, or to the
cancellation list is not verified until a person has dragged the real control in the
environments that matter, and the record names them. "Checked on the real page" with
injected events is not that.

## Diagnosing a reported jump

Do not start from the code. A thumb that returns to where it started is a cancelled
gesture, a commit the business layer rejected, or a value that was re-derived after
the release, and the page can say which.

1. Ask the reporter to reproduce on a page you can read, or to read the attribute for
   you right after the jump, on the slider that jumped. In the order form that is
   `document.querySelector("[data-trade-slider-control]").dataset.gestureEnd`; with a
   dialog open use `document.querySelector("[role=dialog] [data-trade-slider-control]")`.
   `cancel:<reason>` names the path; `commit` or `unchanged` means the slider did its
   part and the cause is in the caller or in the data.
2. For more than the last gesture, paste the recorder below into the console before
   reproducing. It survives nothing but the current page load, so install it after
   any reload. It records outcomes, the slider's label and event order, no values.
   Each press on a slider starts its own record, kept per control and per pointer, so a
   quick second press or a press elsewhere cannot be written onto the previous gesture.

```js
(() => {
	const byPointer = new Map();
	const byControl = new WeakMap();
	for (const type of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture"]) {
		document.addEventListener(
			type,
			(event) => {
				if (type === "pointerdown") {
					const control = event.target.closest?.("[data-trade-slider-control]");
					byPointer.delete(event.pointerId);
					if (!control) return;
					const gesture = { trusted: event.isTrusted, order: [] };
					byPointer.set(event.pointerId, gesture);
					byControl.set(control, gesture);
				}
				byPointer.get(event.pointerId)?.order.push(type);
			},
			true,
		);
	}
	new MutationObserver((records) => {
		for (const record of records) {
			const end = record.target.getAttribute("data-gesture-end");
			const finished = byControl.get(record.target);
			if (!end || !finished) continue;
			const slider = record.target.querySelector("input[type=range]");
			const label = slider?.getAttribute("aria-label") ?? slider?.labels?.[0]?.textContent ?? null;
			setTimeout(() => {
				const log = JSON.parse(sessionStorage.getItem("sliderGestures") ?? "[]");
				log.push({ end, label, trusted: finished.trusted, order: finished.order.join(" > "), at: new Date().toISOString() });
				sessionStorage.setItem("sliderGestures", JSON.stringify(log.slice(-300)));
			}, 60);
		}
	}).observe(document.body, { attributes: true, subtree: true, attributeFilter: ["data-gesture-end"] });
})();
```

   Read it back with `JSON.parse(sessionStorage.getItem("sliderGestures"))`.
3. `trusted` is true for protocol-injected events too. Only gestures made by a person
   count as evidence about event order.
4. When measuring with script-dispatched events on a page someone is also using, block
   physical moves for the measurement only and always remove the block: the mouse and
   the script share pointer id 1, and the slider follows both.

```js
const blockPhysicalMoves = (event) => {
	if (event.isTrusted) event.stopImmediatePropagation();
};
window.addEventListener("pointermove", blockPhysicalMoves, true);
try {
	await runScriptedDrag();
} finally {
	window.removeEventListener("pointermove", blockPhysicalMoves, true);
}
```

5. A fix is confirmed by the reporter's scenario, not by finding and fixing a defect.
   Two real defects were fixed before the reported one was looked at (ADR 0018).

## SDK request verification

The SDK contract tests use the installed `@nktkas/hyperliquid` 0.33.3 package,
including the repository's existing TWAP duration patch. They execute real
`ExchangeClient` validation and serialization with a test signing wallet and a
capturing transport. Neither signatures nor order requests reach a live account.
Compare fields with the [exchange API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint)
and the [SDK documentation](https://nktkas.gitbook.io/hyperliquid).

- `order-slider-sdk-contract.test.tsx` checks all eight perpetual order types and
  the four supported spot types, both sides, base/quote inputs, core/spot/HIP-3 asset
  IDs, lot and price precision, reduce-only/TIF, attached TP/SL, and TWAP details.
- `use-asset-leverage.test.tsx` passes confirmed leverage through the real SDK and
  rejects owner changes before signing. Editing a draft makes no SDK request.
- `position-slider-sdk-contract.test.ts` and the position submit/modal tests cover
  rounded percentage sizes, Max, fixed versus whole-position TP/SL, trigger/limit
  fields, and cancel-before-replace ordering.

Slippage is a percentage in settings, basis points inside order calculations, and
a protective limit price in the SDK request. Both order construction and the final
execution guard must stay inside the exact Big.js limit: round buy prices down and
sell prices up to a valid tick. For reference price 1378.9 and 0.1% slippage, a buy
limit of 1380.3 exceeds 1380.2789 and must be rejected; the valid inward tick is
1380.2. Limit and trigger orders retain their separate pricing semantics.

`FrontendMarket` is accepted by the pinned SDK and is the terminal's existing
market-order TIF; the public exchange table only lists `Alo`, `Ioc`, and `Gtc`.
Offline acceptance verifies compatibility with the installed SDK, not a live
exchange acknowledgement or fill. Public InfoClient reads can be checked live
without signing; they do not validate exchange mutation outcomes.
