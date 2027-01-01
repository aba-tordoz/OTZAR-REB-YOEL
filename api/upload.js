/* The page /upload: one person the owner knows sends recordings that are not in the archive yet.
   The files go from his browser straight into a closed bucket of their own (not the one the site plays from), in pieces, so that
   a connection that breaks loses a few megabytes and not a file. This function only checks the password, the kind of file and the
   limit, and signs. Nothing that arrives is on the site, and nobody can read, replace or delete anything through here.
   Settings, in Vercel only: UPLOAD_USER, UPLOAD_PASSWORD (12 letters or more), UPLOAD_LIMIT_GB (30),
   UPLOAD_ENDPOINT (https://<account>.r2.cloudflarestorage.com), UPLOAD_BUCKET, UPLOAD_KEY_ID, UPLOAD_SECRET (a key for that bucket only). */
const crypto = require("node:crypto");

const PART = 8 * 1024 * 1024, DAYS = 30, BATCH = 40;
const AUDIO = { mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", m4b: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", opus: "audio/ogg", flac: "audio/flac", wma: "audio/x-ms-wma", amr: "audio/amr", aif: "audio/aiff", aiff: "audio/aiff", mp2: "audio/mpeg" };
const settings = () => {
  const e = process.env, s = { user: e.UPLOAD_USER, password: e.UPLOAD_PASSWORD, limit: (Number(e.UPLOAD_LIMIT_GB) || 30) * 1024 ** 3, endpoint: (e.UPLOAD_ENDPOINT || "").replace(/\/+$/, ""), bucket: e.UPLOAD_BUCKET, id: e.UPLOAD_KEY_ID, secret: e.UPLOAD_SECRET };
  return s.user && s.password?.length >= 12 && /^https?:\/\/[^/]+$/.test(s.endpoint) && s.bucket && s.id && s.secret ? s : null;
};
const hmac = (key, text, as) => crypto.createHmac("sha256", key).update(text).digest(as);
const sha = text => crypto.createHash("sha256").update(text).digest("hex");
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

/* ---- Signature version 4, as the storage asks for it ---- */
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const queryOf = q => Object.keys(q).sort().map(k => `${enc(k)}=${enc(q[k])}`).join("&");
function signature(s, { method, path, query, headers, payload, stamp, region }) {
  const day = stamp.slice(0, 8), scope = `${day}/${region}/s3/aws4_request`, names = Object.keys(headers).sort();
  const request = [method, path, queryOf(query), ...names.map(n => `${n}:${headers[n]}`), "", names.join(";"), payload].join("\n");
  const key = [region, "s3", "aws4_request"].reduce((k, part) => hmac(k, part), hmac("AWS4" + s.secret, day));
  return { scope, signed: names.join(";"), sign: hmac(key, ["AWS4-HMAC-SHA256", stamp, scope, sha(request)].join("\n"), "hex") };
}
const now = () => new Date().toISOString().replace(/[-:]|\.\d+/g, "");
const pathOf = (s, key) => `/${s.bucket}${key ? "/" + key.split("/").map(enc).join("/") : ""}`;
function presign(s, method, path, query, seconds, stamp = now(), region = "auto") {
  const host = new URL(s.endpoint).host, day = stamp.slice(0, 8);
  const q = { ...query, "X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": `${s.id}/${day}/${region}/s3/aws4_request`, "X-Amz-Date": stamp, "X-Amz-Expires": String(seconds), "X-Amz-SignedHeaders": "host" };
  const { sign } = signature(s, { method, path, query: q, headers: { host }, payload: "UNSIGNED-PAYLOAD", stamp, region });
  return `${s.endpoint}${path}?${queryOf(q)}&X-Amz-Signature=${sign}`;
}
async function storage(s, method, key, query = {}, body = "", more = {}) {
  const stamp = now(), path = pathOf(s, key), payload = sha(body), headers = { host: new URL(s.endpoint).host, "x-amz-content-sha256": payload, "x-amz-date": stamp, ...more };
  const { scope, signed, sign } = signature(s, { method, path, query, headers, payload, stamp, region: "auto" });
  const { host, ...sent } = headers, q = queryOf(query);
  const res = await fetch(`${s.endpoint}${path}${q ? "?" + q : ""}`, { method, body: body || undefined, signal: AbortSignal.timeout(20000), headers: { ...sent, Authorization: `AWS4-HMAC-SHA256 Credential=${s.id}/${scope}, SignedHeaders=${signed}, Signature=${sign}` } });
  const text = await res.text();
  // finishing a file may answer 200 and still say inside that it failed
  if (!res.ok || /<Error>/.test(text)) throw Object.assign(new Error(`storage ${method} ${res.status} ${tag(text, "Code")}`), { code: tag(text, "Code") || String(res.status) });
  return text;
}
const plain = s => s.replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const tag = (xml, name) => plain(new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] || "");
const all = (xml, name) => xml.match(new RegExp(`<${name}>[^]*?</${name}>`, "g")) || [];

