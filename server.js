const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 3000);
const CLIENT_ID = process.env.CAFE24_CLIENT_ID || "";
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || "";
const REDIRECT_URI =
  process.env.CAFE24_REDIRECT_URI ||
  "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app/auth/callback";
const API_VERSION = process.env.CAFE24_API_VERSION || "2026-12-01";

const DATA_DIR = process.env.DATA_DIR || "/tmp/reelbox-data";
const TOKENS_FILE = path.join(DATA_DIR, "tokens.json");
const DRAFTS_FILE = path.join(DATA_DIR, "drafts.json");

process.on("uncaughtException", (err) => {
  console.error("uncaughtException:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("unhandledRejection:", reason);
});

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  });
  res.end(JSON.stringify(payload, null, 2));
}

async function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function resolveMallId(searchParams) {
  const mallIdParam = searchParams.get("mall_id");
  if (mallIdParam && mallIdParam.trim()) {
    return mallIdParam.trim();
  }
  const issParam = searchParams.get("iss");
  if (issParam) {
    try {
      const host = new URL(issParam).hostname;
      return host.split(".")[0];
    } catch {
      // ignore
    }
  }
  return "ecudemo414557";
}

async function requestCafe24Token(mallId, paramsObj) {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    const err = new Error("Missing CAFE24_CLIENT_ID or CAFE24_CLIENT_SECRET");
    err.status = 500;
    throw err;
  }

  const tokenUrl = `https://${mallId}.cafe24api.com/api/v2/oauth/token`;
  const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
  const formBody = new URLSearchParams(paramsObj);

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: formBody.toString(),
  });

  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }

  if (!response.ok) {
    const err = new Error(`Cafe24 token request failed (${response.status})`);
    err.status = response.status;
    err.details = parsed;
    throw err;
  }

  return parsed;
}

async function getTokenRecord(mallId) {
  const map = await readJson(TOKENS_FILE, {});
  return map[mallId] || null;
}

async function saveTokenRecord(mallId, tokenData) {
  const map = await readJson(TOKENS_FILE, {});
  map[mallId] = {
    ...tokenData,
    updatedAt: new Date().toISOString(),
  };
  await writeJson(TOKENS_FILE, map);
  return map[mallId];
}

async function saveDraft(entry) {
  const map = await readJson(DRAFTS_FILE, {});
  const key = `${entry.mallId}:${entry.skinNo || "auto"}:${entry.filePath || "img.html"}`;
  map[key] = {
    ...entry,
    updatedAt: new Date().toISOString(),
  };
  await writeJson(DRAFTS_FILE, map);
  return map[key];
}

async function getValidAccessToken(mallId) {
  const record = await getTokenRecord(mallId);
  if (!record?.access_token) return null;

  const expiresAt = record.expires_at ? Date.parse(record.expires_at) : 0;
  const expiringSoon = expiresAt > 0 && expiresAt - Date.now() < 5 * 60 * 1000;

  if (!expiringSoon) {
    return record.access_token;
  }

  if (record.refresh_token) {
    const refreshed = await requestCafe24Token(mallId, {
      grant_type: "refresh_token",
      refresh_token: record.refresh_token,
    });
    const saved = await saveTokenRecord(mallId, refreshed);
    return saved.access_token;
  }

  return record.access_token;
}

async function resolveThemeNumbers(mallId, preferredSkinNo, accessToken) {
  const candidates = [];
  if (preferredSkinNo) {
    const cleaned = String(preferredSkinNo).replace(/^skin-/, "").trim();
    if (/^\d+$/.test(cleaned)) candidates.push(cleaned);
  }

  try {
    const res = await fetch(`https://${mallId}.cafe24api.com/api/v2/admin/themes?shop_no=1`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Cafe24-Api-Version": API_VERSION,
        "Content-Type": "application/json",
      },
    });
    const data = await res.json().catch(() => ({}));
    const themes = Array.isArray(data?.themes) ? data.themes : [];
    themes.sort((a, b) => Number(Boolean(b?.is_default || b?.default)) - Number(Boolean(a?.is_default || a?.default)));
    for (const t of themes) {
      const no = String(t?.skin_no ?? "").replace(/^skin-/, "").trim();
      if (no && !candidates.includes(no)) candidates.push(no);
    }
  } catch {
    // ignore and fallback
  }

  for (const fallbackNo of ["1", "2"]) {
    if (!candidates.includes(fallbackNo)) candidates.push(fallbackNo);
  }
  return candidates;
}

