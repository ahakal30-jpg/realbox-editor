const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const UPLOAD_DIR = path.join(__dirname, "uploads");
const DATA_FILE = path.join(__dirname, "data.json");
const MAX_BODY_BYTES = 15 * 1024 * 1024;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

process.on("uncaughtException", function (err) {
  console.error("uncaughtException:", err);
});

process.on("unhandledRejection", function (err) {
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

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res, statusCode, body) {
  setCors(res);
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readRawBody(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let bytes = 0;
    req.on("data", function (chunk) {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () {
      resolve(Buffer.concat(chunks));
    });
    req.on("error", reject);
  });
}

function getContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".mp4") return "video/mp4";
  if (ext === ".webm") return "video/webm";
  return "application/octet-stream";
}

function getOrigin(req) {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || ("localhost:" + PORT);
  return proto + "://" + host;
}

function isVideoUrl(url) {
  const clean = String(url || "").split("?")[0].toLowerCase();
  return clean.endsWith(".mp4") || clean.endsWith(".webm") || clean.endsWith(".ogg");
}

function createEditorHtml(mallId, shopNo) {
  const mallJson = JSON.stringify(String(mallId || "ecudemo414557"));
  const shopJson = JSON.stringify(String(shopNo || "1"));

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
    "    (function () {",
    "      var MALL_ID = " + mallJson + ";",
    "      var SHOP_NO = " + shopJson + ";",
    "      document.getElementById(\"mallText\").textContent = MALL_ID;",
    "      document.getElementById(\"shopText\").textContent = SHOP_NO;",
    "      var groupsArea = document.getElementById(\"groupsArea\");",
    "      var logEl = document.getElementById(\"log\");",
    "",
    "      function checkVideo(url) {",
    "        var clean = String(url || \"\").split(\"?\")[0].toLowerCase();",
    "        return clean.endsWith(\".mp4\") || clean.endsWith(\".webm\") || clean.endsWith(\".ogg\");",
    "      }",
    "",
    "      function setThumb(thumb, url, idx) {",
    "        thumb.textContent = \"\";",
    "        var badge = document.createElement(\"span\");",
    "        badge.className = \"badge\";",
    "        badge.textContent = String(idx);",
    "        thumb.appendChild(badge);",
    "        if (!url) {",
    "          var hint = document.createElement(\"span\");",
    "          hint.style.fontSize = \"11px\";",
    "          hint.style.color = \"#6b7280\";",
    "          hint.textContent = \"업로드\";",
    "          thumb.appendChild(hint);",
    "          return;",
    "        }",
    "        if (checkVideo(url)) {",
    "          var vid = document.createElement(\"video\");",
    "          vid.src = url;",
    "          vid.muted = true;",
    "          vid.autoplay = true;",
    "          vid.loop = true;",
    "          vid.playsInline = true;",
    "          thumb.appendChild(vid);",
    "        } else {",
    "          var img = document.createElement(\"img\");",
    "          img.src = url;",
    "          img.alt = \"\";",
    "          thumb.appendChild(img);",
    "        }",
    "      }",
    "",
    "      function createRow(idx) {",
    "        var row = document.createElement(\"div\");",
    "        row.className = \"row\";",
    "",
    "        var moveBox = document.createElement(\"div\");",
    "        moveBox.className = \"move-btns\";",
    "        var upBtn = document.createElement(\"button\");",
    "        upBtn.type = \"button\";",
    "        upBtn.textContent = \"▲\";",
    "        var downBtn = document.createElement(\"button\");",
    "        downBtn.type = \"button\";",
    "        downBtn.textContent = \"▼\";",
    "        moveBox.appendChild(upBtn);",
    "        moveBox.appendChild(downBtn);",
    "",
    "        var thumb = document.createElement(\"div\");",
    "        thumb.className = \"thumb\";",
    "        thumb.title = \"클릭해서 파일 업로드\";",
    "",
    "        var fileInput = document.createElement(\"input\");",
    "        fileInput.type = \"file\";",
    "        fileInput.accept = \"image/*,video/mp4,video/webm\";",
    "        fileInput.style.display = \"none\";",
    "",
    "        var inputsBox = document.createElement(\"div\");",
    "        inputsBox.className = \"inputs\";",
    "        var mediaInput = document.createElement(\"input\");",
    "        mediaInput.type = \"text\";",
    "        mediaInput.placeholder = \"이미지 / 영상 URL (업로드 시 자동 입력)\";",
    "        var linkInput = document.createElement(\"input\");",
    "        linkInput.type = \"text\";",
    "        linkInput.placeholder = \"링크 URL\";",
    "        var text1Input = document.createElement(\"input\");",
    "        text1Input.type = \"text\";",
    "        text1Input.placeholder = \"텍스트 1\";",
    "        var text2Input = document.createElement(\"input\");",
    "        text2Input.type = \"text\";",
    "        text2Input.placeholder = \"텍스트 2\";",
    "        inputsBox.appendChild(mediaInput);",
    "        inputsBox.appendChild(linkInput);",
    "        inputsBox.appendChild(text1Input);",
    "        inputsBox.appendChild(text2Input);",
    "",
    "        var optsBox = document.createElement(\"div\");",
    "        optsBox.className = \"opts\";",
    "        var activeLabel = document.createElement(\"label\");",
    "        var activeChk = document.createElement(\"input\");",
    "        activeChk.type = \"checkbox\";",
    "        activeChk.checked = true;",
    "        activeLabel.appendChild(activeChk);",
    "        activeLabel.appendChild(document.createTextNode(\" 노출(ON)\"));",
    "        optsBox.appendChild(activeLabel);",
    "",
    "        var delBtn = document.createElement(\"button\");",
    "        delBtn.type = \"button\";",
    "        delBtn.textContent = \"✕\";",
    "",
    "        row.appendChild(moveBox);",
    "        row.appendChild(thumb);",
    "        row.appendChild(fileInput);",
    "        row.appendChild(inputsBox);",
    "        row.appendChild(optsBox);",
    "        row.appendChild(delBtn);",
    "        setThumb(thumb, \"\", idx);",
    "",
    "        thumb.addEventListener(\"click\", function () { fileInput.click(); });",
    "        fileInput.addEventListener(\"change\", function (e) {",
    "          var file = e.target.files && e.target.files[0];",
    "          if (!file) return;",
    "          if (file.size > 10 * 1024 * 1024) {",
    "            logEl.textContent = \"10MB 이하 파일만 업로드해 주세요.\";",
    "            return;",
    "          }",
    "          logEl.textContent = \"업로드 중...\";",
    "          var reader = new FileReader();",
    "          reader.onload = function () {",
    "            fetch(\"/api/upload\", {",
    "              method: \"POST\",",
    "              headers: { \"Content-Type\": \"application/json\" },",
    "              body: JSON.stringify({ filename: file.name, dataUrl: reader.result })",
    "            })",
    "              .then(function (res) { return res.json(); })",
    "              .then(function (data) {",
    "                if (data.ok && data.url) {",
    "                  mediaInput.value = data.url;",
    "                  setThumb(thumb, data.url, idx);",
    "                  logEl.textContent = \"업로드 완료: \" + data.url;",
    "                } else {",
    "                  logEl.textContent = \"업로드 실패: \" + JSON.stringify(data);",
    "                }",
    "              })",
    "              .catch(function (err) {",
    "                logEl.textContent = \"업로드 오류: \" + err.message;",
    "              });",
    "          };",
    "          reader.readAsDataURL(file);",
    "        });",
    "",
    "        mediaInput.addEventListener(\"input\", function () { setThumb(thumb, mediaInput.value.trim(), idx); });",
    "        upBtn.addEventListener(\"click\", function () {",
    "          if (row.previousElementSibling) row.parentElement.insertBefore(row, row.previousElementSibling);",
    "        });",
    "        downBtn.addEventListener(\"click\", function () {",
    "          if (row.nextElementSibling) row.parentElement.insertBefore(row.nextElementSibling, row);",
    "        });",
    "        delBtn.addEventListener(\"click\", function () { row.remove(); });",
    "",
    "        row._getData = function () {",
    "          return {",
    "            mediaUrl: mediaInput.value.trim(),",
    "            linkUrl: linkInput.value.trim(),",
    "            text1: text1Input.value.trim(),",
    "            text2: text2Input.value.trim(),",
    "            active: activeChk.checked",
    "          };",
    "        };",
    "        return row;",
    "      }",
    "",
    "      function createGroup(defaultClass) {",
    "        var card = document.createElement(\"div\");",
    "        card.className = \"group-card\";",
    "",
    "        var head = document.createElement(\"div\");",
    "        head.className = \"group-head\";",
    "        var title = document.createElement(\"strong\");",
    "        title.textContent = \"새 이미지 배너 그룹\";",
    "        var clsInput = document.createElement(\"input\");",
    "        clsInput.type = \"text\";",
    "        clsInput.value = defaultClass;",
    "        clsInput.placeholder = \"Class\";",
    "        var copyBtn = document.createElement(\"button\");",
    "        copyBtn.type = \"button\";",
    "        copyBtn.textContent = \"코드복사\";",
    "        var addBtn = document.createElement(\"button\");",
    "        addBtn.type = \"button\";",
    "        addBtn.textContent = \"+ 추가\";",
    "        var delGroupBtn = document.createElement(\"button\");",
    "        delGroupBtn.type = \"button\";",
    "        delGroupBtn.textContent = \"삭제\";",
    "        var saveBtn = document.createElement(\"button\");",
    "        saveBtn.type = \"button\";",
    "        saveBtn.className = \"primary\";",
    "        saveBtn.textContent = \"저장 완료\";",
    "",
    "        head.appendChild(title);",
    "        head.appendChild(clsInput);",
    "        head.appendChild(copyBtn);",
    "        head.appendChild(addBtn);",
    "        head.appendChild(delGroupBtn);",
    "        head.appendChild(saveBtn);",
    "",
    "        var rowsWrap = document.createElement(\"div\");",
    "        rowsWrap.appendChild(createRow(1));",
    "        card.appendChild(head);",
    "        card.appendChild(rowsWrap);",
    "",
    "        addBtn.addEventListener(\"click\", function () {",
    "          rowsWrap.appendChild(createRow(rowsWrap.children.length + 1));",
    "        });",
    "        copyBtn.addEventListener(\"click\", function () {",
    "          var cls = clsInput.value.trim() || \"realbox_banner_01\";",
    "          var snippet = \"<div class=\\\"\" + cls + \"\\\"></div>\";",
    "          if (navigator.clipboard) navigator.clipboard.writeText(snippet);",
    "          logEl.textContent = \"스킨 삽입 코드 복사됨: \" + snippet;",
    "        });",
    "        delGroupBtn.addEventListener(\"click\", function () { card.remove(); });",
    "        saveBtn.addEventListener(\"click\", function () {",
    "          var group = clsInput.value.trim();",
    "          var items = Array.prototype.slice.call(rowsWrap.children).map(function (r) { return r._getData(); });",
    "          fetch(\"/api/save\", {",
    "            method: \"POST\",",
    "            headers: { \"Content-Type\": \"application/json\" },",
    "            body: JSON.stringify({ mall_id: MALL_ID, group: group, items: items })",
    "          })",
    "            .then(function (res) { return res.json(); })",
    "            .then(function (data) {",
    "              logEl.textContent = \"저장 완료:\\n\" + JSON.stringify(data, null, 2);",
    "            })",
    "            .catch(function (err) {",
    "              logEl.textContent = \"저장 오류: \" + err.message;",
    "            });",
    "        });",
    "        return card;",
    "      }",
    "",
    "      document.getElementById(\"addGroupBtn\").addEventListener(\"click\", function () {",
    "        var nextIdx = groupsArea.children.length + 1;",
    "        groupsArea.appendChild(createGroup(\"realbox_banner_0\" + nextIdx));",
    "      });",
    "      document.getElementById(\"copyScriptBtn\").addEventListener(\"click\", function () {",
    "        var tag = \"<script src=\\\"\" + window.location.origin + \"/loader.js?mall_id=\" + encodeURIComponent(MALL_ID) + \"\\\" defer></script>\";",
    "        if (navigator.clipboard) navigator.clipboard.writeText(tag);",
    "        logEl.textContent = \"필수 스크립트 복사됨:\\n\" + tag;",
    "      });",
    "      groupsArea.appendChild(createGroup(\"realbox_banner_01\"));",
    "    })();",
    "  </script>",
    "</body>",
    "</html>"
  ].join("\n");
}

