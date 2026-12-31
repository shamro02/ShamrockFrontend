import { useEffect, useRef, useState } from "react";
import Swal from "sweetalert2";
import { ImageIcon, Upload, RotateCcw, X, Info, ChevronRight } from "lucide-react";
import { adminApi, type HomeBackgroundInfo } from "./adminApi";
import { homeBackgroundUrl } from "../api/homeBackgroundApi";
import { HOME_IMAGES } from "../pages/homepages/shared/images";

const swalStyle = {
  background: "#ffffff",
  color: "#1e293b",
  confirmButtonColor: "#6366f1",
  cancelButtonColor: "#000",
};

/* the upload rules — the server checks the same (backend homeBackgroundController) */
const MAX_BYTES = 1024 * 1024;
const MIN_W = 1280;
const MIN_H = 720;
const RECOMMENDED = "1920 × 1080";

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MB` : `${Math.round(bytes / 1024)} KB`);

/** Opens the picked file as an image: its size, or null if the browser can't read it as one. */
function readImageSize(url: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** true if the file's own bytes say WebP (RIFF….WEBP) — not just its name */
async function isWebp(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const text = String.fromCharCode(...head);
  return text.startsWith("RIFF") && text.slice(8, 12) === "WEBP";
}

interface Picked {
  file: File;
  url: string;
  width: number;
  height: number;
  /** not 16:9 — allowed, but parts may be cut off */
  warning: string | null;
}

/**
 * Super Admin → Overview: the "Home page background" card. Shows the picture the home page uses now,
 * and uploads a new one (WebP, ≤ 1 MB, landscape, ≥ 1280×720 — 1920×1080 recommended). After the
 * upload every player gets it on their next visit to the home page. "Reset to default" goes back to
 * the built-in picture.
 */
export function HomeBackgroundPanel() {
  const [info, setInfo] = useState<HomeBackgroundInfo | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    adminApi
      .getHomeBackground()
      .then(setInfo)
      .catch(() => setLoadError(true));
  }, []);

  // free the picked file's preview when it's replaced / dropped
  useEffect(() => () => {
    if (picked) URL.revokeObjectURL(picked.url);
  }, [picked]);

  const toast = (title: string) =>
    void Swal.fire({ toast: true, position: "top-end", icon: "success", title, showConfirmButton: false, timer: 2000 });

  const onPick = async (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = ""; // picking the same file again still fires
    // no file chosen (the file window was closed): nothing changes — the same picture stays
    if (!file) return;
    setPickError(null);
    // a file that fails the checks below also leaves the preview as it was (only a good one replaces it)
    if (!(await isWebp(file))) return setPickError("Only WebP images can be uploaded.");
    if (file.size > MAX_BYTES) return setPickError(`This image is ${kb(file.size)} — the limit is 1 MB.`);
    const url = URL.createObjectURL(file);
    const size = await readImageSize(url);
    const fail = (msg: string) => {
      URL.revokeObjectURL(url);
      setPickError(msg);
    };
    if (!size) return fail("This file couldn't be opened as an image.");
    if (size.width <= size.height) return fail(`This image is ${size.width} × ${size.height} — it must be landscape (wider than tall).`);
    if (size.width < MIN_W || size.height < MIN_H)
      return fail(`This image is ${size.width} × ${size.height} — it must be at least ${MIN_W} × ${MIN_H} (${RECOMMENDED} recommended).`);
    const ratio = size.width / size.height;
    const warning =
      Math.abs(ratio - 16 / 9) > 0.03
        ? `This image is ${size.width} × ${size.height}, not 16:9 — its edges may be cut off on some screens.`
        : null;
    setPicked({ file, url, width: size.width, height: size.height, warning });
  };

  const upload = async () => {
    if (!picked || busy) return;
    setBusy(true);
    try {
      const saved = await adminApi.uploadHomeBackground(picked.file);
      setInfo(saved);
      setPicked(null);
      toast("Home page background updated");
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      void Swal.fire({ title: "Couldn't upload", text: msg ?? "Please try again.", icon: "error", ...swalStyle });
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (busy) return;
    const confirm = await Swal.fire({
      title: "Back to the default background?",
      text: "The uploaded picture is removed and the home page shows its built-in background again.",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Reset",
      ...swalStyle,
    });
    if (!confirm.isConfirmed) return;
    setBusy(true);
    try {
      setInfo(await adminApi.removeHomeBackground());
      toast("Default background restored");
    } catch {
      void Swal.fire({ title: "Couldn't reset", text: "Please try again.", icon: "error", ...swalStyle });
    } finally {
      setBusy(false);
    }
  };

  const liveUrl = info?.uploaded && info.version ? homeBackgroundUrl(info.version) : HOME_IMAGES.backgroundBody;
  const previewUrl = picked?.url ?? liveUrl;

  const choose = () => inputRef.current?.click();

  return (
    // h-full: beside the Wagered chart (wide screens) it takes the chart's height, never more
    <section className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
      {/* the title bar: dark gray, like the Overview's other cards */}
      <div className="flex flex-shrink-0 items-center gap-3 bg-gradient-to-r from-[#0b1f3c] via-[#132f58] to-[#1c4078] px-3 py-2.5 text-white sm:h-[60px] sm:px-4 sm:py-0">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-white/10 text-sky-300 ring-1 ring-white/10">
          <ImageIcon size={19} />
        </span>
        <div className="min-w-0 leading-tight">
          <h2 className="truncate text-base font-bold leading-tight text-white sm:text-lg">Home page background</h2>
          <p className={`truncate text-[13px] ${loadError ? "text-rose-300" : "text-slate-300"}`}>
            {loadError
              ? "Couldn't load"
              : !info
                ? "Loading…"
                : info.uploaded
                  ? `Custom picture — ${info.width} × ${info.height}, ${kb(info.size)}`
                  : "Default picture (built in)"}
          </p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-center gap-3 p-3 sm:p-4">
        {/* the preview and the requirements side by side (any width — the card never grows taller) */}
        <div className="grid grid-cols-2 items-center gap-3 sm:grid-cols-[minmax(0,300px)_minmax(0,1fr)] xl:grid-cols-2">
          {/* preview: what the home page shows now — or the picked picture before it's uploaded. Click it
              to choose a new picture; closing the file window without choosing one changes nothing
              (the same picture stays). */}
          <button
            type="button"
            onClick={choose}
            disabled={busy || !info}
            title="Click to choose a new background image"
            aria-label="Choose a new home page background image"
            className="group relative block aspect-video w-full cursor-pointer overflow-hidden rounded-lg bg-slate-900 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed"
          >
            <img src={previewUrl} alt="Home page background preview" className="h-full w-full object-cover" />
            {/* on hover: a hint that the picture is clickable */}
            <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/45 group-hover:opacity-100 group-focus-visible:bg-black/45 group-focus-visible:opacity-100">
              <Upload size={20} className="text-white" />
            </span>
            <span
              className={`absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white shadow sm:left-2 sm:top-2 sm:text-[11px] ${
                picked ? "bg-amber-500" : "bg-emerald-600"
              }`}
            >
              {picked ? "Not uploaded yet" : "Live now"}
            </span>
          </button>

          {/* the requirements — the full rules are checked when a picture is picked */}
          <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-slate-800 sm:text-[13px]">
              <Info size={15} className="flex-shrink-0 text-slate-600" />
              Requirements
            </div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] leading-snug text-slate-700 sm:text-xs">
              <li>
                <b>WebP</b> only, max <b>1 MB</b>
              </li>
              <li>
                <b>{RECOMMENDED}</b> (16:9)
              </li>
              <li>
                Min {MIN_W} × {MIN_H}
              </li>
              <li>Keep key content centred</li>
            </ul>
          </div>
        </div>

        {/* one short line under the row: the picked file, or why it can't be used */}
        {(pickError || picked) && (
          <p
            className={`truncate rounded-md px-2.5 py-1 text-[11px] sm:text-xs ${
              pickError ? "bg-rose-50 text-rose-600" : picked?.warning ? "bg-amber-50 text-amber-700" : "text-slate-500"
            }`}
            title={pickError ?? picked?.warning ?? undefined}
          >
            {pickError ?? picked?.warning ?? `${picked!.file.name} · ${picked!.width} × ${picked!.height} · ${kb(picked!.file.size)}`}
          </p>
        )}

        {/* the buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {picked ? (
            <>
              <button
                type="button"
                onClick={() => setPicked(null)}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                <X size={14} /> Cancel
              </button>
              <button
                type="button"
                onClick={() => void upload()}
                disabled={busy}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Upload size={14} /> {busy ? "Uploading…" : "Upload"}
              </button>
            </>
          ) : (
            <>
              {info?.uploaded && (
                <button
                  type="button"
                  onClick={() => void reset()}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-[13px] font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw size={14} /> Reset to default
                </button>
              )}
              <button
                type="button"
                onClick={choose}
                disabled={busy || !info}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-[13px] font-semibold text-sky-700 transition hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Change picture <ChevronRight size={16} />
              </button>
            </>
          )}
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/webp,.webp"
        className="hidden"
        onChange={(e) => void onPick(e.target.files?.[0])}
      />
    </section>
  );
}
