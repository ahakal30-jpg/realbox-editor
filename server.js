const http = require("http");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const CAFE24_API_VERSION = "2026-12-01";
const CLIENT_ID = process.env.CAFE24_CLIENT_ID || "fDU6TYLkd6VQpPhtQ2hXZH";
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || "";
const REDIRECT_URI =
  process.env.CAFE24_REDIRECT_URI ||
  "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app/auth/callback";

const UPLOAD_DIR = "/web/upload";

const sectionsStore = new Map();
const tokenStore = new Map();

function hydrateEnvTokens() {
  const mallId = process.env.CAFE24_MALL_ID || "ecudemo414557";
  if (process.env.CAFE24_ACCESS_TOKEN) {
    tokenStore.set(mallId, {
      accessToken: process.env.CAFE24_ACCESS_TOKEN,
      refreshToken: process.env.CAFE24_REFRESH_TOKEN || "",
      updatedAt: new Date().toISOString(),
    });
  }
}

hydrateEnvTokens();

function getMallToken(mallId) {
  const targetMall = mallId || "ecudemo414557";
  const entry = tokenStore.get(targetMall);
  if (entry && entry.accessToken) return entry.accessToken;
  if (
    process.env.CAFE24_ACCESS_TOKEN &&
    targetMall === (process.env.CAFE24_MALL_ID || "ecudemo414557")
  ) {
    return process.env.CAFE24_ACCESS_TOKEN;
  }
  return "";
}

function makeRandomFileName(originalName, mimeType) {
  const extByMime = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/avif": ".avif",
  };

  const raw = String(originalName || "image.jpg");
  const dotIdx = raw.lastIndexOf(".");
  let ext = dotIdx >= 0 ? raw.slice(dotIdx).toLowerCase() : "";
  if (!/^\.(jpg|jpeg|png|webp|gif|avif)$/.test(ext)) {
    ext = extByMime[String(mimeType || "").toLowerCase()] || ".jpg";
  }
  if (ext === ".jpeg") ext = ".jpg";

  const now = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const ts =
    `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String( now.getUTCDate() ).padStart(2, "0")}_` + `${String(now.getUTCHours()).padStart(2, "0")}${String( now.getUTCMinutes() ).padStart(2, "0")}${String(now.getUTCSeconds()).padStart(2, "0")}`;
  const rand = crypto.randomBytes(3).toString("hex");

  return `img_${ts}_${rand}${ext}`; }  async function uploadToWebUpload({ mallId, fileName, mimeType, buffer, adminCookieOverride }) { const imageUrl = `${UPLOAD_DIR}/${fileName}`; const uploadUrl = process.env.CAFE24_UPLOAD_URL \vert{}\vert{} `https://${mallId}.cafe24.com/disp/admin/ecfileupload/upload`;
  const adminCookie = String(
    process.env.CAFE24_ADMIN_COOKIE || adminCookieOverride || ""
  ).trim();

  if (!adminCookie) {
    return {
      uploaded: false,
      uploadError:
        "CAFE24_ADMIN_COOKIE가 설정되지 않았습니다. (Railway 환경변수 또는 에디터 관리자 쿠키 입력 필요)",
      fileName,
      uploadDir: UPLOAD_DIR,
      imageUrl,
    };
  }

  const form = new FormData();
  const blob = new Blob([buffer], { type: mimeType || "application/octet-stream" });
  form.append("upload_dir", UPLOAD_DIR);
  form.append("directory", UPLOAD_DIR);
  form.append("path", UPLOAD_DIR);
  form.append("file", blob, fileName);
  form.append("upload[]", blob, fileName);

  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      Referer: `https://${mallId}.cafe24.com/disp/admin/ecfileupload/main?type=download`, Origin: `https://${mallId}.cafe24.com`,
      "User-Agent": "Mozilla/5.0",
    },
    body: form,
  });

  const text = await res.text();
  if (!res.ok) {
    return {
      uploaded: false,
      uploadError: `업로드 요청 실패 (HTTP ${res.status}):${text.slice(0, 200)}`,
      fileName,
      uploadDir: UPLOAD_DIR,
      imageUrl,
    };
  }

  return {
    uploaded: true,
    fileName,
    uploadDir: UPLOAD_DIR,
    imageUrl,
    rawResponse: text.slice(0, 200),
  };
}

function normalizeTargetPath(rawPath, mallId = "ecudemo414557") {
  const val = String(rawPath || "").trim();
  if (!val) return `/${mallId}.cafe24.com/img.html`; if (/^https?:\/\//i.test(val)) { try { const u = new URL(val); return `/${u.hostname}${u.pathname}`; } catch (_) { return val; } } const clean = val.replace(/^\/+/, ""); if (clean.includes(".cafe24.com/")) return `/${clean}`;
  return `/${mallId}.cafe24.com/${clean}`;
}

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,Authorization,X-Cafe24-Api-Version"
  );
}

function sendJson(res, statusCode, data) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function sendHtml(res, statusCode, html) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 15 * 1024 * 1024) {
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        resolve({ raw });
      }
    });
    req.on("error", reject);
  });
}

async function exchangeCodeForToken(mallId, code) {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    throw new Error("CAFE24_CLIENT_ID 또는 CAFE24_CLIENT_SECRET 환경변수가 없습니다.");
  }

  const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: String(code),
    redirect_uri: REDIRECT_URI,
  }).toString();

  const res = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/token`, { method: "POST", headers: { Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Cafe24-Api-Version": CAFE24_API_VERSION,
    },
    body,
  });

  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch (_) {
    json = { raw: text };
  }

  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `OAuth Token HTTP ${res.status}`); }  tokenStore.set(mallId, { accessToken: json.access_token, refreshToken: json.refresh_token \vert{}\vert{} "", expiresAt: json.expires_at \vert{}\vert{} "", updatedAt: new Date().toISOString(), });  return json; }  function normalizeHtml(raw) { return String(raw \vert{}\vert{} "") .replace(/\\r\\n\vert{}\\n\vert{}\\r/g, "\n") .replace(/\\"/g, '"') .trim(); }  const server = http.createServer(async (req, res) => { try { if (req.method === "OPTIONS") { setCorsHeaders(res); res.writeHead(204); return res.end(); }  const parsedUrl = new URL(req.url \vert{}\vert{} "/", `http://${req.headers.host || "localhost"}`);
    const pathname = parsedUrl.pathname;
    const query = parsedUrl.searchParams;

    if (req.method === "GET" && pathname === "/") {
      const code = query.get("code");
      const mallId = query.get("mall_id") || query.get("state") || "ecudemo414557";
      if (code) {
        await exchangeCodeForToken(mallId, String(code));
        return sendHtml(
          res,
          200,
          `<!doctype html><html lang="
