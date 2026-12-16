const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const TOKEN_FILE = path.join(__dirname, "tokens.json");

function readTokens() {
  if (!fs.existsSync(TOKEN_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(TOKEN_FILE, "utf8"));
  } catch (_) {
    return {};
  }
}

function writeTokens(data) {
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(data, null, 2), "utf8");
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function extractMallId(urlObj, stateStr) {
  const fromQuery = urlObj.searchParams.get("mall_id");
  if (fromQuery) return fromQuery;
  if (stateStr) {
    try {
      const parsed = JSON.parse(Buffer.from(stateStr, "base64").toString("utf8"));
      if (parsed && parsed.mall_id) return String(parsed.mall_id);
    } catch (_) {}
  }
  return "ecudemo414557";
}

async function exchangeCafe24Token(mallId, params) {
  const clientId = process.env.CAFE24_CLIENT_ID || "fDU6TYLkd6VQpPhtQ2hXZH";
  const clientSecret = process.env.CAFE24_CLIENT_SECRET || "";
  if (!clientSecret) {
    return { ok: false, message: "CAFE24_CLIENT_SECRET 환경변수가 설정되지 않았습니다." };
  }

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const tokenEndpoint = `https://${mallId}.cafe24api.com/api/v2/oauth/token`;
  const formBody = new URLSearchParams(params).toString();

  const resp = await fetch(tokenEndpoint, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: formBody
  });

  const body = await resp.json().catch(() => ({}));
  if (!resp.ok || !body.access_token) {
    return { ok: false, status: resp.status, error: body };
  }

  const store = readTokens();
  const prev = store[mallId] || {};
  store[mallId] = {
    access_token: body.access_token,
    refresh_token: body.refresh_token || prev.refresh_token || "",
    expires_at: body.expires_at || null,
    refresh_token_expires_at: body.refresh_token_expires_at || null,
    scopes: body.scopes || prev.scopes || [],
    updatedAt: Date.now()
  };
  writeTokens(store);

  return {
    ok: true,
    mall_id: mallId,
    expires_at: store[mallId].expires_at,
    refresh_token_expires_at: store[mallId].refresh_token_expires_at,
    scopes: store[mallId].scopes
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || `localhost:${PORT}`}`);
    const pathname = urlObj.pathname;

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      });
      return res.end();
    }

    if (pathname === "/health" || pathname === "/") {
      return sendJson(res, 200, { ok: true, service: "realbox-auth-connector" });
    }

    if (pathname === "/auth/callback") {
      const code = urlObj.searchParams.get("code") || "";
      const state = urlObj.searchParams.get("state") || "";
      const mallId = extractMallId(urlObj, state);

      if (!code) {
        return sendJson(res, 200, {
          ok: true,
          mall_id: mallId,
          connected: false,
          message: "callback ready (waiting for code)"
        });
      }

      const redirectUri =
        process.env.CAFE24_REDIRECT_URI ||
        "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app/auth/callback";

      const result = await exchangeCafe24Token(mallId, {
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri
      });
      return sendJson(res, 200, result);
    }

    if (req.method === "POST" && pathname === "/auth/refresh") {
      const body = JSON.parse((await readBody(req)) || "{}");
      const mallId = body.mall_id || "ecudemo414557";
      const store = readTokens();
      const refreshToken = body.refresh_token || (store[mallId] && store[mallId].refresh_token);

      if (!refreshToken) {
        return sendJson(res, 400, { ok: false, message: "저장된 refresh_token이 없습니다." });
      }

      const result = await exchangeCafe24Token(mallId, {
        grant_type: "refresh_token",
        refresh_token: refreshToken
      });
      return sendJson(res, 200, result);
    }

    if (req.method === "GET" && pathname === "/api/token-status") {
      const mallId = urlObj.searchParams.get("mall_id") || "ecudemo414557";
      const store = readTokens();
      const info = store[mallId];
      return sendJson(res, 200, {
        ok: true,
        mall_id: mallId,
        has_secret: Boolean(process.env.CAFE24_CLIENT_SECRET),
        connected: Boolean(info && info.access_token),
        expires_at: info ? info.expires_at : null,
        refresh_token_expires_at: info ? info.refresh_token_expires_at : null
      });
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  } catch (err) {
    console.error("Auth connector error:", err);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, message: err.message });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Auth connector listening on ${HOST}:${PORT}`);
});
