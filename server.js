const express = require("express");
const cors = require("cors");

const app = express();

app.use(
  cors({
    origin: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Cafe24-Api-Version"],
  })
);

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Vary", "Origin");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET,POST,PUT,PATCH,DELETE,OPTIONS"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,Authorization,X-Cafe24-Api-Version"
  );
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  return next();
});

app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));

const CAFE24_API_VERSION = "2026-12-01";
const CLIENT_ID = process.env.CAFE24_CLIENT_ID || "fDU6TYLkd6VQpPhtQ2hXZH";
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || "";
const REDIRECT_URI =
  process.env.CAFE24_REDIRECT_URI ||
  "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app/auth/callback";

const sectionsStore = new Map();
const tokenStore = new Map();

if (process.env.CAFE24_ACCESS_TOKEN) {
  tokenStore.set("ecudemo414557", {
    accessToken: process.env.CAFE24_ACCESS_TOKEN,
    refreshToken: process.env.CAFE24_REFRESH_TOKEN || "",
    updatedAt: new Date().toISOString(),
  });
}

function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function getMallToken(mallId) {
  const entry = tokenStore.get(mallId);
  if (entry && entry.accessToken) return entry.accessToken;
  if (process.env.CAFE24_ACCESS_TOKEN) return process.env.CAFE24_ACCESS_TOKEN;
  return "";
}

async function exchangeCodeForToken(mallId, code) {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    throw new Error(
      "CAFE24_CLIENT_ID 또는 CAFE24_CLIENT_SECRET 환경변수가 설정되지 않았습니다."
    );
  }

  const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: String(code),
    redirect_uri: REDIRECT_URI,
  }).toString();

  const res = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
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
    throw new Error(
      json.error_description || json.error || `OAuth Token HTTP ${res.status}`
    );
  }

  tokenStore.set(mallId, {
    accessToken: json.access_token,
    refreshToken: json.refresh_token || "",
    expiresAt: json.expires_at || "",
    updatedAt: new Date().toISOString(),
  });

  return json;
}

