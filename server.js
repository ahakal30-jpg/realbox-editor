function buildEditorHtml({ selectedMall, tokenInfo, shopNo }) {
  const badgeClass = tokenInfo ? 'badge-ok' : 'badge-warn';
  const badgeText = tokenInfo
    ? `토큰 연결됨 (${selectedMall})`
    : selectedMall
      ? `토큰 미연결 (${selectedMall})`
      : '쇼핑몰 ID 대기';

  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>리일박스 에디터</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; height: 100%; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0f172a; color: #0f172a; }
    .topbar {
      height: 54px;
      background: #111827;
      color: #f9fafb;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 18px;
      border-bottom: 1px solid #1f2937;
      gap: 12px;
    }
    .brand { font-weight: 700; font-size: 15px; display: flex; align-items: center; gap: 10px; }
    .badge { font-size: 11px; padding: 3px 8px; border-radius: 999px; font-weight: 600; }
    .badge-ok { background: #064e3b; color: #6ee7b7; }
    .badge-warn { background: #451a03; color: #fcd34d; }
    .top-actions { display: flex; align-items: center; gap: 8px; }
    button { border: 0; border-radius: 7px; padding: 8px 13px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .btn-primary { background: #2563eb; color: #fff; }
    .btn-primary:hover { background: #1d4ed8; }
    .btn-ghost { background: #1f2937; color: #e5e7eb; }
    .btn-ghost:hover { background: #374151; }

    .split {
      display: grid;
      grid-template-columns: 420px 1fr;
      height: calc(100% - 54px);
    }
    .left-pane {
      background: #ffffff;
      border-right: 1px solid #e2e8f0;
      overflow-y: auto;
      padding: 16px;
    }
    .right-pane {
      background: #f1f5f9;
      overflow-y: auto;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .section { margin-bottom: 16px; padding-bottom: 16px; border-bottom: 1px solid #f1f5f9; }
    .section:last-child { border-bottom: 0; margin-bottom: 0; }
    .section-title { font-size: 12px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 10px; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    label { display: block; font-size: 12px; font-weight: 600; color: #334155; margin: 8px 0 4px; }
    input, select, textarea {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid #cbd5e1;
      border-radius: 7px;
      font-size: 13px;
      background: #fff;
      color: #0f172a;
    }
    textarea.code {
      min-height: 150px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      line-height: 1.45;
    }
    .preset-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 6px; }
    .preset-btn { background: #f8fafc; border: 1px solid #cbd5e1; color: #1e293b; font-size: 12px; padding: 7px 6px; }
    .preset-btn.active { background: #eff6ff; border-color: #2563eb; color: #1d4ed8; }

    .preview-card {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      overflow: hidden;
    }
    .preview-bar {
      background: #e2e8f0;
      padding: 8px 12px;
      font-size: 12px;
      font-weight: 600;
      color: #334155;
      display: flex;
      justify-content: space-between;
    }
    .preview-stage { padding: 24px; background: #ffffff; min-height: 220px; }
    .log-box {
      background: #0f172a;
      color: #e2e8f0;
      border-radius: 10px;
      padding: 12px;
      font-size: 12px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      max-height: 180px;
      overflow: auto;
      margin: 0;
    }
    @media (max-width: 900px) {
      .split { grid-template-columns: 1fr; height: auto; }
      .left-pane { border-right: 0; border-bottom: 1px solid #e2e8f0; }
    }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="brand">
      <span>리일박스 에디터</span>
      <span class="badge ${badgeClass}">${badgeText}</span>
    </div>
    <div class="top-actions">
      <button type="button" class="btn-ghost" id="refreshBtn">토큰 갱신</button>
      <button type="button" class="btn-primary" id="applyBtn">스킨에 반영</button>
    </div>
  </div>

  <div class="split">
    <div class="left-pane">
      <div class="section">
        <div class="section-title">스킨 대상 설정</div>
        <div class="grid-2">
          <div>
            <label for="mall_id">쇼핑몰 ID</label>
            <input id="mall_id" value="${selectedMall}" placeholder="구매자 쇼핑몰 ID 입력" />
          </div>
          <div>
            <label for="skin_no">스킨 번호</label>
            <input id="skin_no" value="${shopNo}" />
          </div>
        </div>
        <label for="file_path">스킨 파일 경로</label>
        <input id="file_path" value="/layout/basic/main.html" />
      </div>

      <div class="section">
        <div class="section-title">블록 프리셋 및 속성</div>
        <div class="preset-row">
          <button type="button" class="preset-btn active" data-preset="banner">배너</button>
          <button type="button" class="preset-btn" data-preset="card">카드</button>
          <button type="button" class="preset-btn" data-preset="notice">공지</button>
        </div>
        <label for="title_text">제목</label>
        <input id="title_text" value="리일박스 시즌 프로모션" />
        <label for="desc_text">설명</label>
        <input id="desc_text" value="선택한 스킨 영역에 바로 반영되는 리일박스 블록입니다." />
        <div class="grid-2">
          <div>
            <label for="bg_color">배경색</label>
            <input id="bg_color" type="color" value="#111827" style="height:36px;padding:3px;" />
          </div>
          <div>
            <label for="text_color">글자색</label>
            <input id="text_color" type="color" value="#ffffff" style="height:36px;padding:3px;" />
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-title">삽입 HTML (${START_MARKER} ~ ${END_MARKER})</div>
        <textarea id="snippet_html" class="code"></textarea>
      </div>
    </div>

    <div class="right-pane">
      <div class="preview-card">
        <div class="preview-bar">
          <span>실시간 미리보기</span>
          <span id="targetLabel">스킨 #${shopNo} · /layout/basic/main.html</span>
        </div>
        <div class="preview-stage" id="previewStage"></div>
      </div>

      <div class="preview-card">
        <div class="preview-bar"><span>반영 로그</span></div>
        <pre class="log-box" id="logBox">대기 중...</pre>
      </div>
    </div>
  </div>

  <script>
    const params = new URLSearchParams(window.location.search);
    const mallEl = document.getElementById('mall_id');
    const skinEl = document.getElementById('skin_no');
    const pathEl = document.getElementById('file_path');
    const titleEl = document.getElementById('title_text');
    const descEl = document.getElementById('desc_text');
    const bgEl = document.getElementById('bg_color');
    const fgEl = document.getElementById('text_color');
    const codeEl = document.getElementById('snippet_html');
    const previewEl = document.getElementById('previewStage');
    const targetLabelEl = document.getElementById('targetLabel');
    const logBoxEl = document.getElementById('logBox');

    if (params.get('mall_id')) {
      mallEl.value = params.get('mall_id').trim();
    }

    let currentPreset = 'banner';

    function buildHtml() {
      const t = titleEl.value.replace(/</g, '&lt;');
      const d = descEl.value.replace(/</g, '&lt;');
      const bg = bgEl.value;
      const fg = fgEl.value;

      if (currentPreset === 'card') {
        return '<div style="border:1px solid #e5e7eb;border-radius:12px;padding:20px;background:' + bg + ';color:' + fg + ';">' +
          '<div style="font-size:12px;opacity:0.8;margin-bottom:6px;">REALBOX CARD</div>' +
          '<h3 style="margin:0 0 8px;font-size:20px;">' + t + '</h3>' +
          '<p style="margin:0;font-size:14px;opacity:0.9;">' + d + '</p>' +
          '</div>';
      }
      if (currentPreset === 'notice') {
        return '<div style="border-left:4px solid #2563eb;padding:14px 18px;background:' + bg + ';color:' + fg + ';border-radius:6px;">' +
          '<strong style="display:block;font-size:15px;margin-bottom:4px;">' + t + '</strong>' +
          '<span style="font-size:13px;">' + d + '</span>' +
          '</div>';
      }
      return '<div style="padding:24px;border-radius:12px;background:' + bg + ';color:' + fg + ';">' +
        '<h2 style="margin:0 0 8px;font-size:22px;">' + t + '</h2>' +
        '<p style="margin:0;font-size:14px;opacity:0.9;">' + d + '</p>' +
        '</div>';
    }

    function syncFromControls() {
      codeEl.value = buildHtml();
      syncFromCode();
    }

    function syncFromCode() {
      previewEl.innerHTML = codeEl.value;
      targetLabelEl.textContent = '스킨 #' + (skinEl.value || '1') + ' · ' + (pathEl.value || '/layout/basic/main.html');
    }

    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        currentPreset = btn.dataset.preset;
        syncFromControls();
      });
    });

    [titleEl, descEl, bgEl, fgEl].forEach((el) => el.addEventListener('input', syncFromControls));
    [codeEl, skinEl, pathEl].forEach((el) => el.addEventListener('input', syncFromCode));

    document.getElementById('applyBtn').addEventListener('click', async () => {
      const targetMall = mallEl.value.trim();
      if (!targetMall) {
        logBoxEl.textContent = '쇼핑몰 ID를 먼저 입력하세요.';
        return;
      }
      logBoxEl.textContent = '스킨 반영 중...';
      try {
        const res = await fetch('/api/skin/patch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mall_id: targetMall,
            skin_no: skinEl.value.trim(),
            file_path: pathEl.value.trim(),
            snippet_html: codeEl.value,
          }),
        });
        const data = await res.json();
        logBoxEl.textContent = JSON.stringify(data, null, 2);
      } catch (err) {
        logBoxEl.textContent = '오류: ' + err.message;
      }
    });

    document.getElementById('refreshBtn').addEventListener('click', async () => {
      const targetMall = mallEl.value.trim();
      if (!targetMall) {
        logBoxEl.textContent = '쇼핑몰 ID를 먼저 입력하세요.';
        return;
      }
      logBoxEl.textContent = '토큰 갱신 중...';
      try {
        const res = await fetch('/api/token/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mall_id: targetMall }),
        });
        const data = await res.json();
        logBoxEl.textContent = JSON.stringify(data, null, 2);
      } catch (err) {
        logBoxEl.textContent = '오류: ' + err.message;
      }
    });

    syncFromControls();
  </script>
</body>
</html>`;
}
