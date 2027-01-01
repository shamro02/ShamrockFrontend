import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref, type RefObject } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Search, X, type LucideIcon } from "lucide-react";

/**
 * Shared look for the dashboard's report tables (Vendor Earnings, Players): cards, the dark-gray
 * title bar, filter controls (light dropdowns, date-range popup) and sort arrows.
 */

/** A date as "YYYY-MM-DD" (local). */
export const dayStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The dashboard's period buttons: Today, Yesterday, This Week, Last Week (weeks start on Monday). */
export type Period = "today" | "yesterday" | "thisWeek" | "lastWeek";
export const PERIODS: { id: Period; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "thisWeek", label: "This Week" },
  { id: "lastWeek", label: "Last Week" },
];
/** A period's first and last day (YYYY-MM-DD, both included), in the viewer's own time. */
export function periodDays(p: Period): { from: string; to: string } {
  const now = new Date();
  const day = (offset: number) => dayStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  const sinceMonday = (now.getDay() + 6) % 7;
  switch (p) {
    case "today":
      return { from: day(0), to: day(0) };
    case "yesterday":
      return { from: day(-1), to: day(-1) };
    case "thisWeek":
      return { from: day(-sinceMonday), to: day(0) };
    case "lastWeek":
      return { from: day(-sinceMonday - 7), to: day(-sinceMonday - 1) };
  }
}

// the same card and title-bar look as the Overview page (AdminOverviewPage.tsx)
export const CARD = "rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]";
export const GRAY_HEAD = "bg-gradient-to-r from-[#0b1f3c] via-[#132f58] to-[#1c4078] text-white";
export const GRAY_ICON = "bg-white/10 text-sky-300 ring-1 ring-white/10";

