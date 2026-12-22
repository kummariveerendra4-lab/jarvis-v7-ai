const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const server = fs.readFileSync("server.js", "utf8");
const html = fs.readFileSync("Index.html", "utf8");

test("server JavaScript parses", () => {
  assert.doesNotThrow(() => new vm.Script(server, { filename: "server.js" }));
});

test("browser JavaScript parses", () => {
  const scripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)];
  assert.equal(scripts.length, 1, "expected one inline application script");
  assert.doesNotThrow(() => new vm.Script(scripts[0][1], { filename: "Index.html script" }));
});

test("local reply handler has one implementation", () => {
  assert.equal((server.match(/function getLocalReply\\(/g) || []).length, 1);
});

test("local replies are checked before requiring the Gemini API key", () => {
  const localReplyIndex = server.indexOf("const localReply = getLocalReply(message)");
  const apiKeyIndex = server.indexOf('error: "Gemini API is not configured"');
  assert.ok(localReplyIndex >= 0 && apiKeyIndex > localReplyIndex);
});

test("chat history is validated and bounded", () => {
  assert.match(server, /history\\.length > 20/);
  assert.match(server, /item\\.text\\.length <= 4000/);
  assert.match(server, /const contents = history\\.map/);
});

test("session and rate-limit stores have cleanup and caps", () => {
  assert.match(server, /setInterval\\(cleanupStores, CLEANUP_INTERVAL_MS\\)/);
  assert.match(server, /MAX_TRACKED_ENTRIES = 10000/);
});

test("frontend keeps recent conversation and exposes busy state", () => {
  assert.match(html, /history: conversation\\.slice\\(-20\\)/);
  assert.match(html, /sendButton\\.disabled = value/);
  assert.match(html, /finally \\{/);
});
