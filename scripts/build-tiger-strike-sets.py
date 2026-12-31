"""
Builds Tiger Strike's two image sets, so the game fits in a phone's graphics memory.

The GPU keeps every frame uncompressed (width x height x 4 bytes). For each creature this cuts the empty
space around every frame, shrinks it to what the set needs, keeps every 2nd frame of the big ones and packs
the frames into ONE sheet:

  public/symbols/tigerStrike/sets/<phone|desktop>/<name>.webp   the sheets
  src/games/TigerStrike/art/<phone|desktop>.json                where each frame is (pixi/art.ts reads it)

The source frames (public/symbols/tigerStrike/<folder>/frame_0000.webp ...) are only read, never changed.

Usage, from frontEnd/ (needs Python with Pillow and numpy), after changing any creature's art, `size` or frame count:
  python scripts/build-tiger-strike-sets.py            builds both sets
  python scripts/build-tiger-strike-sets.py report     only prints the sizes
  python scripts/build-tiger-strike-sets.py only=wave,background2   builds just these, keeps the rest
"""
import hashlib, io, json, os, random, re, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageChops, ImageFilter, ImageStat

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
ART = os.path.join(ROOT, "public", "symbols", "tigerStrike")
CODE = os.path.join(ROOT, "src", "games", "TigerStrike")
PAD = 2  # empty px between frames on a sheet
ALPHA = 8  # alpha up to this counts as empty
BIG_AREA = 100_000  # source px: frames bigger than this keep every 2nd one
MAX_SHEET = 4096

SETS = {
    # canvas: px drawn per design px (1920x1080). sharp: stored px per px drawn. cap: longest side of a
    # frame. visitor_cap: the same for creatures loaded one at a time (rareGroup).
    "phone": dict(canvas=2 / 3, sharp=0.78, cap=290, visitor_cap=430, bg=(1200, 675), gun_step=3),
    "desktop": dict(canvas=1, sharp=0.73, cap=400, visitor_cap=560, bg=None, gun_step=2),
}
GUN_HEAD_FRAMES = 36
GUN_HEAD_SCALE = 0.6 * 1.1  # GUN_SCALE x HEAD_SCALE
GUN_BASE_SCALE = 0.6 * 1.5  # GUN_SCALE x BASE_SCALE
BULLET_SCALE = 0.05
# The soft glow behind some creatures (species.ts glowColor), blurred here instead of live in the game: the
# live blur needed over 100 MB of graphics memory. All in design px.
GLOW_SIGMA = 19.4
GLOW_GROW = 1.01  # drawn this much bigger than the creature
GLOW_DETAIL = 0.13  # stored px per design px: a blur has no fine detail
# The backgrounds of the rounds after the first: bg2.png / bg3.png when there is one, else bg.png turned
# around with its colours moved (hue in degrees, saturation, brightness).
ROUND_BACKGROUNDS = {
    "background2": ("bg2.png", Image.Transpose.FLIP_LEFT_RIGHT, 48, 1.05, 0.95),
    "background3": ("bg3.png", Image.Transpose.ROTATE_180, 112, 0.8, 0.95),
}
# The wave that washes over the screen between rounds, moving left. In design px: wider than the screen
# (1920), so for a moment it hides everything while the background changes.
WAVE_SIZE = (2800, 1080)
WAVE_SCALE = {"phone": 0.4, "desktop": 0.6}


def round_background(file, turn, hue, saturation, brightness):
    if os.path.exists(os.path.join(ART, file)):
        return Image.open(os.path.join(ART, file)).convert("RGB")
    image = Image.open(os.path.join(ART, "bg.png")).convert("RGB").transpose(turn)
    h, s, v = image.convert("HSV").split()
    h = h.point(lambda x: (x + round(hue * 256 / 360)) % 256)
    s = s.point(lambda x: min(255, round(x * saturation)))
    v = v.point(lambda x: round(x * brightness))
    return Image.merge("HSV", (h, s, v)).convert("RGB")


