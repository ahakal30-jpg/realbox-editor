const http = require("http");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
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
  if (entry && entry.accessToken) return entry.accessToken;
  if (process.env.CAFE24_ACCESS_TOKEN) return process.env.CAFE24_ACCESS_TOKEN;
  return "";
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Cafe24-Api-Version",
  });
  res.end(JSON.stringify(data));
}

function sendHtml(res, statusCode, html) {
  res.writeHead(statusCode, {
    "Content-Type": "text/html; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(html);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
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
  const params = new URLSearchParams({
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
    body: params,
  });

  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch (_) {
    json = { raw: text };
  }

  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `OAuth Token HTTP ${res.status}`);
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
      (json.error && json.error.message) || json.message || `Cafe24 API HTTP ${res.status}`;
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
    `/admin/themes/${mainTheme.skin_no}/files?filepath=${encodeURIComponent(normalizedPath)}`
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

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Cafe24-Api-Version",
      });
      return res.end();
    }

    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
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
          `<!doctype html><html lang="ko"><meta charset="utf-8" /><title>토큰 연결 완료</title><body><h3>${mallId} 토큰 연결 완료</h3><p>에디터 창을 새로고침하세요.</p></body></html>`
        );
      }
      const connected = Boolean(getMallToken(mallId));
      return sendHtml(
        res,
        200,
        `<!doctype html><html lang="ko"><meta charset="utf-8" /><title>리일박스 에디터 서버</title><body><h3>리일박스 에디터 서버 실행 중</h3><p>몰: ${mallId} / 연결 상태: ${connected ? "연결됨" : "미연결"}</p></body></html>`
      );
    }

    if (req.method === "GET" && pathname === "/health") {
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "GET" && pathname === "/auth/start") {
      const mallId = query.get("mall_id") || query.get("mallId") || "ecudemo414557";
      const scope =
        query.get("scope") ||
        "mall.read_application,mall.write_application,mall.read_design,mall.write_design";

      const authUrl =
        `https://${mallId}.cafe24api.com/api/v2/oauth/authorize` +
        `?response_type=code` +
        `&client_id=${encodeURIComponent(CLIENT_ID)}` +
        `&state=${encodeURIComponent(mallId)}` +
        `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
        `&scope=${encodeURIComponent(scope)}`;

      res.writeHead(302, { Location: authUrl });
      return res.end();
    }

    if (req.method === "GET" && pathname === "/auth/callback") {
      const code = query.get("code");
      const mallId = query.get("mall_id") || query.get("state") || "ecudemo414557";
      if (!code) {
        return sendHtml(res, 400, "<h3>인증 코드(code)가 없습니다.</h3>");
      }
      await exchangeCodeForToken(mallId, String(code));
      return sendHtml(
        res,
        200,
        `<!doctype html><html lang="ko"><meta charset="utf-8" /><title>토큰 연결 완료</title><body><h3>${mallId} 카페24 토큰 연결 완료</h3><p>에디터 창으로 돌아가 새로고침하세요.</p></body></html>`
      );
    }

    if (req.method === "POST" && pathname === "/api/auth/token") {
      const body = await readBody(req);
      const mallId = body.mallId || body.mall_id || "ecudemo414557";
      const accessToken = String(body.accessToken || body.access_token || "").trim();
      const refreshToken = String(body.refreshToken || body.refresh_token || "").trim();
      if (!accessToken) {
        return sendJson(res, 400, { ok: false, error: "accessToken이 필요합니다." });
      }
      tokenStore.set(mallId, {
        accessToken,
        refreshToken,
        updatedAt: new Date().toISOString(),
      });
      return sendJson(res, 200, { ok: true, connected: true, mallId });
    }

    if (req.method === "GET" && pathname === "/api/auth/status") {
      const mallId = query.get("mall_id") || query.get("mallId") || "ecudemo414557";
      return sendJson(res, 200, {
        ok: true,
        connected: Boolean(getMallToken(mallId)),
        mallId,
      });
    }

    if (req.method === "GET" && pathname === "/api/markup/section") {
      const mallId = query.get("mall_id") || query.get("mallId") || "ecudemo414557";
      const pageKey = query.get("pageKey") || query.get("filePath") || "img.html";
      const sectionId = query.get("sectionId") || "img-section-1";
      const key = `${mallId}:${pageKey}:${sectionId}`;
      return sendJson(res, 200, {
        ok: true,
        section: sectionsStore.get(key) || null,
      });
    }

    if (req.method === "POST" && pathname === "/api/markup/section") {
      const body = await readBody(req);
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

      return sendJson(res, 200, {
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
    }

    return sendJson(res, 404, { ok: false, error: "Not Found" });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: err && err.message ? err.message : "Internal Server Error",
    });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server listening on 0.0.0.0:${PORT}`);
});
