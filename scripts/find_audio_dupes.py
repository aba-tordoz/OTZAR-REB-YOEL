"""
Intensive Multi-Speed, Remaster-Invariant Exhaustive Duplicate Detector for Otzar Reb Yoel.

Reads extracted 8 Hz x 6 speech-band signatures from raw_cache/audio_sigs.sqlite
(produced by scripts/harvest_audio_sigs.py) and performs:
  Phase 1 (Exhaustive SharedMemory ProcessPool All-vs-All 2 Hz FFT Screening, speeds 0.93..1.07):
    Checks EVERY pair of tracks (idx_a < idx_b sorted by length, ratio <= 4.2x, non-same pk)
    using OS SharedMemory target slabs (~1.1 GB total across 12 processes, zero GIL contention!)
    and next_fast_len padding, saving per-slab checkpoints to raw_cache/coarse_ckpt.json.
  Phase 2 (Fine 8 Hz x 6-band Multi-Anchor Verification):
    Verifies every coarse candidate at 0.4% speed granularity across 4 distributed 45s anchors,
    using lag-cluster collinearity (survives edited pauses/cuts inside remasters!)
    as well as strong continuous partial-overlap verification (trimmed intros/splits).

Writes verified pairs to scripts/audio_dupes.json + raw_cache/dupes_intensive_report.json.
"""
import argparse
import gc
import glob
import json
import os
import sqlite3
import time
import zlib
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, as_completed
from multiprocessing import shared_memory

import numpy as np
from scipy.fft import irfft as scipy_irfft
from scipy.fft import next_fast_len
from scipy.signal import fftconvolve

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(BASE_DIR, "raw_cache", "audio_sigs.sqlite")
DUPES_OUT = os.path.join(BASE_DIR, "scripts", "audio_dupes.json")
REPORT_OUT = os.path.join(BASE_DIR, "raw_cache", "dupes_intensive_report.json")
COARSE_CKPT = os.path.join(BASE_DIR, "raw_cache", "coarse_ckpt.json")

FPS_FINE = 8.0
QUANT_SCALE = 20.0
COARSE_SPEEDS = (0.94, 1.00, 1.06)
LATE_SPEEDS = (0.96, 1.00, 1.04)

# Global worker state in ProcessPoolExecutor processes
_G = {}


def load_metadata():
    items = []
    for p in sorted(glob.glob(os.path.join(BASE_DIR, "data", "chunks", "*.js"))):
        if "_pdf" in p or "seforim" in p:
            continue
        with open(p, encoding="utf-8") as fh:
            raw = fh.read()
        items.extend(json.loads(raw[raw.index("[") : raw.rindex("]") + 1]))
    return {x["id"]: x for x in items}


def load_sig_8hz(blob, n_frames):
    arr = np.frombuffer(zlib.decompress(blob), dtype=np.int8).reshape((n_frames, 6))
    return arr.astype(np.float32) / QUANT_SCALE