async function cafe24Request(mallId, method, path, body) {
  const token = getMallToken(mallId);
  if (!token) {
    throw new Error("카페24 access_token이 없습니다.");
  }

  const res = await fetch(`https://${mallId}.cafe24api.com/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Cafe24-Api-Version": CAFE24_API_VERSION,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch (_) {
    json = { raw: text };
  }

  if (!res.ok) {
    const msg =
      (json.error && json.error.message) ||
      json.message ||
      `Cafe24 API HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeHtml(raw) {
  return String(raw || "")
    .replace(/\\r\\n|\\n|\\r/g, "\n")
    .replace(/\\"/g, '"')
    .trim();
}

function replaceImageMarkup(sourceHtml, { sectionId, oldSrc, newSrc, html }) {
  const content = String(sourceHtml || "");
  const cleanHtml = normalizeHtml(html);
  if (!cleanHtml) return content;

  if (sectionId) {
    const dataSectionRe = new RegExp(
      `(<[^>]*data-section-id=["']${escapeRegExp(sectionId)}["'][^>]*>)[\\s\\S]*?(<\\/[^>]+>)`,
      "i"
    );
    if (dataSectionRe.test(content)) {
      return content.replace(dataSectionRe, `$1\n${cleanHtml}\n$2`);
    }

    const idSectionRe = new RegExp(
      `(<[^>]*\\bid=["']${escapeRegExp(sectionId)}["'][^>]*>)[\\s\\S]*?(<\\/[^>]+>)`,
      "i"
    );
    if (idSectionRe.test(content)) {
      return content.replace(idSectionRe, `$1\n${cleanHtml}\n$2`);
    }
  }

  if (oldSrc) {
    const oldImgRe = new RegExp(
      `<img\\b[^>]*(?:src|data-src)=["']${escapeRegExp(oldSrc)}["'][^>]*\\/?>`,
      "gi"
    );
    if (oldImgRe.test(content)) {
      return content.replace(oldImgRe, cleanHtml);
    }
  }

  if (newSrc) {
    const newImgRe = new RegExp(
      `<img\\b[^>]*(?:src|data-src)=["']${escapeRegExp(newSrc)}["'][^>]*\\/?>`,
      "gi"
    );
    if (newImgRe.test(content)) {
      return content.replace(newImgRe, cleanHtml);
    }
  }

  const altImgRe = /<img\b[^>]*alt=["']수정 대상 이미지["'][^>]*\/?>/i;
  if (altImgRe.test(content)) {
    return content.replace(altImgRe, cleanHtml);
  }

  const anyImgRe = /<img\b[^>]*\/?>/i;
  if (anyImgRe.test(content)) {
    return content.replace(anyImgRe, cleanHtml);
  }

  return `${content}\n${cleanHtml}`;
}

async function syncSkinFile(mallId, filePath, payload) {
  const themesData = await cafe24Request(mallId, "GET", "/admin/themes");
  const themes = Array.isArray(themesData.themes) ? themesData.themes : [];
  const mainTheme =
    themes.find((t) => t.is_default === "T" || t.default === true) || themes[0];

  if (!mainTheme || !mainTheme.skin_no) {
    throw new Error("대표 디자인 스킨(skin_no)을 찾을 수 없습니다.");
  }

  const normalizedPath = String(filePath || "img.html").replace(/^\/+/, "");
  const fileData = await cafe24Request(
    mallId,
    "GET",
    `/admin/themes/${mainTheme.skin_no}/files?filepath=${encodeURIComponent(
      normalizedPath
    )}`
  );

  const fileObj = Array.isArray(fileData.files)
    ? fileData.files[0]
    : fileData.file || fileData;
  const currentContent = (fileObj && (fileObj.content ?? fileObj.source)) || "";
  const nextContent = replaceImageMarkup(currentContent, payload);

  await cafe24Request(mallId, "PUT", `/admin/themes/${mainTheme.skin_no}/files`, {
    request: {
      filepath: normalizedPath,
      content: nextContent,
    },
  });

  return {
    skinSynced: true,
    skinNo: mainTheme.skin_no,
    filepath: normalizedPath,
  };
}

app.get(
  "/",
  asyncHandler(async (req, res) => {
    const code = req.query.code;
    const mallId = req.query.mall_id || req.query.state || "ecudemo414557";
    if (code) {
      await exchangeCodeForToken(mallId, String(code));
      return res.send(
        `<!doctype html><html lang="ko"><meta charset="utf-8" /><title>앱 연결 완료</title><body><h3>${mallId} 토큰 연결 완료</h3><p>에디터를 새로고침하세요.</p></body></html>`
      );
    }
    const connected = Boolean(getMallToken(mallId));
    return res.send(
      `<!doctype html><html lang="ko"><meta charset="utf-8" /><title>리일박스 에디터 서버</title><body><h3>리일박스 에디터 서버 실행 중</h3><p>몰: ${mallId} / 토큰 연결 상태: ${connected ? "연결됨" : "미연결"}</p></body></html>`
    );
  })
);

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

app.get("/auth/start", (req, res) => {
  const mallId = req.query.mall_id || req.query.mallId || "ecudemo414557";
  const scope =
    req.query.scope ||
    "mall.read_application,mall.write_application,mall.read_design,mall.write_design";

  const authUrl =
    `https://${mallId}.cafe24api.com/api/v2/oauth/authorize` +
    `?response_type=code` +
    `&client_id=${encodeURIComponent(CLIENT_ID)}` +
    `&state=${encodeURIComponent(mallId)}` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&scope=${encodeURIComponent(scope)}`;

  res.redirect(authUrl);
});

app.get(
  "/auth/callback",
  asyncHandler(async (req, res) => {
    const code = req.query.code;
    const mallId = req.query.mall_id || req.query.state || "ecudemo414557";
    if (!code) {
      return res.status(400).send("인증 코드(code)가 없습니다.");
    }
    await exchangeCodeForToken(mallId, String(code));
    return res.send(
      `<!doctype html><html lang="ko"><meta charset="utf-8" /><title>토큰 연결 완료</title><body><h3>${mallId} 카페24 토큰 연결 완료</h3><p>에디터 창으로 돌아가 새로고침하세요.</p></body></html>`
    );
  })
);

app.post("/api/auth/token", (req, res) => {
  const body = req.body || {};
  const mallId = body.mallId || body.mall_id || "ecudemo414557";
  const accessToken = String(body.accessToken || body.access_token || "").trim();
  const refreshToken = String(body.refreshToken || body.refresh_token || "").trim();

  if (!accessToken) {
    return res.status(400).json({ ok: false, error: "accessToken이 필요합니다." });
  }

  tokenStore.set(mallId, {
    accessToken,
    refreshToken,
    updatedAt: new Date().toISOString(),
  });

  return res.json({ ok: true, connected: true, mallId });
});

app.get("/api/auth/status", (req, res) => {
  const mallId = req.query.mall_id || req.query.mallId || "ecudemo414557";
  const connected = Boolean(getMallToken(mallId));
  res.json({
    ok: true,
    connected,
    mallId,
  });
});

app.get("/api/markup/section", (req, res) => {
  const mallId = req.query.mall_id || req.query.mallId || "ecudemo414557";
  const pageKey = req.query.pageKey || req.query.filePath || "img.html";
  const sectionId = req.query.sectionId || "img-section-1";
  const key = `${mallId}:${pageKey}:${sectionId}`;
  res.json({
    ok: true,
    section: sectionsStore.get(key) || null,
  });
});

app.post(
  "/api/markup/section",
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const mallId = body.mallId || body.mall_id || "ecudemo414557";
    const pageKey = body.pageKey || body.filePath || "img.html";
    const filePath = body.filePath || pageKey;
    const sectionId = body.sectionId || "img-section-1";
    const oldSrc = body.oldSrc || "";
    const newSrc = body.newSrc || body.imageUrl || "";
    const updatedHtml = normalizeHtml(body.html);

    const key = `${mallId}:${pageKey}:${sectionId}`;
    sectionsStore.set(key, {
      mallId,
      pageKey,
      sectionId,
      imageUrl: newSrc,
      html: updatedHtml,
      updatedAt: new Date().toISOString(),
    });

    let skinSynced = false;
    let skinSyncError = null;
    let skinInfo = null;

    try {
      skinInfo = await syncSkinFile(mallId, filePath, {
        sectionId,
        oldSrc,
        newSrc,
        html: updatedHtml,
      });
      skinSynced = true;
    } catch (err) {
      skinSyncError = err && err.message ? err.message : String(err);
    }

    return res.json({
      ok: true,
      saved: true,
      skinSynced,
      skinSyncError,
      skinInfo,
      mallId,
      pageKey,
      sectionId,
      imageUrl: newSrc,
      updatedHtml,
    });
  })
);

app.use((err, req, res, next) => {
  res.status(500).json({
    ok: false,
    error: err && err.message ? err.message : "Internal Server Error",
  });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, "0.0.0.0", () => {
  console.log(`Server listening on 0.0.0.0:${port}`);
});
