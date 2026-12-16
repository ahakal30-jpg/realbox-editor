const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || "/tmp/reelbox-data";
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

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function updateMarkup({ markup, oldSrc, newSrc }) {
  const safeOld = String(oldSrc || "").trim();
  const safeNew = String(newSrc || "").trim();
  const defaultImg = `<img\n  src="${safeNew}"\n  data-src="${safeNew}"\n  alt="수정 대상 이미지"\n>`;

  if (!markup || !String(markup).trim()) {
    return defaultImg;
  }

  let next = String(markup);

  if (safeOld) {
    const oldPattern = new RegExp(escapeRegExp(safeOld), "g");
    next = next.replace(oldPattern, safeNew);
  }

  next = next
    .replace(/(<img\b[^>]*\bsrc=")([^"]*)(")/gi, `$1${safeNew}$3`)
    .replace(/(<img\b[^>]*\bdata-src=")([^"]*)(")/gi, `$1${safeNew}$3`);

  return next;
}

async function saveDraft(entry) {
  const map = await readJson(DRAFTS_FILE, {});
  const key = `${entry.mallId || "default"}:${entry.filePath || "img.html"}`;
  map[key] = {
    ...entry,
    updatedAt: new Date().toISOString(),
  };
  await writeJson(DRAFTS_FILE, map);
  return map[key];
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
        service: "reelbox-markup-editor",
        mode: "markup-only",
        endpoints: ["/api/banner/overwrite", "/api/draft"],
      });
      return;
    }

    if (req.method === "GET" && pathname === "/api/draft") {
      const mallId = parsedUrl.searchParams.get("mallId") || "default";
      const filePath = parsedUrl.searchParams.get("filePath") || "img.html";
      const map = await readJson(DRAFTS_FILE, {});
      const draft = map[`${mallId}:${filePath}`] || null;
      sendJson(res, 200, { ok: true, draft });
      return;
    }

    if (req.method === "POST" && pathname === "/api/banner/overwrite") {
      const body = await readBody(req);
      const {
        mallId = "ecudemo414557",
        filePath = "img.html",
        oldSrc = "",
        newSrc = "",
        html = "",
        markup = "",
      } = body || {};

      if (!newSrc || !String(newSrc).trim()) {
        sendJson(res, 400, { ok: false, error: "missing_newSrc" });
        return;
      }

      const cleanNewSrc = String(newSrc).trim();
      const sourceMarkup = html || markup || "";
      const updatedHtml = updateMarkup({
        markup: sourceMarkup,
        oldSrc,
        newSrc: cleanNewSrc,
      });
      const updatedImgTag = `<img src="${cleanNewSrc}">`;

      const savedRecord = await saveDraft({
        mallId,
        filePath,
        oldSrc,
        newSrc: cleanNewSrc,
        updatedImgTag,
        updatedHtml,
      });

      sendJson(res, 200, {
        ok: true,
        saved: true,
        markupUpdated: true,
        mallId,
        filePath,
        oldSrc,
        newSrc: cleanNewSrc,
        registeredImageUrl: cleanNewSrc,
        updatedImgTag,
        updatedHtml,
        draft: savedRecord,
        message: "스킨 번호 호출 없이 마크업 소스 수정 및 저장 완료.",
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
  console.log(`Markup editor server listening on http://0.0.0.0:${PORT}`);
});
