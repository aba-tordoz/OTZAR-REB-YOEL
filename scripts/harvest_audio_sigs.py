"""
Full-Archive Acoustic Signature Harvester for Otzar Reb Yoel.
Downloads audio/video streams transiently (zero media kept on disk),
decodes via ffmpeg to 8 kHz mono PCM, and extracts locally mean-subtracted
8 Hz x 6 speech-band signatures (200-3400 Hz) compressed into raw_cache/audio_sigs.sqlite.

Resumable across restarts; safe per-host concurrency + retry/backoff.
"""
import argparse
import glob
import json
import os
import re
import queue
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import zlib
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait

import numpy as np
import requests
from requests.adapters import HTTPAdapter

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(BASE_DIR, "raw_cache", "audio_sigs.sqlite")
TMP_DIR = os.path.join(BASE_DIR, "raw_cache", "_tmp_dl")

SR = 8000
HOP = 1000        # 8.0 Hz frame rate (125ms per frame)
NFFT = 1024
LOCAL_MEAN_WIN = 49  # ~6.1s sliding mean subtraction (EQ/noise-floor invariant)
BAND_EDGES = [200, 350, 560, 900, 1450, 2300, 3400]
QUANT_SCALE = 20.0   # maps +-6.35 log-energy delta cleanly to int8 [-127, 127]

HANNING_WIN = np.hanning(NFFT).astype(np.float32)
FREQS = np.fft.rfftfreq(NFFT, 1.0 / SR)
BAND_MASKS = [(FREQS >= a) & (FREQS < b) for a, b in zip(BAND_EDGES[:-1], BAND_EDGES[1:])]

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36"

_thread_local = threading.local()


def get_session():
    sess = getattr(_thread_local, "sess", None)
    if sess is None:
        sess = requests.Session()
        adapter = HTTPAdapter(pool_connections=16, pool_maxsize=16)
        sess.mount("https://", adapter)
        sess.mount("http://", adapter)
        sess.headers.update({"User-Agent": UA})
        _thread_local.sess = sess
    return sess


def quote_url(u):
    parts = urllib.parse.urlsplit(u)
    path = urllib.parse.quote(parts.path, safe="/:@&=+$,%")
    query = urllib.parse.quote(parts.query, safe="=&?/:@+$,%")
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, path, query, parts.fragment))


def resolve_url(it):
    if it.get("au"):
        return it["au"], "audio"
    if it.get("dr"):
        m = re.search(r"/file/d/([^/?]+)", it["dr"])
        if not m:
            return None, None
        fid = m.group(1)
        rk_m = re.search(r"resourcekey=([^&]+)", it["dr"] + "&" + (it.get("dl") or ""))
        rk = f"&resourcekey={rk_m.group(1)}" if rk_m else ""
        low_t = (it.get("t") or "").lower()
        sub = it.get("sub") or ""
        if "WMA" in sub or ".wma" in low_t or ".wmv" in low_t:
            kind = "wma"
        elif ".mp4" in low_t or ".m4a" in low_t:
            kind = "tmp"
        else:
            kind = "audio"
        return f"https://drive.usercontent.google.com/download?id={fid}&export=download&confirm=t{rk}", kind
    vi = it.get("vi") or ""
    if vi and not vi.startswith("yt:"):
        return vi, "video"
    return None, None


