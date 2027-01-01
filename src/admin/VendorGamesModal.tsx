import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Save, SlidersHorizontal, X } from "lucide-react";
import { playableGames } from "../games/registry";
import { GAME_THUMBNAILS } from "../games/thumbnails";
import { adminApi, type Vendor } from "./adminApi";
import { useDashboard } from "./dashboardContext";
import { getVendorRtpOverview } from "../games/shared/serverRtpConfig";
import { useDisabledGames } from "../api/lobbyApi";

/** Every game a Vendor can be given: the lobby's playable games plus Tiger Strike (not in the
 * registry list — it has its own route). */
const GAMES: { slug: string; name: string }[] = [
  ...playableGames.map((g) => ({ slug: g.slug, name: g.name })),
  ...(playableGames.some((g) => g.slug === "tiger-strike") ? [] : [{ slug: "tiger-strike", name: "Tiger Strike" }]),
];

/** Each game's RTP page (admin dashboard) and the RTP config it plays on. */
const RTP_PAGE: Record<string, { path: string; configId: string }> = {
  "buffalo-777": { path: "buffalo-rtp", configId: "buffalo-777" },
  "tiger-strike": { path: "tiger-strike", configId: "tiger-strike" },
  "sizzling-7s": { path: "sizzling-rtp", configId: "sizzling-7s" },
  "life-of-luxury": { path: "life-of-luxury-rtp", configId: "life-of-luxury" },
  "the-finer-thing": { path: "the-finer-thing-rtp", configId: "the-finer-thing" },
  "president-45": { path: "president-47-rtp", configId: "president-45" },
  "crazy-7": { path: "crazy-7-rtp", configId: "crazy-7" },
  "gold-bar-7s": { path: "gold-bar-7s-rtp", configId: "gold-bar-7s" },
  "fortune-luck": { path: "fortune-luck-rtp", configId: "fortune-luck" },
  "pancncks-gold": { path: "pancncks-gold-rtp", configId: "pancncks-gold" },
  "shamrock-spin": { path: "shamrock-rtp", configId: "shamrock-spin" },
  "crazy-777": { path: "crazy777-rtp", configId: "crazy-777" },
  "5x-rewind": { path: "5x-rewind-rtp", configId: "5x-rewind" },
  "cash-machine": { path: "cash-machine-rtp", configId: "cash-machine" },
  "crystal-clover": { path: "crystal-clover-rtp", configId: "crystal-clover" },
  "fruity-777": { path: "fruity-777-rtp", configId: "fruity-777" },
  "gems-deluxe": { path: "gems-deluxe-rtp", configId: "gems-deluxe" },
  "mega-10x-pay": { path: "mega-10x-pay-rtp", configId: "mega-10x-pay" },
  "rubber-duck": { path: "rubber-duck-rtp", configId: "rubber-duck" },
  "vegas-hits": { path: "vegas-hits-rtp", configId: "vegas-hits" },
  "top-dollar": { path: "top-dollar-rtp", configId: "top-dollar" },
  "zeus-vs-hades": { path: "zeus-vs-hades-rtp", configId: "zeus-vs-hades" },
  "gem-temple": { path: "gem-temple-rtp", configId: "gem-temple" },
  "golden-dragon": { path: "golden-dragon-rtp", configId: "golden-dragon" },
  "hot-7": { path: "hot-7-rtp", configId: "hot-7" },
  "milky-moolah": { path: "milky-moolah-rtp", configId: "milky-moolah" },
  "luck-shamrock": { path: "luck-shamrock-rtp", configId: "luck-shamrock" },
  "lucky-777": { path: "lucky-777-rtp", configId: "lucky-777" },
  "hexa-keno": { path: "hexa-keno-rtp", configId: "keno" },
  "super-keno-balls": { path: "super-keno-balls-rtp", configId: "keno" },
  "supernova-keno": { path: "supernova-keno-rtp", configId: "keno" },
  "ultimate-keno": { path: "ultimate-keno-rtp", configId: "ultimate-keno" },
};

/** The admin page a game's RTP is set on — with ?vendor= to open it on that Vendor. */
export function vendorRtpLink(base: string, slug: string, vendorId: string): string | null {
  const page = RTP_PAGE[slug];
  return page ? `${base}/${page.path}?vendor=${vendorId}` : null;
}

export function gameName(slug: string): string {
  return GAMES.find((g) => g.slug === slug)?.name ?? slug;
}

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

/**
 * Vendors → "Games" (admin only): which games this Vendor's players get — all on by default — and,
 * per game, whether the Vendor plays the default RTP or its own, with a link to that game's RTP
 * page opened on this Vendor.
 */
