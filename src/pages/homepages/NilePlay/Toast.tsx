// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { useCallback, useEffect, useRef, useState } from "react";
//
// const VISIBLE_MS = 1800;
//
// /** A short message above the footer ("Coming soon", "Next daily bonus in …"). */
// export function useToast() {
//   const [message, setMessage] = useState("");
//   const [visible, setVisible] = useState(false);
//   const timer = useRef<number | undefined>(undefined);
//
//   const show = useCallback((text: string) => {
//     setMessage(text);
//     setVisible(true);
//     window.clearTimeout(timer.current);
//     timer.current = window.setTimeout(() => setVisible(false), VISIBLE_MS);
//   }, []);
//
//   useEffect(() => () => window.clearTimeout(timer.current), []);
//
//   return { message, visible, show };
// }
//
// export function Toast({ message, visible }: { message: string; visible: boolean }) {
//   return (
//     <div
//       role="status"
//       className={`pointer-events-none absolute bottom-32 left-1/2 z-[5] -translate-x-1/2 whitespace-nowrap rounded-[18px] border-[1.4px] border-[#e9c170] bg-[#1b1029ee] px-[22px] py-1.5 text-[22px] transition-opacity duration-[250ms] ${
//         visible ? "opacity-100" : "opacity-0"
//       }`}
//     >
//       {message}
//     </div>
//   );
// }
//
export {};
