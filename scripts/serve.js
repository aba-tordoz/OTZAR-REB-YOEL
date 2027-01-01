/* The site on this computer, exactly as on Vercel (files first, then /api functions and the rewrites of vercel.json).
   node scripts/serve.js [port]   ->  http://localhost:8000/
   /fake.wav?d=600 is a silent recording of 600 seconds, used by scripts/verify_site.py instead of real ones.
   With &stop=20 the connection hangs after the first 20 seconds of it. */
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const ROOT = path.join(__dirname, ".."), PORT = Number(process.argv[2]) || 8000;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".xml": "application/xml", ".txt": "text/plain" };
const HEADERS = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")).headers, RULES = HEADERS.find(h => h.source === "/(.*)").headers;
// The page /upload has rules of its own. In a test the storage is on this computer too
const UPLOAD = HEADERS.find(h => h.source.startsWith("/(upload")).headers.map(h => ({ ...h, value: h.value.replace("https://*.r2.cloudflarestorage.com", m => process.env.UPLOAD_ENDPOINT || m) }));

function silence(req, res, seconds, stop) {
  const n = Math.round(seconds * 8000), size = 44 + n, head = Buffer.alloc(44);
  head.write("RIFF"); head.writeUInt32LE(36 + n, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24); head.writeUInt32LE(8000, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write("data", 36); head.writeUInt32LE(n, 40);
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ""), from = range ? +range[1] : 0, to = Math.min(size - 1, range?.[2] ? +range[2] : from + 3e6);
  const body = Buffer.alloc(Math.max(0, to - from + 1), 0x80);
  if (from < 44) head.copy(body, 0, from);
  res.writeHead(206, { "Content-Type": "audio/wav", "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*", "Content-Range": `bytes ${from}-${to}/${size}`, "Content-Length": body.length });
  if (stop) return res.write(body.subarray(0, Math.max(1, stop * 8000 - from)));
  res.end(body);
}

http.createServer((req, res) => {
  try { decodeURIComponent(req.url); } catch { res.statusCode = 400; return res.end(); }
  const url = new URL(req.url, "http://localhost"), name = decodeURIComponent(url.pathname);
  for (const { key, value } of [...RULES, ...(/^\/upload(?:\.html)?$/.test(name) ? UPLOAD : [])]) res.setHeader(key, value);
  if (name === "/fake.wav") return silence(req, res, Number(url.searchParams.get("d")) || 600, Number(url.searchParams.get("stop")));
  if (name.startsWith("/_vercel/")) { res.setHeader("Content-Type", "text/javascript"); return res.end(""); }
  const file = path.join(ROOT, name === "/" ? "index.html" : name === "/upload" ? "upload.html" : name);
  if (file.startsWith(ROOT) && !name.startsWith("/api/") && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.setHeader("Content-Type", (TYPES[path.extname(file)] || "application/octet-stream") + "; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    return fs.createReadStream(file).pipe(res);
  }
  const api = /^\/api\/([a-z]+)$/.exec(name)?.[1] || "page";
  if (!fs.existsSync(path.join(ROOT, "api", api + ".js"))) { res.statusCode = 404; return res.end("Not found"); }
  req.query = Object.fromEntries(url.searchParams);
  res.status = code => { res.statusCode = code; return res; };
  res.send = body => res.end(body);
  res.json = body => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
  Promise.resolve().then(() => require(path.join(ROOT, "api", api + ".js"))(req, res)).catch(error => { console.error(error); res.statusCode = 500; res.end(); });
}).listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT}/`));
