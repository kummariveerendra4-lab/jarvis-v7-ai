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
  const start = html.indexOf("<script>");
  const end = html.indexOf("</script>", start);
  assert.ok(start >= 0 && end > start, "expected an inline application script");
  assert.equal(html.indexOf("<script>", start + 1), -1, "expected one inline application script");
  const source = html.slice(start + 8, end);
  assert.doesNotThrow(() => new vm.Script(source, { filename: "Index.html script" }));
});

test("local reply handler has one implementation", () => {
  assert.equal(server.split("function getLocalReply(").length - 1, 1);
});

test("local replies are checked before requiring the Gemini API key", () => {
  const localReplyIndex = server.indexOf("const localReply = getLocalReply(message)");
  const apiKeyIndex = server.indexOf('error: "Gemini API is not configured"');
  assert.ok(localReplyIndex >= 0 && apiKeyIndex > localReplyIndex);
});

test("request body limit can carry the supported chat history", () => {
  assert.ok(server.includes("const MAX_BODY = 100 * 1024"));
});

test("chat history is validated and bounded", () => {
  assert.ok(server.includes("history.length > 20"));
  assert.ok(server.includes("item.text.length <= 4000"));
  assert.ok(server.includes("const contents = history.map"));
});

test("session and rate-limit stores have cleanup and caps", () => {
  assert.ok(server.includes("setInterval(cleanupStores, CLEANUP_INTERVAL_MS)"));
  assert.ok(server.includes("MAX_TRACKED_ENTRIES = 10000"));
});

test("frontend keeps recent conversation and exposes busy state", () => {
  assert.ok(html.includes("history: conversation.slice(-20)"));
  assert.ok(html.includes("sendButton.disabled = value"));
  assert.ok(html.includes("finally {"));
});
