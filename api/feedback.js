/* The site's own forms (/feedback and /send). A message is passed on to the owner's Google Form,
   so the answers keep arriving in the same place as before. Nothing is stored here. */
const CONFIG = require("../config.js");

const clean = (value, max) => (typeof value === "string" ? value.replace(/[\u0000-\u0008\u000B-\u001F]/g, " ").trim().slice(0, max) : "");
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

/* The message as fields of the right Google Form */
function toForm(data) {
  const send = data.kind === "send", entries = send ? CONFIG.googleFormArchiveEntries : CONFIG.googleFormFeedbackEntries;
  const text = clean(data.text, 4000), about = clean(data.about, 300), id = /^[\w-]{3,120}$/.test(data.id || "") ? data.id : "";
  if (text.length < 3) return null;
  const email = clean(data.email, 200), fields = new URLSearchParams();
  fields.set(send ? entries.titleFull : entries.fullMessage, [about && `לגבי: ${about}`, id && `https://otzar-reb-yoel.vercel.app/s/${id}`, text].filter(Boolean).join("\n"));
  // The Google Form insists on these fields; on the site only the message itself is required
  if (send) fields.set(entries.url, clean(data.url, 500) || "לא נמסר");
  fields.set(entries.senderName, clean(data.name, 100) || "לא נמסר");
  fields.set(entries.senderEmail, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "לא נמסר");
  return { url: (send ? CONFIG.googleFormArchiveUrl : CONFIG.googleFormFeedbackUrl).replace(/\/viewform.*$/, "/formResponse"), fields };
}

/* Against flooding: a few messages from one address, and never the same one twice. The counts live in the memory of
   this function, so they are a brake and not a wall. */
const WINDOW = 6e5, MOST = 5, FASTEST = 3;
const sent = new Map();                                     // address or text -> times
const recent = key => (sent.get(key) || []).filter(t => Date.now() - t < WINDOW);
function note(key) {
  if (sent.size > 2000) for (const k of sent.keys()) if (!recent(k).length) sent.delete(k);
  sent.set(key, [...recent(key), Date.now()]);
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return answer(res, 405, { error: "POST only" });
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  let origin = "";
  try { origin = new URL(req.headers.origin).host; } catch { /* no origin */ }
  if (!origin || origin !== host) return answer(res, 403, { error: "Only from the site itself" });
  let data;
  try { data = await readBody(req); } catch { return answer(res, 400, { error: "Unreadable message" }); }
  if (!data || typeof data !== "object") return answer(res, 400, { error: "Unreadable message" });
  if (data.website) return answer(res, 200, { ok: true });   // a hidden field that only robots fill in
  const form = toForm(data);
  if (!form) return answer(res, 400, { error: "Empty message" });
  const from = "from " + (String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress), same = "text " + form.fields;
  if (recent(same).length) return answer(res, 200, { ok: true }); // sent twice by mistake: the first one arrived
  if (!(data.seconds >= FASTEST) || recent(from).length >= MOST) return answer(res, 429, { error: "Too fast" });
  note(from);
  note(same);
  try {
    const reply = await fetch(form.url, { method: "POST", body: form.fields, redirect: "follow", signal: AbortSignal.timeout(9000) });
    // A form that asks for a Google account may answer with its sign-in page, which looks like success: that is not delivered
    const end = new URL(reply.url || form.url);
    if (!reply.ok || end.host !== "docs.google.com" || !end.pathname.endsWith("/formResponse")) throw new Error(`form answered ${reply.status} at ${end.host}`);
    answer(res, 200, { ok: true });
  } catch (error) {
    console.warn("feedback", error.message);
    sent.delete(same);
    answer(res, 502, { error: "Not delivered" });
  }
};
module.exports.toForm = toForm;
