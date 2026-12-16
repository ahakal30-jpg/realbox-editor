const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = path.join(__dirname, "uploads");
const DATA_FILE = path.join(__dirname, "data.json");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const readDb = () => {
  if (!fs.existsSync(DATA_FILE)) return {};
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch { return {}; }
};

const writeDb = (d) => fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 2), "utf8");

const sendJson = (res, code, data) => {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(data));
};

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let bytes = 0;
  req.on("data", (c) => {
    bytes += c.length;
    if (bytes > 15 * 1024 * 1024) { reject(new Error("Too large")); req.destroy(); return; }
    chunks.push(c);
  });
  req.on("end", () => resolve(Buffer.concat(chunks)));
  req.on("error", reject);
});

const getOrigin = (req) => {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || ("localhost:" + PORT);
  return proto + "://" + host;
};

const editorHtml = (mallId, shopNo) => `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"/><title>리일박스 스킨매니저</title>
<style>
body{font-family:sans-serif;background:#f4f5f7;margin:0;padding:24px}
.wrap{max-width:900px;margin:0 auto;background:#fff;padding:20px;border-radius:8px;border:1px solid #e5e7eb}
.row{display:flex;gap:10px;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid #eee}
.thumb{width:76px;height:76px;background:#f3f4f6;border:1px solid #ddd;display:flex;align-items:center;justify-content:center;cursor:pointer;overflow:hidden}
.thumb img{width:100%;height:100%;object-fit:cover}
input[type=text]{padding:6px 8px;border:1px solid #ccc;border-radius:6px;flex:1}
button{padding:6px 12px;border:1px solid #ccc;background:#fff;border-radius:6px;cursor:pointer}
button.pri{background:#111;color:#fff;border-color:#111}
#log{margin-top:14px;padding:10px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;font-size:12px;white-space:pre-wrap}
</style></head><body><div class="wrap">
<h3>리일박스 스킨매니저 (${mallId} / shop ${shopNo})</h3>
<button id="copyScript" class="pri">필수 스크립트 복사</button>
<button id="addRow">+ 항목 추가</button>
<input id="clsInput" type="text" value="realbox_banner_01" style="max-width:220px;margin-left:8px"/>
<button id="saveBtn" class="pri">저장 완료</button>
<div id="rows"></div><div id="log">대기 중</div></div>
<script>
const MALL_ID=${JSON.stringify(mallId)}, rowsEl=document.getElementById("rows"), logEl=document.getElementById("log");
function addItem(){
  const div=document.createElement("div"); div.className="row";
  const thumb=document.createElement("div"); thumb.className="thumb"; thumb.textContent="업로드";
  const file=document.createElement("input"); file.type="file"; file.accept="image/*"; file.style.display="none";
  const media=document.createElement("input"); media.type="text"; media.placeholder="이미지 URL";
  const link=document.createElement("input"); link.type="text"; link.placeholder="링크 URL";
  const act=document.createElement("input"); act.type="checkbox"; act.checked=true;
  thumb.onclick=()=>file.click();
  file.onchange=()=>{
    const f=file.files&&file.files[0]; if(!f) return;
    const r=new FileReader();
    r.onload=async()=>{
      const res=await fetch("/api/upload",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({filename:f.name,dataUrl:r.result})});
      const d=await res.json();
      if(d.ok){ media.value=d.url; thumb.innerHTML='<img src="'+d.url+'"/>'; logEl.textContent="업로드 완료: "+d.url; }
      else logEl.textContent="업로드 실패";
    };
    r.readAsDataURL(f);
  };
  div.append(thumb,file,media,link,act);
  div.getVal=()=>({mediaUrl:media.value.trim(),linkUrl:link.value.trim(),active:act.checked});
  rowsEl.appendChild(div);
}
document.getElementById("addRow").onclick=addItem;
document.getElementById("copyScript").onclick=()=>{
  const tag='<script src="'+location.origin+'/loader.js?mall_id='+encodeURIComponent(MALL_ID)+'" defer></script>';
  navigator.clipboard&&navigator.clipboard.writeText(tag); logEl.textContent="복사됨: "+tag;
};
document.getElementById("saveBtn").onclick=async()=>{
  const group=document.getElementById("clsInput").value.trim()||"realbox_banner_01";
  const items=Array.from(rowsEl.children).map(el=>el.getVal());
  const res=await fetch("/api/save",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mall_id:MALL_ID,group,items})});
  logEl.textContent=JSON.stringify(await res.json(),null,2);
};
addItem();
</script></body></html>`;

