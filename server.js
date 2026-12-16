const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const EDITOR_HTML_PATH = path.join(__dirname, "editor.html");
const UPLOAD_DIR = path.join(__dirname, "uploads");
const DATA_FILE = path.join(__dirname, "data.json");
const TOKEN_FILE = path.join(__dirname, "tokens.json");
const MAX_BODY_BYTES = 15 * 1024 * 1024;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

process.on("uncaughtException", (err) => {
  console.error("uncaughtException:", err);
});

process.on("unhandledRejection", (err) => {
  console.error("unhandledRejection:", err);
});

function readJsonFile(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    console.error("JSON read error:", filePath, err.message);
    return fallback;
  }
}

function writeJsonFile(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        reject(new Error("요청 본문이 15MB를 초과했습니다."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function getOrigin(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function getMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mimeTypes = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".mp4": "video/mp4",
    ".webm": "video/webm"
  };
  return mimeTypes[ext] || "application/octet-stream";
}

function parseMallIdFromState(stateStr) {
  if (!stateStr) return null;
  try {
    const decoded = Buffer.from(stateStr, "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    if (parsed && parsed.mall_id) return String(parsed.mall_id);
  } catch (_) {}
  if (stateStr.includes("mall_id=")) {
    const params = new URLSearchParams(stateStr);
    if (params.get("mall_id")) return params.get("mall_id");
  }
  return null;
}

async function requestCafe24Token(mallId, paramsObj) {
  const clientId = process.env.CAFE24_CLIENT_ID || "fDU6TYLkd6VQpPhtQ2hXZH";
  const clientSecret = process.env.CAFE24_CLIENT_SECRET || "";
  if (!clientSecret) {
    return {
      ok: false,
      configured: false,
      message: "CAFE24_CLIENT_SECRET 환경변수가 설정되어 있지 않습니다."
    };
  }

  const tokenUrl = `https://${mallId}.cafe24api.com/api/v2/oauth/token`;
  const authHeader = "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const body = new URLSearchParams(paramsObj).toString();

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      "Authorization": authHeader,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    return {
      ok: false,
      configured: true,
      status: response.status,
      error: data
    };
  }

  const tokensDb = readJsonFile(TOKEN_FILE, {});
  tokensDb[mallId] = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || (tokensDb[mallId] && tokensDb[mallId].refresh_token) || "",
    expires_at: data.expires_at || null,
    refresh_token_expires_at: data.refresh_token_expires_at || null,
    scopes: data.scopes || [],
    updatedAt: Date.now()
  };
  writeJsonFile(TOKEN_FILE, tokensDb);

  return {
    ok: true,
    configured: true,
    mall_id: mallId,
    expires_at: tokensDb[mallId].expires_at,
    refresh_token_expires_at: tokensDb[mallId].refresh_token_expires_at
  };
}

function buildLoaderScript(origin, mallId) {
  return `(() => {
  const baseUrl = ${JSON.stringify(origin)};
  const mallId = ${JSON.stringify(mallId)};
  const isVideo = (u) => /\\.(mp4|webm|ogg)(\\?|$)/i.test(String(u || ""));

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;

  fetch(`${baseUrl}/api/data?mall_id=${encodeURIComponent(mallId)}&v=${Date.now()}`, {
    signal: controller ? controller.signal : undefined
  })
    .then((r) => r.json())
    .then((groups) => {
      Object.entries(groups || {}).forEach(([cls, groupData]) => {
        const items = ((groupData && groupData.items) || []).filter((it) => it.active && it.mediaUrl);
        if (!items.length) return;
        document.querySelectorAll("." + CSS.escape(cls)).forEach((target) => {
          target.textContent = "";
          items.forEach((it) => {
            const el = document.createElement(isVideo(it.mediaUrl) ? "video" : "img");
            el.src = it.mediaUrl;
            el.style.width = "100%";
            if (isVideo(it.mediaUrl)) {
              el.autoplay = true;
              el.muted = true;
              el.loop = true;
              el.playsInline = true;
            } else {
              el.alt = it.text1 || "";
            }
            if (it.linkUrl) {
              const a = document.createElement("a");
              a.href = it.linkUrl;
              a.appendChild(el);
              target.appendChild(a);
            } else {
              target.appendChild(el);
            }
          });
        });
      });
    })
    .catch((err) => console.error("Realbox loader connection error:", err))
    .finally(() => {
      if (timer) clearTimeout(timer);
    });
})();`;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || `localhost:${PORT}`}`);
    const pathname = urlObj.pathname;

    if (req.method === "OPTIONS") {
      setCorsHeaders(res);
      res.writeHead(204);
      return res.end();
    }

    if (pathname === "/health") {
      return sendJson(res, 200, { ok: true, status: "connected" });
    }

    if (pathname === "/auth/callback") {
      const code = urlObj.searchParams.get("code") || "";
      const state = urlObj.searchParams.get("state") || "";
      const mallId = urlObj.searchParams.get("mall_id") || parseMallIdFromState(state) || "ecudemo414557";
      const redirectUri = process.env.CAFE24_REDIRECT_URI || `${getOrigin(req)}/auth/callback`;

      if (!code) {
        return sendJson(res, 200, {
          ok: true,
          connected: false,
          mall_id: mallId,
          message: "Callback endpoint ready (no code query provided)"
        });
      }

      const tokenResult = await requestCafe24Token(mallId, {
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri
      });

      return sendJson(res, 200, {
        ...tokenResult,
        mall_id: mallId
      });
    }

    if (req.method === "POST" && pathname === "/auth/refresh") {
      const body = JSON.parse((await readRawBody(req)).toString("utf8") || "{}");
      const mallId = body.mall_id || "ecudemo414557";
      const tokensDb = readJsonFile(TOKEN_FILE, {});
      const refreshToken = body.refresh_token || (tokensDb[mallId] && tokensDb[mallId].refresh_token);

      if (!refreshToken) {
        return sendJson(res, 400, { ok: false, message: "저장된 refresh_token이 없습니다." });
      }

      const refreshed = await requestCafe24Token(mallId, {
        grant_type: "refresh_token",
        refresh_token: refreshToken
      });
      return sendJson(res, 200, refreshed);
    }

    if (req.method === "GET" && pathname === "/api/token-status") {
      const mallId = urlObj.searchParams.get("mall_id") || "ecudemo414557";
      const tokensDb = readJsonFile(TOKEN_FILE, {});
      const info = tokensDb[mallId];
      return sendJson(res, 200, {
        ok: true,
        mall_id: mallId,
        has_secret: Boolean(process.env.CAFE24_CLIENT_SECRET),
        connected: Boolean(info && info.access_token),
        expires_at: info ? info.expires_at : null,
        refresh_token_expires_at: info ? info.refresh_token_expires_at : null
      });
    }

    if (pathname.startsWith("/uploads/")) {
      const filePath = path.join(UPLOAD_DIR, path.basename(pathname));
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Not found");
      }
      setCorsHeaders(res);
      res.writeHead(200, { "Content-Type": getMime(filePath) });
      return fs.createReadStream(filePath).pipe(res);
    }

    if (req.method === "GET" && (pathname === "/" || pathname === "/editor.html")) {
      if (!fs.existsSync(EDITOR_HTML_PATH)) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("editor.html not found");
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return fs.createReadStream(EDITOR_HTML_PATH).pipe(res);
    }

    if (req.method === "GET" && pathname === "/loader.js") {
      const mallId = urlObj.searchParams.get("mall_id") || "ecudemo414557";
      setCorsHeaders(res);
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      return res.end(buildLoaderScript(getOrigin(req), mallId));
    }

    if (req.method === "POST" && pathname === "/api/upload") {
      const body = JSON.parse((await readRawBody(req)).toString("utf8") || "{}");
      const match = String(body.dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        return sendJson(res, 400, { ok: false, message: "유효한 파일 데이터가 없습니다." });
      }
      const mime = match[1];
      const extMap = {
        "image/png": ".png",
        "image/jpeg": ".jpg",
        "image/gif": ".gif",
        "image/webp": ".webp",
        "video/mp4": ".mp4",
        "video/webm": ".webm"
      };
      const ext = extMap[mime] || path.extname(body.filename || "").toLowerCase() || ".bin";
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
      fs.writeFileSync(path.join(UPLOAD_DIR, fileName), Buffer.from(match[2], "base64"));
      return sendJson(res, 200, { ok: true, url: `${getOrigin(req)}/uploads/${fileName}` });
    }

    if (req.method === "POST" && pathname === "/api/save") {
      const body = JSON.parse((await readRawBody(req)).toString("utf8") || "{}");
      const mallId = body.mall_id || "ecudemo414557";
      const group = String(body.group || "").trim();
      if (!group) {
        return sendJson(res, 400, { ok: false, message: "Class(영역 키)를 입력하세요." });
      }
      const db = readJsonFile(DATA_FILE, {});
      db[mallId] = db[mallId] || {};
      db[mallId][group] = {
        items: Array.isArray(body.items) ? body.items : [],
        updatedAt: Date.now()
      };
      writeJsonFile(DATA_FILE, db);
      return sendJson(res, 200, { ok: true, mall_id: mallId, group, saved: db[mallId][group] });
    }

    if (req.method === "GET" && pathname === "/api/data") {
      const mallId = urlObj.searchParams.get("mall_id") || "ecudemo414557";
      const db = readJsonFile(DATA_FILE, {});
      return sendJson(res, 200, db[mallId] || {});
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  } catch (err) {
    console.error("Server error:", err);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, message: err.message });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Server listening on ${HOST}:${PORT}`);
});
