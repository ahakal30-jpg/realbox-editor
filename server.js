const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = path.join(__dirname, "uploads");
const DATA_FILE = path.join(__dirname, "data.json");
const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15MB 제한

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

process.on("uncaughtException", (err) => {
  console.error("uncaughtException:", err);
});

process.on("unhandledRejection", (err) => {
  console.error("unhandledRejection:", err);
});

function readDb() {
  if (!fs.existsSync(DATA_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch (e) {
    return {};
  }
}

function writeDb(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("요청 본문이 너무 큽니다 (최대 15MB)."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function getMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const table = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".mp4": "video/mp4",
    ".webm": "video/webm"
  };
  return table[ext] || "application/octet-stream";
}

function getOrigin(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:" + PORT;
  return proto + "://" + host;
}

function buildEditorHtml(mallId, shopNo) {
  const safeMall = JSON.stringify(mallId);
  const safeShop = JSON.stringify(shopNo);

  return [
    "<!doctype html>",
    "<html lang=\"ko\">",
    "<head>",
    "  <meta charset=\"utf-8\" />",
    "  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />",
    "  <title>리일박스 스킨매니저 에디터</title>",
    "  <style>",
    "    body { font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif; background: #f4f5f7; margin: 0; padding: 24px; color: #1f2937; }",
    "    .wrap { max-width: 980px; margin: 0 auto; background: #fff; border-radius: 10px; padding: 24px; border: 1px solid #e5e7eb; }",
    "    .top { display: flex; justify-content: space-between; align-items: center; padding-bottom: 16px; border-bottom: 1px solid #e5e7eb; margin-bottom: 18px; }",
    "    .meta { font-size: 12px; color: #6b7280; margin-top: 4px; }",
    "    .add-group { width: 100%; border: 1px dashed #cbd5e1; background: #f9fafb; padding: 14px; border-radius: 8px; font-weight: 600; cursor: pointer; margin-bottom: 18px; }",
    "    .group-card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 18px; margin-bottom: 18px; background: #fff; }",
    "    .group-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 14px; }",
    "    .group-head input { padding: 7px 10px; border: 1px solid #d1d5db; border-radius: 6px; width: 190px; }",
    "    .row { display: grid; grid-template-columns: 32px 92px 1fr 140px 36px; gap: 12px; align-items: center; padding: 12px 0; border-top: 1px solid #f1f5f9; }",
    "    .move-btns { display: flex; flex-direction: column; gap: 3px; }",
    "    .move-btns button { padding: 2px 6px; font-size: 10px; }",
    "    .thumb { width: 88px; height: 88px; border-radius: 6px; background: #f3f4f6; border: 1px solid #e5e7eb; display: flex; align-items: center; justify-content: center; position: relative; overflow: hidden; cursor: pointer; }",
    "    .thumb img, .thumb video { width: 100%; height: 100%; object-fit: cover; }",
    "    .badge { position: absolute; top: 4px; left: 4px; background: rgba(17,24,39,0.75); color: #fff; font-size: 11px; padding: 1px 6px; border-radius: 999px; }",
    "    .inputs { display: flex; flex-direction: column; gap: 6px; }",
    "    .inputs input { width: 100%; padding: 7px 9px; border: 1px solid #d1d5db; border-radius: 6px; box-sizing: border-box; font-size: 13px; }",
    "    .opts { font-size: 12px; display: flex; flex-direction: column; gap: 6px; }",
    "    button { padding: 7px 12px; border: 1px solid #d1d5db; background: #fff; border-radius: 6px; cursor: pointer; font-size: 12px; }",
    "    button.primary { background: #111827; color: #fff; border-color: #111827; }",
    "    #log { margin-top: 16px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; font-size: 12px; white-space: pre-wrap; }",
    "  </style>",
    "</head>",
    "<body>",
    "  <div class=\"wrap\">",
    "    <div class=\"top\">",
    "      <div>",
    "        <h3 style=\"margin:0;\">리일박스 스킨매니저</h3>",
    "        <div class=\"meta\">연결 계정: <strong id=\"mallText\"></strong> · 상점: <strong id=\"shopText\"></strong></div>",
    "      </div>",
    "      <button id=\"copyScriptBtn\" type=\"button\" class=\"primary\">필수 스크립트 복사</button>",
    "    </div>",
    "    <button id=\"addGroupBtn\" type=\"button\" class=\"add-group\">+ 새로운 이미지 배너 그룹 추가</button>",
    "    <div id=\"groupsArea\"></div>",
    "    <div id=\"log\">썸네일을 눌러 파일을 업로드하고 [저장 완료]를 누르세요.</div>",
    "  </div>",
    "  <script>",
    "    const MALL_ID = " + safeMall + ";",
    "    const SHOP_NO = " + safeShop + ";",
    "    document.getElementById(\"mallText\").textContent = MALL_ID;",
    "    document.getElementById(\"shopText\").textContent = SHOP_NO;",
    "    const groupsArea = document.getElementById(\"groupsArea\");",
    "    const logEl = document.getElementById(\"log\");",
    "    const videoRe = /\\.(mp4|webm|ogg)(\\?|$)/i;",
    "",
    "    function setThumb(thumb, url, idx) {",
    "      thumb.textContent = \"\";",
    "      const badge = document.createElement(\"span\");",
    "      badge.className = \"badge\";",
    "      badge.textContent = String(idx);",
    "      thumb.appendChild(badge);",
    "      if (!url) {",
    "        const hint = document.createElement(\"span\");",
    "        hint.style.fontSize = \"11px\";",
    "        hint.style.color = \"#6b7280\";",
    "        hint.textContent = \"업로드\";",
    "        thumb.appendChild(hint);",
    "        return;",
    "      }",
    "      if (videoRe.test(url)) {",
    "        const vid = document.createElement(\"video\");",
    "        vid.src = url; vid.muted = true; vid.autoplay = true; vid.loop = true; vid.playsInline = true;",
    "        thumb.appendChild(vid);",
    "      } else {",
    "        const img = document.createElement(\"img\");",
    "        img.src = url; img.alt = \"\";",
    "        thumb.appendChild(img);",
    "      }",
    "    }",
    "",
    "    function createRow(idx) {",
    "      const row = document.createElement(\"div\");",
    "      row.className = \"row\";",
    "      const moveBox = document.createElement(\"div\");",
    "      moveBox.className = \"move-btns\";",
    "      const upBtn = document.createElement(\"button\"); upBtn.type = \"button\"; upBtn.textContent = \"▲\";",
    "      const downBtn = document.createElement(\"button\"); downBtn.type = \"button\"; downBtn.textContent = \"▼\";",
    "      moveBox.append(upBtn, downBtn);",
    "",
    "      const thumb = document.createElement(\"div\");",
    "      thumb.className = \"thumb\";",
    "      thumb.title = \"클릭해서 파일 업로드\";",
    "",
    "      const fileInput = document.createElement(\"input\");",
    "      fileInput.type = \"file\";",
    "      fileInput.accept = \"image/*,video/mp4,video/webm\";",
    "      fileInput.style.display = \"none\";",
    "",
    "      const inputsBox = document.createElement(\"div\");",
    "      inputsBox.className = \"inputs\";",
    "      const mediaInput = document.createElement(\"input\"); mediaInput.type = \"text\"; mediaInput.placeholder = \"이미지 / 영상 URL (업로드 시 자동 입력)\";",
    "      const linkInput = document.createElement(\"input\"); linkInput.type = \"text\"; linkInput.placeholder = \"링크 URL\";",
    "      const text1Input = document.createElement(\"input\"); text1Input.type = \"text\"; text1Input.placeholder = \"텍스트 1\";",
    "      const text2Input = document.createElement(\"input\"); text2Input.type = \"text\"; text2Input.placeholder = \"텍스트 2\";",
    "      inputsBox.append(mediaInput, linkInput, text1Input, text2Input);",
    "",
    "      const optsBox = document.createElement(\"div\");",
    "      optsBox.className = \"opts\";",
    "      const activeLabel = document.createElement(\"label\");",
    "      const activeChk = document.createElement(\"input\"); activeChk.type = \"checkbox\"; activeChk.checked = true;",
    "      activeLabel.append(activeChk, \" 노출(ON)\");",
    "      optsBox.appendChild(activeLabel);",
    "",
    "      const delBtn = document.createElement(\"button\"); delBtn.type = \"button\"; delBtn.textContent = \"✕\";",
    "",
    "      row.append(moveBox, thumb, fileInput, inputsBox, optsBox, delBtn);",
    "      setThumb(thumb, \"\", idx);",
    "",
    "      thumb.addEventListener(\"click\", () => fileInput.click());",
    "      fileInput.addEventListener(\"change\", (e) => {",
    "        const file = e.target.files && e.target.files[0];",
    "        if (!file) return;",
    "        if (file.size > 10 * 1024 * 1024) {",
    "          logEl.textContent = \"10MB 이하 파일만 업로드해 주세요.\";",
    "          return;",
    "        }",
    "        logEl.textContent = \"업로드 중...\";",
    "        const reader = new FileReader();",
    "        reader.onload = async () => {",
    "          try {",
    "            const res = await fetch(\"/api/upload\", {",
    "              method: \"POST\",",
    "              headers: { \"Content-Type\": \"application/json\" },",
    "              body: JSON.stringify({ filename: file.name, dataUrl: reader.result })",
    "            });",
    "            const data = await res.json();",
    "            if (data.ok && data.url) {",
    "              mediaInput.value = data.url;",
    "              setThumb(thumb, data.url, idx);",
    "              logEl.textContent = \"업로드 완료: \" + data.url;",
    "            } else {",
    "              logEl.textContent = \"업로드 실패: \" + JSON.stringify(data);",
    "            }",
    "          } catch (err) {",
    "            logEl.textContent = \"업로드 오류: \" + err.message;",
    "          }",
    "        };",
    "        reader.readAsDataURL(file);",
    "      });",
    "",
    "      mediaInput.addEventListener(\"input\", () => setThumb(thumb, mediaInput.value.trim(), idx));",
    "      upBtn.addEventListener(\"click\", () => { if (row.previousElementSibling) row.parentElement.insertBefore(row, row.previousElementSibling); });",
    "      downBtn.addEventListener(\"click\", () => { if (row.nextElementSibling) row.parentElement.insertBefore(row.nextElementSibling, row); });",
    "      delBtn.addEventListener(\"click\", () => row.remove());",
    "",
    "      row._getData = () => ({",
    "        mediaUrl: mediaInput.value.trim(),",
    "        linkUrl: linkInput.value.trim(),",
    "        text1: text1Input.value.trim(),",
    "        text2: text2Input.value.trim(),",
    "        active: activeChk.checked",
    "      });",
    "      return row;",
    "    }",
    "",
    "    function createGroup(defaultClass) {",
    "      const card = document.createElement(\"div\");",
    "      card.className = \"group-card\";",
    "      const head = document.createElement(\"div\");",
    "      head.className = \"group-head\";",
    "      const title = document.createElement(\"strong\"); title.textContent = \"새 이미지 배너 그룹\";",
    "      const clsInput = document.createElement(\"input\"); clsInput.type = \"text\"; clsInput.value = defaultClass; clsInput.placeholder = \"Class\";",
    "      const copyBtn = document.createElement(\"button\"); copyBtn.type = \"button\"; copyBtn.textContent = \"코드복사\";",
    "      const addBtn = document.createElement(\"button\"); addBtn.type = \"button\"; addBtn.textContent = \"+ 추가\";",
    "      const delGroupBtn = document.createElement(\"button\"); delGroupBtn.type = \"button\"; delGroupBtn.textContent = \"삭제\";",
    "      const saveBtn = document.createElement(\"button\"); saveBtn.type = \"button\"; saveBtn.className = \"primary\"; saveBtn.textContent = \"저장 완료\";",
    "      head.append(title, clsInput, copyBtn, addBtn, delGroupBtn, saveBtn);",
    "",
    "      const rowsWrap = document.createElement(\"div\");",
    "      rowsWrap.appendChild(createRow(1));",
    "      card.append(head, rowsWrap);",
    "",
    "      addBtn.addEventListener(\"click\", () => rowsWrap.appendChild(createRow(rowsWrap.children.length + 1)));",
    "      copyBtn.addEventListener(\"click\", () => {",
    "        const cls = clsInput.value.trim() || \"realbox_banner_01\";",
    "        const snippet = \"<div class=\\\"\" + cls + \"\\\"></div>\";",
    "        if (navigator.clipboard) navigator.clipboard.writeText(snippet);",
    "        logEl.textContent = \"스킨 삽입 코드 복사됨: \" + snippet;",
    "      });",
    "      delGroupBtn.addEventListener(\"click\", () => card.remove
