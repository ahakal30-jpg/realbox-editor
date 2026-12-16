const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: "5mb" }));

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

function getMallToken(mallId) {
  const entry = tokenStore.get(mallId);
  return (entry && entry.accessToken) || process.env.CAFE24_ACCESS_TOKEN || "";
}

async function exchangeCodeForToken(mallId, code) {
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
    throw new Error(json.error_description || json.error || `Token HTTP ${res.status}`);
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
    const errMsg =
      (json.error && json.error.message) || json.message || `Cafe24 HTTP ${res.status}`;
    throw new Error(errMsg);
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

  if (!cleanHtml) {
    return content;
  }

  if (sectionId) {
    const dataSectionRegex = new RegExp(
      `(<[^>]*data-section-id=["']${escapeRegExp(sectionId)}["'][^>]*>)[\\s\\S]*?(<\\/[^>]+>)`,
      "i"
    );
    if (dataSectionRegex.test(content)) {
      return content.replace(dataSectionRegex, `$1\n${cleanHtml}\n$2`);
    }

    const idSectionRegex = new RegExp(
      `(<[^>]*\\bid=["']${escapeRegExp(sectionId)}["'][^>]*>)[\\s\\S]*?(<\\/[^>]+>)`,
      "i"
    );
    if (idSectionRegex.test(content)) {
      return content.replace(idSectionRegex, `$1\n${cleanHtml}\n$2`);
    }
  }

  if (oldSrc) {
    const oldImgRegex = new RegExp(
      `<img\\b[^>]*(?:src|data-src)=["']${escapeRegExp(oldSrc)}["'][^>]*\\/?>`,
      "gi"
    );
    if (oldImgRegex.test(content)) {
      return content.replace(oldImgRegex, cleanHtml);
    }
  }

  if (newSrc) {
    const newImgRegex = new RegExp(
      `<img\\b[^>]*(?:src|data-src)=["']${escapeRegExp(newSrc)}["'][^>]*\\/?>`,
      "gi"
    );
    if (newImgRegex.test(content)) {
      return content.replace(newImgRegex, cleanHtml);
    }
  }

  const altImgRegex = /<img\b[^>]*alt=["']수정 대상 이미지["'][^>]*\/?>/i;
  if (altImgRegex.test(content)) {
    return content.replace(altImgRegex, cleanHtml);
  }

  const anyImgRegex = /<img\b[^>]*\/?>/i;
  if (anyImgRegex.test(content)) {
    return content.replace(anyImgRegex, cleanHtml);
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
    `/admin/themes/${mainTheme.skin_no}/files?filepath=${encodeURIComponent(normalizedPath)}`
  );

  const currentFile = Array.isArray(fileData.files)
    ? fileData.files[0]
    : fileData.file || fileData;
  const currentContent =
    (currentFile && (currentFile.content ?? currentFile.source)) || "";
  const nextContent = replaceImageMarkup(currentContent, payload);

  await cafe24Request(
    mallId,
    "PUT",
    `/admin/themes/${mainTheme.skin_no}/files`,
    {
      request: {
        filepath: normalizedPath,
        content: nextContent,
      },
    }
  );

  return {
    skinSynced: true,
    skinNo: mainTheme.skin_no,
    filepath: normalizedPath,
  };
}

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

app.get("/auth/callback", async (req, res) => {
  try {
    const code = req.query.code;
    const mallId = req.query.mall_id || req.query.state || "ecudemo414557";
    if (!code) {
      return res.status(400).send("인증 코드(code)가 없습니다.");
    }
    await exchangeCodeForToken(mallId, String(code));
    res.send(
      `<h3>${mallId} 카페24 토큰 연결 완료</h3><p>에디터 창으로 돌아가 새로고침하세요.</p>`
    );
  } catch (err) {
    res.status(500).send(`토큰 발급 실패: ${err && err.message ? err.message : String(err)}`);
  }
});

app.get("/api/auth/status", (req, res) => {
  const mallId = req.query.mall_id || req.query.mallId || "ecudemo414557";
  const token = getMallToken(mallId);
  res.json({
    ok: true,
    connected: Boolean(token),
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

app.post("/api/markup/section", async (req, res) => {
  const body = req.body || {};
  const mallId = body.mallId || body.mall_id || "ecudemo414557";
  const pageKey = body.pageKey || body.filePath || "img.html";
  const filePath = body.filePath || pageKey;
  const sectionId = body.sectionId || "img-section-1";
  const oldSrc = body.oldSrc || "";
  const newSrc = body.newSrc || body.imageUrl || "";
  const updatedHtml = normalizeHtml(body.html);

  const key = `${mallId}:${pageKey}:${sectionId}`;
  const record = {
    mallId,
    pageKey,
    sectionId,
    imageUrl: newSrc,
    html: updatedHtml,
    updatedAt: new Date().toISOString(),
  };
  sectionsStore.set(key, record);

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

  res.json({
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
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Server listening on ${port}`);
});