function createLoaderJs(origin, mallId) {
  return [
    "(function () {",
    "  var baseUrl = " + JSON.stringify(origin) + ";",
    "  var mallId = " + JSON.stringify(mallId) + ";",
    "  function checkVideo(url) {",
    "    var clean = String(url || \"\").split(\"?\")[0].toLowerCase();",
    "    return clean.endsWith(\".mp4\") || clean.endsWith(\".webm\") || clean.endsWith(\".ogg\");",
    "  }",
    "  fetch(baseUrl + \"/api/data?mall_id=\" + encodeURIComponent(mallId) + \"&v=\" + Date.now())",
    "    .then(function (r) { return r.json(); })",
    "    .then(function (groups) {",
    "      Object.keys(groups || {}).forEach(function (cls) {",
    "        var gData = groups[cls] || {};",
    "        var targets = document.querySelectorAll(\".\" + CSS.escape(cls));",
    "        if (!targets.length) return;",
    "        var activeItems = (gData.items || []).filter(function (it) { return it.active && it.mediaUrl; });",
    "        if (!activeItems.length) return;",
    "        targets.forEach(function (el) {",
    "          var frag = document.createDocumentFragment();",
    "          activeItems.forEach(function (it) {",
    "            var isVideo = checkVideo(it.mediaUrl);",
    "            var media = document.createElement(isVideo ? \"video\" : \"img\");",
    "            media.src = it.mediaUrl;",
    "            media.style.width = \"100%\";",
    "            if (isVideo) {",
    "              media.autoplay = true;",
    "              media.muted = true;",
    "              media.loop = true;",
    "              media.playsInline = true;",
    "            } else {",
    "              media.alt = it.text1 || \"\";",
    "            }",
    "            if (it.linkUrl) {",
    "              var a = document.createElement(\"a\");",
    "              a.href = it.linkUrl;",
    "              a.appendChild(media);",
    "              frag.appendChild(a);",
    "            } else {",
    "              frag.appendChild(media);",
    "            }",
    "          });",
    "          el.replaceChildren(frag);",
    "        });",
    "      });",
    "    })",
    "    .catch(function (err) { console.error(\"Realbox loader error:\", err); });",
    "})();"
  ].join("\n");
}

