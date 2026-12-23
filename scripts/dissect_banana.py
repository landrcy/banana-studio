#!/usr/bin/env python3
"""
Dissect the real CC0 Poly Haven 3D photogrammetry banana scan (`bananas_d`, 5,860 tris)
into watertight, UV-preserving separable parts for real-time Three.js peeling & explosion:
  - intactOuter: untouched real photogrammetry scan (zero-seam when closed)
  - pedicelStem: real scanned woody stalk crown (s >= sStem) + closed fibrous base cap
  - floralTip:   real scanned dried floral calyx tip (s <= sTip) + closed inner cap
  - peelPetals[0..4]: Sutherland-Hodgman clipped real photogrammetry outer petals (original 2K UVs!)
                      + inward-offset spongy inner pith lining & torn rim sidewalls
  - fruitSlices[0..4]: 5 separable creamy banana fruit slices sculpted from the real scan's exact
                       organic cross-section contour, with macro flesh sides & macro cross-section cut caps
  - phloemStrings[0..4]: 5 organic fibrous vascular strands along the 5 split seams
  - spine: 128 uniform arc-length centerline stations (pos, tangent, normal, binormal) for smooth curling

Outputs:
  public/assets/banana_dissected.json (manifest + spine + byte offsets)
  public/assets/banana_dissected.bin  (packed Float32 / Uint32 binary geometry buffers)
"""
import json
import math
import os
import struct
from collections import defaultdict

RAW_GLTF = "/home/antigravity/landrcy/banana-studio/assets_raw/bananas_2k.gltf"
RAW_BIN = "/home/antigravity/landrcy/banana-studio/assets_raw/bananas.bin"
OUT_JSON = "/home/antigravity/landrcy/banana-studio/public/assets/banana_dissected.json"
OUT_BIN = "/home/antigravity/landrcy/banana-studio/public/assets/banana_dissected.bin"

SCALE = 18.0
S_TIP = 0.032
S_STEM = 0.805
NUM_PETALS = 5
PHI_OFFSET = 0.18


def v_add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def v_sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def v_mul(a, k): return (a[0] * k, a[1] * k, a[2] * k)
def v_dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def v_cross(a, b):
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )
def v_len(a): return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
def v_norm(a):
    l = v_len(a)
    return (a[0] / l, a[1] / l, a[2] / l) if l > 1e-12 else (0.0, 1.0, 0.0)


