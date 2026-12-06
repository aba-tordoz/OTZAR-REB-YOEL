"""Check a small provider sample with bounded HTTP requests. Downloads no media files."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = {
    "היכל מנחם": "ha_1263",
    "אוצר החסידות": "oz_8382",
    "פודקאסט חזרות הרבי": "pod_podcast_chazara_0",
    "Google Drive": "gd_0B3l-1BA_NvNOSjd0eTdpcmQ4MTg",
    "חסידות.נט": "vc_7389",
}


def sample_tracks():
    samples = set(SAMPLES.values())
    for path in (ROOT / "data" / "chunks").glob("*.js"):
        raw = path.read_text(encoding="utf-8")
        for item in json.loads(raw[raw.index("["):raw.rindex("]") + 1]):
            if item["id"] in samples:
                yield item


def check_url(url, media):
    if not url:
        return "missing metadata"
    parts = urlsplit(url)
    escaped = urlunsplit(parts._replace(path=quote(parts.path, safe="/%:@"), query=quote(parts.query, safe="=&%/:?")))
    headers = {"User-Agent": "OtzarRebYoel-SourceCheck/1.0"}
    if media:
        headers["Range"] = "bytes=0-255"
    try:
        with urlopen(Request(escaped, headers=headers, method="GET" if media else "HEAD"), timeout=12) as response:
            content_type = response.headers.get_content_type()
            if media and not content_type.startswith(("audio/", "video/")):
                return f"unexpected content type ({response.status} {content_type})"
            return f"OK ({response.status} {content_type})"
    except HTTPError as error:
        return f"unavailable (HTTP {error.code})"
    except (OSError, URLError) as error:
        return f"connection failed ({error})"


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--site", default="https://otzar-reb-yoel.vercel.app", help="Site origin for the Drive playback path")
    args = cli.parse_args()
    tracks = {item["id"]: item for item in sample_tracks()}
    checks = []
    for source, item_id in SAMPLES.items():
        item = tracks.get(item_id, {})
        page = item.get("pg")
        media = item.get("au") or item.get("vi")
        if source == "Google Drive" and page and "/file/d/" in page:
            drive_id = urlsplit(page).path.split("/file/d/", 1)[1].split("/", 1)[0]
            params = {"dr": drive_id}
            resource_key = parse_qs(urlsplit(page).query).get("resourcekey", [])
            if resource_key:
                params["rk"] = resource_key[0]
            media = f"{args.site.rstrip('/')}/api/stream?{urlencode(params)}"
        checks.extend(((source, "media", media), (source, "source page", page)))

    def report(check):
        source, label, url = check
        return f"{source} | {label}: {check_url(url, label == 'media')}"

    with ThreadPoolExecutor(max_workers=5) as pool:
        for line in pool.map(report, checks):
            print(line)


if __name__ == "__main__":
    main()
