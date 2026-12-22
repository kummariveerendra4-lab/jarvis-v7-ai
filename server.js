
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 10000;

const PASSWORD = process.env.JARVIS_LOGIN_PASSWORD;
const SESSION_SECRET = process.env.JARVIS_SESSION_SECRET;
const API_KEY = process.env.GEMINI_API_KEY;

const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.8-flash";

const HTML_FILE = path.join(__dirname, "Index.html");

const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_BODY = 100 * 1024;

const sessions = new Map();
const loginAttempts = new Map();
const chatAttempts = new Map();

const MAX_TRACKED_ENTRIES = 10000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

function cleanupStores() {
  const now = Date.now();

  for (const [token, expiry] of sessions) {
    if (expiry <= now) {
      sessions.delete(token);
      chatAttempts.delete(token);
    }
  }

  for (const [key, entry] of loginAttempts) {
    if (now - entry.start >= 15 * 60 * 1000) {
      loginAttempts.delete(key);
    }
  }

  for (const [token, entry] of chatAttempts) {
    if (!sessions.has(token) || now - entry.start >= 60 * 1000) {
      chatAttempts.delete(token);
    }
  }

  for (const store of [sessions, loginAttempts, chatAttempts]) {
    while (store.size > MAX_TRACKED_ENTRIES) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  }
}

const cleanupTimer = setInterval(cleanupStores, CLEANUP_INTERVAL_MS);
cleanupTimer.unref();

// Gemini AI connection

function getLocalReply(message) {
  const text = message.toLowerCase().trim()
    .replace(/[.!?]+$/, "");

  if (/^(hi|hello|hey|hii|good morning|good evening)$/.test(text)) {
    return "Hello! I am JARVIS V7. My local assistant system is online. How can I help you?";
  }

 if (
  text.includes("who are you") ||
  text.includes("introduce yourself")
) {
    return "I am JARVIS V7, your personal AI assistant.";
  }

  if (text.includes("how are you")) {
    return "I am functioning normally. My local assistant system is ready.";
  }

  if (text.includes("what can you do")) {
    return "I can communicate with you, answer selected basic questions and assist with general information.";
  }

  if (text.includes("artificial intelligence")) {
    return "Artificial intelligence is a branch of computer science that enables machines to perform tasks that normally require human intelligence.";
  }

  if (text.includes("electric current")) {
    return "Electric current is the rate of flow of electric charge through a conductor. Its SI unit is the ampere.";
  }
  if (text.includes("voltage")) {
    return "Voltage is the electrical potential difference between two points. Its SI unit is volt (V).";
  }

  if (text.includes("resistance")) {
    return "Resistance is the opposition offered by a material to the flow of electric current. Its SI unit is ohm (Ω).";
  }

  if (text.includes("ohm's law") || text.includes("ohms law")) {
    return "Ohm's Law states that voltage equals current multiplied by resistance. V = I × R.";
  }

  if (text.includes("electrical power")) {
    return "Electrical power is the rate at which electrical energy is transferred. Its SI unit is watt (W).";
  }

  if (text.includes("difference between ac and dc") || text.includes("ac and dc")) {
    return "AC periodically changes direction, while DC flows in one direction.";
  }

  return null;
}

