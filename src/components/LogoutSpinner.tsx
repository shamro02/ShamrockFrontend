import { useRef } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { GooeySpinner } from "./GooeySpinner";

/** "Log out" pressed on a dashboard or any other page: the spinner over it until they're logged out.
 * The home page shows its own, on its background in place of the cards (Home2Page). */
export function LogoutSpinner() {
  const { loggingOut } = useAuth();
  const { pathname } = useLocation();
  // the page it was pressed on: a dashboard is left a moment before the spinner ends
  const pressedOn = useRef(pathname);
  if (!loggingOut) pressedOn.current = pathname;
  if (!loggingOut || pressedOn.current === "/" || pressedOn.current === "/home2") return null;
  return (
    <div className="logout-spinner force-landscape-wrapper fixed inset-0 z-[10055] flex items-center justify-center bg-[#050a1e]/90">
      <GooeySpinner label="Logging out" />
    </div>
  );
}
