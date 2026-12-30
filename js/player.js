/* The player. A lesson may be stored as several files (the two sides of a tape); here they are one piece
   with one timeline. The page itself is drawn by js/app.js, which listens to the "change" and "time" events. */
(function () {
  "use strict";

  // First letter of a stored address -> where it plays from. scripts/build_views.js holds the same list.
  const HOSTS = {
    h: "https://media.heichalapp.com/", r: "https://pub-ff2ac10fe5b74fc6902407c615e54f2a.r2.dev/", l: "https://us-east-1.linodeobjects.com/",
    a: "https://anchor.fm/", m: "https://merkazanash.com/", w: "https://www.merkazanash.com/", c: "https://video.chasidut.net/", p: "http://video.chasidut.net/",
  };
  const API = location.protocol === "file:" ? "https://otzar-reb-yoel.vercel.app/api/stream" : "/api/stream";
  const KEYS = { progress: "reb_yoel_progress_v1", speed: "reb_yoel_speed_val_v1", boost: "reb_yoel_audio_boost_v1", next: "reb_yoel_autonext_v1" };
  const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
  // 0.05 seconds of silence, 8 bit, 8000 samples a second
  const SILENCE = "data:audio/wav;base64," + btoa("RIFF\xb4\x01\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\x90\x01\0\0" + "\x80".repeat(400));

  const read = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window or full storage */ } };

  /* The file itself, without our server in between */
  function fileUrl(address) {
    const rest = address.slice(1), kind = address[0];
    if (HOSTS[kind]) return HOSTS[kind] + rest;
    if (kind === "u") return rest;
    if (kind === "d") { const [id, key] = rest.split("|"); return `https://drive.google.com/uc?export=download&id=${id}${key ? `&resourcekey=${key}` : ""}`; }
    if (kind === "y") return `https://www.youtube.com/watch?v=${rest}`;
    return "";
  }
  /* The address the audio element plays. Drive and plain-http files, and the clear-sound mode, go through our server. */
  function playUrl(address, viaServer) {
    const kind = address[0], rest = address.slice(1);
    if (kind === "d") { const [id, key] = rest.split("|"); return `${API}?dr=${encodeURIComponent(id)}${key ? `&rk=${encodeURIComponent(key)}` : ""}`; }
    const url = fileUrl(address);
    return viaServer || url.startsWith("http:") ? `${API}?url=${encodeURIComponent(url)}` : url;
  }

  const audio = document.getElementById("audio");
  const bus = new EventTarget();
  const emit = name => bus.dispatchEvent(new Event(name));

  const state = {
    queue: [], index: -1, part: 0, status: "idle",       // idle, loading, playing, paused, ended, error
    speed: read(KEYS.speed, 1), boost: !!read(KEYS.boost, false), autoNext: read(KEYS.next, true) !== false,
    sleepAt: 0, sleepEnd: false,
  };
  if (!SPEEDS.includes(state.speed)) state.speed = 1;
  let progress = read(KEYS.progress, {});
  let request = 0, stall = 0, pendingAt = 0, savedAt = 0, counted = false, tried = new Set(), unlocked = false, retries = 0;

  const current = () => state.queue[state.index] || null;
  const parts = () => current()?.parts || [];
  const before = part => parts().slice(0, part).reduce((n, p) => n + (p[1] || 0), 0);
  const isVideoOnly = () => parts()[state.part]?.[0][0] === "y";
  const time = () => before(state.part) + (pendingAt || audio.currentTime || 0);
  const total = () => parts().reduce((n, p) => n + (p[1] || 0), 0);

  /* ---- where the visitor stopped ---- */
  function resumeAt(track) {
    const list = track.parts.map(p => progress[p[2]]);
    const latest = list.map((p, i) => ({ p, i })).filter(x => x.p && x.p.t >= 5).sort((a, b) => (b.p.w || 0) - (a.p.w || 0) || b.i - a.i)[0];
    if (!latest) return { part: 0, at: 0, done: false };
    const d = latest.p.d || track.parts[latest.i][1];
    if (!d || latest.p.t < d - 10) return { part: latest.i, at: latest.p.t, done: false };
    return latest.i + 1 < track.parts.length ? { part: latest.i + 1, at: 0, done: false } : { part: 0, at: 0, done: true };
  }
  /* 0..1, for the thin line under a lesson the visitor has started */
  function share(track) {
    const r = resumeAt(track), all = track.parts.reduce((n, p) => n + (p[1] || 0), 0);
    if (r.done) return 1;
    const t = track.parts.slice(0, r.part).reduce((n, p) => n + (p[1] || 0), 0) + r.at;
    return all ? Math.min(0.99, t / all) : 0;
  }
  function remember(force) {
    const part = parts()[state.part], t = audio.currentTime || 0;
    if (!part || t < 5 || audio.error || pendingAt || audio.src === SILENCE) return;
    if (!force && Math.abs(t - savedAt) < 5) return;
    savedAt = t;
    progress[part[2]] = { t: Math.floor(t), d: Math.floor(isFinite(audio.duration) ? audio.duration : part[1] || 0), w: Math.floor(Date.now() / 1000) };
    save(KEYS.progress, progress);
  }

  /* ---- loading and playing ---- */
  function status(name) { if (state.status !== name) { state.status = name; emit("change"); session(); } }

  /* iPhones allow sound only straight after a tap. A silent sound on the first tap opens the way
     for a lesson whose book still has to load. */
  function unlock() {
    if (unlocked || !audio.paused) return;
    unlocked = true;
    audio.removeAttribute("crossorigin");
    audio.src = SILENCE;
    audio.play().catch(() => { unlocked = false; });
  }

  function play(queue, index, options = {}) {
    remember(true);
    state.queue = queue;
    state.index = index;
    counted = false;
    const track = current();
    if (!track) return;
    const from = options.at === undefined ? resumeAt(track) : locate(options.at);
    open(from.part, from.at, options.paused);
    emit("track");
    if (options.at === undefined && !options.paused && before(from.part) + from.at >= 60) emit("resumed");
  }
  function locate(t) {
    let part = 0;
    const list = parts();
    while (part + 1 < list.length && list[part][1] && t >= list[part][1]) { t -= list[part][1]; part++; }
    return { part, at: t };
  }

  function open(part, at, paused, address) {
    const mine = ++request, item = parts()[part];
    clearTimeout(stall);
    state.part = part;
    savedAt = 0;
    if (!address) { tried = new Set(); retries = 0; }
    address = address || item[0];
    tried.add(address);
    pendingAt = at || 0;
    if (address[0] === "y") {                              // YouTube plays in its own frame, drawn by the page
      audio.pause();
      audio.removeAttribute("src");
      state.status = "";
      status("paused");
      emit("video");
      return;
    }
    const url = playUrl(address, state.boost || !!graph);
    if (url.startsWith(API)) audio.crossOrigin = "anonymous"; else audio.removeAttribute("crossorigin");
    audio.preload = paused ? "none" : "auto";
    audio.src = url;
    audio.playbackRate = audio.defaultPlaybackRate = state.speed;
    if (paused) { status("paused"); emit("time"); return; }
    state.status = "";
    status("loading");
    clearSound(url);
    watch(mine);
    audio.play().catch(error => {
      if (mine !== request || error?.name === "AbortError") return;
      if (error?.name === "NotAllowedError") status("paused");
      else if (!audio.error) failed();                     // a broken file also raises "error", which is handled there
    });
  }

  /* Give up on a file only after 15 seconds in which nothing at all arrived */
  function watch(mine) {
    clearTimeout(stall);
    stall = setTimeout(() => { if (mine === request && audio.readyState < 2 && !audio.paused) failed(); }, 15000);
  }

  /* A file that does not play: try the other copies of the same recording, then say so. */
  async function failed() {
    clearTimeout(stall);
    const mine = request, item = parts()[state.part], at = pendingAt || audio.currentTime || 0;
    if (!item) return;
    status("loading");
    const spare = (await api.copies?.(current(), item[2]).catch(() => null)) || [];
    if (mine !== request) return;
    const next = [item[0], ...spare].find(a => a[0] !== "y" && !tried.has(a));
    if (next) return open(state.part, at, false, next);
    if (navigator.onLine !== false && retries++ < 1) { tried = new Set(); return open(state.part, at, false, item[0]); }
    pendingAt = at;
    status("error");
  }

  function toggle() {
    if (!current()) return;
    if (state.sleepAt && Date.now() >= state.sleepAt) sleep(0);      // the time ran out while the sound was already off
    if (isVideoOnly()) return emit("video");
    if (!audio.paused && state.status !== "error") return audio.pause();
    if (state.status === "error" || !audio.getAttribute("src") || audio.error || audio.src === SILENCE) return open(state.part, pendingAt || audio.currentTime || 0);
    if (state.status === "ended") return open(0, 0);
    status("loading");
    clearSound(audio.src);
    audio.play().catch(() => { if (audio.paused) status("paused"); });
  }
  const pause = () => audio.pause();

  function seek(t) {
    const list = parts();
    if (!list.length || isVideoOnly()) return;
    const to = locate(Math.max(0, Math.min(t, Math.max(0, total() - 1))));
    if (to.part !== state.part) return open(to.part, to.at, audio.paused && state.status !== "loading");
    if (audio.readyState > 0) { pendingAt = 0; try { audio.currentTime = to.at; } catch { pendingAt = to.at; } } else pendingAt = to.at;
    emit("time");
  }
  const skip = by => seek(time() + by);
  const hasNext = () => state.index + 1 < state.queue.length;
  const next = () => { if (hasNext()) play(state.queue, state.index + 1); };
  function previous() {
    if (time() > 5 || state.index === 0) return seek(0);
    play(state.queue, state.index - 1);
  }

  function stop() {
    remember(true);
    request++;
    clearTimeout(stall);
    audio.pause();
    audio.removeAttribute("src");
    state.queue = [];
    state.index = -1;
    state.status = "";
    sleep(0);
    status("idle");
    emit("track");
  }

  /* ---- speed, sleep timer, clear sound ---- */
  function speed(value) {
    state.speed = value;
    audio.playbackRate = audio.defaultPlaybackRate = value;
    save(KEYS.speed, value);
    emit("change");
    session();
  }
  /* minutes, 0 = off, -1 = at the end of the lesson */
  function sleep(minutes) {
    state.sleepEnd = minutes === -1;
    state.sleepAt = minutes > 0 ? Date.now() + minutes * 60000 : 0;
    emit("change");
  }
  function autoNext(on) { state.autoNext = on; save(KEYS.next, on); emit("change"); }

  let graph = null;
  function clearSound(url) {
    if (!state.boost && !graph) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!graph && url.includes("/api/stream")) {
      try {
        const context = new Context(), source = context.createMediaElementSource(audio);
        const high = context.createBiquadFilter(), voice = context.createBiquadFilter(), press = context.createDynamicsCompressor(), gain = context.createGain();
        high.type = "highpass";
        voice.type = "peaking";
        voice.frequency.value = 2200;
        voice.Q.value = 1;
        press.threshold.value = -24;
        press.ratio.value = 3.5;
        source.connect(high).connect(voice).connect(press).connect(gain).connect(context.destination);
        graph = { context, high, voice, gain };
      } catch { return; }
    }
    if (!graph) return;
    graph.high.frequency.value = state.boost ? 130 : 10;
    graph.voice.gain.value = state.boost ? 4.5 : 0;
    graph.gain.gain.value = state.boost ? 1.7 : 1;
    if (graph.context.state === "suspended") graph.context.resume().catch(() => {});
  }
  function boost(on) {
    state.boost = on;
    save(KEYS.boost, on);
    const src = audio.getAttribute("src") || "";
    if (on && current() && !src.startsWith(API) && !isVideoOnly()) open(state.part, audio.currentTime || pendingAt, audio.paused);
    else clearSound(src);
    emit("change");
  }

  /* ---- lock screen and headphones ---- */
  function session() {
    const media = navigator.mediaSession;
    if (!media) return;
    const track = current();
    try {
      if (!track) { media.metadata = null; media.playbackState = "none"; return; }
      if (media.metadata?.title !== track.title || media.metadata?.album !== track.sub) {
        const art = api.artwork?.(track);
        media.metadata = new MediaMetadata({ title: track.title, artist: "ר׳ יואל כהן", album: track.sub, artwork: art ? [{ src: art, sizes: "512x512", type: "image/png" }] : [] });
      }
      media.playbackState = state.status === "playing" || state.status === "loading" ? "playing" : "paused";
      const on = (name, fn) => { try { media.setActionHandler(name, fn); } catch { /* not supported on this phone */ } };
      on("play", toggle);
      on("pause", pause);
      on("stop", stop);
      on("seekbackward", d => skip(-(d.seekOffset || 15)));
      on("seekforward", d => skip(d.seekOffset || 30));
      on("seekto", d => seek(d.seekTime));
      on("previoustrack", previous);
      on("nexttrack", hasNext() ? next : null);
      const d = total();
      if (d && media.setPositionState) media.setPositionState({ duration: d, position: Math.min(d, Math.max(0, time())), playbackRate: state.speed });
    } catch { /* an old browser without full support still plays */ }
  }

  /* ---- the audio element ---- */
  audio.addEventListener("loadedmetadata", () => {
    if (audio.src === SILENCE) return;
    const part = parts()[state.part];
    if (part && isFinite(audio.duration) && audio.duration > 1) part[1] = Math.round(audio.duration);
    if (pendingAt && pendingAt < (audio.duration || Infinity)) { try { audio.currentTime = pendingAt; } catch { /* keep playing from the start */ } }
    pendingAt = 0;
    audio.playbackRate = state.speed;
    emit("time");
    session();
  });
  audio.addEventListener("playing", () => { unlocked = true; if (audio.src === SILENCE) return; clearTimeout(stall); status("playing"); session(); others?.postMessage("playing"); });
  audio.addEventListener("progress", () => { if (state.status === "loading" && audio.src !== SILENCE && audio.readyState < 2) watch(request); });
  audio.addEventListener("waiting", () => { if (!audio.paused && audio.src !== SILENCE) status("loading"); });
  audio.addEventListener("seeked", () => { emit("time"); session(); });
  audio.addEventListener("pause", () => {
    if (audio.src === SILENCE || audio.ended || !current()) return;
    remember(true);
    if (state.status !== "error" && state.status !== "") status("paused");
  });
  audio.addEventListener("error", () => {
    if (!audio.getAttribute("src") || audio.src === SILENCE || !current() || state.status === "paused" && audio.preload === "none") return;
    failed();
  });
  audio.addEventListener("timeupdate", () => {
    if (audio.src === SILENCE || !current()) return;
    if (state.sleepAt && Date.now() >= state.sleepAt) { sleep(0); audio.pause(); emit("slept"); }
    if (!audio.paused && !audio.seeking) {
      if (audio.currentTime > 0 && state.status === "loading" && audio.readyState > 2) status("playing");
      if (!counted && audio.currentTime >= 1) { counted = true; emit("listened"); }
      remember(false);
    }
    emit("time");
  });
  audio.addEventListener("ended", () => {
    if (audio.src === SILENCE || !current()) return;
    const part = parts()[state.part];
    progress[part[2]] = { t: Math.floor(audio.duration || part[1]), d: Math.floor(audio.duration || part[1]), w: Math.floor(Date.now() / 1000) };
    save(KEYS.progress, progress);
    if (state.part + 1 < parts().length) return open(state.part + 1, 0);
    if (state.sleepEnd) { sleep(0); status("ended"); return emit("slept"); }
    if (state.autoNext && hasNext()) return next();
    status("ended");
    if (!hasNext()) emit("finished");
  });
  // The site open twice: the last one to play is the only one heard
  const others = "BroadcastChannel" in window ? new BroadcastChannel("otzar-player") : null;
  if (others) others.onmessage = () => audio.pause();
  window.addEventListener("pagehide", () => remember(true));
  document.addEventListener("visibilitychange", () => { if (document.hidden) remember(true); });
  window.addEventListener("online", () => { if (state.status === "error") toggle(); });

  const api = window.OtzarPlayer = {
    state, bus, SPEEDS, play, toggle, pause, stop, seek, skip, next, previous, hasNext, speed, sleep, boost, autoNext, unlock,
    current, time, total, isVideoOnly, resumeAt, share, fileUrl, playUrl, read, save,
    progressOf: id => progress[id], forget: () => { progress = {}; save(KEYS.progress, progress); },
    copies: null, artwork: null,                           // set by js/app.js
  };
})();
