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
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; /* private window or full storage */ } };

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

  /* Two elements: once a sound is tied to the clear-sound filters it can never play without them,
     so the regular sound has an element of its own. "audio" is the one in use. */
  const plain = document.getElementById("audio"), clear = new Audio();
  clear.crossOrigin = "anonymous";
  clear.preload = "none";
  let audio = plain;
  plain.volume = .5;
  const canVolume = plain.volume === .5;                   // an iPhone or iPad leaves it to its own buttons
  plain.volume = 1;
  function volume(v) { plain.volume = clear.volume = Math.max(0, Math.min(1, v)); emit("change"); }
  const quiet = () => audio.src === SILENCE;
  const bus = new EventTarget();
  const emit = name => bus.dispatchEvent(new Event(name));

  const state = {
    queue: [], index: -1, part: 0, status: "idle",       // idle, loading, playing, paused, ended, error
    speed: read(KEYS.speed, 1), boost: !!read(KEYS.boost, false), autoNext: read(KEYS.next, true) !== false,
    sleepAt: 0, sleepEnd: false, sleepMinutes: 0, autoplay: true,
  };
  if (!SPEEDS.includes(state.speed)) state.speed = 1;
  let progress = read(KEYS.progress, {});
  let request = 0, stall = 0, pendingAt = 0, startedAt = 0, savedAt = 0, counted = false, tried = new Set(), retries = 0;
  let address = "", broken = false, fellBack = false, failedAt = 0;
  let auto = false, misses = 0;                            // auto: this lesson started by itself. misses: how many in a row did not play
  let offer = false;                                       // a lesson that waited since the last visit: its first tap offers the beginning too

  const current = () => state.queue[state.index] || null;
  const parts = () => current()?.parts || [];
  const before = part => parts().slice(0, part).reduce((n, p) => n + (p[1] || 0), 0);
  const isVideoOnly = () => parts()[state.part]?.[0][0] === "y";
  // Inside the file that plays now. A YouTube lesson has no sound element: its place is always in pendingAt.
  const position = () => pendingAt || (quiet() ? 0 : audio.currentTime) || 0;
  const time = () => before(state.part) + position();
  const wanted = () => state.status === "playing" || state.status === "loading";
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
    if (isVideoOnly()) return keep(pendingAt, force);
    if (!audio.error && !pendingAt && !quiet()) keep(audio.currentTime || 0, force);
  }
  /* Only this one place is written: another open tab may have moved the others on */
  function keep(t, force) {
    const part = parts()[state.part];
    if (!part || t < 5 || t === savedAt || !force && Math.abs(t - savedAt) < 5) return;
    savedAt = t;
    progress = read(KEYS.progress, {});
    progress[part[2]] = { t: Math.floor(t), d: Math.floor(part[1] || 0), w: Math.floor(Date.now() / 1000) };
    save(KEYS.progress, progress);
  }
  window.addEventListener("storage", e => { if (e.key === KEYS.progress) { progress = read(KEYS.progress, {}); emit("change"); } });

  /* ---- loading and playing ---- */
  function status(name) { if (state.status !== name) { state.status = name; emit("change"); session(); } }

  /* iPhones allow sound only straight after a tap, and separately for each element. A silent sound during
     the tap opens the way for a lesson whose book still has to load, and for the return from clear to regular sound. */
  const awake = new Set();
  function unlock() {
    if (state.boost) { filters(); context?.resume().catch(() => {}); }
    for (const el of state.boost ? [clear, plain] : [plain]) {
      if (awake.has(el) || !el.paused) continue;
      if (el === audio && current() && !quiet()) pendingAt = position();
      el.src = SILENCE;
      el.play().then(() => awake.add(el)).catch(() => {});
    }
  }

  function play(queue, index, options = {}) {
    remember(true);
    state.queue = queue;
    state.index = index;
    counted = false;
    auto = !!options.auto;
    if (!auto) misses = 0;
    const track = current();
    if (!track) return;
    // A place that was kept or shared names its own file (part): the lengths of the files before it may be known only roughly
    const from = options.at === undefined ? resumeAt(track) : options.part >= 0 && options.part < track.parts.length ? { part: options.part, at: options.at } : locate(options.at);
    open(from.part, from.at, options.paused);
    offer = !!options.waited && before(from.part) + from.at >= 60;
    emit("track");
    if (options.at === undefined && !options.paused && before(from.part) + from.at >= 60) emit("resumed");
  }
  function locate(t) {
    let part = 0;
    const list = parts();
    while (part + 1 < list.length && list[part][1] && t >= list[part][1]) { t -= list[part][1]; part++; }
    return { part, at: t };
  }

  function open(part, at, paused, again) {
    const mine = ++request;
    clearTimeout(stall);
    state.part = part;
    if (!again) { tried = new Set(); retries = 0; }
    address = again || parts()[part][0];
    tried.add(address);
    pendingAt = startedAt = savedAt = at || 0;
    broken = false;
    if (address[0] === "y") {                              // YouTube plays in its own frame, drawn by the page
      audio.pause();
      audio.removeAttribute("src");
      state.autoplay = !paused;
      state.status = "";
      status("paused");
      emit("video");
      return;
    }
    const use = state.boost ? clear : plain;
    if (use !== audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();                                        // lets go of the old connection
      audio = use;
    }
    audio.preload = paused ? "none" : "auto";
    audio.src = playUrl(address, state.boost);
    audio.playbackRate = audio.defaultPlaybackRate = state.speed;
    if (paused) { status("paused"); emit("time"); return; }
    state.status = "";
    status("loading");
    wake();
    watch();
    audio.play().catch(error => {
      if (mine !== request || error?.name === "AbortError") return;
      if (error?.name === "NotAllowedError") status("paused");
      else if (!audio.error) failed();                     // a broken file also raises "error", which is handled there
    });
  }

  /* Give up on a file only after 15 seconds in which nothing at all arrived */
  function watch() {
    const mine = request;
    clearTimeout(stall);
    stall = setTimeout(() => { if (mine === request && state.status === "loading" && !audio.paused) failed(true); }, navigator.onLine === false ? 2000 : 15000);      // the phone knows already that there is no connection
  }
  window.addEventListener("offline", () => { if (state.status === "loading" && !isVideoOnly()) watch(); });

  /* A file that does not play, or stopped arriving: regular sound instead of clear, once more the same file,
     then the other copies of the same recording, and then say so. */
  async function failed(silent) {
    clearTimeout(stall);
    const mine = request, item = parts()[state.part], at = position();
    if (!item) return;
    const up = wanted() && timeUp();
    if (up) status("paused");
    if (up || !wanted()) { broken = true; pendingAt = at; return; }  // nobody is listening: loaded again at the next tap
    status("loading");
    if (navigator.onLine !== false) {
      if (state.boost) { state.boost = false; fellBack = true; return open(state.part, at, false, address); }
      if (silent && retries++ < 1) { emit("weak"); return open(state.part, at, false, address); }
      const spare = (await api.copies?.(current(), item[2]).catch(() => null)) || [];
      if (mine !== request) return;
      const next = [item[0], ...spare].find(a => a[0] !== "y" && !tried.has(a));
      if (next) return open(state.part, at, false, next);
      if (retries++ < 1) { tried = new Set(); return open(state.part, at, false, item[0]); }
    }
    if (fellBack) { fellBack = false; state.boost = true; }          // it was the file and not the clear sound
    giveUp(at);
  }
  async function giveUp(at) {
    audio.pause();
    pendingAt = at;
    failedAt = Date.now();
    status("error");
    const mine = ++request;
    const further = () => auto && state.autoNext && hasNext() && misses < 2 && !state.sleepEnd && !timeUp();      // not past the end that the sleep timer was set to
    if (!(further() && await online() && further())) { if (mine === request) emit("failed"); return; }
    // Nobody may be looking at the phone: one missing file does not end the listening. After three in a row it stops.
    if (mine !== request || state.status !== "error") return;
    emit("skipped");
    setTimeout(() => { if (mine === request && state.status === "error" && further()) { misses++; play(state.queue, state.index + 1, { auto: true }); } }, 2000);
  }
  /* Is it the file or the connection? Our own server is asked, so a weak connection does not eat up the queue. */
  async function online() {
    if (navigator.onLine === false) return false;
    if (location.protocol === "file:") return true;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 5000);
    try { return (await fetch("/api/health", { cache: "no-store", signal: stop.signal })).ok; } catch { return false; } finally { clearTimeout(timer); }
  }

  function toggle() {
    if (!current()) return;
    auto = false;                                                    // the visitor is here and wants this lesson
    if (state.sleepAt && Date.now() >= state.sleepAt) sleep(0);      // the time ran out while the sound was already off
    // Stopped by "until the end of the lesson": the next one now. Otherwise the same lesson again.
    if (state.status === "ended") return state.autoNext && hasNext() ? next() : open(0, 0);
    if (isVideoOnly()) return api.video?.(wanted() ? "pause" : "play");
    if (quiet() || broken || state.status === "error" || !audio.getAttribute("src") || audio.error) return open(state.part, position());
    if (!audio.paused) return audio.pause();
    status("loading");
    wake();
    watch();
    audio.play().catch(() => { if (audio.paused) status("paused"); });
  }
  const pause = () => (isVideoOnly() ? api.video?.("pause") : audio.pause());

  function seek(t) {
    const list = parts();
    if (!list.length) return;
    offer = false;
    const to = locate(Math.max(0, Math.min(t, Math.max(0, total() - 1)))), listening = wanted();
    if (state.status === "ended") status("paused");
    if (to.part !== state.part) return open(to.part, to.at, !listening);
    if (isVideoOnly()) { pendingAt = to.at; api.video?.("seek", to.at); }
    else if (audio.readyState > 0 && !quiet() && !broken) { pendingAt = 0; try { audio.currentTime = to.at; } catch { pendingAt = to.at; } } else pendingAt = to.at;
    emit("time");
  }
  const skip = by => seek(time() + by);
  const hasNext = () => state.index + 1 < state.queue.length;
  const next = () => { if (hasNext()) play(state.queue, state.index + 1); };
  function previous() {
    if (time() > 5 || state.index < 1) return seek(0);
    play(state.queue, state.index - 1);
  }

  function stop() {
    remember(true);
    pause();
    request++;
    clearTimeout(stall);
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
    if (state.sleepAt && Date.now() >= state.sleepAt) failedAt = 0;  // it ran out: a connection that returns must not start the sound
    state.sleepMinutes = minutes;
    state.sleepEnd = minutes === -1;
    state.sleepAt = minutes > 0 ? Date.now() + minutes * 60000 : 0;
    emit("change");
  }
  function autoNext(on) { state.autoNext = on; save(KEYS.next, on); emit("change"); }

  const Context = window.AudioContext || window.webkitAudioContext;
  let context = null;
  function filters() {
    if (context || !Context) return;
    try {
      const made = new Context();
      const high = made.createBiquadFilter(), voice = made.createBiquadFilter(), press = made.createDynamicsCompressor(), gain = made.createGain();
      high.type = "highpass";
      high.frequency.value = 130;
      voice.type = "peaking";
      voice.frequency.value = 2200;
      voice.Q.value = 1;
      voice.gain.value = 4.5;
      press.threshold.value = -24;
      press.ratio.value = 3.5;
      gain.gain.value = 1.7;
      made.createMediaElementSource(clear).connect(high).connect(voice).connect(press).connect(gain).connect(made.destination);
      made.addEventListener("statechange", wake);
      context = made;
    } catch { /* wake() goes over to the regular sound */ }
  }
  /* The filters may be asleep ("suspended"), or on an iPhone "interrupted" after a call. If they do not wake up
     within a second the lesson would play in silence, so the regular sound takes over. */
  let waking = 0;
  function wake() {
    if (audio !== clear || !state.boost || !wanted()) return;
    filters();
    if (context?.state === "running") return;
    context?.resume().catch(() => {});
    clearTimeout(waking);
    waking = setTimeout(() => { if (audio === clear && wanted() && context?.state !== "running") failed(); }, 1000);
  }
  function boost(on) {
    if (on && !Context) return;
    const listening = wanted(), at = position();
    remember(true);
    state.boost = on;
    fellBack = false;
    save(KEYS.boost, on);
    if (on) filters();
    if (current() && !isVideoOnly()) open(state.part, at, !listening);
    emit("change");
  }

  /* ---- lock screen and headphones ---- */
  function session() {
    const media = navigator.mediaSession;
    if (!media) return;
    const track = current();
    try {
      if (!track) { media.metadata = null; media.playbackState = "none"; return; }
      if (media.metadata?.title !== track.name || media.metadata?.album !== track.small) {
        const art = api.artwork?.(track);
        media.metadata = new MediaMetadata({ title: track.name, artist: "ר׳ יואל כהן", album: track.small, artwork: art ? [{ src: art, sizes: "512x512", type: "image/png" }] : [] });
      }
      media.playbackState = state.status === "playing" || state.status === "loading" ? "playing" : "paused";
      const on = (name, fn) => { try { media.setActionHandler(name, fn); } catch { /* not supported on this phone */ } };
      on("play", () => { if (!wanted()) toggle(); });      // some cars and headsets send it again while the lesson plays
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
  function on(name, act) { for (const el of [plain, clear]) el.addEventListener(name, () => { if (el === audio && !quiet() && current()) act(); }); }
  on("loadedmetadata", () => {
    const part = parts()[state.part];
    if (part && isFinite(audio.duration) && audio.duration > 1) part[1] = Math.round(audio.duration);
    if (pendingAt && pendingAt < (audio.duration || Infinity)) { try { audio.currentTime = pendingAt; } catch { /* keep playing from the start */ } }
    pendingAt = 0;
    audio.playbackRate = state.speed;
    emit("time");
    session();
  });
  on("playing", () => {
    awake.add(audio);
    clearTimeout(stall);
    status("playing");
    session();
    others?.postMessage("playing");
    if (fellBack) { fellBack = false; emit("plain"); }
    if (offer) { offer = false; emit("resumed"); }
  });
  on("progress", () => { if (state.status === "loading") watch(); });
  on("waiting", () => { if (!audio.paused) { status("loading"); watch(); } });
  on("seeked", () => { emit("time"); session(); });
  on("pause", () => {
    if (audio.ended || isVideoOnly()) return;              // the silent sound of the tap ends while a YouTube lesson already opens
    remember(true);
    if (state.status !== "error" && state.status !== "") status("paused");
  });
  on("error", () => { if (audio.getAttribute("src") && !(state.status === "paused" && audio.preload === "none")) failed(); });
  on("timeupdate", () => {
    if (!audio.paused && !audio.seeking) {
      if (audio.currentTime > 0 && state.status === "loading" && audio.readyState > 2) { clearTimeout(stall); status("playing"); }
      if ((retries || misses) && audio.currentTime > startedAt + 10) { retries = misses = 0; tried = new Set([address]); }     // it works again
      heard(audio.currentTime);
    }
    tick();
  });
  on("ended", ended);

  function heard(t) {
    if (!counted && t >= 1) { counted = true; emit("listened"); }
    remember(false);
  }
  function tick() {
    timeUp();
    emit("time");
  }
  /* The sleep timer. Also asked by a lesson watched as a video. */
  function timeUp() {
    if (!state.sleepAt || Date.now() < state.sleepAt) return false;
    sleep(0);
    pause();
    emit("slept");
    return true;
  }
  function ended() {
    const part = parts()[state.part], d = Math.floor(audio.duration || part[1]);
    savedAt = 0;
    keep(d, true);
    if (state.part + 1 < parts().length) { auto = true; return open(state.part + 1, 0); }
    if (state.sleepEnd) { sleep(0); status("ended"); return emit("slept"); }
    if (state.autoNext && hasNext()) return play(state.queue, state.index + 1, { auto: true });
    status("ended");
    if (!hasNext()) emit("finished");
  }

  /* News from a YouTube lesson. code: 0 ended, 1 playing, 2 paused, 3 loading; others say nothing new */
  function videoNews({ code, t, d }) {
    if (!isVideoOnly()) return;
    if (d > 1) parts()[state.part][1] = Math.round(d);
    if (t > 0 && state.status !== "ended") { pendingAt = t; if (wanted()) heard(t); tick(); }
    if (code === 1) { if (state.status !== "playing") others?.postMessage("playing"); status("playing"); }
    else if (code === 2) { remember(true); status("paused"); }
    else if (code === 3) status("loading");
    else if ((code === -1 || code === 5) && state.status === "loading") status("paused");      // it answers, and waits for a tap inside its picture
    else if (code === 0 && wanted()) ended();
  }
  /* The same file watched as a video: the place moves on with it */
  function watched(t) { keep(t); if (!counted && t >= 1) { counted = true; emit("listened"); } }

  // The site open twice: the last one to play is the only one heard
  const others = "BroadcastChannel" in window ? new BroadcastChannel("otzar-player") : null;
  if (others) others.onmessage = pause;
  window.addEventListener("pagehide", () => remember(true));
  document.addEventListener("visibilitychange", () => { if (document.hidden) remember(true); });
  // The connection is back: go on by itself, but not long after the visitor gave up, nor when the sleep timer ran out meanwhile
  window.addEventListener("online", () => { if (state.status === "error" && !timeUp() && Date.now() - failedAt < 180000) { const was = auto; toggle(); auto = was; } });

  const api = window.OtzarPlayer = {
    state, bus, SPEEDS, play, toggle, pause, stop, seek, skip, next, previous, hasNext, speed, sleep, boost, autoNext, unlock, volume, canVolume,
    current, time, position, total, isVideoOnly, resumeAt, share, fileUrl, playUrl, read, save, videoNews, giveUp, watched, timeUp,
    get audio() { return audio; }, get auto() { return auto; }, canClear: !!Context, progressOf: id => progress[id],
    copies: null, artwork: null, video: null,              // set by js/app.js
  };
})();
