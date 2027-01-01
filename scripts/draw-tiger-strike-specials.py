"""
Draws the frames of Tiger Strike's special creatures (missile, whirlwind), and the fire whirl the last one turns into, into
public/symbols/tigerStrike/<name>/frame_0000.webp ... Then run scripts/build-tiger-strike-sets.py.

Usage, from frontEnd/ (needs Python with Pillow and numpy):  python scripts/draw-tiger-strike-specials.py [name ...]
"""
import functools, math, os, random, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "symbols", "tigerStrike"))
K = 3  # drawn this much bigger, then shrunk: smooth edges


def hills(rnd, columns, rows):
    """Smooth random hills (0-1), asked at any x, y."""
    grid = np.array([[rnd.random() for _ in range(columns)] for _ in range(rows)])

    def at(x, y):
        x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
        kx, ky = x - x0, y - y0
        kx, ky = kx * kx * (3 - 2 * kx), ky * ky * (3 - 2 * ky)
        g = lambda cx, cy: grid[cy % rows, cx % columns]
        return (g(x0, y0) * (1 - kx) + g(x0 + 1, y0) * kx) * (1 - ky) + (g(x0, y0 + 1) * (1 - kx) + g(x0 + 1, y0 + 1) * kx) * ky

    return at


def over(rgb, alpha, color, cover):
    """Paints `color` over the picture so far."""
    cover = np.clip(cover, 0, 1)
    out = alpha + cover * (1 - alpha)
    mix = (cover / np.maximum(out, 1e-6))[..., None]
    return rgb * (1 - mix) + np.asarray(color, dtype=float) * mix, out


