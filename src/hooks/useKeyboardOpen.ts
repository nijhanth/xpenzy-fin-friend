import { useEffect, useRef, useState } from 'react';

// Input types that open an on-screen keyboard (pickers like date/select excluded).
const KEYBOARD_INPUT_TYPES = new Set([
  'text', 'search', 'email', 'password', 'tel', 'url', 'number', '',
]);

const isKeyboardTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return KEYBOARD_INPUT_TYPES.has((target.type || 'text').toLowerCase());
  }
  return false;
};

/**
 * True while the on-screen keyboard is open on a touch device.
 *
 * Combines focusin/focusout (immediate, hides chrome as soon as a search /
 * text field is tapped) with visualViewport resize (catches the keyboard
 * being swiped away or dismissed while the field keeps focus, so the
 * bottom nav / AI button come back). Desktop mouse users are unaffected.
 */
export const useKeyboardOpen = (): boolean => {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const baselineHeightRef = useRef(0);
  const viewportShrunkRef = useRef(false);

  useEffect(() => {
    const isTouchDevice =
      window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
    if (!isTouchDevice) return;

    const viewport = window.visualViewport;
    baselineHeightRef.current = viewport?.height ?? window.innerHeight;

    let blurTimer: number | undefined;

    const onFocusIn = (event: FocusEvent) => {
      if (isKeyboardTarget(event.target)) {
        window.clearTimeout(blurTimer);
        setKeyboardOpen(true);
      }
    };

    const onFocusOut = () => {
      // Moving between fields fires focusout then focusin; only close
      // if focus did not land on another keyboard field.
      window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        if (!isKeyboardTarget(document.activeElement)) {
          viewportShrunkRef.current = false;
          setKeyboardOpen(false);
        }
      }, 60);
    };

    const onViewportResize = () => {
      if (!viewport) return;
      const height = viewport.height;
      if (height > baselineHeightRef.current) baselineHeightRef.current = height;
      const shrink = baselineHeightRef.current - height;
      if (shrink > 120) {
        // Keyboard is up.
        viewportShrunkRef.current = true;
        if (isKeyboardTarget(document.activeElement)) setKeyboardOpen(true);
      } else if (viewportShrunkRef.current && shrink < 60) {
        // Keyboard dismissed (swipe / Done) even though field may keep focus.
        viewportShrunkRef.current = false;
        setKeyboardOpen(false);
      }
    };

    const onOrientationChange = () => {
      // Baseline height is meaningless after rotation; re-measure shortly.
      window.setTimeout(() => {
        baselineHeightRef.current = viewport?.height ?? window.innerHeight;
        viewportShrunkRef.current = false;
        setKeyboardOpen(isKeyboardTarget(document.activeElement));
      }, 300);
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    viewport?.addEventListener('resize', onViewportResize);
    window.addEventListener('orientationchange', onOrientationChange);
    return () => {
      window.clearTimeout(blurTimer);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      viewport?.removeEventListener('resize', onViewportResize);
      window.removeEventListener('orientationchange', onOrientationChange);
    };
  }, []);

  return keyboardOpen;
};