async function askGemini(contents) {
  let lastError;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": API_KEY
          },
          body: JSON.stringify({ contents }),
          signal: AbortSignal.timeout(30000)
        }
      );

      const result = await response.json();

      if (!response.ok) {
        const error = new Error(
          result.error?.message ||
          `Gemini API error: ${response.status}`
        );

        error.status = response.status;
        throw error;
      }

      const reply = result.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("")
        .trim();

      if (!reply) {
        throw new Error("Gemini returned an empty response");
      }

      return reply;

    } catch (error) {
      lastError = error;

      const retryable =
        !error.status ||
        [500, 502, 503, 504].includes(error.status);

      if (!retryable || attempt === 2) {
        throw error;
      }

      await new Promise(resolve =>
        setTimeout(resolve, 1000 * (attempt + 1))
      );
    }
  }

  throw lastError;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const route = url.pathname;

  function send(status, data, type = "application/json") {
    res.writeHead(status, {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store"
    });

    res.end(data);
  }

  function json(status, data) {
    send(status, JSON.stringify(data));
  }

  function readBody() {
    return new Promise((resolve, reject) => {
      let body = "";
      let size = 0;
      let rejected = false;

      req.on("data", chunk => {
        if (rejected) return;

        size += chunk.length;
        if (size > MAX_BODY) {
          rejected = true;
          reject(new Error("BODY_TOO_LARGE"));
          return;
        }

        body += chunk.toString("utf8");
      });

      req.on("end", () => {
        if (rejected) return;
        try {
          resolve(JSON.parse(body || "{}"));
        } catch {
          reject(new Error("INVALID_JSON"));
        }
      });

      req.on("error", reject);
    });
  }

  function getSession() {
    const cookies = (req.headers.cookie || "")
      .split(";")
      .map(item => item.trim());

    const item = cookies.find(value =>
      value.startsWith("jarvis_session=")
    );

    if (!item) return false;

    const token = item.slice("jarvis_session=".length);
    const expiry = sessions.get(token);

    if (!expiry || expiry < Date.now()) {
      sessions.delete(token);
      return false;
    }

    return token;
  }

  function setCookie(token) {
    res.setHeader(
      "Set-Cookie",
      "jarvis_session=" + token +
      "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800"
    );
  }

  function clearCookie() {
    res.setHeader(
      "Set-Cookie",
      "jarvis_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"
    );
  }

  function rateLimited(store, key, limit, windowMs) {
    const now = Date.now();
    let entry = store.get(key);

    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
    }

    entry.count++;
    store.set(key, entry);

    return entry.count > limit;
  }

  function clientKey() {
    return req.socket.remoteAddress || "unknown";
  }

  function requireSameOrigin() {
    const origin = req.headers.origin;

    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) {
          json(403, { error: "Origin not allowed" });
          return false;
        }
      } catch {
        json(403, { error: "Invalid origin" });
        return false;
      }
    }

    if (req.headers["sec-fetch-site"] === "cross-site") {
      json(403, { error: "Cross-site request blocked" });
      return false;
    }

    return true;
  }

  try {
    // Health check
    if (req.method === "GET" && route === "/health") {
      return json(200, {
        status: "ok",
        assistant: "JARVIS V7",
        loginConfigured: Boolean(PASSWORD && SESSION_SECRET),
        aiConfigured: Boolean(API_KEY)
      });
    }

    // Private login page
    if (req.method === "GET" && route === "/login") {
      const loginHTML = `<!doctype html>
<html lang="en">
<head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta charset="utf-8">
<title>JARVIS V7 Login</title>
<style>
body{font-family:Arial,sans-serif;background:#08111f;color:#fff;
display:grid;place-items:center;min-height:100vh;margin:0}
main{width:85%;max-width:360px;background:#142238;padding:24px;
border-radius:16px}
input,button{box-sizing:border-box;width:100%;padding:14px;
margin-top:12px;border-radius:8px;font-size:16px}
button{background:#1688ff;color:white;border:0}
p{color:#ff9a9a;overflow-wrap:anywhere}
</style>
</head>
<body><main>
<h1>JARVIS V7</h1><p>Private access</p>
<form id="login">
<input id="password" type="password" autocomplete="current-password"
placeholder="Enter your password" required maxlength="256">
<button type="submit">Sign in</button>
<p id="message" role="alert"></p>
</form>
<script>
document.getElementById("login").addEventListener("submit",
async function(e){
e.preventDefault();
const message=document.getElementById("message");
message.textContent="Checking...";
try{
const r=await fetch("/login",{method:"POST",
headers:{"Content-Type":"application/json"},
body:JSON.stringify({
password:document.getElementById("password").value
})});
const d=await r.json();
if(!r.ok) throw new Error(d.error||"Login failed");
location.replace("/");
}catch(err){message.textContent=err.message;}
});
</script>
</main></body></html>`;

      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer"
      });

      return res.end(loginHTML);
    }

    // Verify private password and create session
    if (req.method === "POST" && route === "/login") {
      if (!requireSameOrigin()) return;

      if (!PASSWORD || !SESSION_SECRET ||
          SESSION_SECRET.length < 64) {
        return json(503, {
          error: "Login is not configured correctly"
        });
      }

      if (rateLimited(loginAttempts, clientKey(), 5, 15 * 60 * 1000)) {
        return json(429, {
          error: "Too many login attempts. Try again later."
        });
      }

      const data = await readBody();

      const supplied = typeof data.password === "string"
        ? data.password : "";

      const suppliedBuffer = Buffer.from(supplied);
      const expectedBuffer = Buffer.from(PASSWORD);

      const valid =
        suppliedBuffer.length === expectedBuffer.length &&
        crypto.timingSafeEqual(suppliedBuffer, expectedBuffer);

      if (!valid) {
        return json(401, { error: "Incorrect password" });
      }

      cleanupStores();
      if (sessions.size >= MAX_TRACKED_ENTRIES) {
        return json(503, { error: "Login capacity reached. Try again shortly." });
      }

      const token = crypto.randomBytes(32).toString("hex");
      sessions.set(token, Date.now() + SESSION_MS);
      setCookie(token);

      return json(200, { ok: true });
    }

    // Logout
    if (req.method === "POST" && route === "/logout") {
      if (!requireSameOrigin()) return;

      const token = getSession();

      if (token) sessions.delete(token);

      clearCookie();

      return json(200, { ok: true });
    }

    // Protect all private routes
    const token = getSession();

    if (!token) {
      if (route === "/" && req.method === "GET") {
        res.writeHead(302, {
          Location: "/login",
          "Cache-Control": "no-store"
        });

        return res.end();
      }

      return json(401, { error: "Please log in first" });
    }

    // Private homepage
    if (req.method === "GET" && route === "/") {
      return fs.readFile(HTML_FILE, "utf8", (err, html) => {
        if (err) {
          console.error("Homepage read failed");

          return json(500, {
            error: "Could not load Index.html"
          });
        }

        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
          "Referrer-Policy": "no-referrer"
        });

        res.end(html);
      });
    }

    // Private Gemini chat endpoint
    if (req.method === "POST" && route === "/chat") {
      if (!requireSameOrigin()) return;

      if (rateLimited(chatAttempts, token, 20, 60 * 1000)) {
        return json(429, {
          error: "Too many messages. Wait a minute and try again."
        });
      }

      const data = await readBody();
      const message = data.message;

      if (typeof message !== "string" ||
          !message.trim() || message.length > 8000) {
        return json(400, {
          error: "Enter a message of up to 8000 characters"
        });
      }

      const history = data.history === undefined ? [] : data.history;
      if (!Array.isArray(history) || history.length > 20) {
        return json(400, { error: "Chat history must contain at most 20 messages" });
      }

      const validHistory = history.every(item =>
        item &&
        (item.role === "user" || item.role === "model") &&
        typeof item.text === "string" &&
        item.text.trim().length > 0 &&
        item.text.length <= 4000
      );
      if (!validHistory) {
        return json(400, { error: "Chat history contains an invalid message" });
      }

      const localReply = getLocalReply(message);
      if (localReply) {
        return json(200, { reply: localReply });
      }

      if (!API_KEY) {
        return json(503, {
          error: "Gemini API is not configured"
        });
      }

      const contents = history.map(item => ({
        role: item.role,
        parts: [{ text: item.text }]
      }));
      contents.push({ role: "user", parts: [{ text: message.trim() }] });

      try {
        const reply = await askGemini(contents);

        return json(200, { reply });

      } catch (error) {
        console.error("Gemini request failed:", error.message);

        if (error.status === 429) {
          return json(429, {
            error: "Gemini is busy. Please wait and try again."
          });
        }

        if (error.status >= 500 || !error.status) {
          return json(503, {
            error: "Gemini is temporarily unavailable. Please try again."
          });
        }

        return json(502, {
          error: "Gemini rejected the request. Check the API key and model settings."
        });
      }
    }

    return json(404, { error: "Not found" });

  } catch (error) {
    if (res.destroyed || res.writableEnded) return;

    if (error.message === "BODY_TOO_LARGE") {
      return json(413, { error: "Request too large" });
    }

    if (error.message === "INVALID_JSON") {
      return json(400, { error: "Invalid JSON" });
    }

    console.error("Request failed:", error.message);

    return json(500, {
      error: "Request failed. Check server logs."
    });
  }
});

if (!PASSWORD || !SESSION_SECRET || SESSION_SECRET.length < 64) {
  console.error("Missing login secrets or session secret is too short.");
}

server.listen(PORT, "0.0.0.0", () => {
  console.log("JARVIS V7 running on port " + PORT);
}); 
 