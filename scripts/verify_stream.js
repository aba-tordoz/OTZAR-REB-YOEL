const assert = require("node:assert/strict");
const stream = require("../api/stream");

async function verify(range, upstreamResponses, expectedStatus, expectedLength) {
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
    await stream({ method: "GET", query: { dr: "0B3l-1BA_NvNOSjd0eTdpcmQ4MTg" }, headers: { range } }, reply);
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
  console.log("Media range and upstream retry checks passed");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