def smooth(a, b, v):
    k = np.clip((v - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def missile(i, n):
    """A steel missile flying right, its engine burning."""
    w, h, mid = 400, 200, 100
    y, x = np.mgrid[0 : h * K, 0 : w * K].astype(float) / K
    rgb, alpha = np.zeros((h * K, w * K, 3)), np.zeros((h * K, w * K))

    # the engine's flame, different in every frame: white-hot at the engine, ragged and red at its end
    rnd = random.Random(500 + i)
    rough = hills(rnd, 32, 32)
    back = (112 - x) / rnd.uniform(94, 104)  # 0 at the engine, 1 at the tip
    wide = 21 * np.clip(1 - np.clip(back, 0, 1) ** 1.5, 0, 1) + 2
    n1 = 0.6 * rough(x / 13 + 3, y / 8 + 3) + 0.4 * rough(x / 6 + 9, y / 4 + 7)
    off = np.abs(y - mid + (n1 - 0.5) * 16 * np.clip(back, 0, 1)) / wide
    heat = np.clip(1.25 - off * 0.85 - back * 0.85 + (n1 - 0.5) * 0.55 * np.clip(back * 2, 0, 1), 0, 1.2) * (back > -0.05)
    heat += 0.16 * np.cos(back * 26) * (off < 0.5) * (back > 0) * np.clip(1 - back * 1.6, 0, 1)  # bright knots, like a jet's
    stops = [0, 0.2, 0.42, 0.65, 0.9, 1.15]
    colors = [(150, 20, 0), (235, 60, 5), (255, 135, 20), (255, 215, 95), (255, 250, 220), (225, 240, 255)]
    fire = np.dstack([np.interp(heat, stops, [c[k] for c in colors]) for k in range(3)])
    halo = np.clip(1 - np.hypot((x - 78) / 78, (y - mid) / 46), 0, 1) ** 2 * 0.5
    rgb, alpha = over(rgb, alpha, (255, 95, 15), halo)
    rgb, alpha = over(rgb, alpha, fire, smooth(0.02, 0.3, heat))

    rgb, alpha = over(rgb, alpha, *missile_body())
    return Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype("uint8"), "RGBA")


@functools.lru_cache
def missile_body():
    """The same in every frame, lit from above like a real round body. Its colours and how solid it is."""
    w, h, mid = 400, 200, 100
    y, x = np.mgrid[0 : h * K, 0 : w * K].astype(float) / K
    rgb, alpha = np.zeros((h * K, w * K, 3)), np.zeros((h * K, w * K))
    band = lambda a, b: np.clip((x - a) * K, 0, 1) * np.clip((b - x) * K, 0, 1)
    wear = hills(random.Random(7), 64, 64)
    grime = 0.6 * wear(x / 17, y / 6) + 0.4 * wear(x / 5 + 20, y / 3 + 11)

    def fin(rgb, alpha, points, light, dark):
        mask = Image.new("L", (w * K, h * K))
        ImageDraw.Draw(mask).polygon([(px * K, py * K) for px, py in points], fill=255)
        cover = np.asarray(mask.filter(ImageFilter.GaussianBlur(1)), dtype=float) / 255
        inner = np.asarray(mask.filter(ImageFilter.GaussianBlur(5)), dtype=float) / 255
        k = np.clip((x - points[0][0]) / 80, 0, 1) * 0.6 + 0.4 * grime
        color = np.array(dark) + (np.array(light) - np.array(dark)) * k[..., None]
        edge = np.clip(1 - np.abs(inner - 0.62) / 0.14, 0, 1)[..., None]  # its worn, shiny rim
        return over(rgb, alpha, color + 70 * edge, cover)

    rgb, alpha = fin(rgb, alpha, [(116, 74), (176, 74), (134, 14), (106, 14)], (150, 158, 172), (74, 80, 94))
    rgb, alpha = fin(rgb, alpha, [(116, 126), (176, 126), (134, 186), (106, 186)], (84, 90, 106), (30, 34, 46))
    rgb, alpha = fin(rgb, alpha, [(262, 74), (296, 74), (268, 42), (254, 42)], (165, 172, 186), (96, 102, 118))
    rgb, alpha = fin(rgb, alpha, [(262, 126), (296, 126), (268, 158), (254, 158)], (88, 94, 110), (36, 40, 52))

    # a round body: how thick it is along its length, and from that where each spot faces
    along = [92, 104, 112, 114, 122, 296, 312, 330, 346, 360, 372, 381, 386]
    thick = [24, 20, 19, 29, 31, 31, 30, 27, 22.5, 17, 10.5, 5, 0.5]
    r = np.interp(x, along, thick, left=0, right=0)
    slope = np.interp(x, along, np.gradient(thick, along))
    v = np.clip((y - mid) / np.maximum(r, 0.01), -1, 1)
    size = np.sqrt(1 + slope**2)
    nx, ny, nz = -slope / size, v / size, np.sqrt(1 - v * v) / size
    light = np.array([0.28, -0.74, 0.61])
    lit = np.clip(nx * light[0] + ny * light[1] + nz * light[2], 0, 1)
    shine = lit**26 + 0.35 * lit**7

    paint = np.zeros_like(rgb) + np.array([176, 182, 192.0])
    def coat(color, cover):
        nonlocal paint
        paint = paint * (1 - cover[..., None]) + np.array(color, dtype=float) * cover[..., None]
    coat((52, 55, 64), band(90, 121))  # engine
    coat((168, 24, 20), band(312, 372))  # nose
    coat((40, 42, 50), band(372, 390))  # its seeker
    coat((206, 158, 28), band(276, 292))
    coat((34, 35, 40), band(276, 292) * (((x + v * 9) % 12) < 6))
    coat((168, 24, 20), band(132, 139))
    coat((60, 64, 74), smooth(0.52, 0.8, grime) * 0.4)  # scratches and dirt
    coat((38, 30, 28), np.clip(1 - (x - 114) / 50, 0, 1) * 0.55 * (0.5 + grime) * (x > 113))  # soot of the engine
    for line in (128, 186, 240, 271, 297, 311):  # where its plates meet
        coat((28, 30, 38), np.clip(1.4 - np.abs(x - line) * 1.3, 0, 1) * 0.85)
        coat((255, 255, 255), np.clip(1 - np.abs(x - line - 1.8) * 1.4, 0, 1) * 0.35)
    for px in range(192, 238, 9):  # rivets
        for pv in (-0.62, 0.55):
            coat((40, 42, 52), np.clip(1.6 - np.hypot(x - px, (v - pv) * 26), 0, 1) * 0.8)

    rim = np.clip(ny, 0, 1) ** 4 * 0.5  # light thrown back up by the water
    body = paint * (0.16 + 0.98 * lit)[..., None] + 235 * shine[..., None] * 0.75 + np.array([20, 120, 150]) * rim[..., None]
    glowing = np.clip(1 - (x - 92) / 26, 0, 1)[..., None]
    body = body * (1 - 0.6 * glowing) + np.array([255, 120, 30]) * 0.75 * glowing * (0.4 + 0.6 * np.abs(v))[..., None]
    rgb, alpha = over(rgb, alpha, body, np.clip((r - np.abs(y - mid)) * 1.5 + 0.2, 0, 1) * (r > 0.4))
    # one fin points at us: we see its edge
    ridge = np.clip((2.6 - np.abs(y - mid)) * 1.5, 0, 1) * band(110, 172)
    rgb, alpha = over(rgb, alpha, np.dstack([np.where(y < mid, c, c * 0.42) for c in (196, 202, 214)]), ridge)
    return rgb, alpha


def fire_whirl(i, n):
    """A fire tornado, seen from the side: light gathered through a turning funnel of flames, front to back,
    so the far side shows through the near one. Turning a third of a round and rising one whole step of its
    noise, the last frame runs into the first."""
    w, h, tall, foot = 360, 400, 368, 382
    f32 = lambda a: np.asarray(a, dtype=np.float32)
    py, px = np.mgrid[0:h, 0:w]
    up = f32((foot - py) / tall)  # 0 at its foot, 1 at the top
    t = i / n
    rise = np.clip(up, 0, 1.1)
    sway = 20 * np.sin(rise * 5 + 2 * math.pi * t) * rise**0.6 * (1 - 0.4 * rise) + 7 * np.sin(rise * 9 - 2 * math.pi * t) * rise
    x = f32(px - w / 2) - f32(sway)
    wide = f32(13 + 118 * rise**1.45 + 44 * np.exp(-np.clip(up, 0, 2) * 26))
    # columns around a third of a round, rows before the noise repeats, rows from foot to top, strength. A third
    # of a round further the noise is one whole repeat higher: that makes the flames climb in spirals.
    octaves = [(hills(random.Random(seed), columns, rows), columns, rows, cells, strength) for seed, columns, rows, cells, strength in ((21, 2, 3, 9.0, 0.5), (22, 5, 7, 22.0, 0.3), (23, 11, 15, 48.0, 0.2))]
    stops = [0, 0.18, 0.4, 0.62, 0.84, 1.1]
    colors = [(70, 8, 0), (190, 30, 2), (255, 92, 8), (255, 168, 36), (255, 226, 96), (255, 250, 205)]
    light, clear = np.zeros((h, w, 3), np.float32), np.ones((h, w), np.float32)
    steps = 22
    for k in range(steps):
        z = ((k + 0.5) / steps * 2 - 1) * wide * 1.25  # nearest first
        r = np.hypot(x, z) / wide
        around = np.arctan2(z, x) / (2 * math.pi) + 1.5 * rise**0.6 - t / 3
        n1 = sum(strength * noise((around * 3 + 50) * columns, up * cells + (around * 3 + 50) * rows) for noise, columns, rows, cells, strength in octaves)
        r = r + (n1 - 0.5) * 1.5 * (0.5 + rise)
        wall = np.exp(-(((r - 0.68) / 0.24) ** 2)) + 0.5 * np.exp(-((r / 0.4) ** 2)) * (1 - 0.7 * rise)
        flame = wall * smooth(0.3 + 0.1 * rise, 0.68 + 0.08 * rise, n1) * smooth(-0.045, 0.02, up) * (1 - smooth(0.62, 1.0, up - (n1 - 0.5) * 0.9))
        heat = np.clip(flame * (1.22 - 0.42 * rise) + 0.18 * (1 - rise) * flame, 0, 1.1)
        cover = np.clip(flame * 7.5 / steps * (1 + heat), 0, 1)
        shade = 1 - 0.35 * k / steps  # the far side is a little darker
        for c in range(3):
            light[..., c] += clear * cover * np.interp(heat, stops, [v[c] for v in colors]) * shade
        clear *= 1 - cover
    alpha = 1 - clear
    rgb = light / np.maximum(alpha, 1e-4)[..., None]
    rgb = np.clip(rgb * np.array([1.18, 1.0, 0.66]), 0, 255)  # fire has little blue
    im = Image.fromarray(np.dstack([rgb, smooth(0.02, 0.85, alpha) * 255]).clip(0, 255).astype("uint8"), "RGBA")
    a = im.getchannel("A").filter(ImageFilter.GaussianBlur(13)).point(lambda v: round(v * 0.5))
    under = Image.new("RGBA", im.size, (255, 74, 8, 0))
    under.putalpha(a)
    return Image.alpha_composite(under, im)


def fire_ring(i, n):
    """A burning ring seen from above: hundreds of fine slanted flames, yellow along its middle and fraying into
    red on both sides, with nothing inside. It turns a third of a round, which looks the same again."""
    size = 300
    yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / (size / 2) - 1
    r, around = np.hypot(xx, yy), np.arctan2(yy, xx) / (2 * math.pi)
    # the further out, the further ahead: each flame leans the way the ring turns
    turned = (around - i / n / 3 - 0.06 * (r - 0.66) / 0.3 + 50) * 3
    octaves = ((41, 9, 1.5, 0.22), (42, 24, 2.5, 0.4), (43, 47, 4.0, 0.38))
    streak = sum(w * hills(random.Random(seed), cols, 64)(turned * cols, r * rows) for seed, cols, rows, w in octaves)
    k = np.clip((streak - 0.5) * 2.3 + 0.5, 0, 1)
    off = (r - 0.655) / np.where(r < 0.655, 0.135 + 0.035 * k, 0.15 + 0.085 * k)  # some flames reach further
    heat = np.exp(-(off**2)) * (0.56 + 0.48 * k) * smooth(0, 0.14, 1 - r)
    stops = [0, 0.2, 0.44, 0.63, 0.82, 1.02]
    colors = [(170, 14, 0), (232, 40, 0), (255, 88, 0), (255, 160, 0), (255, 234, 24), (255, 254, 170)]
    rgb = np.dstack([np.interp(heat, stops, [c[j] for c in colors]) for j in range(3)])
    im = Image.fromarray(np.dstack([rgb, smooth(0.0, 0.5, heat) * 255]).clip(0, 255).astype("uint8"), "RGBA")
    under = Image.new("RGBA", im.size, (255, 48, 0, 0))
    under.putalpha(im.getchannel("A").filter(ImageFilter.GaussianBlur(8)).point(lambda v: round(v * 0.5)))
    return Image.alpha_composite(under, im)


for name, draw_one, count in (("missile", missile, 8), ("whirlwind", fire_ring, 18), ("fireWhirl", fire_whirl, 18)):
    if sys.argv[1:] and name not in sys.argv[1:]:
        continue
    os.makedirs(os.path.join(OUT, name), exist_ok=True)

    def save(i):
        im = draw_one(i, count)
        if name == "missile":
            im = im.convert("RGBa").resize((im.width // K, im.height // K), Image.LANCZOS).convert("RGBA")
        im.save(os.path.join(OUT, name, f"frame_{i:04d}.webp"), quality=90, alpha_quality=95, method=5)
        return im

    with ThreadPoolExecutor(4) as pool:
        im = list(pool.map(save, range(count)))[0]
    print(name, count, "frames", im.size)
