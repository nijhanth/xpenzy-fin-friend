/**
 * Global keyboard field visibility.
 *
 * Problem: on phones the on-screen keyboard covers the lower half of
 * the screen. Many forms live in plain dialogs / drawers / pages (not
 * only FormDialog), so tapping a field near the bottom left it hidden
 * behind the keyboard and the user had to scroll manually to find it.
 *
 * Fix, installed once from App:
 *  - Track the *visual* viewport (shrinks when the keyboard opens) and
 *    publish it as --vv-height / --vv-top CSS variables, so dialogs
 *    size/centre inside the visible area instead of the full screen.
 *  - On focus (and on visual-viewport resize while a field is focused)
 *    scroll the focused field into the visible area — but ONLY when it
 *    is actually outside it, by the smallest amount needed, so the UI
 *    never jumps when the field is already visible.
 */

export interface FieldRect {
  top: number
  bottom: number
}

/**
 * Pixels to scroll down (positive) or up (negative) so the field sits
 * inside [viewportTop + marginTop, viewportTop + viewportHeight -
 * marginBottom]. Returns 0 when already visible (no jump).
 */
export function computeFieldScrollDelta(
  rect: FieldRect,
  viewportTop: number,
  viewportHeight: number,
  marginTop = 76,
  marginBottom = 24,
): number {
  const visibleTop = viewportTop + marginTop
  const visibleBottom = viewportTop + viewportHeight - marginBottom
  if (rect.bottom > visibleBottom) {
    // Field below the keyboard line: scroll down just enough. If the
    // field is taller than the visible area, align its top instead.
    if (rect.bottom - rect.top > visibleBottom - visibleTop) {
      return rect.top - visibleTop
    }
    return rect.bottom - visibleBottom
  }
  if (rect.top < visibleTop) {
    return rect.top - visibleTop
  }
  return 0
}

const KEYBOARD_INPUT_TYPES = new Set([
  "text", "search", "email", "password", "tel", "url", "number", "",
])

export function isKeyboardField(target: EventTarget | null): target is HTMLElement {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLTextAreaElement) return true
  if (target instanceof HTMLInputElement) {
    return KEYBOARD_INPUT_TYPES.has((target.type || "text").toLowerCase())
  }
  return false
}

function scrollableAncestors(el: HTMLElement): HTMLElement[] {
  const result: HTMLElement[] = []
  let node = el.parentElement
  while (node && node !== document.body) {
    const style = getComputedStyle(node)
    if (
      (style.overflowY === "auto" || style.overflowY === "scroll") &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      result.push(node)
    }
    node = node.parentElement
  }
  return result
}

/** Scroll the field into the visual viewport with the smallest move. */
export function ensureFieldVisible(el: HTMLElement): void {
  if (!el.isConnected) return
  const vv = window.visualViewport
  const viewportTop = vv?.offsetTop ?? 0
  const viewportHeight = vv?.height ?? window.innerHeight
  let delta = computeFieldScrollDelta(el.getBoundingClientRect(), viewportTop, viewportHeight)
  if (delta === 0) return

  // Nearest scroll container first (dialog body), then outer ones,
  // then the page itself. Instant (not smooth) so it does not fight
  // the keyboard animation or overshoot.
  for (const container of scrollableAncestors(el)) {
    if (delta === 0) break
    const before = container.scrollTop
    container.scrollTop = before + delta
    delta -= container.scrollTop - before
  }
  if (delta !== 0) {
    window.scrollBy(0, delta)
  }
}

let installed = false

/**
 * Install once (App root). Returns a cleanup function.
 * Touch devices only for scrolling; CSS variables are always kept
 * current so dialog sizing is correct everywhere.
 */
export function installKeyboardFieldVisibility(): () => void {
  if (installed || typeof window === "undefined") return () => undefined
  installed = true

  const vv = window.visualViewport
  const timers: number[] = []
  const clearTimers = () => {
    while (timers.length) window.clearTimeout(timers.pop())
  }

  const publishViewport = () => {
    const root = document.documentElement.style
    root.setProperty("--vv-height", `${vv?.height ?? window.innerHeight}px`)
    root.setProperty("--vv-top", `${vv?.offsetTop ?? 0}px`)
  }

  const isTouch = () =>
    window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window

  const scheduleChecks = (delays: number[]) => {
    if (!isTouch()) return
    clearTimers()
    for (const delay of delays) {
      timers.push(
        window.setTimeout(() => {
          const active = document.activeElement
          if (isKeyboardField(active)) ensureFieldVisible(active)
        }, delay),
      )
    }
  }

  const onFocusIn = (event: FocusEvent) => {
    if (!isKeyboardField(event.target)) return
    // Keyboard takes ~300ms to slide up on iOS; check during and
    // after, plus an early check for field-to-field moves where the
    // keyboard is already open. Each check is a no-op if visible.
    scheduleChecks([80, 320, 600])
  }

  const onFocusOut = () => {
    // Moving between fields fires focusout+focusin; the new focusin
    // reschedules. Only clear when focus left keyboard fields.
    window.setTimeout(() => {
      if (!isKeyboardField(document.activeElement)) clearTimers()
    }, 80)
  }

  const onViewportChange = () => {
    publishViewport()
    if (isKeyboardField(document.activeElement)) scheduleChecks([60, 300])
  }

  publishViewport()
  document.addEventListener("focusin", onFocusIn)
  document.addEventListener("focusout", onFocusOut)
  vv?.addEventListener("resize", onViewportChange)
  vv?.addEventListener("scroll", publishViewport)
  window.addEventListener("resize", onViewportChange)
  window.addEventListener("orientationchange", onViewportChange)

  return () => {
    installed = false
    clearTimers()
    document.removeEventListener("focusin", onFocusIn)
    document.removeEventListener("focusout", onFocusOut)
    vv?.removeEventListener("resize", onViewportChange)
    vv?.removeEventListener("scroll", publishViewport)
    window.removeEventListener("resize", onViewportChange)
    window.removeEventListener("orientationchange", onViewportChange)
  }
}
