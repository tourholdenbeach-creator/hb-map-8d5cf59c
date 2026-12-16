#!/usr/bin/env python3
"""Repeatable palette recolor for The Holden Beach Family Map illustrated tiles.

Selective hue/saturation/value remap in code (no AI, no redrawing). Keith's art stays
pixel-for-pixel the same drawing; only colors in the green/sage/teal ranges and the warm
sand range are shifted.

Usage:
  python3 recolor.py --palette sunny --src SITE/tiles --dst OUT/tiles      # full tile set
  python3 recolor.py --palette all   --src SITE/tiles --dst OUT           # every palette
  python3 recolor.py --palette nautical --image in.png --out out.png      # single image
  python3 recolor.py --list                                               # show palettes

Only tiles/illustrated, tiles/illustrated-wide and tiles/illustrated-supply are recolored
(they carry the painted green/teal art). Other folders under --src are left alone.
Fully transparent pixels are copied unchanged; alpha is always preserved.
"""
import argparse, colorsys, json, os, shutil, sys, time
from multiprocessing import Pool
import numpy as np
from PIL import Image

TILE_DIRS = ["illustrated", "illustrated-wide", "illustrated-supply"]

# ---------------------------------------------------------------- palettes
# Hue curves: control points (source hue -> target hue), linearly interpolated, flat outside.
# sat/val: multipliers applied with the same class weight.
PALETTES = {
  "sunny": {
    "name": "Sunny Coastal",
    "desc": "Pale butter-yellow land, sky and ocean blues, navy labels.",
    "water": {"hue": [(140, 206), (160, 207), (177, 208), (190, 212), (205, 216)],
               "sat": 0.92, "val": 1.08, "val_pull": 0.35},
    "veg":   {"hue": [(60, 45), (100, 47), (140, 50), (168, 53)],
               "sat": 0.95, "val": 1.05},
    "sand":  {"hue_shift": 6.0, "sat": 1.15, "val": 1.03},
  },
  "nautical": {
    "name": "Classic Nautical",
    "desc": "Navy and cornflower blue water, golden-yellow accents and sand.",
    "water": {"hue": [(140, 216), (160, 218), (177, 219), (190, 221), (205, 224)],
               "sat": 1.02, "val": 0.93, "val_pull": 0.25},
    "veg":   {"hue": [(60, 200), (100, 206), (140, 212), (168, 216)],
               "sat": 0.55, "val": 0.98},
    "sand":  {"hue_shift": 3.0, "sat": 1.45, "val": 1.02},
  },
  "beachday": {
    "name": "Bright Beach Day",
    "desc": "Aqua and seafoam water, warm lemon/sand land, deep blue roads and labels.",
    "water": {"hue": [(140, 187), (160, 188), (177, 189), (190, 191), (205, 194)],
               "sat": 1.0, "val": 1.04, "val_pull": 0.30, "dark_val": 0.78, "light_desat": 0.75},
    "veg":   {"hue": [(60, 42), (100, 44), (140, 47), (168, 50)],
               "sat": 0.95, "val": 1.03},
    "sand":  {"hue_shift": 8.0, "sat": 1.30, "val": 1.04},
  },
}

# ---------------------------------------------------------------- helpers
def rgb_to_hsv(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = rgb.max(-1); mn = rgb.min(-1); d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-9
    rm = m & (mx == r); gm = m & (mx == g) & ~rm; bm = m & ~rm & ~gm
    dd = np.where(m, d, 1)
    h[rm] = ((g - b)[rm] / dd[rm]) % 6
    h[gm] = ((b - r)[gm] / dd[gm]) + 2
    h[bm] = ((r - g)[bm] / dd[bm]) + 4
    s = np.where(mx > 0, d / np.where(mx > 0, mx, 1), 0)
    return h * 60.0, s, mx

def hsv_to_rgb(h, s, v):
    h = np.mod(h, 360.0) / 60.0
    i = np.floor(h); f = h - i
    p = v * (1 - s); q = v * (1 - s * f); t = v * (1 - s * (1 - f))
    i = i.astype(int) % 6
    r = np.choose(i, [v, q, p, p, t, v]); g = np.choose(i, [t, v, v, q, p, p]); b = np.choose(i, [p, p, t, v, v, q])
    return np.stack([r, g, b], -1)

def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)

def curve(h, pts):
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    return np.interp(h, xs, ys)

