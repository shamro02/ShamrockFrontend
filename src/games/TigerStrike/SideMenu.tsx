import { useState, type ReactNode } from "react";
import { isSilent, useSoundSettings } from "../shared/SoundSettings";
import { resumeAudio, updateSoundSettings } from "../shared/sound/soundEngine";

// In canvas px (the whole game card is scaled as one unit). The buttons are as big as AUTO / LOCK.
const BUTTON_SIZE = 144;
/** From the arrow button to the sound button beside it. */
const STEP_X = 168;
/** From the arrow button up to Exit and down to Help, which sit halfway between the other two. */
const STEP_Y = 188;

/**
 * The game's menu: a round arrow button in the middle of the left edge. Tapping it shows the Exit, Sound
 * and Help buttons around it, tapping it again hides them. The game goes on while they're showing.
 */
export function SideMenu({ onExit, onHelp }: { onExit: () => void; onHelp: () => void }) {
  const [open, setOpen] = useState(false);
  const sound = useSoundSettings();
  const silent = isSilent(sound);

  const toggleSound = () => {
    resumeAudio();
    if (!silent) return updateSoundSettings({ masterMuted: true });
    // it may be silent because of the sliders in the Sound Settings popup: make sure it's heard again
    updateSoundSettings({
      masterMuted: false,
      masterVolume: sound.masterVolume || 1,
      musicMuted: false,
      musicVolume: sound.musicVolume || 1,
    });
  };

  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="absolute left-4 top-1/2 z-10" style={{ marginTop: -BUTTON_SIZE / 2 }}>
      <MenuButton label="Exit game" x={STEP_X / 2} y={-STEP_Y} shown={open} onClick={pick(onExit)}>
        <path d="M2 12l7-6v3.8h2.2v4.4H9V18z" />
        <path d="M12.4 9.8h1.6v4.4h-1.6zM15.1 9.8h1.6v4.4h-1.6z" />
        <path d="M14.5 5.2h6v13.6h-6" fill="none" stroke="currentColor" strokeWidth="2.2" />
      </MenuButton>

      <MenuButton label={silent ? "Turn sound on" : "Turn sound off"} x={STEP_X} y={0} shown={open} onClick={toggleSound}>
        <path d="M2 9.2h1.8v5.6H2zM4.8 9.2h2.6L12 5v14l-4.6-4.2H4.8z" />
        {silent ? (
          <path d="M15 9l6 6M21 9l-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        ) : (
          <path
            d="M14.2 9.6a3.6 3.6 0 0 1 0 4.8M16.7 7.4a7 7 0 0 1 0 9.2M19.2 5.2a10.4 10.4 0 0 1 0 13.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        )}
      </MenuButton>

      <MenuButton label="Help" x={STEP_X / 2} y={STEP_Y} shown={open} onClick={pick(onHelp)}>
        <path
          d="M7.6 8.4a4.4 4.4 0 1 1 6.9 3.6c-1.6 1.1-2.4 1.8-2.4 3.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.4"
        />
        <circle cx="12.1" cy="19.4" r="2" />
      </MenuButton>

      {/* last, so the others come out from behind it */}
      <MenuButton label={open ? "Close menu" : "Open menu"} x={0} y={0} shown expanded={open} onClick={() => setOpen((o) => !o)}>
        {/* points the way the buttons will go */}
        <path d={open ? "M15.5 3.5v17L6.5 12z" : "M8.5 3.5v17l9-8.5z"} />
      </MenuButton>
    </div>
  );
}

/** A round see-through button with a white ring, `x`/`y` away from the arrow button. Hidden, it waits
 * behind the arrow button. */
function MenuButton({
  label,
  x,
  y,
  shown,
  expanded,
  onClick,
  children,
}: {
  label: string;
  x: number;
  y: number;
  shown: boolean;
  expanded?: boolean;
  onClick: () => void;
  /** The icon's shapes, drawn on a 24×24 grid. */
  children: ReactNode;
}) {
  return (
    <div
      className={`absolute left-0 top-0 transition-all duration-200 ${shown ? "visible opacity-100" : "invisible opacity-0"}`}
      style={{ transform: shown ? `translate(${x}px, ${y}px)` : "scale(0.5)" }}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-expanded={expanded}
        className="flex items-center justify-center rounded-full border-[5px] border-white/90 bg-black/55 text-white transition-transform duration-150 hover:scale-105 active:scale-95 [-webkit-tap-highlight-color:transparent]"
        style={{ width: BUTTON_SIZE, height: BUTTON_SIZE }}
      >
        <svg viewBox="0 0 24 24" width={92} height={92} fill="currentColor" aria-hidden>
          {children}
        </svg>
      </button>
    </div>
  );
}
