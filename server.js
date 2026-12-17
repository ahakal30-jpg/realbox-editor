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
    if (!tokenRes.ok || !tokenData.access_token) {
      return res
        .status(502)
        .send(`<pre>토큰 발급 실패 (${tokenRes.status}):\n${JSON.stringify(tokenData, null, 2)}</pre>`);
    }

    return res.send(`
      <h2>카페24 액세스 토큰 발급 완료</h2>
      <p>아래 <b>access_token</b> 값을 복사해 Railway Variables의 <code>CAFE24_ACCESS_TOKEN</code> 값에 넣고 Add를 누르세요.</p>
      <textarea rows="4" cols="90" readonly>${tokenData.access_token}</textarea>
      <pre>${JSON.stringify(tokenData, null, 2)}</pre>
    `);
  } catch (err) {
    return res.status(500).send(`토큰 교환 중 오류: ${err.message}`);
  }
});

app.post("/api/account/register-image", runUploadAny, async (req, res) => {
  const uploadedFile =
    req.file || (Array.isArray(req.files) && req.files.length > 0 ? req.files[0] : null);
  if (!uploadedFile) {
    return res.status(400).json({ ok: false, error: "업로드할 파일이 없습니다." });
  }

  const mallId = sanitizeSegment(
    req.headers["x-mall-id"] || req.query?.mall_id || req.body?.mall_id,
    DEFAULT_MALL_ID
  );
  const groupId = sanitizeSegment(
    req.headers["x-group-id"] || req.query?.group_id || req.body?.group_id,
    "dbj_banner_01"
  );

  try {
    const accountUrl = await uploadFileToCafe24Account(
      mallId,
      uploadedFile.path,
      uploadedFile.filename,
      groupId
    );
    if (!accountUrl) {
      return res.status(400).json({
        ok: false,
        error: "Cafe24 계정 토큰 또는 업로드 엔드포인트 설정을 확인해 주세요.",
      });
    }

    return res.status(200).json({
      ok: true,
      accountUrl,
      imageUrl: accountUrl,
      url: accountUrl,
      fileName: uploadedFile.filename,
      mall_id: mallId,
      group_id: groupId,
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err.message || "계정 이미지 등록 중 오류가 발생했습니다.",
    });
  }
});

app.get("/api/banners", (req, res) => {
  const mallId = sanitizeSegment(req.query?.mall_id, DEFAULT_MALL_ID);
  const groupId = sanitizeSegment(req.query?.group_id, "dbj_banner_01");
  const allData = readAllData();
  const list = allData?.[mallId]?.[groupId] || [];
  return res.json({
    ok: true,
    mall_id: mallId,
    group_id: groupId,
    banners: list,
  });
});

app.post("/api/banners", (req, res) => {
  const mallId = sanitizeSegment(req.headers["x-mall-id"] || req.body?.mall_id, DEFAULT_MALL_ID);
  const groupId = sanitizeSegment(req.headers["x-group-id"] || req.body?.group_id, "dbj_banner_01");
  const banners = Array.isArray(req.body?.banners) ? req.body.banners : [];
  const allData = readAllData();
  if (!allData[mallId]) allData[mallId] = {};
  allData[mallId][groupId] = banners;
  writeAllData(allData);
  return res.json({
    ok: true,
    mall_id: mallId,
    group_id: groupId,
    count: banners.length,
  });
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
