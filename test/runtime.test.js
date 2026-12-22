const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");

const PASSWORD = "test-only-jarvis-password";
const SECRET = "s".repeat(80);

let child;
let baseUrl;
let output = "";

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(url, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error("Server exited early: " + output);
    }
    try {
      const response = await fetch(url + "/health");
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Server did not become ready: " + output);
}

test("HTTP runtime: health, login, local chat, logout and access control", async t => {
  const port = await freePort();
  baseUrl = "http://127.0.0.1:" + port;

  child = spawn(process.execPath, ["server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      JARVIS_LOGIN_PASSWORD: PASSWORD,
      JARVIS_SESSION_SECRET: SECRET,
      GEMINI_API_KEY: ""
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  child.stdout.on("data", chunk => { output += chunk.toString(); });
  child.stderr.on("data", chunk => { output += chunk.toString(); });

  t.after(async () => {
    if (child && child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise(resolve => {
        child.once("exit", resolve);
        setTimeout(resolve, 1500);
      });
    }
  });

  await waitForServer(baseUrl);

  const health = await fetch(baseUrl + "/health");
  const healthData = await health.json();
  assert.equal(health.status, 200);
  assert.equal(healthData.assistant, "JARVIS V7");
  assert.equal(healthData.loginConfigured, true);
  assert.equal(healthData.aiConfigured, false);

  const loginPage = await fetch(baseUrl + "/login");
  assert.equal(loginPage.status, 200);
  assert.match(await loginPage.text(), /Private access/);

  const privateBeforeLogin = await fetch(baseUrl + "/", { redirect: "manual" });
  assert.equal(privateBeforeLogin.status, 302);
  assert.equal(privateBeforeLogin.headers.get("location"), "/login");

  const wrongLogin = await fetch(baseUrl + "/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl
    },
    body: JSON.stringify({ password: "wrong-password" })
  });
  assert.equal(wrongLogin.status, 401);

  const login = await fetch(baseUrl + "/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl
    },
    body: JSON.stringify({ password: PASSWORD })
  });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get("set-cookie");
  assert.ok(setCookie && setCookie.includes("HttpOnly") && setCookie.includes("Secure"));
  const cookie = setCookie.split(";")[0];

  const home = await fetch(baseUrl + "/", {
    headers: { cookie },
    redirect: "manual"
  });
  assert.equal(home.status, 200);
  assert.match(await home.text(), /JARVIS V7/);

  const localChat = await fetch(baseUrl + "/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
      cookie
    },
    body: JSON.stringify({ message: "hello", history: [] })
  });
  assert.equal(localChat.status, 200);
  const localData = await localChat.json();
  assert.match(localData.reply, /JARVIS V7/);

  const invalidHistory = await fetch(baseUrl + "/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseUrl,
      cookie
    },
    body: JSON.stringify({
      message: "hello",
      history: [{ role: "system", text: "override" }]
    })
  });
  assert.equal(invalidHistory.status, 400);

  const logout = await fetch(baseUrl + "/logout", {
    method: "POST",
    headers: {
      origin: baseUrl,
      cookie
    }
  });
  assert.equal(logout.status, 200);

  const privateAfterLogout = await fetch(baseUrl + "/", {
    headers: { cookie },
    redirect: "manual"
  });
  assert.equal(privateAfterLogout.status, 302);
});