function replaceImageSrcInHtml(content, newSrc, oldSrc) {
  let next = String(content || "");
  if (!next.trim()) {
    return `<img src="${newSrc}" data-src="${newSrc}" alt="수정 대상 이미지">`;
  }
  if (oldSrc && String(oldSrc).trim()) {
    const escaped = String(oldSrc).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    next = next.replace(new RegExp(escaped, "g"), newSrc);
  }
  next = next
    .replace(/(<img\b[^>]*\bsrc=")([^"]*)(")/gi, `$1${newSrc}$3`)
    .replace(/(<img\b[^>]*\bdata-src=")([^"]*)(")/gi, `$1${newSrc}$3`);
  return next;
}

async function overwriteCafe24SkinFile({ mallId, skinNo, filePath, oldSrc, newSrc, accessToken }) {
  const targetFile = String(filePath || "img.html").replace(/^\/+/, "");
  const themeCandidates = await resolveThemeNumbers(mallId, skinNo, accessToken);
  let lastError = null;

  for (const cleanSkinNo of themeCandidates) {
    const pagesUrl = `https://${mallId}.cafe24api.com/api/v2/admin/themes/${cleanSkinNo}/pages?shop_no=1&path=${encodeURIComponent(
      targetFile
    )}`;

    const getRes = await fetch(pagesUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Cafe24-Api-Version": API_VERSION,
        "Content-Type": "application/json",
      },
    });

    const getData = await getRes.json().catch(() => ({}));
    if (!getRes.ok) {
      lastError = new Error(`Cafe24 skin pages GET failed (${getRes.status}) on skin ${cleanSkinNo}`);
      lastError.status = getRes.status;
      lastError.details = getData;
      continue;
    }

    const pageObj = Array.isArray(getData?.pages)
      ? getData.pages[0]
      : getData?.page || getData?.pages || {};
    const currentContent = pageObj?.content ?? "";
    const updatedContent = replaceImageSrcInHtml(currentContent, newSrc, oldSrc);

    const putUrl = `https://${mallId}.cafe24api.com/api/v2/admin/themes/${cleanSkinNo}/pages`;
    const putRes = await fetch(putUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Cafe24-Api-Version": API_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        shop_no: 1,
        request: {
          path: targetFile,
          content: updatedContent,
        },
      }),
    });

    const putData = await putRes.json().catch(() => ({}));
    if (!putRes.ok) {
      lastError = new Error(`Cafe24 skin pages PUT failed (${putRes.status}) on skin ${cleanSkinNo}`);
      lastError.status = putRes.status;
      lastError.details = putData;
      continue;
    }

    return {
      resolvedSkinNo: cleanSkinNo,
      updatedContent,
      apiResponse: putData,
    };
  }

  throw lastError || new Error("No matching Cafe24 theme page could be updated");
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      });
      res.end();
      return;
    }

    const parsedUrl = new URL(
      req.url || "/",
      `https://${req.headers.host || "extraordinary-enthusiasm-production-2f35bdc8.up.railway.app"}`
    );
    const pathname = parsedUrl.pathname;

    if (req.method === "GET" && pathname === "/") {
      sendJson(res, 200, {
        ok: true,
        service: "reelbox-editor-server",
        endpoints: ["/auth/callback", "/api/banner/overwrite"],
      });
      return;
    }

    if (req.method === "GET" && pathname === "/auth/callback") {
      const mallId = resolveMallId(parsedUrl.searchParams);
      const code = parsedUrl.searchParams.get("code");

      if (!code) {
        sendJson(res, 400, { ok: false, error: "missing_code", mallId });
        return;
      }

      try {
        const tokenData = await requestCafe24Token(mallId, {
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI,
        });

        await saveTokenRecord(mallId, tokenData);

        sendJson(res, 200, {
          ok: true,
          mallId,
          connected: true,
          expires_at: tokenData.expires_at,
        });
      } catch (err) {
        console.error("OAuth callback failed:", err, err?.cause, err?.details);
        sendJson(res, err.status || 500, {
          ok: false,
          mallId,
          error: err.message || String(err),
          cause: err?.cause ? String(err.cause) : undefined,
          details: err?.details,
        });
      }
      return;
    }

    if (req.method === "POST" && pathname === "/api/banner/overwrite") {
      const body = await readBody(req);
      const {
        mallId = "ecudemo414557",
        skinNo = "",
        filePath = "img.html",
        oldSrc = "",
        newSrc = "",
      } = body || {};

      if (!newSrc) {
        sendJson(res, 400, { ok: false, error: "missing_newSrc" });
        return;
      }

      const updatedImgTag = `<img src="${newSrc}">`;
      const updatedHtml = `<img\n  src="${newSrc}"\n  data-src="${newSrc}"\n  alt="수정 대상 이미지"\n>`;

      await saveDraft({
        mallId,
        skinNo,
        filePath,
        oldSrc,
        newSrc,
        updatedImgTag,
        updatedHtml,
      });

      try {
        const accessToken = await getValidAccessToken(mallId);
        if (!accessToken) {
          sendJson(res, 200, {
            ok: true,
            saved: true,
            accountApplied: false,
            mallId,
            skinNo,
            filePath,
            oldSrc,
            newSrc,
            registeredImageUrl: newSrc,
            updatedImgTag,
            updatedHtml,
            message:
              "서버에 저장 완료. 카페24 계정 스킨 반영을 위해 /auth/callback 토큰을 한 번 더 연결하세요.",
          });
          return;
        }

        const skinResult = await overwriteCafe24SkinFile({
          mallId,
          skinNo,
          filePath,
          oldSrc,
          newSrc,
          accessToken,
        });

        sendJson(res, 200, {
          ok: true,
          saved: true,
          accountApplied: true,
          mallId,
          skinNo,
          resolvedSkinNo: skinResult.resolvedSkinNo,
          filePath,
          oldSrc,
          newSrc,
          registeredImageUrl: newSrc,
          updatedImgTag,
          updatedHtml,
          skinResult,
          message: "서버 저장 및 카페24 계정 스킨 반영 완료.",
        });
      } catch (err) {
        console.error("Skin overwrite failed:", err, err?.details);
        sendJson(res, err.status || 500, {
          ok: false,
          saved: true,
          accountApplied: false,
          mallId,
          skinNo,
          filePath,
          newSrc,
          error: err.message || String(err),
          details: err?.details,
        });
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: "not_found", path: pathname });
  } catch (err) {
    console.error("Unhandled request error:", err);
    sendJson(res, 500, { ok: false, error: err.message || String(err) });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server listening on http://0.0.0.0:${PORT}`);
});
