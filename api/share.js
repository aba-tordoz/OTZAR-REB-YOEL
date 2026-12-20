const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const root = process.cwd();
const chunks = new Map();
let idLookup;
let cachedHtml;

function findTrack(id) {
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(id || "")) return null;
  if (!idLookup) {
    const raw = readFileSync(join(root, "data", "id_map.js"), "utf8");
    const grouped = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    idLookup = new Map(Object.entries(grouped).flatMap(([chunk, ids]) => ids.map(value => [value, chunk])));
  }
  const chunk = idLookup.get(id);
  if (!chunk || !/^[a-z0-9_]+$/.test(chunk)) return null;
  if (!chunks.has(chunk)) {
    const raw = readFileSync(join(root, "data", "chunks", `${chunk}.js`), "utf8");
    const rows = JSON.parse(raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1));
    const tracks = new Map();
    for (const row of rows) {
      tracks.set(row.id, row);
      for (const duplicate of row.dups || []) {
        if (!tracks.has(duplicate.id)) tracks.set(duplicate.id, { ...row, ...duplicate });
      }
    }
    chunks.set(chunk, tracks);
  }
  return chunks.get(chunk).get(id);
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));

module.exports = (req, res) => {
  if (!cachedHtml) cachedHtml = readFileSync(join(root, "index.html"), "utf8");
  const html = cachedHtml;
  const id = typeof req.query.shiur === "string" ? req.query.shiur : "";
  const start = typeof req.query.t === "string" && /^\d{1,6}$/.test(req.query.t) ? Number(req.query.t) : 0;
  let track;
  try { track = findTrack(id); } catch (error) { console.warn("Share metadata unavailable", error.message); }
  let page = html;
  if (track?.t) {
    const title = escapeHtml(track.t);
    const time = start > 0 ? `להאזנה מ־${Math.floor(start / 60)}:${String(start % 60).padStart(2, "0")}` : "";
    const description = escapeHtml([...new Set([track.r, track.b, track.v, time].filter(Boolean))].join(" · ") || "אוצר שיעורי ר׳ יואל");
    page = page.replace(/(<meta property="og:title" content=")[^"]*(" \/>)/, (_, before, after) => before + title + after)
      .replace(/(<meta property="og:description" content=")[^"]*(" \/>)/, (_, before, after) => before + description + after)
      .replace(/<title>[^<]*<\/title>/, () => `<title>${title} | אוצר שיעורי ר׳ יואל</title>`);
  }
  // Load the normal archive from the same URL state and give subsequent links its root path.
  page = page.replace("<head>", '<head><script>if(location.pathname==="/share"||location.pathname==="/api/share")history.replaceState(history.state,"","/"+location.search+location.hash)</script>');
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(page);
};
