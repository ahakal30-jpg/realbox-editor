const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 8080;
const PUBLIC_BASE_URL = (
  process.env.PUBLIC_BASE_URL ||
  "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app"
).replace(/\/+$/, "");

app.use((req, res, next) => {
  const origin = req.headers.origin || "";
  const allowedOrigins = new Set(["https://api.d-j.co.kr"]);
  const isAllowed =
    allowedOrigins.has(origin) ||
    /^https:\/\/[a-z0-9-]+\.cafe24\.com$/i.test(origin);

  if (isAllowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }

  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-mall-id, x-group-id");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true }));

const DATA_ROOT = path.join(__dirname, "data");
const UPLOAD_ROOT = path.join(__dirname, "uploads");
const TMP_ROOT = path.join(UPLOAD_ROOT, "_tmp");

fs.mkdirSync(DATA_ROOT, { recursive: true });
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
fs.mkdirSync(TMP_ROOT, { recursive: true });

function sanitizeSegment(value, fallback = "default") {
  const cleaned = String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || fallback;
}

function sanitizeFileName(fileName) {
  const raw = String(fileName || "").trim();
  const ext = path.extname(raw).toLowerCase();
  const base = path
    .basename(raw, ext)
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 60);
  const safeExt = /^\.[a-z0-9]{1,8}$/i.test(ext) ? ext : ".jpg";
  return base ? `${base}${safeExt}` : "";
}

function sendUploadedFile(res, segments) {
  const safeSegments = segments
    .map((seg, idx) =>
      idx === segments.length - 1
        ? sanitizeFileName(decodeURIComponent(seg || ""))
        : sanitizeSegment(decodeURIComponent(seg || ""), "")
    )
    .filter(Boolean);

  if (safeSegments.length < 2) {
    return res.status(404).json({ ok: false, error: "File not found" });
  }

  const rootResolved = path.resolve(UPLOAD_ROOT);
  const fullPath = path.resolve(rootResolved, ...safeSegments);

  if (!fullPath.startsWith(rootResolved + path.sep)) {
    return res.status(403).json({ ok: false, error: "Forbidden" });
  }

  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    return res.status(404).json({ ok: false, error: "File not found" });
  }

  return res.sendFile(fullPath);
}

app.use("/uploads", express.static(UPLOAD_ROOT));

const storage = multer.diskStorage({
  destination(req, file, cb) {
    fs.mkdirSync(TMP_ROOT, { recursive: true });
    cb(null, TMP_ROOT);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".jpg";
    const base = path
      .basename(file.originalname || "image", ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 40);
    const safeExt = /^\.[a-z0-9]{1,8}$/i.test(ext) ? ext : ".jpg";
    cb(null, `${Date.now()}_${base || "img"}${safeExt}`);
  }
});

const upload = multer({ storage });

function runUploadAny(req, res, next) {
  upload.any()(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        ok: false,
        error: err.message || "파일 업로드 처리 중 오류가 발생했습니다."
      });
    }
    next();
  });
}

function handleUpload(req, res) {
  const uploadedFile =
    req.file ||
    (Array.isArray(req.files) && req.files.length > 0 ? req.files[0] : null);

  if (!uploadedFile) {
    return res.status(400).json({ ok: false, error: "업로드할 파일이 없습니다." });
  }

  const mallId = sanitizeSegment(
    req.headers["x-mall-id"] || req.query?.mall_id || req.body?.mall_id,
    "common"
  );
  const groupId = sanitizeSegment(
    req.headers["x-group-id"] || req.query?.group_id || req.body?.group_id,
    "default"
  );

  const tempUrl = `${PUBLIC_BASE_URL}/uploads/_tmp/${uploadedFile.filename}`;

  return res.status(200).json({
    ok: true,
    url: tempUrl,
    imageUrl: tempUrl,
    tempUrl,
    fileName: uploadedFile.filename,
    mall_id: mallId,
    group_id: groupId
  });
}

function extractSafeFileName(item) {
  const candidates = [
    item?.fileName,
    item?.imageUrl,
    item?.url,
    item?.tempUrl
  ].filter(Boolean);

  for (const raw of candidates) {
    const str = String(raw).split("?")[0].split("#")[0];
    const lastPart = str.includes("/") ? str.slice(str.lastIndexOf("/") + 1) : str;
    const cleaned = sanitizeFileName(lastPart);
    if (cleaned) return cleaned;
  }
  return "";
}

