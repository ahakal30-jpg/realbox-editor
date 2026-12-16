const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const UPLOAD_DIR = path.join(__dirname, "uploads");
const DATA_FILE = path.join(__dirname, "data.json");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename: (_, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});
const upload = multer({ storage });

app.use(express.json());
app.use("/uploads", express.static(UPLOAD_DIR));
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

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

// 1) 이미지 업로드 -> URL 반환
app.post("/api/upload", upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ ok: false, message: "파일이 없습니다." });
  }
  const baseUrl = `${req.protocol}://${req.get("host")}`;
  return res.json({ ok: true, url: `${baseUrl}/uploads/${req.file.filename}` });
});

// 2) 그룹 데이터 저장
app.post("/api/save", (req, res) => {
  const { mall_id = "ecudemo414557", group, items = [] } = req.body || {};
  if (!group) {
    return res.status(400).json({ ok: false, message: "Class(영역 키)를 입력하세요." });
  }
  const db = readDb();
  if (!db[mall_id]) db[mall_id] = {};
  db[mall_id][group] = { items, updatedAt: Date.now() };
  writeDb(db);
  return res.json({ ok: true, mall_id, group, saved: db[mall_id][group] });
});

// 3) 저장 데이터 조회
app.get("/api/data", (req, res) => {
  const mallId = req.query.mall_id || "ecudemo414557";
  const db = readDb();
  return res.json(db[mallId] || {});
});