const server = http.createServer(function (req, res) {
  Promise.resolve().then(async function () {
    const parsedUrl = new URL(req.url || "/", "http://" + (req.headers.host || ("localhost:" + PORT)));
    const pathname = parsedUrl.pathname;

    if (req.method === "OPTIONS") {
      setCors(res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === "/health") {
      sendJson(res, 200, { ok: true, status: "healthy" });
      return;
    }

    if (pathname === "/auth/callback") {
      sendJson(res, 200, {
        ok: true,
        message: "OAuth callback received",
        code: parsedUrl.searchParams.get("code") || null,
        state: parsedUrl.searchParams.get("state") || null
      });
      return;
    }

    if (pathname === "/uploads/" || pathname.indexOf("/uploads/") === 0) {
      const safeName = path.basename(pathname);
      const filePath = path.join(UPLOAD_DIR, safeName);
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      setCors(res);
      res.writeHead(200, { "Content-Type": getContentType(filePath) });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    if (req.method === "GET" && pathname === "/") {
      const mallId = parsedUrl.searchParams.get("mall_id") || "ecudemo414557";
      const shopNo = parsedUrl.searchParams.get("shop_no") || "1";
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(createEditorHtml(mallId, shopNo));
      return;
    }

    if (req.method === "GET" && pathname === "/loader.js") {
      const mallId = parsedUrl.searchParams.get("mall_id") || "ecudemo414557";
      const origin = getOrigin(req);
      setCors(res);
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end(createLoaderJs(origin, mallId));
      return;
    }

    if (req.method === "POST" && pathname === "/api/upload") {
      const raw = await readRawBody(req);
      const body = JSON.parse(raw.toString("utf8") || "{}");
      const dataUrl = body.dataUrl || "";
      const commaIdx = dataUrl.indexOf(",");
      if (dataUrl.indexOf("data:") !== 0 || commaIdx === -1) {
        sendJson(res, 400, { ok: false, message: "유효한 파일 데이터가 없습니다." });
        return;
      }
      const metaPart
