const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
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
  console.log("Media range, retry, type and storage checks passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