# ---------------------------------------------------------------- core
def recolor_rgba(arr, pal):
    """arr: HxWx4 uint8 (or HxWx3). Returns same shape/dtype."""
    P = PALETTES[pal]
    has_alpha = arr.shape[-1] == 4
    rgb = arr[..., :3].astype(np.float32) / 255.0
    h, s, v = rgb_to_hsv(rgb)

    # class weights (0..1), soft so painted edges and texture stay smooth
    w_sat_cool = smoothstep(0.045, 0.11, s)          # ignore near-gray pixels
    hue_gate = smoothstep(164, 171, h) * (1 - smoothstep(200, 214, h))
    w_water = smoothstep(0.25, 0.33, s) * hue_gate
    # pale / light water (surf, shallows, light sound bands): hue 171+, modest saturation
    w_pale = (1 - smoothstep(0.25, 0.33, s)) * w_sat_cool * smoothstep(167, 172, h) * (1 - smoothstep(200, 214, h))
    w_water_all = np.clip(w_water + w_pale, 0, 1)
    # sage marsh, ponds, trees: everything cool that is not water
    w_veg_h = smoothstep(52, 64, h) * (1 - smoothstep(178, 190, h))
    w_veg = w_veg_h * w_sat_cool * (1 - w_water_all)
    # warm sand / land / roads: hue 12..56, not very saturated (keeps orange labels, coral pins)
    w_sand = smoothstep(10, 20, h) * (1 - smoothstep(52, 62, h)) * smoothstep(0.05, 0.10, s) * (1 - smoothstep(0.42, 0.55, s))

    W = P["water"]; V = P["veg"]; S = P["sand"]
    # water
    h_w = curve(h, W["hue"])
    s_w = np.clip(s * W["sat"], 0, 1)
    v_w = np.clip(v * W["val"], 0, 1)
    # pull water value up a bit where the painted water is darker, for a clearer blue
    v_w = np.clip(v_w + W.get("val_pull", 0) * (1 - v) * 0.5, 0, 1)
    # optional label help (Bright Beach Day): keep the dark outlines of the painted water labels
    # dark, and keep their light fill close to white, so "Atlantic Ocean" etc. stay readable.
    if "dark_val" in W:
        dk = 1 - smoothstep(0.48, 0.58, v)
        v_w = v_w * (1 - dk) + np.clip(v * W["dark_val"], 0, 1) * dk
    if "light_desat" in W:
        lt = smoothstep(0.88, 0.95, v) * (1 - smoothstep(0.15, 0.25, s))
        s_w = s_w * (1 - lt * W["light_desat"])
        v_w = np.clip(v_w + lt * 0.04, 0, 1)
    # vegetation
    h_v = curve(h, V["hue"])
    s_v = np.clip(s * V["sat"], 0, 1)
    v_v = np.clip(v * V["val"], 0, 1)
    # sand
    h_s = h + S["hue_shift"]
    s_s = np.clip(s * S["sat"], 0, 1)
    v_s = np.clip(v * S["val"], 0, 1)

    h2 = h + w_water_all * (h_w - h)
    s2 = s + w_water_all * (s_w - s)
    v2 = v + w_water_all * (v_w - v)
    h2 = h2 + w_veg * (h_v - h2)
    s2 = s2 + w_veg * (s_v - s2)
    v2 = v2 + w_veg * (v_v - v2)
    h2 = h2 + w_sand * (h_s - h2)
    s2 = s2 + w_sand * (s_s - s2)
    v2 = v2 + w_sand * (v_s - v2)

    out = np.clip(hsv_to_rgb(h2, s2, v2) * 255.0 + 0.5, 0, 255).astype(np.uint8)
    if has_alpha:
        a = arr[..., 3:4]
        out = np.concatenate([out, a], -1)
        out[arr[..., 3] == 0] = arr[arr[..., 3] == 0]
    return out

def recolor_file(job):
    src, dst, pal = job
    im = Image.open(src)
    mode = im.mode
    im = im.convert("RGBA") if "A" in mode or mode == "P" else im.convert("RGB")
    arr = np.asarray(im)
    out = recolor_rgba(arr, pal)
    if os.path.dirname(dst): os.makedirs(os.path.dirname(dst), exist_ok=True)
    if dst.lower().endswith(".webp"):
        # match source: lossless if the source was lossless, else high quality
        Image.fromarray(out).save(dst, "WEBP", quality=85, method=6)
    else:
        Image.fromarray(out).save(dst)
    return dst

def tile_jobs(src_tiles, dst_tiles, pal):
    jobs = []
    for d in TILE_DIRS:
        root = os.path.join(src_tiles, d)
        if not os.path.isdir(root):
            continue
        for dp, _, fns in os.walk(root):
            for fn in fns:
                if fn.lower().endswith((".webp", ".png", ".jpg")):
                    s = os.path.join(dp, fn)
                    jobs.append((s, os.path.join(dst_tiles, os.path.relpath(s, src_tiles)), pal))
    return jobs

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--palette", help="sunny | nautical | beachday | all")
    ap.add_argument("--src", help="tiles folder (contains illustrated, illustrated-wide, illustrated-supply)")
    ap.add_argument("--dst", help="output tiles folder (or output root when --palette all)")
    ap.add_argument("--image", help="recolor one image instead of a tile set")
    ap.add_argument("--out", help="output path for --image")
    ap.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 2)))
    ap.add_argument("--list", action="store_true")
    a = ap.parse_args()
    if a.list:
        for k, p in PALETTES.items():
            print(k, "-", p["name"], "-", p["desc"])
        return
    pals = list(PALETTES) if a.palette == "all" else [a.palette]
    for p in pals:
        if p not in PALETTES:
            sys.exit("unknown palette: %r" % p)
    if a.image:
        recolor_file((a.image, a.out, pals[0])); print("wrote", a.out); return
    for p in pals:
        dst = os.path.join(a.dst, p, "tiles") if a.palette == "all" else a.dst
        jobs = tile_jobs(a.src, dst, p)
        t0 = time.time()
        with Pool(a.jobs) as pool:
            for _ in pool.imap_unordered(recolor_file, jobs, chunksize=8):
                pass
        size = sum(os.path.getsize(os.path.join(dp, f)) for dp, _, fs in os.walk(dst) for f in fs)
        print(json.dumps({"palette": p, "files": len(jobs), "seconds": round(time.time() - t0, 1), "bytes": size, "dst": dst}))

if __name__ == "__main__":
    main()