def sig8_to_2hz_2band_i8(blob, n_frames):
    S8 = load_sig_8hz(blob, n_frames)
    m = (len(S8) // 4) * 4
    if m < 40:
        return None
    S2_6 = S8[:m].reshape(-1, 4, 6).mean(axis=1)
    # Two clean macro-speech bands [200..900 Hz, 900..3400 Hz]: half RAM/FFT cost with full coarse separation
    S2_2 = np.stack(
        [
            S2_6[:, :3].mean(axis=1),
            S2_6[:, 3:].mean(axis=1),
        ],
        axis=1,
    )
    return np.clip(np.round(S2_2 * QUANT_SCALE), -127, 127).astype(np.int8)


def best_flux_patch(Sa, wf, lo_frac=0.18, hi_frac=0.76):
    La = len(Sa)
    if wf >= La:
        return 0
    s_lo = max(0, min(La - wf, int(lo_frac * La)))
    s_hi = max(s_lo, min(La - wf, int(hi_frac * La)))
    if s_hi <= s_lo:
        return s_lo
    # Score candidate windows by frame-to-frame speech modulation flux penalized by extreme silence-step jumps
    df = np.sum(np.diff(Sa, axis=0, prepend=Sa[:1]) ** 2, axis=1)
    sat = np.sum(np.abs(Sa) > 4.2, axis=1).astype(np.float32)
    cs_df = np.concatenate([[0.0], np.cumsum(df)])
    cs_sat = np.concatenate([[0.0], np.cumsum(sat)])
    step = max(1, (s_hi - s_lo) // 20)
    best_s = s_lo
    best_sc = -1.0
    for s in range(s_lo, s_hi + 1, step):
        val = float(cs_df[s + wf] - cs_df[s]) / (1.0 + 0.25 * float(cs_sat[s + wf] - cs_sat[s]))
        if val > best_sc:
            best_sc = val
            best_s = s
    return best_s


def build_query_patches(Sa, nfft, late=False):
    La = len(Sa)
    if late:
        wf = min(85, max(36, La // 3))
        s0 = best_flux_patch(Sa, wf, 0.65, 0.88)
        spds = LATE_SPEEDS
    else:
        wf = min(90, max(36, La // 2))
        s0 = best_flux_patch(Sa, wf, 0.18, 0.76)
        spds = COARSE_SPEEDS
    patch = Sa[s0 : s0 + wf]
    out = []
    p_len = len(patch)
    xp_src = np.arange(p_len)
    for spd in spds:
        nl = max(30, int(round(p_len * spd)))
        xp = np.linspace(0, p_len - 1, nl)
        res = np.stack([np.interp(xp, xp_src, patch[:, c]) for c in range(2)], axis=1).astype(np.float32)
        res -= res.mean(axis=0, keepdims=True)
        norm = float(np.sqrt(np.sum(res ** 2)) + 1e-8)
        Fq = (np.conj(np.fft.rfft(res, n=nfft, axis=0)) / norm).astype(np.complex64)
        out.append((spd, nl, Fq))
    return out


def _coarse_proc_init(shm_t_name, t_tot_frames, track_offsets, track_lens, track_ids, track_pks):
    shm_t = shared_memory.SharedMemory(name=shm_t_name)
    _G["shm_t"] = shm_t
    _G["t_buf"] = np.ndarray((t_tot_frames, 2), dtype=np.int8, buffer=shm_t.buf)
    _G["offsets"] = track_offsets
    _G["lens"] = track_lens
    _G["ids"] = track_ids
    _G["pks"] = track_pks


def _coarse_proc_worker(
    q_indices,
    slab_j0,
    slab_M,
    nfft,
    shm_f_name,
    shm_cs_name,
    shm_inv_name,
    std_nl_map,
):
    shm_f = shared_memory.SharedMemory(name=shm_f_name)
    shm_cs = shared_memory.SharedMemory(name=shm_cs_name)
    shm_inv = shared_memory.SharedMemory(name=shm_inv_name)
    try:
        K = nfft // 2 + 1
        F_slab = np.ndarray((slab_M, K, 2), dtype=np.complex64, buffer=shm_f.buf)
        cs_slab = np.ndarray((slab_M, nfft + 1), dtype=np.float32, buffer=shm_cs.buf)
        n_std = len(std_nl_map)
        inv_all = np.ndarray((n_std, slab_M, nfft), dtype=np.float32, buffer=shm_inv.buf)

        t_buf = _G["t_buf"]
        offsets = _G["offsets"]
        lens = _G["lens"]
        ids = _G["ids"]
        pks_meta = _G["pks"]

        slab_lens = lens[slab_j0 : slab_j0 + slab_M]
        slab_ids = ids[slab_j0 : slab_j0 + slab_M]
        slab_pks = pks_meta[slab_j0 : slab_j0 + slab_M]

        local_inv_cache = {}
        hits = []
        MBATCH = 192

        def get_inv(nl):
            idx = std_nl_map.get(nl)
            if idx is not None:
                return inv_all[idx]
            arr = local_inv_cache.get(nl)
            if arr is not None:
                return arr
            arr = np.zeros((slab_M, nfft), dtype=np.float32)
            V = slab_lens - nl + 1
            max_V = int(V[-1])
            if max_V >= 10:
                wsq = np.maximum(cs_slab[:, nl : nl + max_V] - cs_slab[:, :max_V], 0.04)
                inv_vals = 1.0 / np.sqrt(wsq)
                for m in range(slab_M):
                    vm = int(V[m])
                    if vm >= 10:
                        arr[m, :vm] = inv_vals[m, :vm]
            if len(local_inv_cache) > 12:
                local_inv_cache.clear()
            local_inv_cache[nl] = arr
            return arr

        for qi in q_indices:
            off0 = int(offsets[qi])
            La = int(lens[qi])
            if La < 50:
                continue
            start_m = max(0, (qi + 1) - slab_j0)
            if start_m >= slab_M:
                continue

            max_len_allowed = int(La * 4.2)
            end_m = int(np.searchsorted(slab_lens, max_len_allowed, side="right"))
            if end_m <= start_m:
                continue

            q_id = ids[qi]
            q_pk = pks_meta[qi]
            Sa = t_buf[off0 : off0 + La].astype(np.float32) / QUANT_SCALE
            sub_max_L = int(slab_lens[end_m - 1])
            q_main = build_query_patches(Sa, nfft, late=False)
            q_late = build_query_patches(Sa, nfft, late=True) if sub_max_L > La * 1.75 else None

            best_for_m = {}
            for b0 in range(start_m, end_m, MBATCH):
                b1 = min(end_m, b0 + MBATCH)
                f_slice = F_slab[b0:b1]
                lens_slice = slab_lens[b0:b1]

                batches = [(q_main, 0, f_slice, lens_slice)]
                if q_late is not None and int(lens_slice[-1]) > La * 1.75:
                    lf = int(np.searchsorted(lens_slice, int(La * 1.75) + 1, side="left"))
                    if lf < len(lens_slice):
                        batches.append((q_late, lf, f_slice[lf:], lens_slice[lf:]))

                for specs, lf_off, bf, blens in batches:
                    for spd, nl, Fq in specs:
                        if int(blens[-1]) - nl + 1 < 10:
                            continue
                        inv_nl = get_inv(nl)
                        inv_slice = inv_nl[b0 + lf_off : b1]
                        prod = np.einsum("mfc,fc->mf", bf, Fq)
                        ccs = scipy_irfft(prod, n=nfft, axis=1, workers=1)
                        np.multiply(ccs, inv_slice, out=ccs)
                        pks = ccs.max(axis=1)
                        for loc_m in np.flatnonzero(pks >= 0.43):
                            glob_m = b0 + lf_off + int(loc_m)
                            if q_pk and q_pk == slab_pks[glob_m]:
                                continue
                            v_len = int(slab_lens[glob_m]) - nl + 1
                            if v_len < 10:
                                continue
                            c_vec = ccs[loc_m, :v_len]
                            pk = float(pks[loc_m])
                            z = (pk - float(np.mean(c_vec))) / (float(np.std(c_vec)) + 1e-6)
                            if z >= 4.75 and pk >= 0.43:
                                prev = best_for_m.get(glob_m)
                                if not prev or z > prev[0]:
                                    best_for_m[glob_m] = (z, pk, spd)

            for glob_m, (z, pk, spd) in best_for_m.items():
                hits.append((q_id, slab_ids[glob_m], round(z, 2), round(pk, 3), spd))
        return hits
    finally:
        shm_f.close()
        shm_cs.close()
        shm_inv.close()


def _verify_init(db_path):
    _G["conn"] = sqlite3.connect(db_path, timeout=30)


def _reverify_filter_worker(cand_batch):
    conn = _G["conn"]
    cache = {}

    def get_sig8(iid):
        if iid not in cache:
            row = conn.execute("SELECT n_frames, q8, pcm_d FROM sigs WHERE id=? AND status='ok'", (iid,)).fetchone()
            if not row or not row[1]:
                cache[iid] = (None, 0.0)
            else:
                cache[iid] = (load_sig_8hz(row[1], row[0]), float(row[2] or 0.0))
        if len(cache) > 120:
            for k in list(cache.keys())[:40]:
                del cache[k]
        return cache[iid]

    verified = []
    for a, b, cz, cpk, cspd in cand_batch:
        Sa, da = get_sig8(a)
        Sb, db = get_sig8(b)
        if Sa is None or Sb is None:
            continue
        swapped = False
        if len(Sa) > len(Sb):
            Sa, Sb = Sb, Sa
            da, db = db, da
            cspd = 1.0 / cspd
            swapped = True

        La, Lb = len(Sa), len(Sb)
        win_f = min(int(45 * FPS_FINE), max(100, La // 3))
        anchors = []
        for fr in (0.18, 0.40, 0.62, 0.82):
            s0 = max(0, min(La - win_f, int(fr * La - win_f // 2)))
            if not anchors or abs(s0 - anchors[-1]) >= win_f // 2:
                anchors.append(s0)

        B_sq = np.sum(Sb ** 2, axis=1)
        B_cs = np.concatenate([[0.0], np.cumsum(B_sq)])
        # Precompute Sb FFT ONCE across all speed/anchor trials (~15x faster than per-anchor fftconvolve)
        max_nl = min(Lb - 5, int(round(win_f * 1.15)) + 8)
        nfft8 = next_fast_len(Lb + max_nl + 16)
        F_Sb = np.fft.rfft(Sb, n=nfft8, axis=0).astype(np.complex64)

        speeds = sorted({
            s for base in ({cspd, round(1.0 / cspd, 4), 1.000} if abs(cspd - 1.0) > 0.002 else {1.000})
            for d in (-0.032, -0.028, -0.024, -0.020, -0.016, -0.012, -0.008, -0.004, 0.0, 0.004, 0.008, 0.012, 0.016, 0.020, 0.024, 0.028, 0.032)
            for s in [round(base + d, 3)]
            if 0.88 <= s <= 1.12
        })
        best = None
        best_partial = None

        for spd in speeds:
            a_hits = []
            for s0 in anchors:
                patch = Sa[s0 : s0 + win_f]
                nl = max(60, int(round(len(patch) * spd)))
                if nl > Lb - 10:
                    continue
                xp = np.linspace(0, len(patch) - 1, nl)
                res = np.stack([np.interp(xp, np.arange(len(patch)), patch[:, c]) for c in range(6)], axis=1).astype(np.float32)
                res -= res.mean(axis=0, keepdims=True)
                norm_a = float(np.sqrt(np.sum(res ** 2)) + 1e-8)
                Fq = np.conj(np.fft.rfft(res, n=nfft8, axis=0)).astype(np.complex64)
                cc_sum = scipy_irfft(np.sum(F_Sb * Fq, axis=1), n=nfft8, workers=1)[: Lb - nl + 1]
                win_b_sq = np.maximum(B_cs[nl:] - B_cs[:-nl], 0.05)
                corr = cc_sum / (norm_a * np.sqrt(win_b_sq))
                bi = int(np.argmax(corr))
                pk = float(corr[bi])
                z = (pk - float(np.mean(corr))) / (float(np.std(corr)) + 1e-6)
                wsq_pk = float(win_b_sq[bi])
                a_s = s0 / FPS_FINE
                b_s = bi / FPS_FINE
                lag_s = b_s - a_s * spd
                a_hits.append((a_s, b_s, pk, z, lag_s, wsq_pk))

            # Reject dead-air / ultra-quiet static spikes via active speech energy (wsq_pk >= 2.5)
            good = [h for h in a_hits if h[2] >= 0.48 and h[3] >= 6.2 and h[5] >= 2.5]
            top2_r = sum(sorted([h[2] for h in a_hits], reverse=True)[:2]) / max(1, min(2, len(a_hits)))

            def _valid_kinematic_seq(seq):
                if len(seq) < 2:
                    return False
                seq_s = sorted(seq, key=lambda x: x[0])
                for k in range(len(seq_s) - 1):
                    da_s = seq_s[k + 1][0] - seq_s[k][0]
                    db_s = seq_s[k + 1][1] - seq_s[k][1]
                    if db_s < max(8.0, 0.50 * da_s) or db_s > 1.50 * max(30.0, da_s):
                        return False
                return True

            # Tight lag-cluster collinearity (20s spread max; 15s for 2-anchor borderline sim)
            collinear = []
            for g in good:
                cl = [h for h in good if abs(h[4] - g[4]) <= 20.0]
                if not _valid_kinematic_seq(cl):
                    continue
                if len(cl) == 2:
                    sp = abs(cl[0][4] - cl[1][4])
                    avg_pk = 0.5 * (cl[0][2] + cl[1][2])
                    mz = max(cl[0][3], cl[1][3])
                    if avg_pk < 0.54 and sp > 15.0 and mz < 8.5:
                        continue
                if len(cl) > len(collinear) or (len(cl) == len(collinear) and sum(x[2] for x in cl) > sum(x[2] for x in collinear)):
                    collinear = cl

            mono_good = []
            if len(collinear) < 2 and len(good) >= 3:
                g_ord = sorted(good, key=lambda x: x[0])
                if _valid_kinematic_seq(g_ord) and (sum(h[2] for h in g_ord) / len(g_ord)) >= 0.54:
                    mono_good = g_ord
                    collinear = g_ord

            for h in good:
                if h[2] >= 0.64 and h[3] >= 8.8:
                    if not best_partial or h[3] > best_partial[1][3]:
                        best_partial = (spd, h)

            score = (len(collinear) * 10.0) + sum(h[2] for h in collinear) + top2_r
            if not best or score > best[0]:
                best = (score, spd, a_hits, good, collinear, top2_r, bool(mono_good))

        if not best:
            continue
        _, b_spd, a_hits, good, collinear, top2_r, is_mid_edit = best
        is_match = False
        kind = ""
        final_sim = top2_r
        max_z = max((h[3] for h in a_hits), default=0.0)
        off_s = 0.0

        if len(collinear) >= 2 and top2_r >= 0.52:
            is_match = True
            med_lag = float(np.median([h[4] for h in collinear]))
            off_s = -med_lag if swapped else med_lag
            eff_spd = (1.0 / b_spd) if swapped else b_spd
            final_sim = sum(h[2] for h in collinear) / len(collinear)
            if abs(eff_spd - 1.0) >= 0.008:
                kind = "speed+remaster"
            elif is_mid_edit or abs(off_s) >= 2.0 or abs(da - db) >= 8.0:
                kind = "offset/edit"
            else:
                kind = "remaster" if final_sim < 0.90 else "exact"
        elif best_partial is not None:
            p_spd, h = best_partial
            ext_len = min(La, int(110 * FPS_FINE))
            s0 = max(0, min(La - ext_len, int(h[0] * FPS_FINE)))
            patch = Sa[s0 : s0 + ext_len]
            nl = int(round(len(patch) * p_spd))
            if nl >= int(45 * FPS_FINE) and nl <= Lb - 10:
                xp = np.linspace(0, len(patch) - 1, nl)
                res = np.stack([np.interp(xp, np.arange(len(patch)), patch[:, c]) for c in range(6)], axis=1).astype(np.float32)
                res -= res.mean(axis=0, keepdims=True)
                norm_a = float(np.sqrt(np.sum(res ** 2)) + 1e-8)
                Fq = np.conj(np.fft.rfft(res, n=nfft8, axis=0)).astype(np.complex64)
                cc_sum = scipy_irfft(np.sum(F_Sb * Fq, axis=1), n=nfft8, workers=1)[: Lb - nl + 1]
                win_b_sq = np.maximum(B_cs[nl:] - B_cs[:-nl], 0.05)
                corr = cc_sum / (norm_a * np.sqrt(win_b_sq))
                bi = int(np.argmax(corr))
                pk2 = float(corr[bi])
                z2 = (pk2 - float(np.mean(corr))) / (float(np.std(corr)) + 1e-6)
                if pk2 >= 0.62 and z2 >= 9.5 and float(win_b_sq[bi]) >= 4.0:
                    is_match = True
                    kind = "partial_overlap"
                    b_spd = p_spd
                    final_sim = pk2
                    max_z = z2
                    lag2 = bi / FPS_FINE - (s0 / FPS_FINE) * p_spd
                    off_s = -lag2 if swapped else lag2

        if is_match:
            eff_spd = (1.0 / b_spd) if swapped else b_spd
            canon_spd = eff_spd if a < b else (1.0 / eff_spd)
            verified.append(
                {
                    "a": a if a < b else b,
                    "b": b if a < b else a,
                    "sim": round(min(1.0, float(final_sim)), 3),
                    "z": round(float(max_z), 1),
                    "spd": round(float(canon_spd), 4),
                    "off_s": round(float(off_s if a < b else -off_s), 1),
                    "gap": round(float(final_sim - 0.35), 3),
                    "anchors": len(collinear) if kind != "partial_overlap" else 1,
                    "kind": kind,
                }
            )
    return verified


_verify_worker = _reverify_filter_worker


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=10, help="Worker processes for Phase 1 & Phase 2")
    ap.add_argument("--slab-size", type=int, default=768, help="Max targets per FFT slab")
    ap.add_argument("--bench-slab", type=int, default=-1, help="Run only slab index N and report timing/RAM")
    ap.add_argument("--no-resume", action="store_true", help="Ignore existing coarse_ckpt.json")
    ap.add_argument("--reverify", action="store_true", help="Re-verify candidates from existing report/dupes strictly in 8Hz")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    t0 = time.time()
    items_by_id = load_metadata()
    conn = sqlite3.connect(DB_PATH, timeout=30)
    if args.reverify:
        raw_src = os.path.join(BASE_DIR, "raw_cache", "dupes_intensive_report_raw5760.json")
        src_path = raw_src if os.path.exists(raw_src) else REPORT_OUT
        avail_rows = conn.execute("SELECT id FROM sigs WHERE status='ok'").fetchall()
        conn.close()
        available_ids = {r[0] for r in avail_rows if r[0] in items_by_id}
        rep_pairs = json.load(open(src_path, encoding="utf-8")).get("pairs", []) if os.path.exists(src_path) else []
        existing_dupes = json.load(open(DUPES_OUT, encoding="utf-8")).get("pairs", []) if os.path.exists(DUPES_OUT) else []
        seen_k = {}
        for row in rep_pairs + existing_dupes:
            ia, ib = row.get("a"), row.get("b")
            if ia in available_ids and ib in available_ids and ia != ib:
                k = (ia, ib) if ia < ib else (ib, ia)
                if k not in seen_k:
                    seen_k[k] = (k[0], k[1], float(row.get("z", 6.0)), float(row.get("sim", 0.5)), float(row.get("spd", 1.0)))
        cand_list = list(seen_k.values())
        t1 = time.time()
        print(f"Re-verifying {len(cand_list)} pairs from {os.path.basename(src_path)} strictly at 8Hz x 6-band...", flush=True)
    else:
        rows = conn.execute("SELECT id, src, n_frames, q8, pcm_d FROM sigs WHERE status='ok'").fetchall()
        conn.close()
        print(f"Loaded {len(rows)} OK acoustic signatures from {DB_PATH}", flush=True)

    if not args.reverify:
        tracks = []
        for iid, src, nf, blob, pd in rows:
            it = items_by_id.get(iid)
            if not it:
                continue
            S2_i8 = sig8_to_2hz_2band_i8(blob, nf)
            if S2_i8 is None or len(S2_i8) < 50:
                continue
            tracks.append((iid, it.get("pk") or "", S2_i8))

        tracks.sort(key=lambda t: (len(t[2]), t[0]))
        available_ids = {t[0] for t in tracks}
        N = len(tracks)
        track_ids = [t[0] for t in tracks]
        track_pks = [t[1] for t in tracks]
        track_lens = np.array([len(t[2]) for t in tracks], dtype=np.int32)
        t_tot_frames = int(np.sum(track_lens))
        track_offsets = np.zeros(N, dtype=np.int64)
        track_offsets[1:] = np.cumsum(track_lens[:-1], dtype=np.int64)

        shm_t = shared_memory.SharedMemory(create=True, size=t_tot_frames * 2)
        shm_f = shm_cs = shm_inv = None
        try:
            t_view = np.ndarray((t_tot_frames, 2), dtype=np.int8, buffer=shm_t.buf)
            for i, (_, _, arr) in enumerate(tracks):
                o = int(track_offsets[i])
                t_view[o : o + len(arr)] = arr
            del tracks
            gc.collect()
            print(f"Prepared {N} tracks in {time.time()-t0:.1f}s (SharedMemory int8 2-band: {t_tot_frames*2/1e6:.1f} MB)", flush=True)

            slabs = []
            cur = 0
            while cur < N:
                j1 = min(N, cur + args.slab_size)
                while j1 > cur + 128 and (j1 - cur) * int(track_lens[j1 - 1]) > 768 * 8500:
                    j1 = cur + max(128, (j1 - cur) * 3 // 4)
                slabs.append((cur, j1))
                cur = j1
            n_slabs = len(slabs)

            ckpt_done = {}
            if not args.no_resume and args.bench_slab < 0 and os.path.exists(COARSE_CKPT):
                try:
                    ckpt_done = json.load(open(COARSE_CKPT, encoding="utf-8"))
                    print(f"Resuming coarse scan with {len(ckpt_done)}/{n_slabs} slabs in checkpoint", flush=True)
                except Exception:
                    ckpt_done = {}

            std_nls = sorted({round(90 * s) for s in COARSE_SPEEDS} | {round(85 * s) for s in LATE_SPEEDS})
            std_nl_map = {nl: idx for idx, nl in enumerate(std_nls)}
            n_std = len(std_nls)

            t1 = time.time()
            with ProcessPoolExecutor(
                max_workers=args.workers,
                initializer=_coarse_proc_init,
                initargs=(shm_t.name, t_tot_frames, track_offsets, track_lens, track_ids, track_pks),
            ) as ex:
                for si, (j0, j1) in enumerate(slabs):
                    if args.bench_slab >= 0 and si != args.bench_slab:
                        continue
                    if str(si) in ckpt_done:
                        continue

                    ts = time.time()
                    min_Lb = int(track_lens[j0])
                    max_Lb = int(track_lens[j1 - 1])
                    nfft = next_fast_len(max_Lb + 180)
                    M = j1 - j0
                    K = nfft // 2 + 1
                    slab_lens = track_lens[j0:j1]

                    shm_f = shared_memory.SharedMemory(create=True, size=M * K * 2 * 8)
                    shm_cs = shared_memory.SharedMemory(create=True, size=M * (nfft + 1) * 4)
                    shm_inv = shared_memory.SharedMemory(create=True, size=n_std * M * nfft * 4)
                    try:
                        F_slab = np.ndarray((M, K, 2), dtype=np.complex64, buffer=shm_f.buf)
                        cs_slab = np.ndarray((M, nfft + 1), dtype=np.float32, buffer=shm_cs.buf)
                        inv_all = np.ndarray((n_std, M, nfft), dtype=np.float32, buffer=shm_inv.buf)

                        pad = np.zeros((nfft, 2), dtype=np.float32)
                        for m in range(M):
                            qi = j0 + m
                            o = int(track_offsets[qi])
                            Lb_m = int(track_lens[qi])
                            pad.fill(0.0)
                            pad[:Lb_m] = t_view[o : o + Lb_m].astype(np.float32) / QUANT_SCALE
                            F_slab[m] = np.fft.rfft(pad, axis=0).astype(np.complex64)
                            cs_slab[m, 0] = 0.0
                            cs_slab[m, 1:] = np.cumsum(np.sum(pad ** 2, axis=1))

                        inv_all.fill(0.0)
                        for nl, nl_idx in std_nl_map.items():
                            V = slab_lens - nl + 1
                            max_V = int(V[-1])
                            if max_V < 10:
                                continue
                            wsq = np.maximum(cs_slab[:, nl : nl + max_V] - cs_slab[:, :max_V], 0.04)
                            inv_vals = 1.0 / np.sqrt(wsq)
                            for m in range(M):
                                vm = int(V[m])
                                if vm >= 10:
                                    inv_all[nl_idx, m, :vm] = inv_vals[m, :vm]

                        q_start = int(np.searchsorted(track_lens, int(np.ceil(min_Lb / 4.2)), side="left"))
                        q_indices = list(range(q_start, j1 - 1))
                        slab_mb = (F_slab.nbytes + cs_slab.nbytes + inv_all.nbytes) / 1e6

                        slab_hits = []
                        if q_indices:
                            q_chunks = [q_indices[w :: (args.workers * 2)] for w in range(args.workers * 2)]
                            q_chunks = [c for c in q_chunks if c]
                            futs = [
                                ex.submit(
                                    _coarse_proc_worker,
                                    ch,
                                    j0,
                                    M,
                                    nfft,
                                    shm_f.name,
                                    shm_cs.name,
                                    shm_inv.name,
                                    std_nl_map,
                                )
                                for ch in q_chunks
                            ]
                            for fut in as_completed(futs):
                                slab_hits.extend(fut.result())

                        del F_slab, cs_slab, inv_all, pad
                    finally:
                        for sm in (shm_f, shm_cs, shm_inv):
                            if sm is not None:
                                try:
                                    sm.close()
                                    sm.unlink()
                                except Exception:
                                    pass
                        shm_f = shm_cs = shm_inv = None

                    dt_s = time.time() - ts
                    print(
                        f"  [Slab {si+1}/{n_slabs}] nfft={nfft} slabRAM={slab_mb:.0f}MB q={len(q_indices)} -> hits={len(slab_hits)} in {dt_s:.1f}s (elapsed {(time.time()-t1)/60:.1f}m)",
                        flush=True,
                    )
                    ckpt_done[str(si)] = slab_hits
                    if args.bench_slab >= 0:
                        print("Bench slab complete; sample hits:", slab_hits[:8])
                        return
                    with open(COARSE_CKPT, "w", encoding="utf-8") as fh:
                        json.dump(ckpt_done, fh)
        finally:
            try:
                shm_t.close()
                shm_t.unlink()
            except Exception:
                pass

        best_cand = {}
        for s_hits in ckpt_done.values():
            for a, b, z, pk, spd in s_hits:
                k = (a, b) if a < b else (b, a)
                if k not in best_cand or z > best_cand[k][2]:
                    best_cand[k] = (a, b, z, pk, spd)

        existing_dupes = []
        if os.path.exists(DUPES_OUT):
            existing_dupes = json.load(open(DUPES_OUT, encoding="utf-8")).get("pairs", [])
            for row in existing_dupes:
                ia, ib = row.get("a"), row.get("b")
                if ia in available_ids and ib in available_ids and ia != ib:
                    k = (ia, ib) if ia < ib else (ib, ia)
                    if k not in best_cand:
                        best_cand[k] = (ia, ib, 5.0, 0.4, 1.0)

        cand_list = list(best_cand.values())
        print(f"Coarse screening finished in {(time.time()-t1)/60:.1f}m -> {len(cand_list)} unique pairs for 8Hz multi-anchor verification", flush=True)

    p2_workers = min(8, args.workers)
    v_chunk_sz = max(20, len(cand_list) // (p2_workers * 3) + 1)
    v_chunks = [cand_list[i : i + v_chunk_sz] for i in range(0, len(cand_list), v_chunk_sz)]
    verified = []
    t2 = time.time()
    with ProcessPoolExecutor(max_workers=p2_workers, initializer=_verify_init, initargs=(DB_PATH,)) as ex:
        futs = [ex.submit(_verify_worker, vc) for vc in v_chunks]
        done_v = 0
        for fut in as_completed(futs):
            done_v += 1
            verified.extend(fut.result())
            if done_v % 5 == 0 or done_v == len(v_chunks):
                print(f"  [Verify {done_v}/{len(v_chunks)}] verified={len(verified)} elapsed={time.time()-t2:.1f}s", flush=True)

    merged = {}
    for row in verified:
        merged[(row["a"], row["b"])] = row

    preserved_unscanned = 0
    for row in existing_dupes:
        ia, ib = row.get("a"), row.get("b")
        if not ia or not ib or ia == ib:
            continue
        k = (ia, ib) if ia < ib else (ib, ia)
        if (ia not in available_ids or ib not in available_ids) and k not in merged:
            merged[k] = row
            preserved_unscanned += 1

    final_pairs = sorted(merged.values(), key=lambda x: (x["a"], x["b"]))
    print(f"\n=== FINAL VERIFIED DUPLICATE PAIRS: {len(final_pairs)} (newly scanned verified={len(verified)}, preserved unscanned={preserved_unscanned}) ===", flush=True)
    print("Kinds:", Counter(x.get("kind", "legacy") for x in final_pairs).most_common(), flush=True)
    print("Source pairs:", Counter(tuple(sorted((x["a"].split("_")[0], x["b"].split("_")[0]))) for x in final_pairs).most_common(20), flush=True)

    with open(REPORT_OUT, "w", encoding="utf-8") as fh:
        json.dump({"pairs": final_pairs}, fh, ensure_ascii=False, indent=2)
    if not args.dry_run:
        with open(DUPES_OUT, "w", encoding="utf-8") as fh:
            json.dump({"pairs": final_pairs}, fh, ensure_ascii=False, indent=2)
        print(f"Updated {DUPES_OUT}!", flush=True)


if __name__ == "__main__":
    main()
