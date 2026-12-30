/**
 * Range-capped streaming proxy for Vercel Serverless Functions.
 * Enables seamless in-app <audio>/<video> streaming + Web Audio CORS + scrubbing
 * for Google Drive recordings, HTTP-only archive videos, and vocal-clarity boost.
 */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const MAX_CHUNK_BYTES = 1572864; // 1.5 MB per range chunk (well under Vercel's 4.5 MB cap)
const DRIVE_ID_RE = /^[a-zA-Z0-9_-]{15,80}$/;
const DRIVE_RK_RE = /^[a-zA-Z0-9_-]{6,80}$/;

// Where the site's recordings are: the host and the folder. Some hosts are shared with other people (Linode, anchor.fm).
// scripts/verify_stream.js checks that every address of the site passes.
const SOURCES = {
  "media.heichalapp.com": /^\/\d\d\//,
  "pub-ff2ac10fe5b74fc6902407c615e54f2a.r2.dev": /^\/audio\//,
  "us-east-1.linodeobjects.com": /^\/ba754db94f9340e79835a5550ed2f3c9\//,
  // The end of a podcast address is the address of the file itself, written into it
  "anchor.fm": /^\/s\/(?:45ba83a4|67553a2c|d53b97d4|da801cec)\/podcast\/play\/\d+\/https%3A%2F%2Fd3ctxlq1ktw2nl\.cloudfront\.net%2F(?:staging|production)%2F[\w.%-]+$/i,
  "merkazanash.com": /^\/sites\/default\/files\//,
  "www.merkazanash.com": /^\/sites\/default\/files\//,
  "video.chasidut.net": /^\/uploads\//,
};
function onOurList(url) {
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return false;
  return !!Object.hasOwn(SOURCES, url.hostname) && SOURCES[url.hostname].test(url.pathname) && !/(?:%2f|%5c|\/)\.{1,2}(?:%2f|%5c|\/|$)/i.test(url.pathname.replace(/%2e/gi, "."));
}

/* Where a source may send us on to. The two storage services answer themselves, and Drive stays with Google.
   Where the others send us is not written down anywhere, so any public https address is accepted from them,
   and the server's log shows which one it was. What comes back must still be sound or video, in small pieces. */
const DRIVE = /(?:^|\.)(?:drive\.google\.com|drive\.usercontent\.google\.com|googleusercontent\.com)$/;
function mayFollow(from, to) {
  if (onOurList(to)) return true;
  if (to.protocol !== "https:" || to.username || to.password || to.port) return false;
  if (DRIVE.test(from.hostname)) return DRIVE.test(to.hostname);
  if (/(?:linodeobjects\.com|r2\.dev)$/.test(from.hostname)) return false;
  if (!/^[a-z\d.-]+\.[a-z]{2,}$/.test(to.hostname) || /\.(?:local|internal|localhost)$/.test(to.hostname)) return false;
  console.warn(`stream: ${from.hostname} sent us on to ${to.hostname}`);
  return true;
}
async function fetchAllowed(address, options) {
  let url = new URL(address);
  const first = url;
  for (let step = 0; step < 5; step++) {
    const answer = await fetch(url.href, { ...options, redirect: "manual" }), next = answer.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(answer.status) || !next) return answer;
    await answer.body?.cancel().catch(() => {});
    url = new URL(next, url);
    if (!mayFollow(first, url)) throw new Error(`stream: not following to ${url.hostname}`);
  }
  throw new Error("stream: too many redirects");
}

// The Drive files of the site (written by scripts/build_views.js), so the proxy does not serve other people's files
let driveFiles;
function onTheSite(id) {
  try { driveFiles ??= new Set(readFileSync(join(__dirname, "..", "data", "drive.txt"), "utf8").split(/\r?\n/)); } catch { driveFiles = new Set(); }
  return !driveFiles.size || driveFiles.has(id);           // without the list a recording is better than silence
}

/* Only sound and video leave this address. A page, picture or script from outside must never run as part of the site. */
function mediaType(header, url) {
  const type = (header || "").toLowerCase().split(";")[0].trim();
  if (/^(?:audio|video)\/[\w.-]+$/.test(type)) return type;
  if (type && !/^(?:application|binary)\/[\w.-]+$/.test(type) || /html|xml|script|json|pdf|zip/.test(type)) return "";
  return url.includes(".mp4") ? "video/mp4" : "audio/mpeg"; // Drive and some archives call every file "octet-stream"
}

function setCorsHeaders(res) {
  res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Range");
  res.setHeader("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges, Content-Type");
}

