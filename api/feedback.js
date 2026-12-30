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
  try {
    const reply = await fetch(form.url, { method: "POST", body: form.fields, redirect: "follow", signal: AbortSignal.timeout(9000) });
    if (!reply.ok) throw new Error("form answered " + reply.status);
    answer(res, 200, { ok: true });
  } catch (error) {
    console.warn("feedback", error.message);
    answer(res, 502, { error: "Not delivered" });
  }
};
module.exports.toForm = toForm;
