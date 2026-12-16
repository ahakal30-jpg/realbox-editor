import express from "express";
import cors from "cors";
import fs from "node:fs/promises";
import path from "node:path";

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const CLIENT_ID = process.env.CAFE24_CLIENT_ID;
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET;
const REDIRECT_URI = process.env.CAFE24_REDIRECT_URI;
const API_VERSION = process.env.CAFE24_API_VERSION || "2026-12-01";

const DATA_DIR = process.env.DATA_DIR || "/tmp/reelbox-data";
const TOKENS_FILE = path.join(DATA_DIR, "tokens.json");
const DRAFTS_FILE = path.join(DATA_DIR, "drafts.json");

async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, data) {
  await ensureDataDir();
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
}

async function getTokenRecord(mallId) {
  const tokens = await readJson(TOKENS_FILE, {});
  return tokens[mallId] || null;
}

async function saveTokenRecord(mallId, tokenPayload) {
  const tokens = await readJson(TOKENS_FILE, {});
  tokens[mallId] = {
    ...tokenPayload,
    updatedAt: new Date().toISOString(),
  };
  await writeJson(TOKENS_FILE, tokens);
  return tokens[mallId];
}

async function saveDraft(entry) {
  const drafts = await readJson(DRAFTS_FILE, {});
  const key = `${entry.mallId}:${entry.skinNo}:${entry.filePath}`;
  drafts[key] = {
    ...entry,
    updatedAt: new Date().toISOString(),
  };
  await writeJson(DRAFTS_FILE, drafts);
  return drafts[key];
}

function resolveMallIdFromQuery(query) {
  if (query?.mall_id) return String(query.mall_id).trim();
  if (query?.iss) {
    try {
      const host = new URL(String(query.iss)).hostname;
      return host.split(".")[0];
    } catch {
      // ignore invalid url
    }
  }
  return "ecudemo414557";
}

async function requestCafe24Token(mallId, paramsObj) {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    throw new Error("Missing CAFE24_CLIENT_ID or CAFE24_CLIENT_SECRET");
  }

  const tokenUrl = `https://${mallId}.cafe24api.com/api/v2/oauth/token`;
  const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
  const body = new URLSearchParams(paramsObj);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(tokenUrl, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
      signal: controller.signal,
    });

    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }

    if (!res.ok) {
      const err = new Error(`Cafe24 token API ${res.status}`);
      err.status = res.status;
      err.details = json;
      throw err;
    }

    return json;
  } finally {
    clearTimeout(timeout);
  }
}

async function getValidAccessToken(mallId) {
  const record = await getTokenRecord(mallId);
  if (!record?.access_token) return null;

  const expiresAt = record.expires_at ? Date.parse(record.expires_at) : 0;
  const isExpiringSoon = expiresAt > 0 && expiresAt - Date.now() < 5 * 60 * 1000;

  if (!isExpiringSoon) {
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

async function overwriteCafe24SkinFile({ mallId, skinNo, filePath, newSrc, accessToken }) {
  const cleanSkinNo = String(skinNo || "skin-skin1").replace(/^skin-/, "");
  const getUrl = `https://${mallId}.cafe24api.com/api/v2/admin/themes/${cleanSkinNo}/files?file_path=${encodeURIComponent(
    filePath || "img.html"
  )}`;

  const getRes = await fetch(getUrl, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Cafe24-Api-Version": API_VERSION,
      "Content-Type": "application/json",
    },
  });

  const getData = await getRes.json().catch(() => ({}));
  if (!getRes.ok) {
    const err = new Error(`Cafe24 skin GET failed (${getRes.status})`);
    err.status = getRes.status;
    err.details = getData;
    throw err;
  }

  const originalContent =
    getData?.file?.content ??
    getData?.files?.[0]?.content ??
    "";

  const updatedContent = originalContent
    ? originalContent
        .replace(/(<img\b[^>]*\bsrc=")([^"]*)(")/gi, `$1${newSrc}$3`)
        .replace(/(<img\b[^>]*\bdata-src=")([^"]*)(")/gi, `$1${newSrc}$3`)
    : `<img src="${newSrc}" data-src="${newSrc}" alt="수정 대상 이미지">`;

  const putUrl = `https://${mallId}.cafe24api.com/api/v2/admin/themes/${cleanSkinNo}/files`;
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
        file_path: filePath || "img.html",
        content: updatedContent,
      },
    }),
  });

  const putData = await putRes.json().catch(() => ({}));
  if (!putRes.ok) {
    const err = new Error(`Cafe24 skin PUT failed (${putRes.status})`);
    err.status = putRes.status;
    err.details = putData;
    throw err;
  }

  return { updatedContent, apiResponse: putData };
}

app.get("/", (req, res) => {
  res.json({
    ok: true,
    service: "reelbox-editor-server",
    endpoints: ["/auth/callback", "/api/banner/overwrite"],
  });
});

app.get("/auth/callback", async (req, res) => {
  const mallId = resolveMallIdFromQuery(req.query);
  const code = req.query?.code ? String(req.query.code) : "";

  if (!code) {
    return res.status(400).json({ ok: false, error: "missing_code", mallId });
  }

  try {
    const tokenData = await requestCafe24Token(mallId, {
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
    });

    await saveTokenRecord(mallId, tokenData);

    return res.json({
      ok: true,
      mallId,
      connected: true,
      expires_at: tokenData.expires_at,
    });
  } catch (err) {
    console.error("OAuth callback error:", err, err?.cause, err?.details);
    return res.status(err.status || 500).json({
      ok: false,
      mallId,
      error: err.message || String(err),
      cause: err?.cause ? String(err.cause) : undefined,
      details: err?.details,
    });
  }
});

app.post("/api/banner/overwrite", async (req, res) => {
  const {
    mallId = "ecudemo414557",
    skinNo = "skin-skin1",
    filePath = "img.html",
    oldSrc = "",
    newSrc = "",
  } = req.body || {};

  if (!newSrc) {
    return res.status(400).json({ ok: false, error: "missing_newSrc" });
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
      return res.json({
        ok: true,
        saved: true,
        accountApplied: false,
        mallId,
        skinNo,
        resolvedSkinNo: skinNo,
        filePath,
        oldSrc,
        newSrc,
        registeredImageUrl: newSrc,
        updatedImgTag,
        updatedHtml,
        message:
          "서버에 저장 완료. 카페24 계정 스킨 반영을 위해 /auth/callback 토큰을 연결하세요.",
      });
    }

    const skinResult = await overwriteCafe24SkinFile({
      mallId,
      skinNo,
      filePath,
      newSrc,
      accessToken,
    });

    return res.json({
      ok: true,
      saved: true,
      accountApplied: true,
      mallId,
      skinNo,
      resolvedSkinNo: skinNo,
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
    console.error("Skin overwrite error:", err, err?.details);
    return res.status(err.status || 500).json({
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
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
