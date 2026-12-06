"""
Lightweight HTTP-Range Duration Harvester for Otzar Reb Yoel.
Fetches ONLY 16-32 KB headers (never full MP3/MP4 downloads) to populate
missing shiur durations (`d`) in raw_cache/durations_cache.json.
"""
import glob
import json
import os
import re
import ssl
import struct
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_PATH = os.path.join(BASE_DIR, "raw_cache", "durations_cache.json")
YT_META_PATH = os.path.join(BASE_DIR, "raw_cache", "yt_metadata_cache.json")
os.makedirs(os.path.dirname(CACHE_PATH), exist_ok=True)
ASF_FILE_PROP_GUID = bytes.fromhex("A1DCAB8C47A9CF118EE400C00C205365")

CTX = ssl.create_default_context()
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"

BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
SRATES_V1 = [44100, 48000, 32000, 0]
SRATES_V2 = [22050, 24000, 16000, 0]
SRATES_V25 = [11025, 12000, 8000, 0]


def quote_url(u):
    parts = urllib.parse.urlsplit(u)
    path = urllib.parse.quote(parts.path, safe="/:@&=+$,%")
    query = urllib.parse.quote(parts.query, safe="=&?/:@+$,%")
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, path, query, parts.fragment))


def parse_mp3_dur(buf, audio_offset, total_bytes):
    if not buf or len(buf) < 8:
        return 0
    for pos in range(len(buf) - 4):
        if buf[pos] == 0xFF and (buf[pos + 1] & 0xE0) == 0xE0:
            b1, b2, b3 = buf[pos + 1], buf[pos + 2], buf[pos + 3]
            ver_id = (b1 >> 3) & 0x3
            layer = (b1 >> 1) & 0x3
            br_idx = (b2 >> 4) & 0xF
            sr_idx = (b2 >> 2) & 0x3
            if ver_id != 1 and layer == 1 and 0 < br_idx < 15 and sr_idx < 3:
                br = (BITRATES_V1_L3[br_idx] if ver_id == 3 else BITRATES_V2_L3[br_idx]) * 1000
                sr = (SRATES_V1 if ver_id == 3 else (SRATES_V2 if ver_id == 2 else SRATES_V25))[sr_idx]
                if br > 0 and sr > 0:
                    ch_mode = (b3 >> 6) & 0x3
                    xing_off = (17 if ch_mode == 3 else 32) if ver_id == 3 else (9 if ch_mode == 3 else 17)
                    xp = pos + 4 + xing_off
                    if xp + 12 <= len(buf) and buf[xp : xp + 4] in (b"Xing", b"Info"):
                        flags = struct.unpack(">I", buf[xp + 4 : xp + 8])[0]
                        if flags & 1:
                            frames = struct.unpack(">I", buf[xp + 8 : xp + 12])[0]
                            spf = 1152 if ver_id == 3 else 576
                            return round(frames * spf / sr)
                    pad = (b2 >> 1) & 1
                    fsize = (144 * br // sr + pad) if ver_id == 3 else (72 * br // sr + pad)
                    if pos + fsize + 2 < len(buf) and buf[pos + fsize] == 0xFF and (buf[pos + fsize + 1] & 0xE0) == 0xE0:
                        if total_bytes > audio_offset + pos:
                            return round((total_bytes - audio_offset - pos) * 8 / br)
    return 0


def parse_mp4_dur(buf):
    if not buf:
        return 0
    pos = buf.find(b"mvhd")
    if pos < 4 or pos + 28 > len(buf):
        return 0
    ver = buf[pos + 4]
    if ver == 0 and pos + 24 <= len(buf):
        ts, dur = struct.unpack(">II", buf[pos + 16 : pos + 24])
        return round(dur / ts) if ts > 0 else 0
    if ver == 1 and pos + 36 <= len(buf):
        ts, dur = struct.unpack(">IQ", buf[pos + 24 : pos + 36])
        return round(dur / ts) if ts > 0 else 0
    return 0


def fetch_range(url, byte_range, timeout=12):
    req = urllib.request.Request(quote_url(url), headers={"User-Agent": UA, "Range": byte_range})
    with urllib.request.urlopen(req, context=CTX, timeout=timeout) as r:
        ct = (r.headers.get("Content-Type") or "").lower()
        cr = r.headers.get("Content-Range") or ""
        tot = int(cr.split("/")[-1]) if "/" in cr else int(r.headers.get("Content-Length") or 0)
        return r.status, ct, tot, r.read()


def parse_asf_wma_dur(buf):
    idx = buf.find(ASF_FILE_PROP_GUID)
    if idx == -1 or idx + 88 > len(buf):
        return 0
    play_100ns = struct.unpack("<Q", buf[idx + 64 : idx + 72])[0]
    preroll_ms = struct.unpack("<Q", buf[idx + 80 : idx + 88])[0]
    sec = round(play_100ns / 1e7 - preroll_ms / 1000.0)
    return max(0, sec)


def parse_wav_dur(buf):
    if buf[:4] != b"RIFF" or buf[8:12] != b"WAVE":
        return 0
    pos, byte_rate, data_sz = 12, 0, 0
    while pos + 8 <= len(buf):
        cid = buf[pos : pos + 4]
        csz = struct.unpack("<I", buf[pos + 4 : pos + 8])[0]
        if cid == b"fmt " and pos + 20 <= len(buf):
            byte_rate = struct.unpack("<I", buf[pos + 16 : pos + 20])[0]
        elif cid == b"data":
            data_sz = csz
            break
        pos += 8 + csz + (csz & 1)
    if byte_rate > 0 and data_sz > 0:
        return round(data_sz / byte_rate)
    return 0


def walk_mp4_moov_dur(url, total_bytes):
    pos = 0
    for _ in range(16):
        if total_bytes and pos >= total_bytes:
            break
        try:
            _, _, tot, hdr = fetch_range(url, f"bytes={pos}-{pos + 31}")
        except Exception:
            break
        if tot and not total_bytes:
            total_bytes = tot
        if len(hdr) < 8:
            break
        sz, btype = struct.unpack(">I4s", hdr[:8])
        if sz == 1 and len(hdr) >= 16:
            sz = struct.unpack(">Q", hdr[8:16])[0]
        if sz < 8:
            break
        if btype == b"moov":
            try:
                _, _, _, mhead = fetch_range(url, f"bytes={pos + 8}-{pos + 4095}")
                return parse_mp4_dur(mhead)
            except Exception:
                return 0
        pos += sz
    return 0


def probe_youtube_meta(vid):
    u = f"https://www.youtube.com/watch?v={urllib.parse.quote(vid)}"
    req = urllib.request.Request(u, headers={"User-Agent": UA, "Accept-Language": "he,en;q=0.9"})
    try:
        with urllib.request.urlopen(req, context=CTX, timeout=14) as r:
            html = r.read().decode("utf-8", "ignore")
    except Exception:
        return None
    lm = re.search(r'"lengthSeconds":"(\d+)"', html)
    dur = int(lm.group(1)) if lm else 0
    dm = re.search(r'"shortDescription":"((?:[^"\\]|\\.)*)"', html)
    desc = ""
    if dm:
        try:
            desc = json.loads('"' + dm.group(1) + '"')
        except Exception:
            desc = ""
    return {"d": dur, "desc": desc}


def resolve_target_url(it):
    if it.get("au"):
        return it["au"], "audio"
    if it.get("dr"):
        m = re.search(r"/file/d/([^/?]+)", it["dr"])
        if not m:
            return None, None
        fid = m.group(1)
        rk_m = re.search(r"resourcekey=([^&]+)", it["dr"] + "&" + (it.get("dl") or ""))
        rk = f"&resourcekey={rk_m.group(1)}" if rk_m else ""
        kind = "wma" if ("WMA" in (it.get("sub") or "") or ".wma" in (it.get("t") or "").lower() or ".wmv" in (it.get("t") or "").lower()) else "audio"
        return f"https://drive.usercontent.google.com/download?id={fid}&export=download&confirm=t{rk}", kind
    vi = it.get("vi") or ""
    if vi.startswith("yt:"):
        return vi[3:], "youtube"
    if vi and vi.lower().endswith(".mp4"):
        return vi, "video"
    return None, None


def probe_item(it):
    url, kind = resolve_target_url(it)
    if not url:
        return None
    if kind == "youtube":
        yt_m = probe_youtube_meta(url)
        if yt_m:
            dur = yt_m["d"] if 5 <= (yt_m["d"] or 0) <= 36000 else 0
            return {"d": dur, "yt_id": url, "yt_meta": yt_m}
        return None
    try:
        _, ct, tot, head = fetch_range(url, "bytes=0-16383")
    except Exception:
        return None

    if "text/html" in ct:
        return None

    dur = 0
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        dur = parse_wav_dur(head)
    elif kind == "wma" or head[:16] == bytes.fromhex("3026B2758E66CF11A6D900AA0062CE6C"):
        dur = parse_asf_wma_dur(head)
    elif kind == "video" or "mp4" in ct or "audio/aac" in ct or head[4:8] == b"ftyp":
        dur = parse_mp4_dur(head)
        if dur <= 0:
            dur = walk_mp4_moov_dur(url, tot)
        if dur <= 0:
            for tail_rng in ("bytes=-131072", "bytes=-524288"):
                try:
                    _, _, _, tail = fetch_range(url, tail_rng)
                    dur = parse_mp4_dur(tail)
                    if dur > 0:
                        break
                except Exception:
                    break
    else:
        off = 0
        buf = head
        if head[:3] == b"ID3" and len(head) >= 10:
            tag_sz = ((head[6] & 0x7F) << 21) | ((head[7] & 0x7F) << 14) | ((head[8] & 0x7F) << 7) | (head[9] & 0x7F)
            off = 10 + tag_sz
            if off + 4096 > len(head):
                try:
                    _, _, _, buf = fetch_range(url, f"bytes={off}-{off + 32767}")
                except Exception:
                    return None
            else:
                buf = head[off:]
        dur = parse_mp3_dur(buf, off, tot)

    if 5 <= dur <= 36000:
        return {"d": dur}
    return None


def main():
    items = []
    for cf in sorted(glob.glob(os.path.join(BASE_DIR, "data", "chunks", "*.js"))):
        if os.path.basename(cf).startswith("_"):
            continue
        txt = open(cf, encoding="utf-8").read()
        items.extend(json.loads(txt.split(",", 1)[1].rsplit(");", 1)[0]))

    cache = {}
    if os.path.exists(CACHE_PATH):
        try:
            cache = json.load(open(CACHE_PATH, encoding="utf-8"))
        except Exception:
            cache = {}

    yt_cache = {}
    if os.path.exists(YT_META_PATH):
        try:
            yt_cache = json.load(open(YT_META_PATH, encoding="utf-8"))
        except Exception:
            yt_cache = {}

    targets = [
        x for x in items
        if (not (x.get("d") or 0) > 0 and not (cache.get(x["id"], 0) > 0))
        or ((x.get("vi") or "").startswith("yt:") and (x["vi"][3:] not in yt_cache))
    ]
    probe_list = [x for x in targets if resolve_target_url(x)[0]]
    print(f"Cached durations (>0): {sum(1 for v in cache.values() if v > 0)} | Cached YT: {len(yt_cache)} | To probe: {len(probe_list)}")
    if not probe_list:
        return

    lock = threading.Lock()
    done = 0
    found = 0
    t0 = time.time()

    with ThreadPoolExecutor(max_workers=20) as ex:
        futs = {ex.submit(probe_item, it): it["id"] for it in probe_list}
        for fut in as_completed(futs):
            item_id = futs[fut]
            res = fut.result()
            with lock:
                done += 1
                if res and res.get("yt_meta"):
                    yt_cache[res["yt_id"]] = res["yt_meta"]
                if res and res.get("d", 0) > 0:
                    cache[item_id] = res["d"]
                    found += 1
                elif item_id not in cache:
                    cache[item_id] = 0
                if done % 100 == 0 or done == len(probe_list):
                    tmp = CACHE_PATH + ".tmp"
                    with open(tmp, "w", encoding="utf-8") as f:
                        json.dump(cache, f, separators=(",", ":"))
                    os.replace(tmp, CACHE_PATH)
                    tmp_yt = YT_META_PATH + ".tmp"
                    with open(tmp_yt, "w", encoding="utf-8") as f:
                        json.dump(yt_cache, f, ensure_ascii=False, separators=(",", ":"))
                    os.replace(tmp_yt, YT_META_PATH)
                    print(f"[{done}/{len(probe_list)}] found={found} ({time.time() - t0:.1f}s)")


if __name__ == "__main__":
    main()
