import { useEffect, useRef, useState } from "react";
import Swal from "sweetalert2";
import { ImageIcon, Upload, RotateCcw, X } from "lucide-react";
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

  return (
    <section className="h-full rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-500">
          <ImageIcon size={20} />
        </span>
        <div className="leading-tight">
          <h2 className="text-base font-semibold text-slate-800">Home page background</h2>
          <p className={`text-xs ${loadError ? "text-rose-600" : "text-slate-500"}`}>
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

      {/* one row, always side by side and the same height: the preview on the left, the
          recommendations on the right (40% / 60% of the width) */}
      <div className="mt-4 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-stretch gap-4">
        {/* preview: what the home page shows now — or the picked picture before it's uploaded. Click it
            to choose a new picture; closing the file window without choosing one changes nothing
            (the same picture stays). */}
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy || !info}
            title="Click to choose a new background image"
            aria-label="Choose a new home page background image"
            className="group relative block aspect-video h-full w-full cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed"
          >
            <img src={previewUrl} alt="Home page background preview" className="h-full w-full object-cover" />
            {/* on hover: a hint that the picture is clickable */}
            <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/45 group-hover:opacity-100 group-focus-visible:bg-black/45 group-focus-visible:opacity-100">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow">
                <Upload size={14} /> Click to choose an image
              </span>
            </span>
            <span
              className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow ${
                picked ? "bg-amber-500" : "bg-emerald-600"
              }`}
            >
              {picked ? "New — not uploaded yet" : "Live now"}
            </span>
          </button>
        </div>

        {/* the recommendations */}
        <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 text-xs text-slate-600">
          <p className="font-semibold text-slate-700">Recommended</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            <li>
              <b>WebP</b> images only
            </li>
            <li>
              <b>{RECOMMENDED}</b> pixels (16:9 landscape)
            </li>
            <li>
              At most <b>1 MB</b>
            </li>
            <li>
              At least {MIN_W} × {MIN_H}
            </li>
            <li>Keep the important part in the middle — the edges can be cut off on some screens</li>
          </ul>
        </div>
      </div>

      {/* the picked file's details, under the row (so the picture and the notice stay level) */}
      {picked && (
        <p className="mt-2 truncate text-xs text-slate-500">
          {picked.file.name} · {picked.width} × {picked.height} · {kb(picked.file.size)}
        </p>
      )}

      {pickError && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-600">{pickError}</p>}
      {picked?.warning && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">{picked.warning}</p>}

      <input
        ref={inputRef}
        type="file"
        accept="image/webp,.webp"
        className="hidden"
        onChange={(e) => void onPick(e.target.files?.[0])}
      />
      {(picked || info?.uploaded) && (
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {info?.uploaded && !picked && (
          <button
            type="button"
            onClick={() => void reset()}
            disabled={busy}
            className="mr-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw size={14} /> Reset to default
          </button>
        )}
        {/* (no separate "Choose image" button — clicking the picture chooses one) */}
        {picked && (
          <>
            <button
              type="button"
              onClick={() => setPicked(null)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            >
              <X size={14} /> Cancel
            </button>
            <button
              type="button"
              onClick={() => void upload()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Upload size={14} /> {busy ? "Uploading…" : "Upload"}
            </button>
          </>
        )}
      </div>
      )}
    </section>
  );
}
