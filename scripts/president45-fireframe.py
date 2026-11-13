import math, random, sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops
OUT = sys.argv[1]; N = 12
W, H = 320, 310            # whole image
M = 30                     # border line inset (fire reaches ~M outside, ~24 inside)
rect = (M, M, W - M, H - M)
random.seed(7)
# perimeter points
pts = []
per = 2 * ((W - 2*M) + (H - 2*M)); step = 6
for d in range(0, per, step):
    x0, y0, x1, y1 = rect; w = x1 - x0; h = y1 - y0
    if d < w: p, n = (x0 + d, y0), (0, -1)
    elif d < w + h: p, n = (x1, y0 + d - w), (1, 0)
    elif d < 2*w + h: p, n = (x1 - (d - w - h), y1), (0, 1)
    else: p, n = (x0, y1 - (d - 2*w - h)), (-1, 0)
    pts.append((p, n))
tongues = [dict(i=i, ph=random.random(), f=random.choice([1, 2, 3]), L=random.uniform(8, 28), wd=random.uniform(3, 7.5),
                b=random.uniform(100, 230), dirj=random.uniform(-0.6, 0.6), inw=random.random() < 0.45) for i in range(len(pts))]
def lut():
    R, G, B, A = [], [], [], []
    for v in range(256):
        t = v / 255
        # dark red -> orange -> yellow -> white
        r = min(255, int(90 + 165 * min(1, t * 1.8)))
        g = int(235 * max(0, min(1, (t - 0.3) * 1.5)))
        bb = int(200 * max(0, min(1, (t - 0.85) * 5)))
        a = int(255 * min(1, t * 1.5))
        R.append(r); G.append(g); B.append(bb); A.append(a)
    return R, G, B, A
R, G, B, A = lut()
for k in range(N):
    t = k / N
    flame = Image.new("L", (W, H), 0); d = ImageDraw.Draw(flame)
    for tg in tongues:
        (px, py), (nx, ny) = pts[tg["i"]]
        s = 0.5 + 0.5 * math.sin(2 * math.pi * (tg["f"] * t + tg["ph"]))
        L = tg["L"] * (0.45 + 0.75 * s)
        sign = -1 if tg["inw"] else 1
        # flame direction: normal (out or in) plus tangential sway
        tx, ty = -ny, nx
        sway = tg["dirj"] + 0.35 * math.sin(2 * math.pi * (t + tg["ph"] * 2))
        dx, dy = sign * nx + sway * tx, sign * ny + sway * ty
        n = math.hypot(dx, dy); dx, dy = dx / n, dy / n
        segs = 6
        for j in range(segs):
            u = j / (segs - 1)
            cx, cy = px + dx * L * u, py + dy * L * u
            r = tg["wd"] * (1 - 0.8 * u)
            val = int(tg["b"] * (1 - 0.55 * u) * (0.7 + 0.3 * s))
            d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=val) if val > 0 else None
    flame = flame.filter(ImageFilter.GaussianBlur(1.6))
    # glowing core line + soft halo
    core = Image.new("L", (W, H), 0); dc = ImageDraw.Draw(core)
    dc.rectangle(rect, outline=200, width=3)
    halo = core.filter(ImageFilter.GaussianBlur(8)).point(lambda v: min(255, int(v * 1.3)))
    inner = Image.new("L", (W, H), 0); di = ImageDraw.Draw(inner)
    di.rectangle((M + 6, M + 6, W - M - 6, H - M - 6), outline=150, width=16)
    inner = inner.filter(ImageFilter.GaussianBlur(10))
    total = ImageChops.add(ImageChops.add(flame, core.filter(ImageFilter.GaussianBlur(1.2))), ImageChops.add(halo, inner))
    img = Image.merge("RGBA", [total.point(R), total.point(G), total.point(B), total.point(A)])
    img.save(f"{OUT}/fireframe-{k+1}.webp", quality=88, method=6)
print("done", N)