function commitItemToAccountFolder(item, safeMall, safeGroup) {
  if (!item || typeof item !== "object") return item;
  const fileName = extractSafeFileName(item);
  if (!fileName) return item;

  const tmpFile = path.join(TMP_ROOT, fileName);
  const accountDir = path.join(UPLOAD_ROOT, safeMall, safeGroup);
  const accountFile = path.join(accountDir, fileName);

  fs.mkdirSync(accountDir, { recursive: true });

  if (fs.existsSync(tmpFile)) {
    fs.copyFileSync(tmpFile, accountFile);
    try {
      fs.unlinkSync(tmpFile);
    } catch (_) {}
  }

  const finalUrl = `${PUBLIC_BASE_URL}/${safeMall}/${safeGroup}/${fileName}`;
  return {
    ...item,
    fileName,
    imageUrl: finalUrl,
    url: finalUrl
  };
}

function getBannerStorePath(mallId, groupId) {
  const safeMall = sanitizeSegment(mallId, "common");
  const safeGroup = sanitizeSegment(groupId, "dbj_banner_01");
  const mallDir = path.join(DATA_ROOT, safeMall);
  fs.mkdirSync(mallDir, { recursive: true });
  return path.join(mallDir, `${safeGroup}.json`);
}

app.post("/api/upload", runUploadAny, handleUpload);
app.post("/api/upload/image", runUploadAny, handleUpload);

app.post("/api/banners/save", (req, res) => {
  const mallId = req.body?.mall_id || req.query?.mall_id;
  const groupId = req.body?.group_id || req.query?.group_id || "dbj_banner_01";
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

  if (!mallId) {
    return res.status(400).json({ ok: false, error: "mall_id가 필요합니다." });
  }

  const safeMall = sanitizeSegment(mallId, "common");
  const safeGroup = sanitizeSegment(groupId, "dbj_banner_01");
  const committedItems = rawItems.map((it) =>
    commitItemToAccountFolder(it, safeMall, safeGroup)
  );

  const storePath = getBannerStorePath(safeMall, safeGroup);
  const record = {
    mall_id: safeMall,
    group_id: safeGroup,
    updatedAt: new Date().toISOString(),
    items: committedItems
  };

  fs.writeFileSync(storePath, JSON.stringify(record, null, 2), "utf8");
  return res.status(200).json({ ok: true, items: committedItems, data: record });
});

app.get("/api/banners", (req, res) => {
  const mallId = req.query?.mall_id;
  const groupId = req.query?.group_id || "dbj_banner_01";

  if (!mallId) {
    return res.status(400).json({ ok: false, error: "mall_id가 필요합니다." });
  }

  const storePath = getBannerStorePath(mallId, groupId);
  if (!fs.existsSync(storePath)) {
    return res.status(200).json({ ok: true, mall_id: String(mallId), group_id: String(groupId), items: [] });
  }

  const parsed = JSON.parse(fs.readFileSync(storePath, "utf8"));
  return res.status(200).json({ ok: true, ...parsed });
});

app.get("/api/banners/:mallId/:groupId", (req, res) => {
  const { mallId, groupId } = req.params;
  const storePath = getBannerStorePath(mallId, groupId);
  if (!fs.existsSync(storePath)) {
    return res.status(200).json({ ok: true, mall_id: mallId, group_id: groupId, items: [] });
  }

  const parsed = JSON.parse(fs.readFileSync(storePath, "utf8"));
  return res.status(200).json({ ok: true, ...parsed });
});

app.get("/health", (req, res) => {
  res.status(200).json({ ok: true });
});

app.get("/:mallId/:folder/:fileName", (req, res) => {
  return sendUploadedFile(res, [
    req.params.mallId,
    req.params.folder,
    req.params.fileName
  ]);
});

app.get("/:mallId/:folder1/:folder2/:fileName", (req, res) => {
  return sendUploadedFile(res, [
    req.params.mallId,
    req.params.folder1,
    req.params.folder2,
    req.params.fileName
  ]);
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ ok: false, error: err.message || "Internal Server Error" });
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