export function VendorGamesModal({ vendor, onClose }: { vendor: Vendor; onClose: () => void }) {
  const { base } = useDashboard();
  const [blocked, setBlocked] = useState<Set<string> | null>(null);
  const [own, setOwn] = useState<Map<string, { useAlt: boolean; targetRtpPercent: number | null }>>(new Map());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Games the Super Admin switched off site-wide aren't listed: no Vendor's players get them anyway. The
  // Vendor's stored choice for them is kept (saving sends it back unchanged), so switching one back on
  // restores it.
  const disabled = useDisabledGames();
  const games = useMemo(() => GAMES.filter((g) => !disabled.includes(g.slug)), [disabled]);

  useEffect(() => {
    adminApi
      .getVendorGames(vendor._id)
      .then((list) => setBlocked(new Set(list)))
      .catch((err) => setError(apiError(err, "Couldn't load the vendor's games.")));
    getVendorRtpOverview(vendor._id)
      .then((games) => setOwn(new Map(games.map((g) => [g.gameId, g]))))
      .catch(() => setOwn(new Map()));
  }, [vendor._id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const allowedCount = useMemo(() => (blocked ? games.filter((g) => !blocked.has(g.slug)).length : 0), [blocked, games]);

  const toggle = (slug: string) => {
    setSaved(false);
    setBlocked((cur) => {
      if (!cur) return cur;
      const next = new Set(cur);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };
  const setAll = (on: boolean) => {
    setSaved(false);
    setBlocked((cur) => {
      const hidden = [...(cur ?? [])].filter((slug) => !games.some((g) => g.slug === slug));
      return new Set(on ? hidden : [...hidden, ...games.map((g) => g.slug)]);
    });
  };

  const save = async () => {
    if (!blocked || saving) return;
    setSaving(true);
    setError(null);
    try {
      setBlocked(new Set(await adminApi.setVendorGames(vendor._id, [...blocked])));
      setSaved(true);
    } catch (err) {
      setError(apiError(err, "Couldn't save the games."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" className="flex max-h-[calc(100vh-2rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-800">Games &amp; RTP</h2>
            <p className="text-sm text-slate-500">
              Which games <span className="font-medium text-slate-700">{vendor.fullName ?? vendor.username}</span>'s players can play, and the RTP they get.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {!blocked && !error && <p className="py-6 text-center text-sm text-slate-500">Loading…</p>}
          {blocked && (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-600">
                  <b>{allowedCount}</b> of {games.length} games allowed
                </p>
                <div className="flex gap-3">
                  <button type="button" onClick={() => setAll(true)} className="text-xs font-medium text-indigo-600 hover:text-indigo-500">
                    Allow all
                  </button>
                  <button type="button" onClick={() => setAll(false)} className="text-xs font-medium text-indigo-600 hover:text-indigo-500">
                    Block all
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {games.map((g) => {
                  const on = !blocked.has(g.slug);
                  const page = RTP_PAGE[g.slug];
                  const rtp = page ? own.get(page.configId) : undefined;
                  const link = vendorRtpLink(base, g.slug, vendor._id);
                  return (
                    <div
                      key={g.slug}
                      className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${on ? "border-slate-200 bg-white" : "border-slate-200 bg-slate-50 opacity-70"}`}
                    >
                      {GAME_THUMBNAILS[g.slug] ? (
                        <img src={GAME_THUMBNAILS[g.slug]} alt="" className="h-10 w-10 flex-none rounded-lg object-cover" />
                      ) : (
                        <div className="h-10 w-10 flex-none rounded-lg bg-slate-200" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-800">{g.name}</div>
                        <div className="flex items-center gap-2 text-xs">
                          {rtp ? (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800">
                              Own RTP{rtp.targetRtpPercent !== null ? ` ${rtp.targetRtpPercent}%` : ""} · table {rtp.useAlt ? 2 : 1}
                            </span>
                          ) : (
                            <span className="text-slate-500">Default RTP</span>
                          )}
                          {link && (
                            <Link to={link} onClick={onClose} className="inline-flex items-center gap-0.5 font-medium text-indigo-600 hover:text-indigo-500">
                              <SlidersHorizontal size={12} />
                              Set RTP
                            </Link>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        aria-label={`${g.name} ${on ? "allowed" : "blocked"}`}
                        onClick={() => toggle(g.slug)}
                        className={`relative h-6 w-11 flex-none rounded-full transition-colors ${on ? "bg-emerald-500" : "bg-slate-300"}`}
                      >
                        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
                      </button>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Blocked games disappear from these players' lobby and can't be opened. New games are allowed for every vendor until you block
                them. "Set RTP" opens the game's RTP page on this vendor — its own RTP, table 1 / table 2 and toggle.
              </p>
            </>
          )}
        </div>

        <div className="border-t border-slate-200 bg-slate-50 px-5 py-3">
          {error && <p className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-emerald-700">{saved ? "Saved — players see the change on their next lobby load." : ""}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={!blocked || saving}
                className="flex items-center gap-1.5 rounded-lg bg-purple-600 px-5 py-2 text-sm font-medium text-white hover:bg-purple-500 disabled:opacity-50"
              >
                <Save size={16} />
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
