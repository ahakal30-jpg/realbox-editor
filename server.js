import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { URL } from "node:url";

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
      if (raw.length > 2 * 1024 * 1024) {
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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: formBody.toString(),
      signal: controller.signal,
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
  } finally {
    clearTimeout(timer);
  }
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
  const key = `${entry.mallId}:${entry.skinNo}:${entry.filePath}`;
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

async function overwriteCafe24SkinFile({ mallId, skinNo, filePath, newSrc, accessToken }) {
  const cleanSkinNo = String(skinNo || "skin-skin1").replace(/^skin-/, "");
  const targetFile = filePath || "img.html";

  const getUrl = `https://${mallId}.cafe24api.com/api/v2/admin/themes/${cleanSkinNo}/files?file_path=${encodeURIComponent(
    targetFile
  )}`;

  const getRes = await fetch(getUrl, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "X-Cafe24-Api-Version": API_VERSION,
      "Content-Type": "application/json",
    },