// 4) 에디터 화면
app.get("/", (req, res) => {
  const mallId = req.query.mall_id || "ecudemo414557";
  const shopNo = req.query.shop_no || "1";

  res.status(200).send(`<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <title>스킨매니저 에디터 (${mallId})</title>
  <style>
    body { font-family: sans-serif; background: #f3f4f6; margin: 0; padding: 24px; color: #1f2937; }
    .container { max-width: 980px; margin: 0 auto; background: #fff; border-radius: 10px; padding: 24px; box-shadow: 0 2px 10px rgba(0,0,0,0.04); }
    .header { display: flex; justify-content: space-between; align-items: center; padding-bottom: 16px; border-bottom: 1px solid #e5e7eb; margin-bottom: 18px; }
    .meta { font-size: 12px; color: #6b7280; margin-top: 4px; }
    .add-group-btn { width: 100%; border: 1px dashed #cbd5e1; background: #fafafa; padding: 14px; border-radius: 8px; font-weight: 600; cursor: pointer; margin-bottom: 18px; }
    .group-box { border: 1px solid #e5e7eb; border-radius: 8px; padding: 18px; margin-bottom: 18px; background: #fff; }
    .group-top { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 14px; }
    .group-top input { padding: 7px 10px; border: 1px solid #d1d5db; border-radius: 6px; width: 180px; }
    .item { display: grid; grid-template-columns: 28px 92px 1fr 150px 32px; gap: 12px; align-items: center; padding: 12px 0; border-top: 1px solid #f3f4f6; }
    .order-btns { display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: #6b7280; }
    .order-btns button { padding: 2px 6px; font-size: 10px; }
    .thumb { width: 88px; height: 88px; border-radius: 6px; background: #f3f4f6; border: 1px solid #e5e7eb; display: flex; align-items: center; justify-content: center; position: relative; overflow: hidden; cursor: pointer; }
    .thumb img, .thumb video { width: 100%; height: 100%; object-fit: cover; }
    .num { position: absolute; top: 4px; left: 4px; background: rgba(17,24,39,0.75); color: #fff; font-size: 11px; padding: 1px 6px; border-radius: 999px; }
    .inputs { display: flex; flex-direction: column; gap: 6px; }
    .inputs input { width: 100%; padding: 7px 9px; border: 1px solid #d1d5db; border-radius: 6px; box-sizing: border-box; font-size: 13px; }
    .display-opt { font-size: 12px; color: #374151; display: flex; flex-direction: column; gap: 6px; }
    button { padding: 7px 12px; border: 1px solid #d1d5db; background: #fff; border-radius: 6px; cursor: pointer; font-size: 12px; }
    button.dark { background: #111827; color: #fff; border-color: #111827; }
    #statusBox { margin-top: 16px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; font-size: 12px; white-space: pre-wrap; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <h3 style="margin:0;">리일박스 스킨매니저</h3>
        <div class="meta">계정: <strong>${mallId}</strong> · 상점: <strong>${shopNo}</strong></div>
      </div>
      <button id="copyScriptBtn" type="button" class="dark">&lt;/&gt; 필수 스크립트 복사</button>
    </div>

    <button id="addGroupBtn" type="button" class="add-group-btn">+ 새로운 이미지 배너 그룹 추가</button>
    <div id="groupsWrap"></div>
    <div id="statusBox">썸네일을 눌러 이미지를 업로드하고 [저장 완료]를 누르세요.</div>
  </div>

  <script>
    const mallId = ${JSON.stringify(mallId)};
    const groupsWrap = document.getElementById("groupsWrap");
    const statusBox = document.getElementById("statusBox");

    function paintThumb(thumb, url, idx) {
      thumb.innerHTML = \`<span class="num">\${idx}</span>\`;
      if (!url) {
        const t = document.createElement("span");
        t.style.fontSize = "11px";
        t.style.color = "#6b7280";
        t.textContent = "업로드";
        thumb.appendChild(t);
        return;
      }
      if (/\\.(mp4|webm|ogg)(\\?|$)/i.test(url)) {
        const v = document.createElement("video");
        v.src = url; v.muted = true; v.autoplay = true; v.loop = true; v.playsInline = true;
        thumb.appendChild(v);
      } else {
        const img = document.createElement("img");
        img.src = url; img.alt = "";
        thumb.appendChild(img);
      }
    }

    function createItem(idx) {
      const row = document.createElement("div");
      row.className = "item";
      row.innerHTML = \`
        <div class="order-btns">
          <button type="button" class="up-btn">▲</button>
          <button type="button" class="down-btn">▼</button>
        </div>
        <div class="thumb" title="클릭해 이미지/영상 업로드"></div>
        <input type="file" accept="image/*,video/*" class="file-input" style="display:none;" />
        <div class="inputs">
          <input type="text" class="media-url" placeholder="이미지/영상 URL (업로드 시 자동 입력)" />
          <input type="text" class="link-url" placeholder="링크 URL" />
          <input type="text" class="text1" placeholder="텍스트 1" />
          <input type="text" class="text2" placeholder="텍스트 2" />
        </div>
        <div class="display-opt">
          <label><input type="radio" name="mode_\${Math.random().toString(36).slice(2,7)}" value="always" checked /> 항상 표시</label>
          <label><input type="checkbox" class="onoff" checked /> ON/OFF</label>
        </div>
        <button type="button" class="del-item">✕</button>
      \`;

      const thumb = row.querySelector(".thumb");
      const fileInput = row.querySelector(".file-input");
      const mediaUrl = row.querySelector(".media-url");

      paintThumb(thumb, "", idx);

      thumb.addEventListener("click", () => fileInput.click());
      fileInput.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        statusBox.textContent = "업로드 중...";
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/upload", { method: "POST", body: fd });
        const data = await res.json();
        if (data.ok && data.url) {
          mediaUrl.value = data.url;
          paintThumb(thumb, data.url, idx);
          statusBox.textContent = "업로드 완료: " + data.url;
        } else {
          statusBox.textContent = "업로드 실패: " + JSON.stringify(data);
        }
      });

      mediaUrl.addEventListener("input", () => paintThumb(thumb, mediaUrl.value.trim(), idx));
      row.querySelector(".up-btn").addEventListener("click", () => {
        if (row.previousElementSibling) row.parentElement.insertBefore(row, row.previousElementSibling);
      });
      row.querySelector(".down-btn").addEventListener("click", () => {
        if (row.nextElementSibling) row.parentElement.insertBefore(row.nextElementSibling, row);
      });
      row.querySelector(".del-item").addEventListener("click", () => row.remove());
      return row;
    }

    function createGroup(defaultClass = "realbox_banner_01") {
      const box = document.createElement("div");
      box.className = "group-box";
      box.innerHTML = \`
        <div class="group-top">
          <strong>새
