import { useState, type ReactNode } from "react";

/** Sizes in canvas px (the whole game card is scaled as one unit). */
const APP_SIZE = 128;

/**
 * The game's menu: one app-style button in the middle of the left edge that slides out a small tray
 * with the Home and Info buttons. Picking one, or tapping anywhere else, closes it again.
 */
export function SideMenu({ onHome, onInfo }: { onHome: () => void; onInfo: () => void }) {
  const [open, setOpen] = useState(false);
  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <>
      {/* catches the tap that closes the menu, so it doesn't also fire a shot */}
      {open && <div className="absolute inset-0 z-10" onPointerDown={() => setOpen(false)} />}

      <div className="absolute left-4 top-1/2 z-10 flex -translate-y-1/2 items-center gap-5">
        <AppButton label={open ? "Close menu" : "Open menu"} expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? (
            <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          ) : (
            <>
              <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
              <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
              <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
              <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
            </>
          )}
        </AppButton>

        <div
          className={`flex origin-left gap-6 rounded-[36px] border-4 border-amber-400/70 bg-black/80 px-7 pb-4 pt-6 shadow-2xl transition-all duration-200 ${
            open ? "visible scale-100 opacity-100" : "invisible scale-75 opacity-0"
          }`}
        >
          <AppButton label="Home" caption onClick={pick(onHome)}>
            <path d="M11.3 3.3a1 1 0 0 1 1.4 0l8.5 8.2a1 1 0 0 1-.7 1.7H19v6.8a1 1 0 0 1-1 1h-3.7a.8.8 0 0 1-.8-.8v-4.4h-3v4.4a.8.8 0 0 1-.8.8H6a1 1 0 0 1-1-1v-6.8H3.5a1 1 0 0 1-.7-1.7z" />
          </AppButton>
          <AppButton label="Info" caption onClick={pick(onInfo)}>
            <circle cx="12" cy="5.2" r="2.4" />
            <path d="M8.5 9.5h5.2v8.3h2.3v3H8v-3h2.3v-5.3H8.5z" />
          </AppButton>
        </div>
      </div>
    </>
  );
}

/** A phone-app style icon: rounded square with a gold edge, and its name underneath with `caption`. */
function AppButton({
  label,
  caption = false,
  expanded,
  onClick,
  children,
}: {
  label: string;
  caption?: boolean;
  expanded?: boolean;
  onClick: () => void;
  /** The icon's shapes, drawn on a 24×24 grid. */
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-expanded={expanded}
      className="flex shrink-0 flex-col items-center gap-2 transition-transform duration-150 hover:brightness-110 active:scale-90 [-webkit-tap-highlight-color:transparent]"
    >
      <span
        className="flex rounded-[32px] bg-[linear-gradient(145deg,#fff1a8_0%,#fbbf24_35%,#d97706_70%,#fde68a_100%)] p-[6px] shadow-[0_0_18px_rgba(251,191,36,0.5),0_6px_14px_rgba(0,0,0,0.6)]"
        style={{ width: APP_SIZE, height: APP_SIZE }}
      >
        <span className="flex h-full w-full items-center justify-center rounded-[26px] bg-[radial-gradient(circle_at_50%_25%,#4a3410_0%,#1a1206_65%,#0b0803_100%)] text-white">
          <svg viewBox="0 0 24 24" width={72} height={72} fill="currentColor" aria-hidden>
            {children}
          </svg>
        </span>
      </span>
      {caption && <span className="text-[30px] font-black leading-none text-yellow-200">{label}</span>}
    </button>
  );
}
