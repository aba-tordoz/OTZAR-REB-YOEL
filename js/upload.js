/* The page /upload. Every file goes in pieces of 8 MB straight to the storage; api/upload.js only signs. What was sent is never sent twice:
   whole files are known from the list of the storage, half a file from its pieces there. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id), KEY = "otzar_upload_v1", GB = 1024 ** 3;
  const AUDIO = /\.(?:mp3|wav|m4a|m4b|aac|ogg|opus|flac|wma|amr|aiff?|mp2)$/i, NOISE = /(?:^|\/)(?:\.|~\$|Thumbs\.db|desktop\.ini)/i;
  const FILES_AT_ONCE = 2, PARTS_AT_ONCE = 2, QUIET = 60000;
  let PART = 0, limit = 0, sent = new Map(), queue = [], failed = [], paused = false, running = 0, lock = null;
  let total = 0, done = 0, samples = [], troubles = 0;
  const moving = new Map(), live = new Set();               // bytes of the pieces that are on the way; their requests

  const wait = ms => new Promise(go => setTimeout(go, ms));
  const size = n => (n >= GB ? `${(n / GB).toFixed(1)} ג׳יגה` : `${Math.max(1, Math.round(n / 1048576))} מגה`);
  const files = n => (n === 1 ? "קובץ אחד" : `${n.toLocaleString("he")} קבצים`);
  const time = s => (s < 90 ? "פחות משתי דקות" : s < 5400 ? `${Math.round(s / 60)} דקות` : s < 172800 ? `${Math.round(s / 3600)} שעות` : `${Math.round(s / 86400)} ימים`);
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = (name, value) => { const all = saved(); if (value) all[name] = value; else delete all[name]; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full or closed: a half file will begin again */ } };

  class Stop extends Error { constructor(why) { super(why); this.why = why; } }
  /* One question to the site. A connection that fails is asked again until it answers. */
  async function ask(what, data = {}) {
    for (let n = 0; ; n++) {
      if (paused && what !== "list") throw new Stop("paused");
      let res;
      try { res = await fetch("/api/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ do: what, ...data }) }); } catch { /* no connection */ }
      if (res && res.status < 500 && res.status !== 429) { const body = await res.json(); if (res.status === 401 && body.error === "enter") throw new Stop("enter"); return body; }
      if (res?.status === 503) throw new Stop("closed");
      const body = res ? await res.json().catch(() => ({})) : {};
      if (body.error === "gone") throw new Stop("gone");
      if (what === "enter" || what === "list") { if (n) throw new Stop(body.error || "offline"); } else trouble(res ? "storage" : "offline");
      await wait(Math.min(60, 2 ** Math.min(n, 6)) * 1000);
    }
  }

  /* ---- the door ---- */
  async function open() {
    try {
      const all = await ask("list");
      PART = all.part; limit = all.limit; sent = new Map(all.files.map(f => [f.path, f.size]));
      $("enter").hidden = true; $("desk").hidden = false; $("lead").textContent = "ההקלטות נשמרות במקום סגור. הן יופיעו באתר רק אחרי שנעבור עליהן.";
      showUsed();
      return true;
    } catch (stop) {
      $("desk").hidden = true;
      if (stop.why === "closed") $("lead").textContent = "דף ההעלאה עוד לא נפתח.";
      else { $("enter").hidden = false; if (stop.why !== "enter") $("enterError").textContent = "לא הצלחנו להגיע לאתר. בדקו את החיבור ונסו שוב."; else $("user").focus(); }
      return false;
    }
  }
  $("enter").addEventListener("submit", async e => {
    e.preventDefault();
    const button = e.target.querySelector("button"), error = $("enterError");
    button.disabled = true; error.textContent = "";
    try {
      const got = await ask("enter", { user: $("user").value, password: $("password").value });
      if (got.ok) { $("password").value = ""; if (await open() && queue.length) go(); }
      else { error.textContent = "השם או הסיסמה אינם נכונים."; $("password").select(); }
    } catch (stop) { error.textContent = stop.why === "wait" ? "היו יותר מדי ניסיונות. נסו שוב בעוד רבע שעה." : "לא הצלחנו להגיע לאתר. בדקו את החיבור ונסו שוב."; }
    button.disabled = false;
  });

  /* ---- choosing ---- */
  if (!("webkitdirectory" in $("folder")) || /Android|iPhone|iPad/.test(navigator.userAgent)) { 
    $("pickFolder").hidden = true; $("pickFiles").classList.remove("ghost");
    const phone = ["בחרו את ההקלטות. אפשר לבחור כמה ביחד.", "השאירו את הדף פתוח ואת המסך דלוק עד שהכול יעלה.", "נסגר באמצע? היכנסו שוב ובחרו את אותן הקלטות. מה שכבר עלה לא יעלה שוב."];
    $("steps").querySelectorAll("li").forEach((li, i) => (li.textContent = phone[i]));
  }
  $("pickFolder").onclick = () => $("folder").click();
  $("pickFiles").onclick = () => $("files").click();
  for (const id of ["folder", "files"]) $(id).addEventListener("change", e => { choose([...e.target.files]); e.target.value = ""; });
  const nameOf = f => (f.webkitRelativePath || f.name).normalize("NFC");
  function choose(list) {
    const real = list.filter(f => !NOISE.test(nameOf(f))), audio = real.filter(f => AUDIO.test(f.name) && f.size), other = real.filter(f => !audio.includes(f));
    const waiting = new Set([...queue, ...live].map(f => f.name2)), ready = audio.filter(f => sent.get(nameOf(f)) === f.size), fresh = audio.filter(f => !ready.includes(f) && !waiting.has(nameOf(f)));
    for (const f of fresh) f.name2 = nameOf(f);
    failed = failed.filter(x => !real.some(f => nameOf(f) === x.name)).concat(other.map(f => ({ name: nameOf(f), why: f.size ? "אינו קובץ שמע" : "ריק" })));
    queue.push(...fresh);
    total += fresh.reduce((n, f) => n + f.size, 0);
    const room = limit - used() - queue.reduce((n, f) => n + f.size, 0);
    $("chosen").textContent = !audio.length ? "לא מצאנו כאן הקלטות." : [`נבחרו ${files(audio.length)}.`, ready.length && `${files(ready.length)} כבר כאן ולא יעלו שוב.`, room < 0 && `אין מקום לכולם: חסרים ${size(-room)}.`].filter(Boolean).join(" ");
    showLeft();
    if (fresh.length) go(); else if (audio.length && !running) { $("work").hidden = false; paint(); }
  }

  /* ---- sending ---- */
  const used = () => [...sent.values()].reduce((a, b) => a + b, 0);
  function go() {
    paused = false; $("pause").textContent = "הפסקה"; $("work").hidden = false;
    wake();
    while (running < FILES_AT_ONCE && queue.length) { running++; worker().finally(() => { running--; paint(); if (!running && !queue.length) finished(); }); }
    paint();
  }
  async function worker() {
    while (queue.length && !paused) {
      const file = queue.shift();
      live.add(file);
      try { await sendFile(file); } catch (stop) {
        if (stop.why === "paused" || stop.why === "enter") { queue.unshift(file); if (stop.why === "enter") { paused = true; halt(); open(); } } else {
          failed.push({ name: file.name2, why: { full: "אין עוד מקום", kind: "אינו קובץ שמע", size: "גדול מדי", read: "הקובץ לא נמצא במחשב, או השתנה" }[stop.why] || "לא הצליח", file: stop.why === "full" || stop.why === "kind" ? null : file });
          total -= file.size; showLeft();
        }
      } finally { live.delete(file); moving.delete(file); }
      paint();
    }
  }
  const requests = new Set();
  const halt = () => requests.forEach(x => x.abort());

  async function sendFile(file) {
    const mark = `${file.name2}|${file.size}|${file.lastModified}`, pieces = Math.ceil(file.size / PART);
    let job = saved()[mark], have = new Map(), again = 0;
    for (;;) {
      if (job) {
        try { have = new Map((await ask("parts", job)).parts); } catch (stop) { if (stop.why !== "gone") throw stop; job = null; }
      }
      if (!job) {
        const got = await ask("start", { path: file.name2, size: file.size, modified: file.lastModified, seconds: await secondsOf(file) });
        if (got.error) throw new Stop(got.error);
        if (got.done) break;
        job = { path: got.path, upload: got.upload }; have = new Map();
        save(mark, job);
      }
      const sizeOf = n => Math.min(PART, file.size - (n - 1) * PART), missing = [];
      for (let n = 1; n <= pieces; n++) if (have.get(n) !== sizeOf(n)) missing.push(n);
      const state = { base: file.size - missing.reduce((a, n) => a + sizeOf(n), 0), now: new Map() };
      moving.set(file, state); paint();
      const urls = new Map();
      const sign = async n => { const got = await ask("sign", { ...job, size: file.size, parts: [n, ...missing.filter(x => !urls.has(x)).slice(0, 19)] }); got.urls.forEach(([k, url]) => urls.set(k, url)); };
      let signing = null;
      const one = async () => {
        while (missing.length) {
          const n = missing.shift(), piece = file.slice((n - 1) * PART, (n - 1) * PART + sizeOf(n));
          for (let tryNo = 0; ; tryNo++) {
            if (paused) throw new Stop("paused");
            if (!urls.has(n)) { await (signing ||= sign(n).finally(() => (signing = null))); continue; }
            const got = await put(urls.get(n), piece, bytes => { state.now.set(n, bytes); tick(); });
            if (got === 200) { state.now.delete(n); state.base += piece.size; calm(); break; }
            state.now.delete(n);
            if (paused) throw new Stop("paused");
            if (got === 404) throw new Stop("gone");
            if (got === 403) urls.delete(n);
            try { await file.slice(0, 1).arrayBuffer(); } catch { throw new Stop("read"); }
            trouble(navigator.onLine === false ? "offline" : "blocked");
            await wait(Math.min(60, 2 ** Math.min(tryNo + 1, 6)) * 1000);
          }
        }
      };
      try {
        await Promise.all(Array.from({ length: PARTS_AT_ONCE }, one));
        const end = await ask("finish", { ...job, size: file.size });
        if (end.done) break;
        if (end.error === "full") { save(mark); throw new Stop("full"); }
        if (++again > 2) throw new Stop("failed");            // a piece did not arrive: ask which, and send it
      } catch (stop) { missing.length = 0; if (stop.why !== "gone" || ++again > 2) throw stop; save(mark); job = null; }
    }
    save(mark); sent.set(file.name2, file.size); done += file.size; showUsed(); calm();
  }
  /* One piece. Answers the number of the server's answer, or 0 when there was none. */
  function put(url, piece, progress) {
    return new Promise(go => {
      const x = new XMLHttpRequest();
      let timer;
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => x.abort(), QUIET); };
      const end = status => { clearTimeout(timer); requests.delete(x); go(status); };
      x.upload.onprogress = e => { alive(); progress(e.loaded); };
      x.onload = () => end(x.status); x.onerror = x.onabort = () => end(0);
      x.open("PUT", url); requests.add(x); alive(); x.send(piece);
    });
  }
  /* The length of the recording, as far as the browser can tell. It saves opening the file later only to measure it. */
  const secondsOf = file => new Promise(go => {
    const a = document.createElement("audio"), url = URL.createObjectURL(file), end = s => { clearTimeout(timer); a.removeAttribute("src"); URL.revokeObjectURL(url); go(s); };
    const timer = setTimeout(() => end(0), 6000);
    a.preload = "metadata"; a.onloadedmetadata = () => end(Number.isFinite(a.duration) ? a.duration : 0); a.onerror = () => end(0); a.src = url;
  });

  /* ---- what he sees ---- */
  const own = name => { const b = document.createElement("bdi"); b.textContent = name; return b; };      // a name in two languages keeps its order
  function trouble(why) {
    if (++troubles < 3) return;
    $("trouble").textContent = why === "offline" ? "אין כרגע חיבור לאינטרנט. ההעלאה תמשיך לבד כשיחזור." : why === "blocked" ? "ההעלאה לא מצליחה להגיע למקום האחסון. אם יש במחשב סינון אינטרנט, צריך לפתוח בו את הכתובת r2.cloudflarestorage.com. בינתיים ננסה שוב." : "האחסון לא עונה כרגע. ננסה שוב לבד.";
  }
  function calm() { troubles = 0; $("trouble").textContent = ""; tick(); }
  const sentNow = () => done + [...moving.values()].reduce((n, s) => n + s.base + [...s.now.values()].reduce((a, b) => a + b, 0), 0);
  let drawn = 0;
  function tick() { if (Date.now() - drawn > 500) paint(); }
  function paint() {
    drawn = Date.now();
    const now = sentNow(), left = total - now, busy = running > 0 && !paused;
    samples.push([drawn, now]); samples = samples.filter(([t]) => drawn - t < 60000);
    const [t0, n0] = samples[0], rate = drawn - t0 > 4000 ? (now - n0) / (drawn - t0) * 1000 : 0;
    $("bar").value = total ? Math.min(1, now / total) : 1;
    const waiting = queue.length + live.size;
    $("state").textContent = paused ? `ההעלאה בהפסקה. נשארו ${files(waiting)}.` : busy || waiting ? `עולים ${files(waiting)}` : failed.some(x => x.file) ? "ההעלאה הסתיימה, חוץ מהקבצים שלמטה." : "הכול עלה. תודה רבה!";
    $("speed").textContent = waiting ? [`${size(Math.max(0, now))} מתוך ${size(total)}`, busy && rate > 1000 && `נשארו בערך ${time(left / rate)}`].filter(Boolean).join(" · ") : "";
    $("current").replaceChildren(...(busy ? [...live].flatMap((f, i) => [...(i ? [" · "] : []), own(f.name)]) : []));
    $("pause").hidden = !waiting;
  }
  function showUsed() {
    const n = used();
    $("used").textContent = sent.size ? `${files(sent.size)}, ${size(n)} מתוך ${size(limit)}` : `עוד לא עלה כלום. יש מקום ל־${size(limit)}.`;
    $("usedBar").value = Math.min(1, n / limit);
  }
  function showLeft() {
    $("left").hidden = !failed.length;
    $("leftList").replaceChildren(...failed.map(x => { const li = document.createElement("li"); li.append(own(x.name), `: ${x.why}`); return li; }));
    if (failed.some(x => x.file)) {
      const b = document.createElement("button"), li = document.createElement("li");
      b.type = "button"; b.className = "btn ghost"; b.textContent = "לנסות שוב";
      b.onclick = () => { const again = failed.filter(x => x.file).map(x => x.file); failed = failed.filter(x => !x.file); showLeft(); queue.push(...again); total += again.reduce((n, f) => n + f.size, 0); go(); };
      li.append(b); $("leftList").prepend(li);
    }
  }
  function finished() { lock?.release?.().catch(() => {}); lock = null; paint(); }
  $("pause").onclick = () => { if (paused) return go(); paused = true; $("pause").textContent = "להמשיך"; halt(); paint(); };
  async function wake() { try { if (!lock) { lock = await navigator.wakeLock?.request("screen"); lock?.addEventListener("release", () => (lock = null)); } } catch { /* not allowed here */ } }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && running) wake(); });
  addEventListener("beforeunload", e => { if (running && !paused) e.preventDefault(); });
  open();
})();