export const todayStr = () => dayStr(new Date());
export const shortDay = (s: string) =>
  new Date(`${s}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" });

export const CONTROL =
  "h-10 rounded-lg border border-slate-300/80 bg-white text-sm text-slate-700 shadow-sm transition hover:border-slate-400 focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20";

/** Two stacked triangles; the active direction is darker. */
export function SortIcon({ dir }: { dir: "asc" | "desc" | null }) {
  return (
    <svg viewBox="0 0 10 14" className="h-3.5 w-2.5 flex-shrink-0" aria-hidden>
      <path d="M5 0 L10 5.5 H0 Z" fill="currentColor" opacity={dir === "asc" ? 1 : 0.55} />
      <path d="M5 14 L0 8.5 H10 Z" fill="currentColor" opacity={dir === "desc" ? 1 : 0.55} />
    </svg>
  );
}

/**
 * "Label: Value ⌄" dropdown with its own light list (the browser's native list follows the site's
 * dark colour scheme). Keyboard: ↑ ↓ to move, Enter / Space to pick, Esc to close, type to jump.
 */
export function LabelSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  className = "",
  labelShown = "responsive",
  up = false,
  align = "auto",
  disabled = false,
  icon: Icon,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  className?: string;
  /** "Label:" before the value — always, never, or hidden on xl (where the filters share one row). */
  labelShown?: "always" | "never" | "responsive";
  /** Open the list above the button (near the bottom of the screen). */
  up?: boolean;
  /** Which edge the list lines up with; "auto" picks the side with room when it opens. */
  align?: "auto" | "left" | "right";
  /** Greyed out and can't be opened. */
  disabled?: boolean;
  /** Optional icon before the value. */
  icon?: LucideIcon;
}) {
  const [open, setOpen] = useState(false);
  const [toRight, setToRight] = useState(align === "right");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = options.find((o) => o.id === value)?.label ?? "";
  const listId = `sel-${label.toLowerCase().replace(/\W+/g, "-")}-list`;

  // the list is at least 11rem wide; line it up with the right edge when it would run off the screen
  useLayoutEffect(() => {
    if (!open || align !== "auto" || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setToRight(r.left + Math.max(r.width, 176) > window.innerWidth - 8);
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, options.findIndex((o) => o.id === value)));
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, options, value]);

  // keep the highlighted option in view
  useEffect(() => {
    // scroll the list only — scrollIntoView would also scroll the page and its cards (the page "jerks")
    const ul = list.current;
    const li = ul?.children[active] as HTMLElement | undefined;
    if (!open || !ul || !li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight;
  }, [open, active]);

  const pick = (i: number) => {
    const o = options[i];
    if (o) onChange(o.id);
    setOpen(false);
  };

  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") return setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open) pick(active);
      else setOpen(true);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive(e.key === "Home" ? 0 : options.length - 1);
    } else if (e.key.length === 1 && open) {
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()));
      if (i >= 0) setActive(i);
    }
  };

  return (
    <div ref={box} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`${label}: ${current}`}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKey}
        className={`flex w-full min-w-0 items-center gap-1.5 px-3 text-left 2xl:px-4 ${CONTROL} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60 ${
          !disabled && (open || value !== options[0]?.id) ? "border-sky-500 bg-sky-50/60" : ""
        }`}
      >
        {labelShown !== "never" && (
          <span className={`whitespace-nowrap text-slate-500 ${labelShown === "responsive" ? "xl:hidden 2xl:inline" : ""}`}>{label}:</span>
        )}
        {Icon && <Icon size={18} className="flex-shrink-0 text-slate-600" aria-hidden />}
        <span className="min-w-0 flex-1 truncate font-semibold text-slate-800">{current}</span>
        <ChevronDown size={18} className={`flex-shrink-0 text-slate-500 transition ${open ? "rotate-180 text-sky-600" : ""}`} />
      </button>
      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={label}
          className={`absolute ${toRight ? "right-0" : "left-0 right-0"} z-30 max-h-64 min-w-[11rem] ${up ? "bottom-full mb-1.5" : "top-full mt-1.5"} overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10`}
        >
          {options.map((o, i) => {
            const selected = o.id === value;
            return (
              <li
                key={o.id}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
                className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                  selected ? "font-semibold text-sky-700" : "text-slate-700"
                } ${i === active ? "bg-sky-50" : ""}`}
              >
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {selected && <Check size={16} className="flex-shrink-0 text-sky-600" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function DateRangePicker({
  value,
  onApply,
  onClear,
  className = "",
  placeholder = "Date range",
  title = "Custom date range",
}: {
  value: { from: string; to: string } | null;
  onApply: (v: { from: string; to: string }) => void;
  onClear: () => void;
  className?: string;
  /** The button's text while no range is set. */
  placeholder?: string;
  /** The popup's heading. */
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(value?.from ?? "");
  const [to, setTo] = useState(value?.to ?? "");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setFrom(value?.from ?? "");
    setTo(value?.to ?? "");
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open, value]);

  const max = todayStr();
  const valid = from !== "" && to !== "" && from <= to;

  return (
    <div ref={box} className={`relative ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center gap-2 px-3 text-left ${CONTROL} ${value ? "border-sky-500 bg-sky-50" : ""}`}
      >
        <CalendarDays size={18} className={value ? "text-sky-600" : "text-slate-500"} />
        <span className="min-w-0 flex-1 truncate font-medium text-slate-700">
          {value ? `${shortDay(value.from)} – ${shortDay(value.to)}` : placeholder}
        </span>
        <ChevronDown size={18} className={`flex-shrink-0 text-slate-500 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-2 w-[min(18rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
          <p className="mb-3 text-sm font-semibold text-slate-800">{title}</p>
          <div className="grid gap-3">
            <label className="grid gap-1 text-xs font-medium text-slate-500">
              From
              <input
                type="date"
                value={from}
                max={to || max}
                onChange={(e) => setFrom(e.target.value)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 [color-scheme:light] focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-500">
              To
              <input
                type="date"
                value={to}
                min={from || undefined}
                max={max}
                onChange={(e) => setTo(e.target.value)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 [color-scheme:light] focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
            </label>
          </div>
          {from && to && from > to && <p className="mt-2 text-xs text-rose-600">"From" must be on or before "To".</p>}
          <div className="mt-4 flex justify-end gap-2">
            {value && (
              <button
                type="button"
                onClick={() => {
                  onClear();
                  setOpen(false);
                }}
                className="h-9 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              disabled={!valid}
              onClick={() => {
                onApply({ from, to });
                setOpen(false);
              }}
              className="h-9 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-4 text-sm font-semibold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The height that lets a table fill the rest of the screen — below it only `below` (a note, a
 * pager) and the page's bottom padding — so the page doesn't scroll, only the table (its header
 * row sticky). Never less than ~6 rows; on phones / tablets at least 60% of the screen.
 */
export function useFitHeight(box: RefObject<HTMLElement>, below?: RefObject<HTMLElement>): number | null {
  const [max, setMax] = useState<number | null>(null);
  useEffect(() => {
    const fit = () => {
      const el = box.current;
      if (!el) return;
      const main = el.closest("main");
      const mainTop = main?.getBoundingClientRect().top ?? 0;
      const top = el.getBoundingClientRect().top - mainTop + (main?.scrollTop ?? 0);
      const pad = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      const room = window.innerHeight - mainTop - top - (below?.current?.offsetHeight ?? 0) - pad - 2;
      setMax(Math.max(window.innerWidth < 1024 ? Math.round(window.innerHeight * 0.6) : 260, Math.floor(room)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    const main = box.current?.closest("main");
    if (main?.firstElementChild) ro.observe(main.firstElementChild);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [box, below]);
  return max;
}

/** The Overview's compact top-card look (AdminOverviewPage.tsx KpiCard): coloured edge, small gradient icon. */
export const KPI_ACCENTS = {
  indigo: { icon: "from-sky-400 to-blue-600 shadow-blue-500/30", edge: "border-l-blue-500" },
  amber: { icon: "from-amber-400 to-orange-500 shadow-orange-500/30", edge: "border-l-orange-500" },
  rose: { icon: "from-rose-400 to-red-500 shadow-rose-500/30", edge: "border-l-rose-500" },
  emerald: { icon: "from-emerald-400 to-green-600 shadow-emerald-500/30", edge: "border-l-emerald-500" },
  violet: { icon: "from-violet-400 to-purple-600 shadow-violet-500/30", edge: "border-l-violet-500" },
  sky: { icon: "from-sky-400 to-cyan-600 shadow-sky-500/30", edge: "border-l-sky-500" },
} as const;

/* ---------- loading skeletons ----------
   Each one sits exactly where the real content will show, with the same size,
   so nothing moves when the data arrives. */
export const SKEL = "animate-pulse rounded-md bg-slate-200/90";
const SKEL_W = ["w-[70%]", "w-[45%]", "w-[85%]", "w-[55%]", "w-[65%]", "w-[40%]", "w-[75%]", "w-[50%]"];

/** One grey bar the height of a line of text (put it where the text will be). */
export function Skel({ className = "w-24" }: { className?: string }) {
  return (
    <span aria-hidden className={`inline-block max-w-full align-middle ${SKEL} ${className}`}>
      &nbsp;
    </span>
  );
}

/** Placeholder rows for a table body: the header stays, grey bars sit in the cells. */
export function SkeletonRows({ cols, rows = 12, cell = "px-3 py-1 sm:py-1.5", firstCell }: { cols: number; rows?: number; cell?: string; firstCell?: string }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden className={r % 2 ? "bg-slate-50/80" : "bg-white"}>
          {Array.from({ length: cols }, (_, c) => (
            <td key={c} className={c === 0 && firstCell ? firstCell : cell}>
              <Skel className={`h-[1.1em] text-sm ${SKEL_W[(r * 3 + c) % SKEL_W.length]}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** A grey block of a set size (for cards, charts and panels). */
export function SkelBlock({ className }: { className: string }) {
  return <div aria-hidden className={`${SKEL} ${className}`} />;
}

export function KpiCard({
  icon: Icon,
  label,
  value,
  accent,
  loading,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  accent: keyof typeof KPI_ACCENTS;
  /** Show a grey bar instead of the number ("…" as the value does the same). */
  loading?: boolean;
}) {
  const a = KPI_ACCENTS[accent];
  const busy = loading || value === "…";
  return (
    <div className={`flex h-full min-w-0 items-center gap-2.5 border-l-4 px-2.5 py-2 sm:px-3 sm:py-2.5 2xl:gap-3 2xl:px-4 ${CARD} ${a.edge}`}>
      <span
        className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-md sm:h-9 sm:w-9 2xl:h-10 2xl:w-10 ${a.icon}`}
      >
        <Icon className="h-4 w-4 sm:h-[18px] sm:w-[18px] 2xl:h-5 2xl:w-5" />
      </span>
      <div className="min-w-0">
        <div title={busy ? undefined : value} className="truncate text-base font-extrabold leading-tight tracking-tight text-slate-900 sm:text-xl xl:text-lg 2xl:text-[22px]">
          {busy ? <Skel className="w-20 sm:w-24" /> : value}
        </div>
        <div className="mt-0.5 truncate whitespace-nowrap text-[9.5px] font-semibold uppercase leading-tight text-slate-500 sm:text-[11px] sm:tracking-wide xl:text-[10px] 2xl:text-[11px]">
          {label}
        </div>
      </div>
    </div>
  );
}


/**
 * A search box that picks one option: type to narrow the list, then click (or ↑ ↓ + Enter) one.
 * Typing a name exactly also picks it; clearing the box clears the choice.
 */
export function SearchSelect({
  label,
  value,
  options,
  onChange,
  placeholder = "Search…",
  disabled = false,
  className = "",
  emptyText = "No matches",
}: {
  label: string;
  value: string;
  options: { id: string; label: string }[];
  onChange: (id: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  emptyText?: string;
}) {
  const current = options.find((o) => o.id === value)?.label ?? "";
  const [text, setText] = useState(current);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // the chosen option changed from outside (or was cleared): show its name
  useEffect(() => {
    setText(current);
  }, [current]);

  const q = text.trim().toLowerCase();
  // the box shows the chosen name: list everything until the person types something else
  const matches = !q || text === current ? options : options.filter((o) => o.label.toLowerCase().includes(q));

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) {
        setOpen(false);
        setText(current); // nothing picked: back to the chosen name
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, current]);

  // keep the highlighted option in view (the list only — never the page)
  useEffect(() => {
    const ul = list.current;
    const li = ul?.children[active] as HTMLElement | undefined;
    if (!open || !ul || !li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight;
  }, [open, active]);

  const pick = (o: { id: string; label: string }) => {
    onChange(o.id);
    setText(o.label);
    setOpen(false);
  };

  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      if (matches.length) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
    } else if (e.key === "Enter") {
      if (!open) return;
      e.preventDefault();
      const o = matches[active];
      if (o) pick(o);
    } else if (e.key === "Escape") {
      setOpen(false);
      setText(current);
    }
  };

  const listId = `ss-${label.toLowerCase().replace(/\W+/g, "-")}-list`;
  return (
    <div ref={box} className={`relative min-w-0 ${className}`}>
      <label className={`flex items-center gap-2.5 px-3 ${CONTROL} ${disabled ? "cursor-not-allowed bg-slate-50 opacity-60" : ""} ${value ? "border-sky-500 bg-sky-50/60" : ""}`}>
        <Search size={17} className="flex-shrink-0 text-slate-500" />
        <input
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={text}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            setActive(Math.max(0, options.findIndex((o) => o.id === value)));
          }}
          onChange={(e) => {
            const t = e.target.value;
            setText(t);
            setOpen(true);
            setActive(0);
            if (!t.trim()) {
              if (value) onChange("");
              return;
            }
            // a name typed in full picks it
            const exact = options.find((o) => o.label.toLowerCase() === t.trim().toLowerCase());
            if (exact && exact.id !== value) onChange(exact.id);
          }}
          onKeyDown={onKey}
          className="h-full min-w-0 flex-1 bg-transparent font-medium text-slate-800 placeholder:font-normal placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
        />
        {text && !disabled && (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => {
              setText("");
              onChange("");
              setOpen(true);
            }}
            className="text-slate-400 hover:text-slate-600"
          >
            <X size={16} />
          </button>
        )}
      </label>
      {open && !disabled && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-64 min-w-[11rem] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
        >
          {matches.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">{emptyText}</li>}
          {matches.map((o, i) => {
            const selected = o.id === value;
            return (
              <li
                key={o.id}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ${selected ? "font-semibold text-sky-700" : "text-slate-700"} ${i === active ? "bg-sky-50" : ""}`}
              >
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {selected && <Check size={16} className="flex-shrink-0 text-sky-600" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The card's footer: "1–10 of 42 jackpots" and up to 5 page numbers (gradient on the current one). */
export function TablePager({
  page,
  pages,
  total,
  pageSize,
  loading,
  onPage,
  noun,
  footRef,
  extra,
}: {
  page: number;
  pages: number;
  total: number | null;
  pageSize: number;
  loading?: boolean;
  onPage: (n: number) => void;
  noun: string;
  footRef?: Ref<HTMLDivElement>;
  /** More text after the count (e.g. a total). */
  extra?: ReactNode;
}) {
  const first = total ? (page - 1) * pageSize + 1 : 0;
  const last = total ? Math.min(page * pageSize, total) : 0;
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
  const btn = "flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40";
  return (
    <div ref={footRef} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
      <p className="text-sm text-slate-600">
        {total === null ? (
          <Skel className="w-40" />
        ) : (
          <>
            {total === 0 ? `0 ${noun}s` : `${first.toLocaleString()}–${last.toLocaleString()} of ${total.toLocaleString()} ${total === 1 ? noun : `${noun}s`}`}
            {extra}
          </>
        )}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => onPage(page - 1)} disabled={loading || page <= 1} aria-label="Previous page" className={btn}>
            <ChevronLeft size={16} />
          </button>
          {nums.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onPage(n)}
              disabled={loading && n !== page}
              aria-current={n === page ? "page" : undefined}
              className={`h-8 min-w-8 rounded-lg px-2 text-sm font-semibold ${
                n === page ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {n}
            </button>
          ))}
          <button type="button" onClick={() => onPage(page + 1)} disabled={loading || page >= pages} aria-label="Next page" className={btn}>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

/** One name in a SuggestSearch list: the username, the full name under it, and a small role tag. */
export type Suggestion = { id: string; label: string; sub?: string | null; tag?: string };

/**
 * A free-text search box that also lists names: clicking it opens every name, typing narrows the
 * list (the matched letters in bold), and picking one puts it in the box. ↑ / ↓ / Enter / Esc work.
 * The names come from `options` (already loaded) or from `load(q)` (asked from the server as you type).
 */
export function SuggestSearch({
  value,
  onChange,
  options,
  load,
  placeholder = "Search…",
  ariaLabel,
  noun = "names",
  className = "",
  onPick,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Handles a picked name itself (return true); otherwise the name is put in the box. */
  onPick?: (o: Suggestion) => boolean | void;
  options?: Suggestion[];
  load?: (q: string) => Promise<Suggestion[]>;
  placeholder?: string;
  ariaLabel: string;
  /** "vendors" → "No matching vendors". */
  noun?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [remote, setRemote] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const q = value.trim().toLowerCase();

  // names from the server, a moment after typing stops
  useEffect(() => {
    if (!load || !open) return;
    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(() => {
      load(value.trim())
        .then((r) => !cancelled && setRemote(r))
        .catch(() => !cancelled && setRemote([]))
        .finally(() => !cancelled && setLoading(false));
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [load, open, value]);

  const matches = useMemo(() => {
    if (load) return remote;
    const seen = new Set<string>();
    const all = (options ?? []).filter((o) => (seen.has(o.id) ? false : (seen.add(o.id), true)));
    if (!q) return all;
    const hit = all.filter((o) => o.label.toLowerCase().includes(q) || (o.sub ?? "").toLowerCase().includes(q));
    // names that start with the typed letters first
    return hit.sort((a, b) => Number(!a.label.toLowerCase().startsWith(q)) - Number(!b.label.toLowerCase().startsWith(q)));
  }, [load, remote, options, q]);
  const shown = matches.slice(0, 200);

  // a click outside closes the list
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // keep the highlighted name in view (the list only — never the page)
  useEffect(() => {
    const ul = list.current;
    const li = active >= 0 ? (ul?.children[active] as HTMLElement | undefined) : undefined;
    if (!open || !ul || !li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight) ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight;
  }, [open, active]);

  const pick = (o: Suggestion) => {
    if (!onPick?.(o)) onChange(o.label);
    setOpen(false);
    setActive(-1);
  };

  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      if (shown.length) setActive((a) => (e.key === "ArrowDown" ? (a + 1) % shown.length : a <= 0 ? shown.length - 1 : a - 1));
    } else if (e.key === "Enter") {
      if (open && active >= 0 && shown[active]) {
        e.preventDefault();
        pick(shown[active]);
      } else setOpen(false);
    } else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
    }
  };

  /** "ali" in "Ali Khan" → Ali bold. */
  const mark = (text: string) => {
    const i = q ? text.toLowerCase().indexOf(q) : -1;
    if (i < 0) return text;
    return (
      <>
        {text.slice(0, i)}
        <b className="font-bold text-slate-900">{text.slice(i, i + q.length)}</b>
        {text.slice(i + q.length)}
      </>
    );
  };

  const listId = `sg-${ariaLabel.toLowerCase().replace(/\W+/g, "-")}-list`;
  return (
    <div ref={box} className={`relative min-w-0 ${className}`}>
      <label className={`flex items-center gap-2.5 px-3 ${CONTROL} ${open ? "border-sky-400 ring-2 ring-sky-100" : ""}`}>
        <Search size={17} className="flex-shrink-0 text-slate-500" />
        <input
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={onKey}
          className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
        />
        {value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              onChange("");
              setOpen(true);
            }}
            className="text-slate-400 hover:text-slate-600"
          >
            <X size={16} />
          </button>
        )}
      </label>
      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-72 min-w-[14rem] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
        >
          {shown.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-500">{loading ? "Searching…" : q ? `No matching ${noun}` : `No ${noun} yet`}</li>
          )}
          {shown.map((o, i) => (
            <li
              key={o.id}
              role="option"
              aria-selected={o.label === value}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm ${i === active ? "bg-sky-50" : ""}`}
            >
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-500 text-[10px] font-bold uppercase text-white">
                {o.label.slice(0, 2)}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate ${o.label === value ? "font-semibold text-sky-700" : "text-slate-700"}`}>{mark(o.label)}</span>
                {o.sub && <span className="block truncate text-xs text-slate-400">{mark(o.sub)}</span>}
              </span>
              {o.tag && <span className="flex-shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">{o.tag}</span>}
              {o.label === value && <Check size={16} className="flex-shrink-0 text-sky-600" />}
            </li>
          ))}
          {matches.length > shown.length && <li className="px-3 py-1.5 text-xs text-slate-400">Type to narrow down {matches.length - shown.length} more…</li>}
        </ul>
      )}
    </div>
  );
}
