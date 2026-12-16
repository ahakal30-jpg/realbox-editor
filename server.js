const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 3000);
const CLIENT_ID = process.env.CAFE24_CLIENT_ID || "fDU6TYLkd6VQpPhtQ2hXZH";
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || "";
const REDIRECT_URI =
  process.env.CAFE24_REDIRECT_URI ||
  "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app/auth/callback";
const API_VERSION = process.env.CAFE24_API_VERSION || "2026-12-01";
const OAUTH_SCOPE =
  process.env.CAFE24_OAUTH_SCOPE || "mall.read_application,mall.write_application,mall.read_design,mall.write_design";

const DATA_DIR = process.env.DATA_DIR || "/tmp/reelbox-data";
const TOKENS_FILE = path.join(DATA_DIR, "tokens.json");
const SECTIONS_FILE = path.join(DATA_DIR, "markup-sections.json");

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

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function processSectionHtml({ html, markup, oldSrc, newSrc, alt }) {
  const safeNew = String(newSrc || "").trim();
  const safeOld = String(oldSrc || "").trim();
  const rawHtml = String(html ?? markup ?? "").trim();

  if (!rawHtml) {
    if (!safeNew) return "";
    const altAttr = alt
      ? `\n  alt="${String(alt).replace(/"/g, "&quot;")}"`
      : `\n  alt="수정 대상 이미지"`;
    return `<img\n  src="${safeNew}"\n  data-src="${safeNew}"${altAttr}\n>`;
  }

  let next = rawHtml;
  if (safeOld && safeNew) {
    next = next.replace(new RegExp(escapeRegExp(safeOld), "g"), safeNew);
  }
  if (safeNew) {
    next = next
      .replace(/(<img\b[^>]*\bsrc=")([^"]*)(")/gi, `$1${safeNew}$3`)
      .replace(/(<img\b[^>]*\bdata-src=")([^"]*)(")/gi, `$1${safeNew}$3`);
  }
  return next;
}

function resolveMallId(searchParams) {
  const mallIdParam = searchParams.get("mall_id");
  if (mallIdParam && mallIdParam.trim()) return mallIdParam.trim();
  const issParam = searchParams.get("iss");
  if (issParam) {
    try {
      return new URL(issParam).hostname.split(".")[0];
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

async function saveConsentSession(mallId, tokenData, existingRecord = null) {
  const map = await readJson(TOKENS_FILE, {});
  const nowIso = new Date().toISOString();
  map[mallId] = {
    ...tokenData,
    refresh_token: tokenData.refresh_token || existingRecord?.refresh_token || "",
    consentedAt: existingRecord?.consentedAt || nowIso,
    updatedAt: nowIso,
  };
  await writeJson(TOKENS_FILE, map);
  return map[mallId];
}

async function ensureAdminSession(mallId) {
  const map = await readJson(TOKENS_FILE, {});
  const record = map[mallId] || null;
  if (!record?.access_token && !record?.refresh_token) {
    return {
      authorized: false,
      consented: false,
      accessToken: null,
      expiresAt: null,
    };
  }

  const expiresAtMs = record.expires_at ? Date.parse(record.expires_at) : 0;
  const needsRefresh =
    !record.access_token || (expiresAtMs > 0 && expiresAtMs - Date.now() < 5 * 60 * 1000);

  if (needsRefresh && record.refresh_token) {
    try {
      const refreshed = await requestCafe24Token(mallId, {
        grant_type: "refresh_token",
        refresh_token: record.refresh_token,
      });
      const saved = await saveConsentSession(mallId, refreshed, record);
      return {
        authorized: true,
        consented: true,
        refreshed: true,
        accessToken: saved.access_token,
        expiresAt: saved.expires_at || null,
      };
    } catch (err) {
      console.error("Token refresh failed:", err);
    }
  }

  return {
    authorized: Boolean(record.access_token),
    consented: true,
    refreshed: false,
    accessToken: record.access_token || null,
    expiresAt: record.expires_at || null,
  };
}

async function saveMarkupSection({
  mallId,
  pageKey,
  sectionId,
  imageUrl,
  oldSrc,
  newSrc,
  html,
}) {
  const store = await readJson(SECTIONS_FILE, {});
  const safeMall = String(mallId || "ecudemo414557").trim();
  const safePage = String(pageKey || "img.html").trim();
  const safeSection = String(sectionId || "default-section").trim();

  if (!store[safeMall]) {
    store[safeMall] = { mallId: safeMall, pages: {} };
  }
  if (!store[safeMall].pages[safePage]) {
    store[safeMall].pages[safePage] = { pageKey: safePage, sections: {} };
  }

  const now = new Date().toISOString();
  const sectionRecord = {
    mallId: safeMall,
    pageKey: safePage,
    sectionId: safeSection,
    imageUrl: String(imageUrl || newSrc || "").trim(),
    oldSrc: String(oldSrc || "").trim(),
    newSrc: String(newSrc || "").trim(),
    html: String(html || ""),
    updatedAt: now,
  };

  store[safeMall].pages[safePage].sections[safeSection] = sectionRecord;
  store[safeMall].pages[safePage].updatedAt = now;
  store[safeMall].updatedAt = now;

  await writeJson(SECTIONS_FILE, store);
  return sectionRecord;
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
        service: "reelbox-section-editor-server",
        apiVersion: API_VERSION,
        dataDir: DATA_DIR,
        endpoints: [
          "/auth",
          "/auth/callback",
          "/api/auth/status",
          "/api/markup/section",
          "/api/banner/overwrite",
        ],
      });
      return;
    }

    if (req.method === "GET" && (pathname === "/auth" || pathname === "/oauth/authorize")) {
      const mallId = resolveMallId(parsedUrl.searchParams);
      if (!CLIENT_ID) {
        sendJson(res, 500, { ok: false, error: "missing_CAFE24_CLIENT_ID" });
        return;
      }
      const state = Buffer.from(JSON.stringify({ mallId, ts: Date.now() })).toString("base64url");
      const authorizeUrl = new URL(`https://${mallId}.cafe24api.com/api/v2/oauth/authorize`);
      authorizeUrl.searchParams.set("response_type", "code");
      authorizeUrl.searchParams.set("client_id", CLIENT_ID);
      authorizeUrl.searchParams.set("redirect_uri", REDIRECT_URI);
      authorizeUrl.searchParams.set("scope", OAUTH_SCOPE);
      authorizeUrl.searchParams.set("state", state);

      res.writeHead(302, { Location: authorizeUrl.toString() });
      res.end();
      return;
    }

    if (req.method === "GET" && pathname === "/auth/callback") {
      const mallId = resolveMallId(parsedUrl.searchParams);
      const code = parsedUrl.searchParams.get("code");
      if (!code) {
        sendJson(res, 400, { ok: false, error: "missing_code", mallId });
        return;
      }

      const existingMap = await readJson(TOKENS_FILE, {});
      const tokenData = await requestCafe24Token(mallId, {
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT_URI,
      });
      const saved = await saveConsentSession(mallId, tokenData, existingMap[mallId]);

      sendJson(res, 200, {
        ok: true,
        mallId,
        consented: true,
        connected: true,
        expires_at: saved.expires_at,
      });
      return;
    }

    if (req.method === "GET" && pathname === "/api/auth/status") {
      const mallId = resolveMallId(parsedUrl.searchParams);
      const session = await ensureAdminSession(mallId);
      sendJson(res, 200, {
        ok: true,
        mallId,
        consented: session.consented,
        connected: session.authorized,
        refreshed: Boolean(session.refreshed),
        expires_at: session.expiresAt,
      });
      return;
    }

    if (req.method === "GET" && pathname === "/api/markup/section") {
      const mallId = resolveMallId(parsedUrl.searchParams);
      const pageKey =
        parsedUrl.searchParams.get("pageKey") ||
        parsedUrl.searchParams.get("filePath") ||
        "img.html";
      const sectionId = parsedUrl.searchParams.get("sectionId");
      const store = await readJson(SECTIONS_FILE, {});
      const pageObj = store?.[mallId]?.pages?.[pageKey] || { pageKey, sections: {} };

      if (sectionId) {
        sendJson(res, 200, {
          ok: true,
          mallId,
          pageKey,
          sectionId,
          section: pageObj.sections?.[sectionId] || null,
        });
        return;
      }

      sendJson(res, 200, {
        ok: true,
        mallId,
        pageKey,
        sections: pageObj.sections || {},
      });
      return;
    }

    if (
      req.method === "POST" &&
      (pathname === "/api/markup/section" || pathname === "/api/banner/overwrite")
    ) {
      const body = await readBody(req);
      const {
        mallId = "ecudemo414557",
        pageKey = "",
        filePath = "img.html",
        sectionId = "default-section",
        imageUrl = "",
        oldSrc = "",
        newSrc = "",
        html = "",
        markup = "",
        alt = "",
      } = body || {};

      const resolvedSrc = String(newSrc || imageUrl || "").trim();
      const updatedHtml = processSectionHtml({
        html,
        markup,
        oldSrc,
        newSrc: resolvedSrc,
        alt,
      });

      if (!updatedHtml) {
        sendJson(res, 400, { ok: false, error: "empty_section_html" });
        return;
      }

      const session = await ensureAdminSession(mallId);
      const resolvedPageKey = String(pageKey || filePath || "img.html").trim();
      const savedSection = await saveMarkupSection({
        mallId,
        pageKey: resolvedPageKey,
        sectionId,
        imageUrl: resolvedSrc,
        oldSrc,
        newSrc: resolvedSrc,
        html: updatedHtml,
      });

      sendJson(res, 200, {
        ok: true,
        saved: true,
        consented: session.consented,
        adminSessionActive: session.authorized,
        expires_at: session.expiresAt,
        mallId,
        pageKey: resolvedPageKey,
        sectionId: savedSection.sectionId,
        imageUrl: resolvedSrc,
        updatedHtml,
        section: savedSection,
      });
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
