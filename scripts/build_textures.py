#!/usr/bin/env python3
"""
Prepare photographic PBR texture packs (albedo, tangent-space OpenGL normal, roughness)
for Banana Studio from:
  1. Poly Haven CC0 2K photogrammetry banana scan + 1K photo studio HDRI
  2. Generated photographic macro plates for inner pith, peeled flesh, and cross-section slice
"""
import math
import os
import shutil
from PIL import Image, ImageFilter

ART_DIR = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/0660c3f6-ec87-40e8-84ff-77c829070fad"
RAW_DIR = "/home/antigravity/landrcy/banana-studio/assets_raw"
OUT_DIR = "/home/antigravity/landrcy/banana-studio/public/assets"
TEX_DIR = os.path.join(OUT_DIR, "textures")

os.makedirs(TEX_DIR, exist_ok=True)


def make_seamless(img: Image.Image, margin_frac: float = 0.14) -> Image.Image:
    """Create a smooth horizontally and vertically tileable texture via edge feathering."""
    w, h = img.size
    # Shift by half width/height so original seams sit in the center, then blend with original
    px = img.load()
    out = Image.new("RGB", (w, h))
    opx = out.load()

    mx = max(8, int(w * margin_frac))
    my = max(8, int(h * margin_frac))

    # First horizontal seamless blend
    tmp = Image.new("RGB", (w, h))
    tpx = tmp.load()
    for y in range(h):
        for x in range(w):
            sx = (x + w // 2) % w
            # Distance from horizontal seam at x = w//2 in shifted coords -> near x=0 or x=w-1
            d = min(x, w - 1 - x)
            if d < mx:
                t = 0.5 - 0.5 * math.cos(math.pi * (d / mx))
                c1 = px[x, y]
                c2 = px[sx, y]
                tpx[x, y] = (
                    int(c2[0] * (1 - t) + c1[0] * t),
                    int(c2[1] * (1 - t) + c1[1] * t),
                    int(c2[2] * (1 - t) + c1[2] * t),
                )
            else:
                tpx[x, y] = px[x, y]

    # Then vertical seamless blend
    for y in range(h):
        sy = (y + h // 2) % h
        d = min(y, h - 1 - y)
        if d < my:
            t = 0.5 - 0.5 * math.cos(math.pi * (d / my))
            for x in range(w):
                c1 = tpx[x, y]
                c2 = tpx[x, sy]
                opx[x, y] = (
                    int(c2[0] * (1 - t) + c1[0] * t),
                    int(c2[1] * (1 - t) + c1[1] * t),
                    int(c2[2] * (1 - t) + c1[2] * t),
                )
        else:
            for x in range(w):
                opx[x, y] = tpx[x, y]
    return out


def derive_normal_and_roughness(
    img: Image.Image,
    normal_strength: float,
    rough_min: float,
    rough_max: float,
    invert_rough: bool = False,
):
    """Derive tangent-space OpenGL normal map (+Y up) and roughness map via Sobel gradients."""
    w, h = img.size
    gray = img.convert("L")
    # Slight blur for clean meso-detail without JPEG noise spikes
    gray_smooth = gray.filter(ImageFilter.GaussianBlur(radius=0.8))
    gpx = gray_smooth.load()
    raw_g = gray.load()

    nor = Image.new("RGB", (w, h))
    npx = nor.load()
    rgh = Image.new("L", (w, h))
    rpx = rgh.load()

    # Pre-fetch luminance rows for speed
    rows = [[gpx[x, y] / 255.0 for x in range(w)] for y in range(h)]
    raw_rows = [[raw_g[x, y] / 255.0 for x in range(w)] for y in range(h)]

    for y in range(h):
        ym = (y - 1) % h
        yp = (y + 1) % h
        rm = rows[ym]
        r0 = rows[y]
        rp = rows[yp]
        rr0 = raw_rows[y]
        for x in range(w):
            xm = (x - 1) % w
            xp = (x + 1) % w
            # Sobel X & Y
            dx = (rm[xp] + 2.0 * r0[xp] + rp[xp]) - (rm[xm] + 2.0 * r0[xm] + rp[xm])
            dy = (rp[xm] + 2.0 * rp[x] + rp[xp]) - (rm[xm] + 2.0 * rm[x] + rm[xp])

            nx = -dx * normal_strength
            ny = dy * normal_strength  # OpenGL +Y up (image Y grows down -> negate -dy = +dy)
            nz = 1.0
            inv_len = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            npx[x, y] = (
                max(0, min(255, int((nx * inv_len * 0.5 + 0.5) * 255.0))),
                max(0, min(255, int((ny * inv_len * 0.5 + 0.5) * 255.0))),
                max(0, min(255, int((nz * inv_len * 0.5 + 0.5) * 255.0))),
            )

            # Roughness from local micro-contrast + brightness
            lum = rr0[x]
            val = (1.0 - lum) if invert_rough else lum
            rval = rough_min + (rough_max - rough_min) * max(0.0, min(1.0, val))
            rpx[x, y] = max(0, min(255, int(rval * 255.0)))

    return nor, rgh


def clean_slice_corners(img: Image.Image) -> Image.Image:
    """Extend the banana cortex color radially into the 4 corners so disk UVs never hit gray background."""
    w, h = img.size
    cx, cy = w * 0.5, h * 0.5
    px = img.load()
    out = img.copy()
    opx = out.load()

    # Sample clean cortex color ring at r = 0.425 * w across 72 angles
    ring_cols = []
    for i in range(72):
        ang = (i / 72.0) * math.tau
        sx = max(0, min(w - 1, int(cx + math.cos(ang) * w * 0.425)))
        sy = max(0, min(h - 1, int(cy + math.sin(ang) * h * 0.425)))
        ring_cols.append(px[sx, sy])

    for y in range(h):
        for x in range(w):
            dx = (x - cx) / w
            dy = (y - cy) / h
            r = math.hypot(dx, dy)
            if r > 0.445:
                ang = math.atan2(dy, dx)
                idx = int(((ang % math.tau) / math.tau) * 72.0) % 72
                c_ring = ring_cols[idx]
                t = min(1.0, (r - 0.445) / 0.035)
                c_orig = px[x, y]
                opx[x, y] = (
                    int(c_orig[0] * (1 - t) + c_ring[0] * t),
                    int(c_orig[1] * (1 - t) + c_ring[1] * t),
                    int(c_orig[2] * (1 - t) + c_ring[2] * t),
                )
    return out


def main():
    # 1. Copy Poly Haven CC0 photogrammetry assets + HDRI
    for fname in ["bananas_2k.gltf", "bananas.bin", "photo_studio_01_1k.hdr"]:
        shutil.copy2(os.path.join(RAW_DIR, fname), os.path.join(OUT_DIR, fname))
    for fname in ["bananas_diff_2k.jpg", "bananas_nor_gl_2k.jpg", "bananas_arm_2k.jpg"]:
        shutil.copy2(os.path.join(RAW_DIR, "textures", fname), os.path.join(TEX_DIR, fname))
    print("Copied Poly Haven CC0 2K photogrammetry textures, mesh & 1K studio HDRI.")

    # 2. Inner Pith macro PBR pack (crop outer 8% yellow edges so pith is pure fibrous cream)
    pith_src = Image.open(os.path.join(ART_DIR, "banana_pith_macro_1797984733322.jpg")).convert("RGB")
    pw, ph = pith_src.size
    pith_crop = pith_src.crop((int(pw * 0.08), int(ph * 0.04), int(pw * 0.92), int(ph * 0.96)))
    pith_img = make_seamless(pith_crop.resize((1024, 1024), Image.Resampling.LANCZOS), 0.14)
    pith_nor, pith_rgh = derive_normal_and_roughness(pith_img, normal_strength=2.6, rough_min=0.76, rough_max=0.95, invert_rough=True)
    pith_img.save(os.path.join(TEX_DIR, "pith_diff.jpg"), quality=90)
    pith_nor.save(os.path.join(TEX_DIR, "pith_nor.jpg"), quality=90)
    pith_rgh.save(os.path.join(TEX_DIR, "pith_rough.jpg"), quality=88)
    print("Built pith_diff/nor/rough (1024x1024).")

    # 3. Peeled Banana Flesh exterior macro PBR pack
    flesh_src = Image.open(os.path.join(ART_DIR, "banana_flesh_macro_1797984734449.jpg")).convert("RGB")
    flesh_img = make_seamless(flesh_src.resize((1024, 1024), Image.Resampling.LANCZOS), 0.14)
    flesh_nor, flesh_rgh = derive_normal_and_roughness(flesh_img, normal_strength=1.9, rough_min=0.38, rough_max=0.66, invert_rough=True)
    flesh_img.save(os.path.join(TEX_DIR, "flesh_diff.jpg"), quality=90)
    flesh_nor.save(os.path.join(TEX_DIR, "flesh_nor.jpg"), quality=90)
    flesh_rgh.save(os.path.join(TEX_DIR, "flesh_rough.jpg"), quality=88)
    print("Built flesh_diff/nor/rough (1024x1024).")

    # 4. Banana Slice Cross-Section macro PBR pack (with corner background cleaned to cortex cream)
    slice_src = Image.open(os.path.join(ART_DIR, "banana_slice_macro_1797984735628.jpg")).convert("RGB")
    slice_img = clean_slice_corners(slice_src.resize((1024, 1024), Image.Resampling.LANCZOS))
    slice_nor, slice_rgh = derive_normal_and_roughness(slice_img, normal_strength=2.2, rough_min=0.22, rough_max=0.52, invert_rough=False)
    slice_img.save(os.path.join(TEX_DIR, "slice_diff.jpg"), quality=92)
    slice_nor.save(os.path.join(TEX_DIR, "slice_nor.jpg"), quality=90)
    slice_rgh.save(os.path.join(TEX_DIR, "slice_rough.jpg"), quality=88)
    print("Built slice_diff/nor/rough (1024x1024).")


if __name__ == "__main__":
    main()