def wave_picture():
    """Foam and water: thick white puffs along the front (left), solid water behind them, and a tail (right)
    that breaks up into bubbles. Drawn at the desktop set's size."""
    k = WAVE_SCALE["desktop"]
    w, h = round(WAVE_SIZE[0] * k), round(WAVE_SIZE[1] * k)
    rnd, nrnd = random.Random(7), np.random.default_rng(7)

    def noise(cell):
        small = nrnd.random((max(2, h // cell + 2), max(2, w // cell + 2))) * 255
        return np.asarray(Image.fromarray(small.astype("uint8")).resize((w, h), Image.BICUBIC), dtype=float) / 255

    n = 0.5 * noise(90) + 0.3 * noise(34) + 0.2 * noise(12)
    x = np.arange(w)[None, :] / k
    lobes = [(rnd.uniform(0.7, 1.1) * 150, (i + 0.5) * WAVE_SIZE[1] / 5 + rnd.uniform(-25, 25)) for i in range(5)]
    ys = np.arange(h) / k
    front = 230 - np.max([size * np.sqrt(np.clip(1 - ((ys - at) / 118) ** 2, 0, 1)) for size, at in lobes], axis=0)

    solid = np.clip((x - front[:, None] - 30) / 60, 0, 1)
    tail = np.clip((WAVE_SIZE[0] - 60 - x) / 620, 0, 1)
    alpha = solid * np.clip((tail * 1.9 - n) / 0.16, 0, 1)
    deep, light = np.array([52, 128, 214.0]), np.array([196, 232, 255.0])
    mix = np.clip((n - 0.3) * 2.0 + 0.35 * np.exp(-(x - front[:, None]) / 420), 0, 1)[..., None]
    rgb = deep * (1 - mix) + light * mix
    image = Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype("uint8"), "RGBA")

    size = 128
    yy, xx = np.mgrid[0:size, 0:size] / (size / 2) - 1
    d = np.hypot(xx, yy)
    lit = np.clip(1 - np.hypot(xx + 0.3, yy + 0.35) / 1.35, 0, 1)[..., None] ** 0.7
    puff = np.array([112, 178, 240.0]) * (1 - lit) + np.array([255, 255, 255.0]) * lit
    puff = Image.fromarray(np.dstack([puff, np.clip((1 - d) / 0.25, 0, 1) * 255]).astype("uint8"), "RGBA")

    def dab(cx, cy, radius, strength):
        px = max(2, round(radius * 2 * k))
        dot = puff.resize((px, px), Image.LANCZOS)
        dot.putalpha(dot.getchannel("A").point(lambda a: round(a * strength)))
        spot = (round(cx * k - px / 2), round(cy * k - px / 2))
        full = Image.new("RGBA", (px, px))
        full.paste(image.crop((spot[0], spot[1], spot[0] + px, spot[1] + px)))
        image.paste(Image.alpha_composite(full, dot), spot)

    for _ in range(1500):  # froth all over, smaller and thinner towards the tail
        t = rnd.random()
        dab(260 + t * (WAVE_SIZE[0] - 330), rnd.uniform(-10, WAVE_SIZE[1] + 10), rnd.uniform(5, 30) * (1.15 - 0.65 * t), rnd.uniform(0.25, 0.7))
    for i in range(900):  # the thick front, painted back to front
        back = (1 - i / 900) ** 1.3 * 330
        cy = rnd.uniform(-20, WAVE_SIZE[1] + 20)
        edge = front[min(h - 1, max(0, round(cy * k)))]
        dab(edge + 34 + back + rnd.uniform(0, 40), cy, rnd.uniform(16, 46), rnd.uniform(0.6, 0.95))
    for _ in range(170):  # drops thrown ahead of it, and bubbles left behind
        cy = rnd.uniform(0, WAVE_SIZE[1])
        ahead = rnd.random() < 0.4
        cx = front[min(h - 1, round(cy * k))] - rnd.uniform(0, 70) if ahead else WAVE_SIZE[0] - rnd.uniform(10, 420)
        dab(max(12, cx), cy, rnd.uniform(3, 10), rnd.uniform(0.6, 0.95))
    return image


def species():
    text = open(os.path.join(CODE, "pixi", "species.ts"), encoding="utf8").read()
    out = []
    for block in re.split(r"\n  \{\n", text[text.index("export const SPECIES") :])[1:]:
        if re.search(r'^    art: "', block, re.M):  # draws another one's sheet
            continue
        get = lambda key: re.search(rf"^    {key}: ([\d.]+)", block, re.M).group(1)
        folder = re.search(r'folder: "([^"]+)"', block).group(1)
        rare = bool(re.search(r"\.\.\.RARITY\.(tiger|crab)\b", block))
        glow = bool(re.search(r"^    glowColor: ", block, re.M))
        out.append((folder, int(re.search(r"frameCount: (\d+)", block).group(1)), float(get("size")), rare, glow))
    return out


def load(folder, i):
    return Image.open(os.path.join(ART, folder, f"frame_{i:04d}.webp")).convert("RGBA")


def gun_base():
    """The gun mount's GIF: its frames up to where it looks like the first one again (a clean loop)."""
    gif = Image.open(os.path.join(ART, "bottomGun.gif"))
    frames, ms = [], []
    for i in range(gif.n_frames):
        gif.seek(i)
        frames.append(gif.convert("RGBA"))
        ms.append(gif.info.get("duration") or 33)
    diff = lambda a, b: sum(ImageStat.Stat(ImageChops.difference(a.convert("RGB"), b.convert("RGB"))).mean)
    loop = min(range(40, 100), key=lambda n: diff(frames[0], frames[n]) + diff(frames[1], frames[n + 1]))
    return frames[:loop], 1000 / (sum(ms) / len(ms)), round(diff(frames[0], frames[loop]), 1)


def shrink(image, scale):
    """One frame cut to its visible part and shrunk: the picture, and where it sits in the full frame."""
    box = image.getchannel("A").point(lambda v: 255 if v > ALPHA else 0).getbbox() or (0, 0, 1, 1)
    w, h = max(1, round((box[2] - box[0]) * scale)), max(1, round((box[3] - box[1]) * scale))
    # premultiplied while resizing: no dark or light fringe from the hidden colours
    small = image.crop(box).convert("RGBa").resize((w, h), Image.LANCZOS).convert("RGBA")
    return small, box[0], box[1]


def pack(sizes):
    """Shelf packing at the sheet width that wastes least."""
    order = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0]))
    best = None
    widest = max(w for w, _ in sizes) + PAD
    total = sum((w + PAD) * (h + PAD) for w, h in sizes)
    for width in range(widest, min(MAX_SHEET, max(widest, int(total**0.5 * 2.2))) + 1, 4):
        x = y = row = right = 0
        at = [None] * len(sizes)
        for i in order:
            w, h = sizes[i][0] + PAD, sizes[i][1] + PAD
            if x + w > width:
                x, y, row = 0, y + row, 0
            at[i] = (x, y)
            x, row, right = x + w, max(row, h), max(right, x + w)
        if y + row <= MAX_SHEET and (best is None or right * (y + row) < best[0]):
            best = (right * (y + row), right, y + row, at)
    if best is None:
        raise SystemExit("a sheet doesn't fit: lower `cap`")
    return best[1:]


