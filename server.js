const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const DEFAULT_MALL_ID = "ecudemo414557";
const DEFAULT_REDIRECT_URI =
  "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app/auth/callback";
const DEFAULT_SCOPE =
  "mall.read_application,mall.write_application,mall.read_design,mall.write_design";

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, x-mall-id, x-group-id, X-Cafe24-Mall-Id"
  );
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.use(express.json({ limit: "10mb" }));
app.use(express.static(__dirname));

const uploadDir = path.join(__dirname, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".png";
    const base = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    cb(null, `${base}${ext}`);
  },
});

const multerUpload = multer({ storage });
const runUploadAny = multerUpload.any();

const DATA_FILE = path.join(__dirname, "banners-data.json");

function sanitizeSegment(raw, fallback) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || fallback;
}

function readAllData() {
  try {
    if (!fs.existsSync(DATA_FILE)) return {};
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeAllData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}

function getMallAccessToken(mallId) {
  const safeMallId = sanitizeSegment(mallId, DEFAULT_MALL_ID);
  const envKey = `CAFE24_TOKEN_${safeMallId.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
  return process.env[envKey] || process.env.CAFE24_ACCESS_TOKEN || "";
}

function getCafe24UploadUrl(mallId) {
  const safeMallId = sanitizeSegment(mallId, DEFAULT_MALL_ID);
  if (process.env.CAFE24_UPLOAD_URL_TEMPLATE) {
    return process.env.CAFE24_UPLOAD_URL_TEMPLATE.replace(/\{mall_id\}/gi, safeMallId);
  }
  if (process.env.CAFE24_UPLOAD_URL) {
    return process.env.CAFE24_UPLOAD_URL.replace(/ecudemo414557/g, safeMallId);
  }
  return `https://${safeMallId}.cafe24api.com/api/v2/admin/products/images`;
}

async function uploadFileToCafe24Account(mallId, filePath, filename, groupId = "dbj_banner_01") {
  const accessToken = getMallAccessToken(mallId);
  const uploadUrl = getCafe24UploadUrl(mallId);
  if (!accessToken) {
    return "";
  }
  const publicBaseUrl = (
    process.env.PUBLIC_BASE_URL ||
    "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app"
  ).replace(/\/+$/, "");

  // 상품 권한(403) 없이 디자인/스킨 에디터에서 바로 쓸 수 있도록 서버 호스팅 이미지 URL 반환
  if (!uploadUrl || uploadUrl.includes("/api/v2/admin/products/")) {
    return `${publicBaseUrl}/uploads/${encodeURIComponent(filename)}`;
  }

  const fileBuffer = await fs.promises.readFile(filePath);
  const base64Image = fileBuffer.toString("base64");
  const publicUrl = `${publicBaseUrl}/uploads/${encodeURIComponent(filename)}`;

  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Cafe24-Mall-Id": mallId,
    },
    body: JSON.stringify({
      shop_no: 1,
      requests: [
        {
          image: publicUrl,
          base64: base64Image,
          filename,
          group_id: groupId,
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Cafe24 계정 업로드 실패 (${response.status}): ${errText}`);
  }

  const result = await response.json().catch(() => ({}));
  return (
    result.accountUrl ||
    result.imageUrl ||
    result.url ||
    result.images?.[0]?.url ||
    result.images?.[0]?.image ||
    ""
  );
}

function redirectToCafe24Authorize(req, res) {
  const mallId = sanitizeSegment(req.query?.mall_id, DEFAULT_MALL_ID);
  const clientId = (process.env.CAFE24_CLIENT_ID || "").trim();
  const redirectUri = (process.env.CAFE24_REDIRECT_URI || DEFAULT_REDIRECT_URI).trim();
  const scope = (process.env.CAFE24_SCOPE || DEFAULT_SCOPE).trim();

  if (!clientId) {
    return res.status(400).send("CAFE24_CLIENT_ID 환경변수가 설정되지 않았습니다.");
  }

  const authUrl =
    `https://${mallId}.cafe24api.com/api/v2/oauth/authorize` +
    `?response_type=code` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&state=${encodeURIComponent(mallId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&scope=${encodeURIComponent(scope)}`;

  return res.redirect(authUrl);
}

app.get("/", (req, res) => {
  return redirectToCafe24Authorize(req, res);
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, status: "running" });
});

app.get("/auth/start", (req, res) => {
  return redirectToCafe24Authorize(req, res);
});

app.get("/auth/callback", async (req, res) => {
  const code = String(req.query?.code || "").trim();
  const mallId = sanitizeSegment(req.query?.state || req.query?.mall_id, DEFAULT_MALL_ID);
  const clientId = (process.env.CAFE24_CLIENT_ID || "").trim();
  const clientSecret = (process.env.CAFE24_CLIENT_SECRET || "").trim();
  const redirectUri = (process.env.CAFE24_REDIRECT_URI || DEFAULT_REDIRECT_URI).trim();

  if (!code) {
    return res.status(400).send("인증 코드(code)가 없습니다.");
  }
  if (!clientId || !clientSecret) {
    return res.status(400).send("CAFE24_CLIENT_ID 또는 CAFE24_CLIENT_SECRET 환경변수가 없습니다.");
  }

  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    });

    const tokenRes = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });

    const tokenData = await tokenRes.json().catch(() => ({}));
    if