function buildTargetUrl(query) {
  if (query.dr) {
    const dr = String(query.dr).trim();
    if (!DRIVE_ID_RE.test(dr) || !onTheSite(dr)) return null;
    const rk = query.rk ? String(query.rk).trim() : "";
    if (rk && !DRIVE_RK_RE.test(rk)) return null;
    return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(dr)}&export=download&confirm=t${rk ? `&resourcekey=${encodeURIComponent(rk)}` : ""}`;
  }
  if (query.url) {
    try {
      const parsed = new URL(String(query.url));
      return onOurList(parsed) ? parsed.toString() : null;
    } catch {
      return null;
    }
  }
  return null;
}

function parseRequestedRange(rangeHeader) {
  if (!rangeHeader) return { start: 0, end: MAX_CHUNK_BYTES - 1, hasExplicitRange: false };
  const m = /^bytes=(\d+)-(\d*)$/i.exec(String(rangeHeader).trim());
  if (!m) return { start: 0, end: MAX_CHUNK_BYTES - 1, hasExplicitRange: false };
  const start = Math.max(0, Number(m[1]) || 0);
  const explicitEnd = m[2] ? Number(m[2]) : NaN;
  const cappedEnd = Number.isFinite(explicitEnd) && explicitEnd >= start
    ? Math.min(explicitEnd, start + MAX_CHUNK_BYTES - 1)
    : start + MAX_CHUNK_BYTES - 1;
  return { start, end: cappedEnd, hasExplicitRange: true };
}

function sendJson(res, statusCode, obj) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function getQueryParams(req) {
  if (req.query && Object.keys(req.query).length) return req.query;
  try {
    const u = new URL(req.url || "/", "http://localhost");
    return Object.fromEntries(u.searchParams.entries());
  } catch {
    return {};
  }
}

/* until: the moment to stop waiting for a slow source. What has arrived by then is returned, with .cut set. */
async function readBounded(body, maxBytes, until = Infinity) {
  if (!body || typeof body.getReader !== "function") return Buffer.alloc(0);
  const reader = body.getReader();
  let timer, cut = false;
  const late = until === Infinity ? null : new Promise(done => { timer = setTimeout(done, Math.max(0, until - Date.now()), { late: true }); });
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const next = reader.read(), { value, done, late: over } = await (late ? Promise.race([next, late]) : next);
      if (over) {
        cut = true;
        next.catch(() => {});
        reader.cancel().catch(() => {});
        break;
      }
      if (done || !value) break;
      const room = maxBytes - total;
      const slice = value.byteLength > room ? value.subarray(0, room) : value;
      chunks.push(Buffer.from(slice));
      total += slice.byteLength;
      if (value.byteLength > room) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
  return Object.assign(Buffer.concat(chunks, total), { cut });
}

const START_LIMIT = 8000, READ_LIMIT = 5000;               // milliseconds: for the source to begin its answer, and for reading one piece of it
/* The limit is only for the beginning of the answer: a slow source is still faster than the listening */
async function begin(address, options) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), START_LIMIT);
  try { return await fetchAllowed(address, { ...options, signal: stop.signal }); } finally { clearTimeout(timer); }
}

module.exports = async (req, res) => {
  setCorsHeaders(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  const targetUrl = buildTargetUrl(getQueryParams(req));
  if (!targetUrl) {
    sendJson(res, 400, { error: "Missing or disallowed media source" });
    return;
  }

  const { start, end } = parseRequestedRange(req.headers.range);
  try {
    const fetchOptions = {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36",
        "Range": `bytes=${start}-${end}`,
        "Accept-Encoding": "identity",
      },
    };
    let upstream = await begin(targetUrl, fetchOptions);
    if ([502, 503, 504].includes(upstream.status)) {
      await upstream.body?.cancel().catch(() => {});
      upstream = await begin(targetUrl, fetchOptions);
    }

    const rawCt = (upstream.headers.get("content-type") || "").toLowerCase();
    if (upstream.status >= 400 || rawCt.includes("text/html")) {
      await upstream.body?.cancel().catch(() => {});
      sendJson(res, upstream.status >= 400 ? upstream.status : 502, {
        error: "Upstream media unavailable",
        status: upstream.status,
      });
      return;
    }

    const contentType = mediaType(rawCt, targetUrl);
    if (!contentType) {
      await upstream.body?.cancel().catch(() => {});
      sendJson(res, 415, { error: "Not a recording" });
      return;
    }

    let contentRange = upstream.headers.get("content-range");
    if (start > 0 && (upstream.status !== 206 || !contentRange?.startsWith(`bytes ${start}-`))) {
      await upstream.body?.cancel().catch(() => {});
      sendJson(res, 502, { error: "Upstream did not honor the requested media range" });
      return;
    }

    const contentLength = upstream.headers.get("content-length");
    const limit = upstream.status === 206 ? MAX_CHUNK_BYTES : end - start + 1;
    // All of it without a length: we read one byte more than we may send. When there is one, the browser would take our piece for the whole recording.
    const unknown = req.method === "GET" && upstream.status === 200 && !contentLength;
    const until = Date.now() + READ_LIMIT, all = unknown && await readBounded(upstream.body, limit + 1, until);
    if (all && (all.length > limit || all.cut)) {
      await upstream.body.cancel().catch(() => {});
      sendJson(res, 502, { error: "Upstream did not give the length of the recording" });
      return;
    }

    const buf = req.method === "HEAD" ? null : all || await readBounded(upstream.body, limit, until);
    if (buf && contentRange) {                             // fewer bytes than the source promised: say exactly which ones, and the browser asks for the rest
      const [, from, to, size] = /^bytes (\d+)-(\d+)(\/.+)$/.exec(contentRange) || [];
      if (from && buf.length && buf.length < to - from + 1) contentRange = `bytes ${from}-${+from + buf.length - 1}${size}`;
    }
    if (buf?.cut && (!buf.length || !contentRange && !contentLength)) throw new Error("stream: the source is too slow");

    res.setHeader("Content-Type", contentType);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800");
    if (contentRange) res.setHeader("Content-Range", contentRange);
    if (req.method === "HEAD" && contentLength) res.setHeader("Content-Length", contentLength);

    res.statusCode = upstream.status;
    if (req.method === "HEAD") {
      res.end();
      return;
    }

    res.setHeader("Content-Length", String(buf.length));
    if (!contentRange && contentLength && Number(contentLength) > buf.length && upstream.status === 200) {
      res.setHeader("Content-Range", `bytes ${start}-${start + buf.length - 1}/${contentLength}`);
      res.statusCode = 206;
    }
    res.end(buf);
  } catch (err) {
    sendJson(res, 502, { error: "Stream proxy failed" });
  }
};
