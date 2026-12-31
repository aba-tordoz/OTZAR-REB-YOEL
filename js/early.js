/* Runs before the page is drawn: the old address of the site, light or dark, and what to leave room for. */
(function () {
  "use strict";
  if (location.hostname === "aba-tordoz.github.io") {
    location.replace("https://otzar-reb-yoel.vercel.app/?from=github-pages" + (location.search ? "&" + location.search.slice(1) : "") + location.hash);
  }
  var root = document.documentElement, dark = matchMedia("(prefers-color-scheme: dark)");
  function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  window.otzarTheme = function () {
    var saved = read("reb_yoel_theme_v2"), theme = saved === "dark" || saved === "light" ? saved : dark.matches ? "dark" : "light";
    root.dataset.theme = theme;
    var bar = document.querySelector('meta[name="theme-color"]');
    if (bar) bar.content = theme === "dark" ? "#101a16" : "#f8f9f5";
  };
  window.otzarTheme();
  if (dark.addEventListener) dark.addEventListener("change", window.otzarTheme);
  if (read("otzar_lang_v1") !== null) root.classList.add("asked");       // the language question on the home page
  /* A play button that was pressed before the site is ready: it turns, and js/app.js presses it again */
  var tap = null, plays = "[data-play-set], [data-play-unit], [data-play-course], [data-play-shelf], [data-play-id]";
  function early(e) {
    var b = e.target.closest && e.target.closest(plays);
    if (b) { b.classList.add("busy"); tap = { q: plays, d: Object.assign({}, b.dataset) }; }
  }
  document.addEventListener("click", early, true);
  window.otzarTap = function () { document.removeEventListener("click", early, true); return tap; };
  var path = location.pathname.replace(/^\/|\/$|index\.html$/g, "");
  if (path || location.search.length > 1 || location.hash.length > 2) root.classList.add("inner");
  else if ((read("reb_yoel_history_v1") || []).length) root.classList.add("returning");
})();