def sheet(frames, scale, quality=86):
    full = frames[0].size
    parts = [shrink(f, scale) for f in frames]
    width, height, at = pack([p[0].size for p in parts])
    image = Image.new("RGBA", (width, height))
    spots = []
    for (small, ox, oy), (x, y) in zip(parts, at):
        image.paste(small, (x, y))
        spots.append([x, y, small.width, small.height, ox, oy])
    data = io.BytesIO()
    image.save(data, "WEBP", quality=quality, alpha_quality=90, method=5)
    return data.getvalue(), dict(scale=round(scale, 5), size=list(full), sheet=[width, height], frames=spots)


def glow_sheet(frames, size):
    """The blurred copies of a creature's frames (its glow, before the tint), cut off at the frame's edge."""
    full = frames[0].size
    scale = GLOW_DETAIL * size
    w, h = round(full[0] * scale), round(full[1] * scale)
    gw, gh = round(w * GLOW_GROW), round(h * GLOW_GROW)
    small = []
    for f in frames:
        image = Image.new("RGBa", (w, h))
        image.paste(f.convert("RGBa").resize((gw, gh), Image.LANCZOS), ((w - gw) // 2, (h - gh) // 2))
        small.append(image.filter(ImageFilter.GaussianBlur(GLOW_SIGMA * GLOW_DETAIL)).convert("RGBA"))
    width, height, at = pack([(w, h)] * len(small))
    image = Image.new("RGBA", (width, height))
    for s, spot in zip(small, at):
        image.paste(s, spot)
    data = io.BytesIO()
    image.save(data, "WEBP", quality=90, alpha_quality=100, method=5)
    spots = [[x, y, w, h, 0, 0] for x, y in at]
    return data.getvalue(), dict(scale=round(w / full[0], 5), size=list(full), sheet=[width, height], frames=spots)


def build(name, write, only=None):
    s = SETS[name]
    jobs = {}
    for folder, count, size, rare, glow in species():
        def one(folder=folder, count=count, size=size, rare=rare):
            first = load(folder, 0)
            step = 2 if count > 20 and first.width * first.height > BIG_AREA else 1
            cap = s["visitor_cap"] if rare else s["cap"]
            scale = min(1, size * s["canvas"] * s["sharp"], cap / max(first.size))
            frames = [load(folder, i) for i in range(0, count, step)]
            data, info = sheet(frames, scale)
            return data, dict(info, speed=round(len(frames) / count, 5)), rare
        jobs[folder] = one
        if glow:
            def halo(folder=folder, count=count, size=size, rare=rare):
                first = load(folder, 0)
                step = 2 if count > 20 and first.width * first.height > BIG_AREA else 1  # as in one()
                data, info = glow_sheet([load(folder, i) for i in range(0, count, step)], size)
                return data, dict(info, speed=1), rare
            jobs[folder + "Glow"] = halo

    def head():
        data, info = sheet([load("gun", i) for i in range(GUN_HEAD_FRAMES)], min(1, GUN_HEAD_SCALE * s["canvas"]))
        return data, dict(info, speed=1), False

    def base():
        frames, fps, seam = gun_base()
        frames = frames[:: s["gun_step"]]
        data, info = sheet(frames, GUN_BASE_SCALE * s["canvas"])
        print(f"  gun base loop: {len(frames)} frames, seam difference {seam}")
        return data, dict(info, speed=1, fps=round(fps / s["gun_step"], 3)), False

    def bullet():
        image = Image.open(os.path.join(ART, "bullet.png")).convert("RGBA")
        data, info = sheet([image], BULLET_SCALE * 1.5)
        return data, dict(info, speed=1), False

    def background(image=None):
        image = image or Image.open(os.path.join(ART, "bg.png")).convert("RGB")
        full = image.size
        if s["bg"]:
            image = image.resize(s["bg"], Image.LANCZOS)
        data = io.BytesIO()
        image.save(data, "WEBP", quality=88, method=5)
        frame = [0, 0, image.width, image.height, 0, 0]
        return data.getvalue(), dict(scale=image.width / full[0], size=list(full), sheet=list(image.size), frames=[frame], speed=1), False

    def wave():
        data, info = sheet([wave_picture()], WAVE_SCALE[name] / WAVE_SCALE["desktop"], quality=80)
        return data, dict(info, speed=1), False

    jobs.update({"gunHead": head, "gunBase": base, "bullet": bullet, "background": background, "wave": wave})
    for key, look in ROUND_BACKGROUNDS.items():
        jobs[key] = lambda look=look: background(round_background(*look))
    if only:
        jobs = {key: job for key, job in jobs.items() if key in only}
    with ThreadPoolExecutor(4) as pool:
        done = dict(zip(jobs, pool.map(lambda job: job(), jobs.values())))

    out = os.path.join(ART, "sets", name)
    if write:
        os.makedirs(out, exist_ok=True)
    index = os.path.join(CODE, "art", name + ".json")
    manifest, always, visitors, files = json.load(open(index, encoding="utf8")) if only else {}, 0, {}, 0
    for key, (data, info, rare) in done.items():
        manifest[key] = dict(info, v=hashlib.md5(data).hexdigest()[:8])
        mb = info["sheet"][0] * info["sheet"][1] * 4 / 1048576
        files += len(data)
        if rare:
            visitors[key] = mb
        else:
            always += mb
        used = sum((f[2] + PAD) * (f[3] + PAD) for f in info["frames"]) * 4 / 1048576
        print(f"  {key:11} x{info['scale']:<8} {len(info['frames']):3} frames  sheet {info['sheet'][0]}x{info['sheet'][1]}  {mb:5.1f} MB ({used / mb:.0%} used)  file {len(data) / 1024:.0f} KB")
        if write:
            open(os.path.join(out, key + ".webp"), "wb").write(data)
    if write:
        with open(index, "w", encoding="utf8", newline="\n") as f:
            json.dump(manifest, f, separators=(",", ":"))
    if only:
        return
    one = max(v for k, v in visitors.items() if k.startswith("tiger")) + max(v for k, v in visitors.items() if k.startswith("crab"))
    print(f"{name}: always {always:.1f} MB, all visitors {sum(visitors.values()):.1f} MB, one tiger + one crab {one:.1f} MB; files {files / 1048576:.1f} MB")


if __name__ == "__main__":
    write = "report" not in sys.argv
    only = next((a[5:].split(",") for a in sys.argv if a.startswith("only=")), None)
    for name in SETS:
        if only or len(sys.argv) < 2 or not write or name in sys.argv:
            build(name, write, only)