const loaderJs = (origin, mallId) => `(()=>{
fetch(${JSON.stringify(origin)}+"/api/data?mall_id="+encodeURIComponent(${JSON.stringify(mallId)})+"&v="+Date.now())
.then(r=>r.json()).then(groups=>{
  Object.entries(groups||{}).forEach(([cls,g])=>{
    const items=(g.items||[]).filter(i=>i.active&&i.mediaUrl);
    if(!items.length) return;
    document.querySelectorAll("."+CSS.escape(cls)).forEach(el=>{
      el.innerHTML=items.map(i=>i.linkUrl?'<a href="'+i.linkUrl+'"><img src="'+i.mediaUrl+'" style="width:100%"/></a>':'<img src="'+i.mediaUrl+'" style="width:100%"/>').join("");
    });
  });
}).catch(console.error);
})();`;

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || "/", "http://" + (req.headers.host || ("localhost:" + PORT)));
    if (req.method === "OPTIONS") { sendJson(res, 204, {}); return; }
    if (u.pathname === "/health") { sendJson(res, 200, { ok: true }); return; }
    if (u.pathname === "/auth/callback") { sendJson(res, 200, { ok: true, code: u.searchParams.get("code") }); return; }
    if (u.pathname.startsWith("/uploads/")) {
      const fp = path.join(UPLOAD_DIR, path.basename(u.pathname));
      if (!fs.existsSync(fp)) { res.writeHead(404); res.end("Not found"); return; }
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      fs.createReadStream(fp).pipe(res); return;
    }
    if (req.method === "GET" && u.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(editorHtml(u.searchParams.get("mall_id") || "ecudemo414557", u.searchParams.get("shop_no") || "1")); return;
    }
    if (req.method === "GET" && u.pathname === "/loader.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end(loaderJs(getOrigin(req), u.searchParams.get("mall_id") || "ecudemo414557")); return;
    }
    if (req.method === "POST" && u.pathname === "/api/upload") {
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const m = String(body.dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
      if (!m) { sendJson(res, 400, { ok: false }); return; }
      const ext = m[1].includes("png") ? ".png" : m[1].includes("webp") ? ".webp" : ".jpg";
      const fn = Date.now() + "-" + Math.random().toString(36).slice(2, 7) + ext;
      fs.writeFileSync(path.join(UPLOAD_DIR, fn), Buffer.from(m[2], "base64"));
      sendJson(res, 200, { ok: true, url: getOrigin(req) + "/uploads/" + fn }); return;
    }
    if (req.method === "POST" && u.pathname === "/api/save") {
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const mallId = body.mall_id || "ecudemo414557";
      const group = String(body.group || "realbox_banner_01").trim();
      const db = readDb();
      db[mallId] = db[mallId] || {};
      db[mallId][group] = { items: Array.isArray(body.items) ? body.items : [], updatedAt: Date.now() };
      writeDb(db);
      sendJson(res, 200, { ok: true, mall_id: mallId, group }); return;
    }
    if (req.method === "GET" && u.pathname === "/api/data") {
      const db = readDb();
      sendJson(res, 200, db[u.searchParams.get("mall_id") || "ecudemo414557"] || {}); return;
    }
    res.writeHead(404); res.end("Not Found");
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJson(res, 500, { ok: false, message: e.message });
  }
});

server.listen(PORT, "0.0.0.0", () => console.log("Listening on " + PORT));