/* Everything he has sent so far */
async function sentFiles(s) {
  const files = [];
  for (let more = "", n = 0; n < 50; n++) {
    const xml = await storage(s, "GET", "", { "list-type": "2", prefix: folder(s), ...(more && { "continuation-token": more }) });
    for (const c of all(xml, "Contents")) if (!tag(c, "Key").endsWith("/")) files.push({ path: tag(c, "Key").slice(folder(s).length), size: Number(tag(c, "Size")) });      // a name that ends in / is only a folder
    if (tag(xml, "IsTruncated") !== "true" || !(more = tag(xml, "NextContinuationToken"))) return files;
  }
  throw new Error("too many files");
}
async function partsOf(s, key, upload) {
  const parts = [];
  for (let after = "", n = 0; n < 20; n++) {
    const xml = await storage(s, "GET", key, { uploadId: upload, ...(after && { "part-number-marker": after }) });
    for (const p of all(xml, "Part")) parts.push({ n: Number(tag(p, "PartNumber")), size: Number(tag(p, "Size")), etag: tag(p, "ETag") });
    if (tag(xml, "IsTruncated") !== "true" || !(after = tag(xml, "NextPartNumberMarker"))) return parts;
  }
  return parts;
}
const folder = s => s.user.replace(/[^\p{L}\p{N}_-]+/gu, "_") + "/";
/* The path on his disk, without anything a name must not have */
function cleanPath(path) {
  const parts = String(path || "").normalize("NFC").split(/[\\/]+/).map(x => x.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim()).filter(x => x && !/^\.+$/.test(x));
  const clean = parts.slice(-8).join("/");
  return clean && Buffer.byteLength(clean) <= 900 ? clean : "";
}

/* ---- Who is asking ---- */
const secretOf = s => hmac(s.secret, "upload page " + s.password);
const ticket = (s, until) => `${until}.${hmac(secretOf(s), `${s.user} ${until}`, "hex")}`;
function known(s, req) {
  const value = /(?:^|;\s*)otzar_upload=(\d+)\.([0-9a-f]{64})/.exec(req.headers.cookie || "");
  return !!value && Number(value[1]) > Date.now() && same(`${value[1]}.${value[2]}`, ticket(s, value[1]));
}
const tries = new Map();                                    // address -> times of wrong passwords; a brake in the memory of this function
const recent = who => (tries.get(who) || []).filter(t => Date.now() - t < 9e5);

function answer(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  let text = "";
  for await (const piece of req) { text += piece; if (text.length > 20000) throw new Error("too long"); }
  return JSON.parse(text);
}