def init_db(db_path):
    os.makedirs(os.path.dirname(db_path), exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=30)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS sigs (
            id TEXT PRIMARY KEY,
            src TEXT,
            meta_d INTEGER,
            pcm_d REAL,
            fps REAL,
            n_frames INTEGER,
            bytes_dl INTEGER,
            q8 BLOB,
            status TEXT,
            err TEXT
        )
        """
    )
    conn.commit()
    return conn


def load_all_items():
    items = []
    for p in sorted(glob.glob(os.path.join(BASE_DIR, "data", "chunks", "*.js"))):
        if "_pdf" in p or "seforim" in p:
            continue
        with open(p, encoding="utf-8") as fh:
            raw = fh.read()
        items.extend(json.loads(raw[raw.index("[") : raw.rindex("]") + 1]))
    # Interleave sources cleanly so host pools stay evenly saturated
    buckets = {}
    for x in items:
        u, _ = resolve_url(x)
        if not u:
            continue
        buckets.setdefault(x.get("src", "other"), []).append(x)
    # Prioritize audio-first sources; schedule massive VideoChasidut MP4s last so they never clog bandwidth
    ordered = []
    audio_keys = sorted([k for k in buckets.keys() if k != "video_chasidut"], key=lambda k: -len(buckets[k]))
    max_len = max((len(buckets[k]) for k in audio_keys), default=0)
    for idx in range(max_len):
        for k in audio_keys:
            if idx < len(buckets[k]):
                ordered.append(buckets[k][idx])
    ordered.sort(key=lambda x: 1 if x.get("dupOf") else 0)
    if "video_chasidut" in buckets:
        vc_list = sorted(buckets["video_chasidut"], key=lambda x: 1 if x.get("dupOf") else 0)
        ordered.extend(vc_list)
    return ordered


def _run_ffmpeg(src_path, pcm_path, tmo, force_fmt=None):
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-threads", "1"]
    if force_fmt:
        cmd += ["-f", force_fmt]
    cmd += [
        "-i", src_path,
        "-vn", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-y", pcm_path,
    ]
    return subprocess.run(cmd, capture_output=True, timeout=tmo)


def decode_file_to_pcm(src_path, pcm_path, is_video=False, long_timeout=False):
    tmo = 150 if (is_video or long_timeout) else 75
    try:
        proc = _run_ffmpeg(src_path, pcm_path, tmo)
        err = proc.stderr.decode("utf-8", "ignore").strip()[:200]
        sz = os.path.getsize(pcm_path) if os.path.exists(pcm_path) else 0
        if (proc.returncode == 0 and sz >= SR * 2 * 4) or sz >= SR * 2 * 30:
            return True, ""
        # Raw .bin MP3s with missing/noisy ID3 tags mis-probe as bintext; retry with -f mp3
        if not is_video and ("bintext" in err or "Invalid data" in err or "misdetection" in err):
            try:
                if os.path.exists(pcm_path):
                    os.remove(pcm_path)
            except OSError:
                pass
            for fmt in ("mp3", "aac"):
                proc2 = _run_ffmpeg(src_path, pcm_path, tmo, force_fmt=fmt)
                sz2 = os.path.getsize(pcm_path) if os.path.exists(pcm_path) else 0
                if (proc2.returncode == 0 and sz2 >= SR * 2 * 4) or sz2 >= SR * 2 * 30:
                    return True, ""
        return False, err or f"ffmpeg rc={proc.returncode} sz={sz}"
    except subprocess.TimeoutExpired:
        return False, f"ffmpeg timeout {tmo}s"
    except Exception as exc:
        return False, f"ffmpeg exc: {str(exc)[:160]}"


def pcm_file_to_sig(pcm_path):
    n_bytes = os.path.getsize(pcm_path)
    n_samples = n_bytes // 2
    pcm_d = n_samples / float(SR)
    n_frames = (n_samples - NFFT) // HOP + 1
    if n_frames < 20:
        return pcm_d, 0, b""
    mm = np.memmap(pcm_path, dtype=np.int16, mode="r", shape=(n_samples,))
    try:
        bands_list = []
        chunk_frames = 4096
        for f0 in range(0, n_frames, chunk_frames):
            f1 = min(n_frames, f0 + chunk_frames)
            s_start = f0 * HOP
            s_end = (f1 - 1) * HOP + NFFT
            pcm_chunk = np.asarray(mm[s_start:s_end], dtype=np.float32) / 32768.0
            rel_idx = np.arange(NFFT)[None, :] + (np.arange(f1 - f0)[:, None] * HOP)
            frames = pcm_chunk[rel_idx] * HANNING_WIN[None, :]
            mag = np.abs(np.fft.rfft(frames, axis=1)) ** 2
            chunk_b = np.stack(
                [np.log1p(mag[:, m].mean(axis=1) * 1e6) for m in BAND_MASKS],
                axis=1,
            ).astype(np.float32)
            bands_list.append(chunk_b)
    finally:
        del mm
    S = np.concatenate(bands_list, axis=0)
    win = LOCAL_MEAN_WIN
    cs = np.cumsum(np.pad(S, ((win, win), (0, 0)), mode="edge"), axis=0)
    local_mean = (cs[win:] - cs[:-win])[win // 2 : win // 2 + len(S)] / float(win)
    S = S - local_mean
    q8 = np.clip(np.round(S * QUANT_SCALE), -127, 127).astype(np.int8)
    blob = zlib.compress(q8.tobytes(), level=3)
    return pcm_d, len(q8), blob


def download_and_extract(it, host_sems, decode_sem, long_timeout=False):
    url, kind = resolve_url(it)
    src = it.get("src", "other")
    pool_key = "gdrive" if src == "gdrive" else ("heichal" if src == "heichal" else "other")
    sem = host_sems[pool_key]
    sess = get_session()
    q_url = quote_url(url)

    suffix = ".mp4" if kind == "video" else (".wma" if kind == "wma" else (".tmp" if kind == "tmp" else ".mp3"))
    dl_deadline = 420 if (kind == "video" or long_timeout) else 150
    safe_id = re.sub(r"[^A-Za-z0-9_.-]+", "_", it["id"])[:64]
    dl_path = os.path.join(TMP_DIR, f"{safe_id}_{threading.get_ident()}{suffix}")
    pcm_path = os.path.join(TMP_DIR, f"{safe_id}_{threading.get_ident()}.s16")

    try:
        last_err = ""
        dl_bytes = 0
        got_file = False
        for attempt in range(3):
            with sem:
                try:
                    with sess.get(q_url, stream=True, timeout=(10, 20)) as r:
                        ct = (r.headers.get("Content-Type") or "").lower()
                        if r.status_code in (403, 429, 502, 503):
                            last_err = f"HTTP {r.status_code}"
                        elif r.status_code != 200:
                            return it["id"], src, it.get("d") or 0, 0.0, 0, 0, b"", "err", f"HTTP {r.status_code}"
                        elif "text/html" in ct:
                            last_err = f"HTML response ({ct[:40]})"
                        else:
                            tot_b = 0
                            dl_t0 = time.time()
                            with open(dl_path, "wb") as out_f:
                                for ch in r.iter_content(chunk_size=262144):
                                    if ch:
                                        out_f.write(ch)
                                        tot_b += len(ch)
                                    if time.time() - dl_t0 > dl_deadline:
                                        raise TimeoutError(f"Transfer deadline {dl_deadline}s exceeded")
                            if tot_b < 4096:
                                return it["id"], src, it.get("d") or 0, 0.0, 0, tot_b, b"", "err", f"Too small ({tot_b}B)"
                            dl_bytes = tot_b
                            got_file = True
                            break
                except Exception as exc:
                    last_err = str(exc)[:180]
            time.sleep(2 * (attempt + 1))

        if not got_file:
            return it["id"], src, it.get("d") or 0, 0.0, 0, 0, b"", "err", last_err

        with decode_sem:
            ok_dec, ff_err = decode_file_to_pcm(dl_path, pcm_path, is_video=(kind == "video"), long_timeout=long_timeout)
            try:
                os.remove(dl_path)
            except OSError:
                pass
            if not ok_dec:
                return it["id"], src, it.get("d") or 0, 0.0, 0, dl_bytes, b"", "err", ff_err
            pcm_d, n_frames, blob = pcm_file_to_sig(pcm_path)
            if n_frames < 20:
                return it["id"], src, it.get("d") or 0, pcm_d, 0, dl_bytes, b"", "err", "Too few frames"
            return it["id"], src, it.get("d") or 0, pcm_d, n_frames, dl_bytes, blob, "ok", ""
    except Exception as exc:
        return it["id"], src, it.get("d") or 0, 0.0, 0, 0, b"", "err", f"Unexpected: {str(exc)[:160]}"
    finally:
        for p in (dl_path, pcm_path):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except OSError:
                pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="Only process N pending items")
    ap.add_argument("--retry-errors", action="store_true", help="Retry previous err rows")
    ap.add_argument("--workers", type=int, default=40)
    ap.add_argument("--decode-workers", type=int, default=12)
    ap.add_argument("--skip-video", action="store_true", help="Skip heavy MP4 video_chasidut files on first pass")
    args = ap.parse_args()

    shutil.rmtree(TMP_DIR, ignore_errors=True)
    os.makedirs(TMP_DIR, exist_ok=True)

    all_items = load_all_items()
    if args.skip_video:
        all_items = [it for it in all_items if it.get("src") != "video_chasidut"]
    conn = init_db(DB_PATH)
    existing = {}
    for row in conn.execute("SELECT id, status FROM sigs"):
        existing[row[0]] = row[1]

    todo = [
        it for it in all_items
        if existing.get(it["id"]) != "ok" and (args.retry_errors or existing.get(it["id"]) != "err")
    ]
    if args.limit > 0:
        todo = todo[: args.limit]

    print(f"Total downloadable: {len(all_items)} | Already ok: {sum(1 for v in existing.values() if v == 'ok')} | Todo now: {len(todo)}", flush=True)
    if not todo:
        conn.close()
        return

    host_sems = {
        "heichal": threading.BoundedSemaphore(12),
        "gdrive": threading.BoundedSemaphore(16),
        "other": threading.BoundedSemaphore(8),
    }
    decode_sem = threading.BoundedSemaphore(args.decode_workers)

    t0 = time.time()
    ok_cnt = 0
    err_cnt = 0
    dl_tot = 0
    pending_rows = []
    lock = threading.Lock()

    def flush():
        if not pending_rows:
            return
        with lock:
            conn.executemany(
                "INSERT OR REPLACE INTO sigs (id, src, meta_d, pcm_d, fps, n_frames, bytes_dl, q8, status, err) VALUES (?,?,?,?,?,?,?,?,?,?)",
                pending_rows,
            )
            conn.commit()
            pending_rows.clear()

    max_inflight = max(args.workers * 2, 48)
    it_iter = iter(todo)
    in_flight = set()
    idx = 0
    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        for _ in range(min(max_inflight, len(todo))):
            in_flight.add(ex.submit(download_and_extract, next(it_iter), host_sems, decode_sem, args.retry_errors))

        while in_flight:
            done, in_flight = wait(in_flight, return_when=FIRST_COMPLETED)
            for fut in done:
                idx += 1
                row = fut.result()
                id_, src, md, pd, nf, bdl, blob, st, err = row
                dl_tot += bdl
                if st == "ok":
                    ok_cnt += 1
                else:
                    err_cnt += 1
                pending_rows.append((id_, src, md, pd, 8.0, nf, bdl, blob, st, err))
                try:
                    in_flight.add(ex.submit(download_and_extract, next(it_iter), host_sems, decode_sem, args.retry_errors))
                except StopIteration:
                    pass
                if len(pending_rows) >= 10:
                    flush()
                if idx % 50 == 0 or idx == len(todo):
                    dt = max(0.1, time.time() - t0)
                    rate = idx / dt
                    mbps = (dl_tot / (1024 * 1024)) / dt
                    eta_m = ((len(todo) - idx) / max(0.01, rate)) / 60.0
                    print(
                        f"[{idx}/{len(todo)}] ok={ok_cnt} err={err_cnt} dl={dl_tot/(1024**3):.2f}GB ({mbps:.1f} MB/s) rate={rate:.2f}/s ETA={eta_m:.1f}m",
                        flush=True,
                    )
    flush()
    conn.close()
    shutil.rmtree(TMP_DIR, ignore_errors=True)
    print(f"DONE in {(time.time()-t0)/60:.1f}m | ok={ok_cnt} err={err_cnt} total_dl={dl_tot/(1024**3):.2f}GB", flush=True)


if __name__ == "__main__":
    main()
