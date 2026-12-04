import { useEffect, useState } from "react";
import { fullscreenWouldInterruptTyping } from "../games/shared/fullscreen";

/**
 * True while a text field has focus (the on-screen keyboard is up). The full-screen helpers hide
 * their "Swipe up for full screen" layer meanwhile: the keyboard can drop the page out of full
 * screen, and the layer would then cover the very field the player is typing in.
 */
export function useTyping(): boolean {
  const [typing, setTyping] = useState(() => fullscreenWouldInterruptTyping());
  useEffect(() => {
    const update = () => setTyping(fullscreenWouldInterruptTyping());
    // focusout fires before the next element gets focus: check once focus has settled
    const onFocusOut = () => window.setTimeout(update, 0);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return typing;
}