const ACTIONS = {
  async list(s) { const files = await sentFiles(s); return { files, used: files.reduce((n, f) => n + f.size, 0), limit: s.limit, part: PART }; },
  async start(s, { path, size, seconds, modified }) {
    const clean = cleanPath(path), kind = AUDIO[/\.([a-z0-9]+)$/i.exec(clean)?.[1].toLowerCase()];
    if (!clean || !kind) return { error: "kind" };
    if (!(Number.isSafeInteger(size) && size > 0 && size <= PART * 9000)) return { error: "size" };
    const files = await sentFiles(s), twin = files.find(f => f.path === clean);
    if (twin?.size === size) return { done: true };
    if (files.reduce((n, f) => n + f.size, 0) + size > s.limit) return { error: "full" };
    // another file of the same name never replaces the first one
    const name = twin ? clean.replace(/(\.[^.]+)$/, ` (${size})$1`) : clean;
    if (twin && files.some(f => f.path === name)) return { done: true };
    const meta = { "content-type": kind, "x-amz-meta-size": String(size) };
    if (seconds > 0 && seconds < 2e5) meta["x-amz-meta-seconds"] = String(Math.round(seconds));
    if (modified > 0 && modified < 4e12) meta["x-amz-meta-modified"] = new Date(modified).toISOString().slice(0, 10);
    return { path: name, upload: tag(await storage(s, "POST", folder(s) + name, { uploads: "" }, "", meta), "UploadId") };
  },
  async parts(s, { path, upload }) { return { parts: (await partsOf(s, folder(s) + cleanPath(path), String(upload))).map(p => [p.n, p.size]) }; },
  async sign(s, { path, upload, size, parts }) {
    const most = Math.ceil(size / PART), list = (Array.isArray(parts) ? parts : []).filter(n => Number.isInteger(n) && n > 0 && n <= most && n <= 9000).slice(0, BATCH);
    const key = pathOf(s, folder(s) + cleanPath(path));
    return { urls: list.map(n => [n, presign(s, "PUT", key, { partNumber: String(n), uploadId: String(upload) }, 3600)]) };
  },
  async finish(s, { path, upload, size }) {
    const key = folder(s) + cleanPath(path), parts = (await partsOf(s, key, String(upload))).sort((a, b) => a.n - b.n), total = parts.reduce((n, p) => n + p.size, 0);
    if (total !== size || parts.some((p, i) => p.n !== i + 1)) return { error: "parts" };
    const files = await sentFiles(s);
    if (files.some(f => folder(s) + f.path === key)) return { done: true };
    if (files.reduce((n, f) => n + f.size, 0) + total > s.limit) { await storage(s, "DELETE", key, { uploadId: String(upload) }); return { error: "full" }; }
    const etag = e => e.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    await storage(s, "POST", key, { uploadId: String(upload) }, `<CompleteMultipartUpload>${parts.map(p => `<Part><PartNumber>${p.n}</PartNumber><ETag>${etag(p.etag)}</ETag></Part>`).join("")}</CompleteMultipartUpload>`);
    return { done: true };
  },
};

module.exports = async (req, res) => {
  if (req.method !== "POST") return answer(res, 405, { error: "POST only" });
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  let origin = "", data;
  try { origin = new URL(req.headers.origin).host; } catch { /* no origin */ }
  if (!origin || origin !== host) return answer(res, 403, { error: "Only from the site itself" });
  const s = settings();
  if (!s) return answer(res, 503, { error: "closed" });
  try { data = await readBody(req); } catch { data = null; }
  if (!data || typeof data !== "object") return answer(res, 400, { error: "Unreadable" });
  if (data.do === "enter") {
    const who = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "";
    if (recent(who).length >= 8) return answer(res, 429, { error: "wait" });
    const right = same(String(data.user || "").trim().toLowerCase(), s.user.toLowerCase()) & same(String(data.password || ""), s.password);
    if (!right) { tries.set(who, [...recent(who), Date.now()]); await new Promise(go => setTimeout(go, 700)); return answer(res, 401, { error: "wrong" }); }
    const until = Date.now() + DAYS * 864e5, safe = /^(?:localhost|127\.0\.0\.1)(?::|$)/.test(host) ? "" : " Secure;";
    res.setHeader("Set-Cookie", `otzar_upload=${ticket(s, until)}; Path=/api/upload; Max-Age=${DAYS * 86400}; HttpOnly;${safe} SameSite=Strict`);
    return answer(res, 200, { ok: true });
  }
  if (!known(s, req)) return answer(res, 401, { error: "enter" });
  if (!Object.hasOwn(ACTIONS, data.do)) return answer(res, 400, { error: "Unknown" });
  try { return answer(res, 200, await ACTIONS[data.do](s, data)); } catch (error) {
    console.error("upload", data.do, error.message);
    return answer(res, 502, { error: error.code === "NoSuchUpload" ? "gone" : "storage" });
  }
};
Object.assign(module.exports, { presign, cleanPath });
