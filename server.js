const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const EDITOR_HTML = path.join(__dirname, "editor.html");
const UPLOAD_DIR = path.join(__dirname, "uploads");
const DATA_FILE = path.join(__dirname, "data.json");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function readDb() {
  if (!fs.existsSync(DATA_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeDb(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > 15 * 1024 * 1024) {
        reject(new Error("Payload too large"));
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
  const map = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".mp4": "video/mp4",
    ".webm": "video/webm"
  };
  return map[ext] || "application/octet-stream";
}

function buildLoaderScript(origin, mallId) {
  return `(() => {
  const baseUrl = ${JSON.stringify(origin)};
  const mallId = ${JSON.stringify(mallId)};
  const isVideo = (u) => /\\.(mp4|webm|ogg)(\\?|$)/i.test(String(u || ""));

  fetch(`${baseUrl}/api/data?mall_id=${encodeURIComponent(mallId)}&v=${Date.now()}`)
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
    .catch((err) => console.error("Realbox loader error:", err));
})();`;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || `localhost:${PORT}`}`);
    const pathname = urlObj.pathname;

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      });
      return res.end();
    }

    if (pathname === "/health") {
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/auth/callback") {
      return sendJson(res, 200, {
        ok: true,
        code: urlObj.searchParams.get("code") || null,
        state: urlObj.searchParams.get("state") || null
      });
    }

    if (pathname.startsWith("/uploads/")) {
      const filePath = path.join(UPLOAD_DIR, path.basename(pathname));
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404);
        return res.end("Not found");
      }
      res.writeHead(200, { "Content-Type": getMime(filePath) });
      return fs.createReadStream(filePath).pipe(res);
    }

    if (req.method === "GET" && (pathname === "/" || pathname === "/editor.html")) {
      if (!fs.existsSync(EDITOR_HTML)) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("editor.html not found");
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return fs.createReadStream(EDITOR_HTML).pipe(res);
    }

    if (req.method === "GET" && pathname === "/loader.js") {
      const mallId = urlObj.searchParams.get("mall_id") || "ecudemo414557";
      res.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Access-Control-Allow-Origin": "*"
      });
      return res.end(buildLoaderScript(getOrigin(req), mallId));
    }

    if (req.method === "POST" && pathname === "/api/upload") {
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const match = String(body.dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
      if (!match) return sendJson(res, 400, { ok: false, message: "Invalid file data" });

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
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const mallId = body.mall_id || "ecudemo414557";
      const group = String(body.group || "").trim();
      if (!group) return sendJson(res, 400, { ok: false, message: "Class is required" });

      const db = readDb();
      db[mallId] = db[mallId] || {};
      db[mallId][group] = {
        items: Array.isArray(body.items) ? body.items : [],
        updatedAt: Date.now()
      };
      writeDb(db);
      return sendJson(res, 200, { ok: true, mall_id: mallId, group, saved: db[mallId][group] });
    }

    if (req.method === "GET" && pathname === "/api/data") {
      const mallId = urlObj.searchParams.get("mall_id") || "ecudemo414557";
      const db = readDb();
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

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server listening on 0.0.0.0:${PORT}`);
});
