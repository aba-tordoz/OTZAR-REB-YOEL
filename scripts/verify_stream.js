const assert = require("node:assert/strict");
const { existsSync, readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const stream = require("../api/stream");

async function verify(range, upstreamResponses, expectedStatus, expectedLength, dr = "0B3l-1BA_NvNOSjd0eTdpcmQ4MTg") {
  let attempts = 0;
  const headers = new Map();
  let body;
  const reply = {
    setHeader: (key, value) => headers.set(key, value),
    end: value => { body = value; },
  };
  const originalFetch = global.fetch;
  global.fetch = async (_url, options) => {
    assert.equal(options.headers.Range, range);
    return upstreamResponses[attempts++];
  };
  try {
    await stream({ method: "GET", query: { dr }, headers: { range } }, reply);
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(attempts, upstreamResponses.length);
  assert.equal(reply.statusCode, expectedStatus);
  if (expectedLength != null) assert.equal(body.length, expectedLength);
  return headers;
}

/* What the server answers to ?url=... when the source sends on to the given addresses, one after the other */
async function ask(url, sentOn = []) {
  const asked = [], reply = { setHeader() {}, end() {} }, originalFetch = global.fetch, warn = console.warn;
  global.fetch = async (address, options) => {
    assert.equal(options.redirect, "manual");
    asked.push(address);
    const next = sentOn[asked.length - 1];
    return next ? new Response(null, { status: 302, headers: { Location: next } }) : mp3(10, 206, "bytes 0-9/400");
  };
  console.warn = () => {};
  try { await stream({ method: "GET", query: url.startsWith("dr:") ? { dr: url.slice(3) } : { url }, headers: { range: "bytes=0-9" } }, reply); } finally { global.fetch = originalFetch; console.warn = warn; }
  return { status: reply.statusCode, asked };
}
/* Several questions at the same time, each with its own source: told apart by the order in which they are asked */
const sources = [];
async function asked(range, source) {
  const headers = new Map(), reply = { setHeader: (k, v) => headers.set(k, v), end: b => { reply.size = b?.length || 0; } };
  sources.push(source);
  const originalFetch = global.fetch;
  global.fetch = async () => sources.shift()();
  const answer = stream({ method: "GET", query: { dr: "0B3l-1BA_NvNOSjd0eTdpcmQ4MTg" }, headers: { range } }, reply);
  global.fetch = originalFetch;                            // the handler has asked by now
  await answer;
  return { status: reply.statusCode, size: reply.size, headers };
}
/* Every address in data/books and data/more that a browser plays, by the host letters of js/player.js */
function catalogue() {
  const root = join(__dirname, ".."), found = new Set(), player = readFileSync(join(root, "js", "player.js"), "utf8");
  const hosts = Object.fromEntries([...player.matchAll(/\b(\w): "(https?:\/\/[^"]+\/)"/g)].map(m => [m[1], m[2]]));
  const add = a => { if (a && !/^[dy]/.test(a)) found.add(a[0] === "u" ? a.slice(1) : hosts[a[0]] + a.slice(1)); };
  const all = kind => readdirSync(join(root, "data", kind)).map(f => { const s = readFileSync(join(root, "data", kind, f), "utf8"); return JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)); });
  for (const book of all("books")) for (const [, parts] of book.l) for (const p of parts) { add(p[0]); add(p[3]); }
  for (const more of all("more")) for (const row of Object.values(more)) (row[4] || []).forEach(add);
  return [...found];
}

const mp3 = (size, status, range) => new Response(new Uint8Array(size), {
  status,
  headers: {
    "Content-Type": "audio/mpeg",
    "Content-Length": String(size),
    ...(range ? { "Content-Range": range } : {}),
  },
});

(async () => {
  await verify("bytes=100-109", [new Response("busy", { status: 503 }), mp3(10, 206, "bytes 100-109/400")], 206, 10);
  await verify("bytes=100-109", [mp3(400, 200)], 502);
  const headers = await verify("bytes=0-9", [mp3(400, 200)], 206, 10);
  assert.equal(headers.get("Content-Range"), "bytes 0-9/400");

  // All of it, and no word of how long it is: a piece must not pass for the whole. A short one that did end is whole.
  const endless = size => new Response(new Uint8Array(size), { status: 200, headers: { "Content-Type": "audio/mpeg" } }), most = `bytes=0-${1.5 * 1024 * 1024 - 1}`;
  assert.equal((await verify(most, [endless(3000000)], 502)).get("Cache-Control"), "no-store");
  await verify(most, [endless(1000)], 200, 1000);

  // A slow source: what arrived in five seconds is sent as a shorter piece, and nothing is lost or counted twice
  const slow = (size, every, head) => { let sent = 0, timer; return new Response(new ReadableStream({
    start: c => { timer = setInterval(() => { c.enqueue(new Uint8Array(size)); sent += size; }, every); }, cancel: () => clearInterval(timer) }), { status: 206, headers: { "Content-Type": "audio/mpeg", ...head } }); };
  const began = Date.now(), [part, whole, silent, vague] = await Promise.all([
    asked("bytes=1000-1572863", () => slow(34000, 200, { "Content-Range": "bytes 1000-1572863/90000000", "Content-Length": "1571864" })),
    asked("bytes=0-1572863", () => new Response(slow(34000, 200).body, { status: 200, headers: { "Content-Type": "audio/mpeg", "Content-Length": "90000000" } })),
    asked("bytes=0-1572863", () => slow(1000, 60000, { "Content-Range": "bytes 0-1572863/90000000" })),
    asked("bytes=0-1572863", () => new Response(slow(34000, 200).body, { status: 200, headers: { "Content-Type": "audio/mpeg" } })),
  ]);
  assert.ok(Date.now() - began < 7000);
  for (const [answer, from] of [[part, 1000], [whole, 0]]) {
    assert.equal(answer.status, 206);
    assert.ok(answer.size > 300000 && answer.size < 1500000, `a piece of ${answer.size}`);
    assert.equal(answer.headers.get("Content-Range"), `bytes ${from}-${from + answer.size - 1}/90000000`);
    assert.equal(answer.headers.get("Content-Length"), String(answer.size));
  }
  assert.deepEqual([silent.status, vague.status, silent.headers.get("Cache-Control")], [502, 502, "no-store"]);

  // A fault is never stored on the phone, and nothing but sound and video leaves the site's own address
  for (const status of [403, 404]) assert.equal((await verify("bytes=0-9", [new Response("no", { status })], status)).get("Cache-Control"), "no-store");
  for (const type of ["image/svg+xml", "application/xhtml+xml", "text/javascript", "application/javascript", "text/html", "audio/x+xml"]) {
    const answer = await verify("bytes=0-9", [new Response("x", { status: 200, headers: { "Content-Type": type } })], type === "text/html" ? 502 : 415);
    assert.equal(answer.get("Cache-Control"), "no-store");
  }
  const plain = await verify("bytes=0-9", [new Response("0123456789", { status: 206, headers: { "Content-Type": "application/octet-stream", "Content-Range": "bytes 0-9/400" } })], 206, 10);
  assert.equal(plain.get("Content-Type"), "audio/mpeg");
  assert.match(plain.get("Cache-Control"), /max-age=86400/);
  assert.match(plain.get("Content-Security-Policy"), /^sandbox/);
  if (existsSync(join(__dirname, "..", "data", "drive.txt"))) await verify("bytes=0-9", [], 400, null, "1someOtherFileOfSomebody");

  // Every address of the site passes; other people's files on the same hosts do not
  const addresses = catalogue(), refused = [];
  for (const address of addresses) if ((await ask(address)).status !== 206) refused.push(address);
  assert.ok(addresses.length > 5000, `only ${addresses.length} addresses found`);
  assert.deepEqual(refused.slice(0, 5), []);
  const bucket = "https://us-east-1.linodeobjects.com/ba754db94f9340e79835a5550ed2f3c9/", show = "https://anchor.fm/s/45ba83a4/podcast/play/1/", file = "https%3A%2F%2Fd3ctxlq1ktw2nl.cloudfront.net%2Fstaging%2F";
  for (const address of ["https://us-east-1.linodeobjects.com/someone-elses-bucket/film.mp4", bucket + "../other/film.mp4", bucket + "..%2Fother%2Ffilm.mp4", "https://anchor.fm/s/aaaaaaaa/podcast/play/1/" + file + "a.mp3", show + "https%3A%2F%2Fexample.com%2Fa.mp3",
    show + file + "..%2F..%2Fa.mp3", "https://media.heichalapp.com:8080/10/a.mp3", "https://media.heichalapp.com.example.com/10/a.mp3", "https://x@media.heichalapp.com/10/a.mp3", "https://d3ctxlq1ktw2nl.cloudfront.net/staging/a.mp3", "ftp://media.heichalapp.com/10/a.mp3", "http://127.0.0.1/audio/a.mp3"]) {
    const { status, asked } = await ask(address);
    assert.deepEqual([address, status, asked.length], [address, 400, 0]);
  }
  // Sent on by the source
  const drive = "dr:0B3l-1BA_NvNOSjd0eTdpcmQ4MTg", podcast = show + file + "2021%2Fa.mp3", cdn = "https://d3ctxlq1ktw2nl.cloudfront.net/staging/2021/a.mp3";
  for (const [from, to, status] of [
    [podcast, [cdn], 206], [podcast, ["https://cdn.example.com/a.mp3"], 206], ["http://video.chasidut.net/uploads/a.mp4", ["https://video.chasidut.net/uploads/a.mp4"], 206], [drive, ["https://doc-0k-docs.googleusercontent.com/a"], 206],
    [podcast, ["http://cdn.example.com/a.mp3"], 502], [podcast, ["https://127.0.0.1/a.mp3"], 502], [podcast, ["https://[::1]/a.mp3"], 502], [podcast, ["https://localhost/a.mp3"], 502], [bucket + "2014/a.mp3", ["https://example.com/a.mp3"], 502],
    [drive, ["https://example.com/a"], 502], [drive, ["https://googleusercontent.com.example.com/a"], 502], [podcast, Array(9).fill(cdn), 502]]) assert.deepEqual([from, to[0], (await ask(from, to)).status], [from, to[0], status]);
  console.log("Media range, retry, type, storage and address checks passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