def read_accessor(g, data, acc_i):
    acc = g["accessors"][acc_i]
    bv = g["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    fmt = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}[acc["componentType"]]
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    cnt = acc["count"]
    vals = struct.unpack_from("<" + fmt * (cnt * n), data, off)
    if n == 1:
        return list(vals)
    return [vals[i * n : (i + 1) * n] for i in range(cnt)]


def load_bananas_d():
    with open(RAW_GLTF, "r") as f:
        g = json.load(f)
    with open(RAW_BIN, "rb") as f:
        raw = f.read()

    # Mesh 2 = bananas_d (largest, cleanest classic Cavendish crescent single banana, 5,860 tris)
    prim = g["meshes"][2]["primitives"][0]
    raw_pos = read_accessor(g, raw, prim["attributes"]["POSITION"])
    raw_norm = read_accessor(g, raw, prim["attributes"]["NORMAL"])
    raw_uv = read_accessor(g, raw, prim["attributes"]["TEXCOORD_0"])
    raw_idx = read_accessor(g, raw, prim["indices"])

    # Stand upright: right-handed +90° around X -> (x, -z, y)
    # Center bounding box and scale to ~4.0 Three.js scene units tall
    up_pos = [(p[0], -p[2], p[1]) for p in raw_pos]
    up_norm = [v_norm((n[0], -n[2], n[1])) for n in raw_norm]

    xs = [p[0] for p in up_pos]
    ys = [p[1] for p in up_pos]
    zs = [p[2] for p in up_pos]
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    cz = 0.5 * (min(zs) + max(zs))

    pos = [((p[0] - cx) * SCALE, (p[1] - cy) * SCALE, (p[2] - cz) * SCALE) for p in up_pos]
    # Note: glTF TEXCOORD_0 has V=0 top-left; Three.js flipY=false matches glTF directly!
    uv = [(u[0], u[1]) for u in raw_uv]
    tris = [(raw_idx[i], raw_idx[i + 1], raw_idx[i + 2]) for i in range(0, len(raw_idx), 3)]
    return pos, up_norm, uv, tris


def fit_spine(pos, n_samples=128):
    """
    Fit an exact smooth 3D centerline spine C(s), s in [0, 1], from bottom floral tip to top woody stalk
    using monotonic polar slicing around the concave curvature center.
    """
    xs = [p[0] for p in pos]
    ys = [p[1] for p in pos]
    # Curvature center sits safely to the right (+X) of all vertices
    ox = max(xs) + 0.42
    oy = 0.5 * (min(ys) + max(ys)) - 0.12

    thetas = [math.atan2(p[1] - oy, ox - p[0]) for p in pos]
    tmin, tmax = min(thetas), max(thetas)

    n_bins = 44
    raw_pts = []
    for b in range(n_bins):
        ta = tmin + (tmax - tmin) * (b / n_bins)
        tb = tmin + (tmax - tmin) * ((b + 1) / n_bins)
        pts = [pos[i] for i in range(len(pos)) if ta <= thetas[i] <= tb]
        if pts:
            raw_pts.append((
                sum(p[0] for p in pts) / len(pts),
                sum(p[1] for p in pts) / len(pts),
                sum(p[2] for p in pts) / len(pts),
            ))

    # Gentle Laplacian smoothing (preserving endpoints)
    pts = list(raw_pts)
    for _ in range(4):
        nxt = [pts[0]]
        for i in range(1, len(pts) - 1):
            nxt.append((
                0.25 * pts[i - 1][0] + 0.5 * pts[i][0] + 0.25 * pts[i + 1][0],
                0.25 * pts[i - 1][1] + 0.5 * pts[i][1] + 0.25 * pts[i + 1][1],
                0.25 * pts[i - 1][2] + 0.5 * pts[i][2] + 0.25 * pts[i + 1][2],
            ))
        nxt.append(pts[-1])
        pts = nxt

    # Re-parameterize uniformly by 3D arc length
    arc = [0.0]
    for i in range(1, len(pts)):
        arc.append(arc[-1] + v_len(v_sub(pts[i], pts[i - 1])))
    total_len = arc[-1]

    spine_p = []
    for k in range(n_samples):
        target = (k / (n_samples - 1)) * total_len
        j = 0
        while j < len(arc) - 2 and arc[j + 1] < target:
            j += 1
        seg = max(1e-9, arc[j + 1] - arc[j])
        t = max(0.0, min(1.0, (target - arc[j]) / seg))
        p = v_add(v_mul(pts[j], 1.0 - t), v_mul(pts[j + 1], t))
        spine_p.append(p)

    # Build clean twist-free Bishop frames (T, N, B) with B aligned near +Z
    frames = []
    for k in range(n_samples):
        p_prev = spine_p[max(0, k - 1)]
        p_next = spine_p[min(n_samples - 1, k + 1)]
        T = v_norm(v_sub(p_next, p_prev))
        # B close to +Z, orthogonalized against T
        b_raw = v_sub((0.0, 0.0, 1.0), v_mul(T, T[2]))
        B = v_norm(b_raw)
        # N = B x T points toward +X concave belly (right-handed: N x B = -T -> Wait: T x N = B -> check!)
        # Actually: T=(0,1,0), B=(0,0,1) => T x B = (1,0,0) = +X! And N x T = +B? Wait: (1,0,0) x (0,1,0) = (0,0,1) = +B!
        # Let's use N = normalize(T x B) so (N, T, B) satisfies N x T = +B (matching +X, +Y, +Z right-handed!).
        N = v_norm(v_cross(T, B))
        B = v_norm(v_cross(N, T))
        frames.append({"p": spine_p[k], "T": T, "N": N, "B": B})

    return frames, total_len


def eval_spine(frames, s):
    s = max(0.0, min(1.0, s))
    n = len(frames) - 1
    f = s * n
    i = min(n - 1, int(f))
    t = f - i
    a, b = frames[i], frames[i + 1]
    p = v_add(v_mul(a["p"], 1.0 - t), v_mul(b["p"], t))
    T = v_norm(v_add(v_mul(a["T"], 1.0 - t), v_mul(b["T"], t)))
    B = v_norm(v_sub((0.0, 0.0, 1.0), v_mul(T, T[2])))
    N = v_norm(v_cross(T, B))
    B = v_norm(v_cross(N, T))
    return p, T, N, B


def project_to_spine(pt, frames):
    """Find closest spine station s, radius r, and polar angle phi in [0, 2*pi)."""
    best_i = 0
    best_d2 = 1e30
    for i, fr in enumerate(frames):
        d = v_sub(pt, fr["p"])
        d2 = v_dot(d, d)
        if d2 < best_d2:
            best_d2 = d2
            best_i = i

    # Refine locally along tangent segment
    n = len(frames) - 1
    s0 = best_i / n
    fr = frames[best_i]
    step_len = v_len(v_sub(frames[min(n, best_i + 1)]["p"], frames[max(0, best_i - 1)]["p"])) / (2.0 if 0 < best_i < n else 1.0)
    along = v_dot(v_sub(pt, fr["p"]), fr["T"])
    ds = (along / max(1e-6, step_len)) / n
    s = max(0.0, min(1.0, s0 + ds))

    cp, T, N, B = eval_spine(frames, s)
    d = v_sub(pt, cp)
    dn = v_dot(d, N)
    db = v_dot(d, B)
    r = math.hypot(dn, db)
    phi = math.atan2(db, dn)
    if phi < 0.0:
        phi += math.tau
    return s, phi, r


def lerp_vert(va, vb, t):
    return {
        "p": v_add(v_mul(va["p"], 1.0 - t), v_mul(vb["p"], t)),
        "n": v_norm(v_add(v_mul(va["n"], 1.0 - t), v_mul(vb["n"], t))),
        "uv": (va["uv"][0] * (1.0 - t) + vb["uv"][0] * t, va["uv"][1] * (1.0 - t) + vb["uv"][1] * t),
        "s": va["s"] * (1.0 - t) + vb["s"] * t,
        "phi": va["phi"] * (1.0 - t) + vb["phi"] * t,
    }


def clip_polygon_halfspace(poly, key, bound, keep_ge):
    """Exact Sutherland-Hodgman polygon clipping on scalar attribute `key`."""
    if not poly:
        return []
    out = []
    n = len(poly)
    for i in range(n):
        a = poly[i]
        b = poly[(i + 1) % n]
        va = a[key] - bound
        vb = b[key] - bound
        ina = (va >= -1e-7) if keep_ge else (va <= 1e-7)
        inb = (vb >= -1e-7) if keep_ge else (vb <= 1e-7)
        if ina and inb:
            out.append(b)
        elif ina and not inb:
            t = va / (va - vb) if abs(va - vb) > 1e-12 else 0.0
            out.append(lerp_vert(a, b, max(0.0, min(1.0, t))))
        elif not ina and inb:
            t = va / (va - vb) if abs(va - vb) > 1e-12 else 0.0
            out.append(lerp_vert(a, b, max(0.0, min(1.0, t))))
            out.append(b)
    return out


def fan_triangulate(poly):
    tris = []
    for i in range(1, len(poly) - 1):
        tris.append((poly[0], poly[i], poly[i + 1]))
    return tris


def unwrap_tri_phi(v0, v1, v2):
    """Unwrap 3 triangle vertex phi angles onto one continuous real interval before angular clipping."""
    p0 = v0["phi"]
    p1 = v1["phi"]
    p2 = v2["phi"]
    while p1 - p0 > math.pi: p1 -= math.tau
    while p1 - p0 < -math.pi: p1 += math.tau
    while p2 - p0 > math.pi: p2 -= math.tau
    while p2 - p0 < -math.pi: p2 += math.tau
    return (
        {**v0, "phi": p0},
        {**v1, "phi": p1},
        {**v2, "phi": p2},
    )


def weld_verts(tri_list, tol=1e-5):
    """Deduplicate vertices by quantized (pos, uv) for clean shared-edge topology."""
    vmap = {}
    verts = []
    indices = []
    inv = 1.0 / tol
    for tri in tri_list:
        t_idx = []
        for v in tri:
            key = (
                round(v["p"][0] * inv),
                round(v["p"][1] * inv),
                round(v["p"][2] * inv),
                round(v["uv"][0] * 10000),
                round(v["uv"][1] * 10000),
            )
            idx = vmap.get(key)
            if idx is None:
                idx = len(verts)
                vmap[key] = idx
                verts.append(v)
            t_idx.append(idx)
        if t_idx[0] != t_idx[1] and t_idx[1] != t_idx[2] and t_idx[2] != t_idx[0]:
            indices.append(tuple(t_idx))
    return verts, indices


def build_double_walled_petal(outer_tri_list, frames, k):
    """
    Given clipped real photogrammetry outer triangles for petal k:
      - Keep exact real photogrammetry outer skin (original 2K UVs!)
      - Build inward-extruded inner pith sheet (mapped to photographic pith_diff/nor/rough)
      - Stitch solid torn sidewalls along all open boundary edges of the outer skin!
    """
    outer_verts, outer_tris = weld_verts(outer_tri_list, tol=1e-5)
    phi_start = PHI_OFFSET + k * (math.tau / NUM_PETALS)
    phi_span = math.tau / NUM_PETALS

    # Compute inward offset positions for inner pith shell
    inner_verts = []
    for v in outer_verts:
        s = v["s"]
        cp, T, N, B = eval_spine(frames, s)
        d = v_sub(v["p"], cp)
        # Radial direction perpendicular to spine
        d_perp = v_sub(d, v_mul(T, v_dot(d, T)))
        r = v_len(d_perp)
        r_dir = v_norm(d_perp) if r > 1e-6 else v["n"]

        # Taper peel wall thickness slightly near narrow neck & floral tip to avoid self-intersection
        taper = min(1.0, max(0.35, (r / 0.36)))
        thick = min(0.062 * taper, r * 0.24)
        p_in = v_sub(v["p"], v_mul(r_dir, thick))
        n_in = v_mul(v["n"], -1.0)

        # Clean longitudinal pith UVs: u across petal width [0..1], v along arc length
        phi_rel = ((v["phi"] - phi_start) % math.tau) / phi_span
        u_pith = max(0.0, min(1.0, phi_rel)) * 0.85
        v_pith = (s - S_TIP) / (S_STEM - S_TIP) * 2.2
        inner_verts.append({
            "p": p_in,
            "n": n_in,
            "uv": (u_pith, v_pith),
            "s": s,
            "phi": v["phi"],
            "is_inner": 1.0,
        })

    # Inner triangles = reversed winding of outer triangles
    inner_tris = [(a, c, b) for (a, b, c) in outer_tris]

    # Find directed boundary edges of outer mesh (by positional weld, ignoring UV seams!)
    pos_key_map = {}
    pos_to_outer = []
    for i, v in enumerate(outer_verts):
        pk = (round(v["p"][0] * 1e4), round(v["p"][1] * 1e4), round(v["p"][2] * 1e4))
        if pk not in pos_key_map:
            pos_key_map[pk] = i
        pos_to_outer.append(pos_key_map[pk])

    edge_count = defaultdict(int)
    edge_orig = {}
    for (a, b, c) in outer_tris:
        for (u, w) in ((a, b), (b, c), (c, a)):
            pu, pw = pos_to_outer[u], pos_to_outer[w]
            if pu == pw:
                continue
            edge_count[(pu, pw)] += 1
            edge_orig[(pu, pw)] = (u, w)

    # Stitch sidewall quads for every open boundary edge (u -> w) where reverse (w -> u) does not exist
    rim_verts = []
    rim_tris = []
    for (pu, pw), cnt in edge_count.items():
        if cnt == 1 and edge_count.get((pw, pu), 0) == 0:
            u, w = edge_orig[(pu, pw)]
            vo_u = outer_verts[u]
            vo_w = outer_verts[w]
            vi_u = inner_verts[u]
            vi_w = inner_verts[w]

            edge_vec = v_sub(vo_w["p"], vo_u["p"])
            in_vec = v_sub(vi_u["p"], vo_u["p"])
            # Outward sidewall normal: edge x inward
            rn = v_norm(v_cross(in_vec, edge_vec))

            b_idx = len(rim_verts)
            su = (vo_u["s"] - S_TIP) / (S_STEM - S_TIP) * 2.2
            sw = (vo_w["s"] - S_TIP) / (S_STEM - S_TIP) * 2.2
            rim_verts.append({"p": vo_u["p"], "n": rn, "uv": (0.04, su), "s": vo_u["s"], "phi": vo_u["phi"], "is_inner": 0.0})
            rim_verts.append({"p": vo_w["p"], "n": rn, "uv": (0.04, sw), "s": vo_w["s"], "phi": vo_w["phi"], "is_inner": 0.0})
            rim_verts.append({"p": vi_w["p"], "n": rn, "uv": (0.14, sw), "s": vi_w["s"], "phi": vi_w["phi"], "is_inner": 1.0})
            rim_verts.append({"p": vi_u["p"], "n": rn, "uv": (0.14, su), "s": vi_u["s"], "phi": vi_u["phi"], "is_inner": 1.0})

            rim_tris.append((b_idx, b_idx + 2, b_idx + 1))
            rim_tris.append((b_idx, b_idx + 3, b_idx + 2))

    # Merge inner pith + rim sidewalls into one pith mesh per petal
    offset = len(inner_verts)
    pith_verts = inner_verts + rim_verts
    pith_tris = inner_tris + [(a + offset, b + offset, c + offset) for (a, b, c) in rim_tris]

    for v in outer_verts:
        v["is_inner"] = 0.0

    return (outer_verts, outer_tris), (pith_verts, pith_tris)


def sample_real_radius_grid(pos_s_phi_r, n_s=56, n_phi=48):
    """Measure the real scanned banana's actual organic cross-section contour R_scan(s, phi)."""
    grid_sum = [[0.0] * n_phi for _ in range(n_s)]
    grid_cnt = [[0] * n_phi for _ in range(n_s)]

    for (s, phi, r) in pos_s_phi_r:
        if s < S_TIP or s > S_STEM:
            continue
        si = min(n_s - 1, max(0, int(((s - S_TIP) / (S_STEM - S_TIP)) * n_s)))
        pi = int(((phi % math.tau) / math.tau) * n_phi) % n_phi
        grid_sum[si][pi] += r
        grid_cnt[si][pi] += 1

    # Fill initial averages; fall back to ring mean for any empty bin
    grid = [[0.0] * n_phi for _ in range(n_s)]
    for si in range(n_s):
        ring_vals = [grid_sum[si][pi] / grid_cnt[si][pi] for pi in range(n_phi) if grid_cnt[si][pi] > 0]
        ring_avg = sum(ring_vals) / len(ring_vals) if ring_vals else 0.35
        for pi in range(n_phi):
            grid[si][pi] = (grid_sum[si][pi] / grid_cnt[si][pi]) if grid_cnt[si][pi] > 0 else ring_avg

    # Smooth gently to keep organic 5-faceted real banana contour while eliminating scan noise
    for _ in range(4):
        nxt = [[0.0] * n_phi for _ in range(n_s)]
        for si in range(n_s):
            sm = max(0, si - 1)
            sp = min(n_s - 1, si + 1)
            for pi in range(n_phi):
                pm = (pi - 1) % n_phi
                pp = (pi + 1) % n_phi
                nxt[si][pi] = (
                    0.36 * grid[si][pi]
                    + 0.16 * (grid[si][pm] + grid[si][pp])
                    + 0.16 * (grid[sm][pi] + grid[sp][pi])
                )
        grid = nxt

    def eval_r(s, phi):
        fs = max(0.0, min(n_s - 1.0001, ((s - S_TIP) / (S_STEM - S_TIP)) * (n_s - 1)))
        si0 = int(fs)
        ts = fs - si0
        fp = ((phi % math.tau) / math.tau) * n_phi
        pi0 = int(fp) % n_phi
        pi1 = (pi0 + 1) % n_phi
        tp = fp - int(fp)
        r0 = grid[si0][pi0] * (1 - tp) + grid[si0][pi1] * tp
        r1 = grid[si0 + 1][pi0] * (1 - tp) + grid[si0 + 1][pi1] * tp
        return r0 * (1 - ts) + r1 * ts

    return eval_r


def build_fruit_slices(frames, eval_r):
    """Build 5 separable creamy banana fruit slices contoured to the real scan's interior."""
    s_lo = S_TIP + 0.022
    s_hi = S_STEM - 0.018
    step = (s_hi - s_lo) / 5.0
    ranges = [(s_lo + i * step, s_lo + (i + 1) * step) for i in range(5)]

    phi_segs = 48
    s_segs = 14
    slices = []

    for sl, (s0, s1) in enumerate(ranges):
        side_verts = []
        side_tris = []
        cap_verts = []
        cap_tris = []

        for iseg in range(s_segs + 1):
            t = iseg / s_segs
            s = s0 + (s1 - s0) * t
            cp, T, N, B = eval_spine(frames, s)
            end_fac = 1.0
            if sl == 0 and t < 0.38:
                et = (0.38 - t) / 0.38
                end_fac = max(0.16, math.sqrt(max(0.0, 1.0 - et * et * 0.94)))
            if sl == 4 and t > 0.62:
                et = (t - 0.62) / 0.38
                end_fac = max(0.14, math.sqrt(max(0.0, 1.0 - et * et * 0.96)))

            for ip in range(phi_segs + 1):
                phi = (ip / phi_segs) * math.tau
                r_scan = eval_r(s, phi)
                # Slightly softer 3-lobed organic fruit radius cleanly tucked inside real peel inner wall
                r = r_scan * 0.78 * (1.0 + 0.025 * math.cos(3.0 * phi)) * end_fac
                r_dir = v_add(v_mul(N, math.cos(phi)), v_mul(B, math.sin(phi)))
                pt = v_add(cp, v_mul(r_dir, r))
                u = (ip / phi_segs) * 2.0
                v = ((s - s_lo) / (s_hi - s_lo)) * 2.4
                side_verts.append({"p": pt, "n": r_dir, "uv": (u, v), "s": s, "phi": phi, "is_inner": 0.0})

        stride = phi_segs + 1
        for iseg in range(s_segs):
            for ip in range(phi_segs):
                a = iseg * stride + ip
                b = a + stride
                side_tris.append((a, b, b + 1))
                side_tris.append((a, b + 1, a + 1))

        # Recompute smooth vertex normals on curved side (accounts for dome tips!)
        accum = [(0.0, 0.0, 0.0)] * len(side_verts)
        for (a, b, c) in side_tris:
            fn = v_cross(v_sub(side_verts[b]["p"], side_verts[a]["p"]), v_sub(side_verts[c]["p"], side_verts[a]["p"]))
            accum[a] = v_add(accum[a], fn)
            accum[b] = v_add(accum[b], fn)
            accum[c] = v_add(accum[c], fn)
        for i in range(len(side_verts)):
            side_verts[i]["n"] = v_norm(accum[i]) if v_len(accum[i]) > 1e-9 else side_verts[i]["n"]

        # End caps: outer dome tips go into side_verts (flesh texture); internal slice faces go into cap_verts (slice macro photo!)
        def add_cap(s_cap, flip, is_internal):
            cp, T, N, B = eval_spine(frames, s_cap)
            cap_n = v_mul(T, -1.0) if flip else T
            end_fac = 0.16 if (sl == 0 and flip) else (0.14 if (sl == 4 and not flip) else 1.0)
            target_v = cap_verts if is_internal else side_verts
            target_t = cap_tris if is_internal else side_tris

            c_idx = len(target_v)
            c_uv = (0.5, 0.5) if is_internal else (0.5, 0.5)
            target_v.append({"p": cp, "n": cap_n, "uv": c_uv, "s": s_cap, "phi": 0.0, "is_inner": 0.0})
            ring_start = len(target_v)
            for ip in range(phi_segs + 1):
                phi = (ip / phi_segs) * math.tau
                r_scan = eval_r(s_cap, phi)
                r = r_scan * 0.78 * (1.0 + 0.025 * math.cos(3.0 * phi)) * end_fac
                r_dir = v_add(v_mul(N, math.cos(phi)), v_mul(B, math.sin(phi)))
                pt = v_add(cp, v_mul(r_dir, r))
                if is_internal:
                    # Exact centered circular mapping onto photographic banana_slice_macro!
                    uv = (0.5 + 0.44 * math.cos(phi), 0.5 + 0.44 * math.sin(phi))
                else:
                    uv = (0.5 + 0.12 * math.cos(phi), 0.5 + 0.12 * math.sin(phi))
                target_v.append({"p": pt, "n": cap_n, "uv": uv, "s": s_cap, "phi": phi, "is_inner": 0.0})
            for ip in range(phi_segs):
                # Since N x B = -T, increasing phi runs CW when viewed from +T:
                if flip:
                    target_t.append((c_idx, ring_start + ip, ring_start + ip + 1))
                else:
                    target_t.append((c_idx, ring_start + ip + 1, ring_start + ip))

        add_cap(s0, True, sl > 0)
        add_cap(s1, False, sl < 4)

        cp_mid, T_mid, _, _ = eval_spine(frames, 0.5 * (s0 + s1))
        slices.append({
            "index": sl,
            "sMid": 0.5 * (s0 + s1),
            "tangent": list(T_mid),
            "side": (side_verts, side_tris),
            "caps": (cap_verts, cap_tris),
        })

    return slices


def build_phloem_strings(frames, eval_r):
    """Build 5 organic fibrous phloem bundles curving cleanly along the 5 split seams between flesh & peel."""
    strings = []
    segs = 36
    ring_sides = 6
    s_lo = S_TIP + 0.088
    s_hi = S_STEM - 0.088

    for k in range(NUM_PETALS):
        phi_base = PHI_OFFSET + k * (math.tau / NUM_PETALS)
        verts = []
        tris = []
        for iseg in range(segs + 1):
            t = iseg / segs
            s = s_lo + (s_hi - s_lo) * t
            cp, T, N, B = eval_spine(frames, s)
            wobble = math.sin(t * 10.0 + k * 1.9) * 0.04 + math.sin(t * 21.0 + k * 3.1) * 0.012
            phi = phi_base + wobble
            r_scan = eval_r(s, phi)
            # Hug smoothly against fruit surface and taper gently inward at tips
            end_pinch = 0.88 + 0.12 * math.sin(t * math.pi)
            r = r_scan * 0.815 * end_pinch
            r_dir = v_add(v_mul(N, math.cos(phi)), v_mul(B, math.sin(phi)))
            center = v_add(cp, v_mul(r_dir, r))

            # Local frame around phloem strand (right-handed outward normal)
            tang_dir = v_norm(v_cross(r_dir, T))
            str_rad = 0.0125 * (0.18 + 0.82 * (math.sin(t * math.pi) ** 0.55))
            for j in range(ring_sides + 1):
                a = (j / ring_sides) * math.tau
                n = v_add(v_mul(r_dir, math.cos(a)), v_mul(tang_dir, math.sin(a)))
                pt = v_add(center, v_mul(n, str_rad))
                verts.append({"p": pt, "n": n, "uv": (j / ring_sides, t * 3.0), "s": s, "phi": phi_base, "is_inner": 0.0})

        stride = ring_sides + 1
        for iseg in range(segs):
            for j in range(ring_sides):
                a = iseg * stride + j
                b = a + stride
                tris.append((a, b, b + 1))
                tris.append((a, b + 1, a + 1))

        cp_mid, _, N_mid, B_mid = eval_spine(frames, 0.5 * (s_lo + s_hi))
        rad_mid = v_add(v_mul(N_mid, math.cos(phi_base)), v_mul(B_mid, math.sin(phi_base)))
        strings.append({
            "index": k,
            "phi": phi_base,
            "radialDir": list(rad_mid),
            "mesh": (verts, tris),
        })
    return strings


def add_cut_cap_to_scan_piece(verts, tris, frames, s_cut, flip_normal):
    """Close the open cross-section on the real scanned stem base or floral tip so it looks solid when exploded."""
    cp, T, N, B = eval_spine(frames, s_cut)
    cap_n = v_mul(T, -1.0) if flip_normal else T

    # Gather ring vertices near s_cut sorted by phi
    ring = [v for v in verts if abs(v["s"] - s_cut) < 0.008]
    if len(ring) < 6:
        return [], []
    ring.sort(key=lambda v: v["phi"])
    # Deduplicate close angles
    dedup = []
    for v in ring:
        if not dedup or abs(v["phi"] - dedup[-1]["phi"]) > 0.02:
            dedup.append(v)
    if len(dedup) < 6:
        return [], []

    cap_v = [{"p": cp, "n": cap_n, "uv": (0.5, 0.5), "s": s_cut, "phi": 0.0, "is_inner": 0.0}]
    for v in dedup:
        cap_v.append({
            "p": v["p"],
            "n": cap_n,
            "uv": (0.5 + 0.35 * math.cos(v["phi"]), 0.5 + 0.35 * math.sin(v["phi"])),
            "s": s_cut,
            "phi": v["phi"],
            "is_inner": 0.0,
        })
    cap_t = []
    m = len(dedup)
    for i in range(m):
        a = 1 + i
        b = 1 + ((i + 1) % m)
        if flip_normal:
            cap_t.append((0, a, b))
        else:
            cap_t.append((0, b, a))
    return cap_v, cap_t


def pack_mesh(buf, verts, tris, include_meta=False):
    """Append packed binary Float32/Uint32 buffers and return JSON descriptor."""
    def align4():
        rem = len(buf) % 4
        if rem:
            buf.extend(b"\x00" * (4 - rem))

    align4()
    pos_off = len(buf)
    for v in verts:
        buf.extend(struct.pack("<fff", v["p"][0], v["p"][1], v["p"][2]))

    norm_off = len(buf)
    for v in verts:
        buf.extend(struct.pack("<fff", v["n"][0], v["n"][1], v["n"][2]))

    uv_off = len(buf)
    for v in verts:
        buf.extend(struct.pack("<ff", v["uv"][0], v["uv"][1]))

    meta_off = None
    if include_meta:
        meta_off = len(buf)
        for v in verts:
            buf.extend(struct.pack("<fff", v["s"], v["phi"], v.get("is_inner", 0.0)))

    idx_off = len(buf)
    for (a, b, c) in tris:
        buf.extend(struct.pack("<III", a, b, c))

    desc = {
        "vertexCount": len(verts),
        "indexCount": len(tris) * 3,
        "posOffset": pos_off,
        "normOffset": norm_off,
        "uvOffset": uv_off,
        "idxOffset": idx_off,
    }
    if include_meta:
        desc["metaOffset"] = meta_off
    return desc


def main():
    pos, norm, uv, tris = load_bananas_d()
    frames, arc_len = fit_spine(pos, n_samples=128)
    print(f"Loaded real scan bananas_d: {len(pos)} verts, {len(tris)} tris, spine arc length={arc_len:.3f}")

    # Project all original scan vertices onto the traced spine
    v_full = []
    pos_s_phi_r = []
    for i in range(len(pos)):
        s, phi, r = project_to_spine(pos[i], frames)
        v_full.append({"p": pos[i], "n": norm[i], "uv": uv[i], "s": s, "phi": phi, "is_inner": 0.0})
        pos_s_phi_r.append((s, phi, r))

    # 1. Exact untouched intact photogrammetry mesh (zero-seam hero render when Peel=0, Explode=0)
    intact_verts = v_full
    intact_tris = tris

    # 2. Sutherland-Hodgman axial & angular dissection of real scan triangles
    tip_tris_raw = []
    stem_tris_raw = []
    petal_tris_raw = [[] for _ in range(NUM_PETALS)]

    for (i0, i1, i2) in tris:
        tri = [v_full[i0], v_full[i1], v_full[i2]]

        # Floral tip (s <= S_TIP)
        poly_tip = clip_polygon_halfspace(tri, "s", S_TIP, keep_ge=False)
        tip_tris_raw.extend(fan_triangulate(poly_tip))

        # Woody pedicel stem (s >= S_STEM)
        poly_stem = clip_polygon_halfspace(tri, "s", S_STEM, keep_ge=True)
        stem_tris_raw.extend(fan_triangulate(poly_stem))

        # Peel body (S_TIP <= s <= S_STEM)
        poly_mid = clip_polygon_halfspace(tri, "s", S_TIP, keep_ge=True)
        poly_mid = clip_polygon_halfspace(poly_mid, "s", S_STEM, keep_ge=False)
        if not poly_mid:
            continue

        # Clip each body sub-triangle cleanly against the 5 angular petal sectors!
        for sub_tri in fan_triangulate(poly_mid):
            u0, u1, u2 = unwrap_tri_phi(sub_tri[0], sub_tri[1], sub_tri[2])
            phi_min_t = min(u0["phi"], u1["phi"], u2["phi"])
            phi_max_t = max(u0["phi"], u1["phi"], u2["phi"])

            for k in range(NUM_PETALS):
                a0 = PHI_OFFSET + k * (math.tau / NUM_PETALS)
                a1 = a0 + (math.tau / NUM_PETALS)
                # Check sector shifts (-2pi, 0, +2pi) so triangles straddling 0/2pi clip seamlessly
                for shift in (-math.tau, 0.0, math.tau):
                    sa0 = a0 + shift
                    sa1 = a1 + shift
                    if phi_max_t < sa0 - 1e-6 or phi_min_t > sa1 + 1e-6:
                        continue
                    p_sec = clip_polygon_halfspace([u0, u1, u2], "phi", sa0, keep_ge=True)
                    p_sec = clip_polygon_halfspace(p_sec, "phi", sa1, keep_ge=False)
                    if p_sec:
                        # Normalize phi back to [0, 2*pi)
                        for vt in p_sec:
                            vt["phi"] = vt["phi"] % math.tau
                        petal_tris_raw[k].extend(fan_triangulate(p_sec))

    tip_verts, tip_tris = weld_verts(tip_tris_raw)
    tip_cap_v, tip_cap_t = add_cut_cap_to_scan_piece(tip_verts, tip_tris, frames, S_TIP, flip_normal=False)

    stem_verts, stem_tris = weld_verts(stem_tris_raw)
    stem_cap_v, stem_cap_t = add_cut_cap_to_scan_piece(stem_verts, stem_tris, frames, S_STEM, flip_normal=True)

    petals_built = []
    for k in range(NUM_PETALS):
        outer_m, pith_m = build_double_walled_petal(petal_tris_raw[k], frames, k)
        phi_center = (PHI_OFFSET + (k + 0.5) * (math.tau / NUM_PETALS)) % math.tau
        _, _, N_mid, B_mid = eval_spine(frames, 0.5 * (S_TIP + S_STEM))
        rad_dir = v_add(v_mul(N_mid, math.cos(phi_center)), v_mul(B_mid, math.sin(phi_center)))
        petals_built.append({
            "index": k,
            "phiCenter": phi_center,
            "radialDir": list(rad_dir),
            "outer": outer_m,
            "pith": pith_m,
        })
        print(f"  Petal {k}: outer={len(outer_m[1])} tris, pith+rim={len(pith_m[1])} tris")

    # 3. Extract real cross-section radius field -> build 5 fruit slices & 5 phloem strings
    eval_r = sample_real_radius_grid(pos_s_phi_r)
    fruit_slices = build_fruit_slices(frames, eval_r)
    phloem_strings = build_phloem_strings(frames, eval_r)
    print(f"Built stem ({len(stem_tris)} tris), tip ({len(tip_tris)} tris), 5 fruit slices, 5 phloem strands.")

    # 4. Pack everything into compact binary + JSON manifest
    bin_buf = bytearray()
    cp_stem, T_stem, N_stem, B_stem = eval_spine(frames, S_STEM)
    cp_tip, T_tip, _, _ = eval_spine(frames, S_TIP)

    manifest = {
        "version": 1,
        "sTip": S_TIP,
        "sStem": S_STEM,
        "arcLength": arc_len,
        "stemAnchor": {"p": list(cp_stem), "T": list(T_stem), "N": list(N_stem), "B": list(B_stem)},
        "tipAnchor": {"p": list(cp_tip), "T": list(T_tip)},
        "spine": [
            {"p": list(f["p"]), "T": list(f["T"]), "N": list(f["N"]), "B": list(f["B"])}
            for f in frames
        ],
        "intactOuter": pack_mesh(bin_buf, intact_verts, intact_tris, include_meta=False),
        "pedicelStem": {
            "outer": pack_mesh(bin_buf, stem_verts, stem_tris, include_meta=False),
            "cap": pack_mesh(bin_buf, stem_cap_v, stem_cap_t, include_meta=False),
        },
        "floralTip": {
            "outer": pack_mesh(bin_buf, tip_verts, tip_tris, include_meta=False),
            "cap": pack_mesh(bin_buf, tip_cap_v, tip_cap_t, include_meta=False),
        },
        "peelPetals": [
            {
                "index": pt["index"],
                "phiCenter": pt["phiCenter"],
                "radialDir": pt["radialDir"],
                "outer": pack_mesh(bin_buf, pt["outer"][0], pt["outer"][1], include_meta=True),
                "pith": pack_mesh(bin_buf, pt["pith"][0], pt["pith"][1], include_meta=True),
            }
            for pt in petals_built
        ],
        "fruitSlices": [
            {
                "index": sl["index"],
                "sMid": sl["sMid"],
                "tangent": sl["tangent"],
                "side": pack_mesh(bin_buf, sl["side"][0], sl["side"][1], include_meta=False),
                "caps": pack_mesh(bin_buf, sl["caps"][0], sl["caps"][1], include_meta=False),
            }
            for sl in fruit_slices
        ],
        "phloemStrings": [
            {
                "index": st["index"],
                "phi": st["phi"],
                "radialDir": st["radialDir"],
                "mesh": pack_mesh(bin_buf, st["mesh"][0], st["mesh"][1], include_meta=False),
            }
            for st in phloem_strings
        ],
    }

    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_BIN, "wb") as f:
        f.write(bin_buf)
    with open(OUT_JSON, "w") as f:
        json.dump(manifest, f)

    print(f"Wrote {OUT_BIN} ({len(bin_buf)/1024:.1f} KB) and {OUT_JSON} ({os.path.getsize(OUT_JSON)/1024:.1f} KB)")


if __name__ == "__main__":
    main()
