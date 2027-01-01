import { ReactNode } from "react";
import { GAME_THUMBNAILS } from "../games/thumbnails";

interface AdminPageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Slugs of the game(s) this page controls — their thumbnails are shown beside the title. */
  gameSlugs?: string[];
  /** A slim banner card (the game RTP pages). */
  compact?: boolean;
}

export function AdminPageHeader({ title, description, actions, gameSlugs, compact = false }: AdminPageHeaderProps) {
  const thumbs = (gameSlugs ?? []).map((slug) => GAME_THUMBNAILS[slug]).filter(Boolean);
  if (compact)
    return (
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-slate-300/70 bg-white px-3 py-2.5 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
        {thumbs.length > 0 && (
          <div className="flex flex-shrink-0 gap-1.5">
            {thumbs.map((src) => (
              <img key={src} src={src} alt="" className="h-11 w-11 rounded-lg bg-slate-800 object-cover ring-1 ring-slate-200" />
            ))}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-bold leading-tight text-slate-900 sm:text-lg">{title}</h1>
          {description && <p className="mt-0.5 text-xs leading-snug text-slate-500">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    );
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="flex items-center gap-4">
        {thumbs.length > 0 && (
          <div className="flex flex-shrink-0 gap-2">
            {thumbs.map((src) => (
              <img
                key={src}
                src={src}
                alt=""
                className="h-16 w-16 rounded-xl border border-slate-200 bg-slate-800 object-cover shadow-sm"
              />
            ))}
          </div>
        )}
        <div>
          <h1 className="text-xl font-bold text-slate-800">{title}</h1>
          {description && <p className="mt-1 text-sm text-slate-400">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
