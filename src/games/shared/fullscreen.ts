/**
 * Fullscreen helpers that are safe on every browser.
 *
 * iPhone browsers (Safari, and Chrome/Firefox, which use Safari's WebKit engine on iOS) have no
 * Element.requestFullscreen at all, so calling it throws a TypeError synchronously — before any
 * `.catch()` can run — and crashes the React tree into a blank page. iPad Safari only has the
 * older `webkit`-prefixed version. These helpers feature-detect both and quietly do nothing
 * where fullscreen isn't available.
 */

type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type WebkitDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };

/** Best-effort: asks for fullscreen; never throws. */
export function requestFullscreenSafe(el: HTMLElement | null | undefined): void {
  if (!el) return;
  const e = el as WebkitElement;
  try {
    if (typeof e.requestFullscreen === "function") {
      void e.requestFullscreen().catch(() => {
        /* refused (no fresh user gesture, etc.) — the page still works, just not fullscreen */
      });
    } else if (typeof e.webkitRequestFullscreen === "function") {
      void Promise.resolve(e.webkitRequestFullscreen()).catch(() => {});
    }
  } catch {
    /* not allowed here — ignore */
  }
}

export function isFullscreen(): boolean {
  const d = document as WebkitDocument;
  return Boolean(d.fullscreenElement ?? d.webkitFullscreenElement);
}

/** Leaves fullscreen if the page is in it; never throws. */
export function exitFullscreenSafe(): Promise<void> {
  const d = document as WebkitDocument;
  try {
    if (d.fullscreenElement && typeof d.exitFullscreen === "function") return d.exitFullscreen().catch(() => {});
    if (d.webkitFullscreenElement && typeof d.webkitExitFullscreen === "function") {
      return Promise.resolve(d.webkitExitFullscreen()).catch(() => {});
    }
  } catch {
    /* ignore */
  }
  return Promise.resolve();
}

/** A field the on-screen keyboard opens for (text box, password, number…, textarea, editable text). */
function isTextField(el: Element | null | undefined): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const nonText = ["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"];
    return !nonText.includes(el.type) && !el.readOnly && !el.disabled;
  }
  return false;
}

/**
 * True when asking for full screen now would fight the keyboard: the tap landed on a text field
 * (login form, search box…), or one is focused (the player is typing). On tablets, entering full
 * screen closes the keyboard / takes focus away — and on iPad Safari the keyboard itself drops the
 * page out of full screen — so a "tap anywhere → full screen" helper that ignored this would make
 * the page flick in and out of full screen and never let the player type.
 */
export function fullscreenWouldInterruptTyping(target?: EventTarget | null): boolean {
  if (target instanceof Element && isTextField(target.closest("input, textarea, [contenteditable]"))) return true;
  return isTextField(document.activeElement);
}
