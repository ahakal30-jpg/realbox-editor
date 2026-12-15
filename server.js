const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 8080;
const CLIENT_ID = process.env.CAFE24_CLIENT_ID || 'fDU6TYLkd6VQpPhtQ2hXZH';
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || '';
const REDIRECT_URI =
  process.env.CAFE24_REDIRECT_URI ||
  'https://extraordinary-enthusiasm-production-f2e00907.up.railway.app/callback';
const CAFE24_API_VERSION = process.env.CAFE24_API_VERSION || '2026-09-01';
const TOKEN_STORE_PATH = path.join('/tmp', 'cafe24-tokens.json');

const START_MARKER = '<!-- REALBOX_START -->';
const END_MARKER = '<!-- REALBOX_END -->';

function loadTokens() {
  try {
    if (fs.existsSync(TOKEN_STORE_PATH)) {
      return JSON.parse(fs.readFileSync(TOKEN_STORE_PATH, 'utf8'));
    }
  } catch (err) {
    console.error('토큰 파일 읽기 실패:', err.message);
  }
  return {};
}

function saveTokens(store) {
  try {
    fs.writeFileSync(TOKEN_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.error('토큰 파일 저장 실패:', err.message);
  }
}

function getBasicAuthHeader() {
  const encoded = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  return `Basic ${encoded}`;
}

async function requestToken(mallId, params) {
  const tokenUrl = `https://${mallId}.cafe24api.com/api/v2/oauth/token`;
  const body = new URLSearchParams(params);

  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      Authorization: getBasicAuthHeader(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error_description || data.error || `토큰 요청 실패 (${res.status})`);
  }

  const store = loadTokens();
  store[mallId] = {
    mall_id: mallId,
    access_token: data.access_token,
    refresh_token: data.refresh_token || store[mallId]?.refresh_token || '',
    expires_at: data.expires_at,
    refresh_token_expires_at: data.refresh_token_expires_at,
    updated_at: new Date().toISOString(),
  };
  saveTokens(store);
  return store[mallId];
}

async function getValidAccessToken(mallId) {
  const store = loadTokens();
  const current = store[mallId];
  if (!current) {
    throw new Error(`저장된 토큰이 없습니다 (${mallId}). 먼저 앱 테스트 실행/인증을 진행하세요.`);
  }

  const expiresAtMs = current.expires_at ? Date.parse(current.expires_at) : 0;
  const shouldRefresh =
    !current.access_token || (expiresAtMs && Date.now() >= expiresAtMs - 5 * 60 * 1000);

  if (shouldRefresh && current.refresh_token) {
    const refreshed = await requestToken(mallId, {
      grant_type: 'refresh_token',
      refresh_token: current.refresh_token,
    });
    return refreshed.access_token;
  }

  return current.access_token;
}

function replaceBetweenMarkers(originalHtml, snippetHtml) {
  if (originalHtml.includes(START_MARKER) && originalHtml.includes(END_MARKER)) {
    const startIdx = originalHtml.indexOf(START_MARKER) + START_MARKER.length;
    const endIdx = originalHtml.indexOf(END_MARKER, startIdx);
    if (endIdx !== -1) {
      return (
        originalHtml.slice(0, startIdx) +
        `\n${snippetHtml}\n` +
        originalHtml.slice(endIdx)
      );
    }
  }
  return `${originalHtml}\n${START_MARKER}\n${snippetHtml}\n${END_MARKER}\n`;
}

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'realbox-editor' });
});

app.get('/callback', async (req, res) => {
  const { code, mall_id, error, error_description } = req.query;

  if (error) {
    return res.status(400).send(`인증 오류: ${error} (${error_description || ''})`);
  }
  if (!code || !mall_id) {
    return res.status(400).send('code 또는 mall_id 파라미터가 없습니다.');
  }
  if (!CLIENT_SECRET) {
    return res.status(500).send('Railway Variables에 CAFE24_CLIENT_SECRET이 설정되지 않았습니다.');
  }

  try {
    await requestToken(String(mall_id), {
      grant_type: 'authorization_code',
      code: String(code),
      redirect_uri: REDIRECT_URI,
    });
    res.redirect(`/?mall_id=${encodeURIComponent(String(mall_id))}&auth=success`);
  } catch (err) {
    res.status(500).send(`토큰 발급 실패: ${err.message}`);
  }
});

app.post('/api/token/refresh', async (req, res) => {
  const mallId = String(req.body.mall_id || '').trim();
  if (!mallId) {
    return res.status(400).json({ ok: false, error: 'mall_id가 필요합니다.' });
  }
  try {
    const store = loadTokens();
    const refreshToken = store[mallId]?.refresh_token;
    if (!refreshToken) {
      return res.status(400).json({ ok: false, error: '갱신할 refresh_token이 없습니다.' });
    }
    const updated = await requestToken(mallId, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    res.json({
      ok: true,
      mall_id: mallId,
      expires_at: updated.expires_at,
      refresh_token_expires_at: updated.refresh_token_expires_at,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/skin/patch', async (req, res) => {
  const mallId = String(req.body.mall_id || '').trim();
  const skinNo = String(req.body.skin_no || '1').trim();
  const filePath = String(req.body.file_path || '/layout/basic/main.html').trim();
  const snippetHtml = String(req.body.snippet_html || '');

  if (!mallId || !filePath) {
    return res.status(400).json({ ok: false, error: 'mall_id와 file_path는 필수입니다.' });
  }

  try {
    const accessToken = await getValidAccessToken(mallId);
    const endpoint = `https://${mallId}.cafe24api.com/api/v2/admin/themes/${encodeURIComponent(
      skinNo
    )}/pages?path=${encodeURIComponent(filePath)}`;

    const getRes = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'X-Cafe24-Api-Version': CAFE24_API_VERSION,
      },
    });

    const getJson = await getRes.json();
    if (!getRes.ok) {
      return res.status(getRes.status).json({
        ok: false,
        step: 'read_skin_page',
        error: getJson.error?.message || getJson.error || '스킨 파일 조회 실패',
        raw: getJson,
      });
    }

    const currentSource =
      getJson.page?.source ||
      getJson.pages?.[0]?.source ||
      getJson.source ||
      '';

    const nextSource = replaceBetweenMarkers(currentSource, snippetHtml);

    const putRes = await fetch(endpoint, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'X-Cafe24-Api-Version': CAFE24_API_VERSION,
      },
      body: JSON.stringify({
        shop_no: 1,
        request: {
          path: filePath,
          source: nextSource,
        },
      }),
    });

    const putJson = await putRes.json();
    if (!putRes.ok) {
      return res.status(putRes.status).json({
        ok: false,
        step: 'update_skin_page',
        error: putJson.error?.message || putJson.error || '스킨 파일 덮어쓰기 실패',
        raw: putJson,
      });
    }

    res.json({
      ok: true,
      mall_id: mallId,
      skin_no: skinNo,
      file_path: filePath,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/', (req, res) => {
  const store = loadTokens();
  const mallIds = Object.keys(store);
  const selectedMall = String(req.query.mall_id || mallIds[0] || '');
  const tokenInfo = selectedMall ? store[selectedMall] : null;

  res.type('html').send(`<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>리일박스 카페24 스킨 에디터</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 820px; margin: 32px auto; padding: 0 16px; color: #18181b; }
    .card { border: 1px solid #e4e4e7; border-radius: 10px; padding: 18px; margin-bottom: 16px; }
    label { display: block; font-size: 13px; font-weight: 600; margin: 12px 0 6px; }
    input, textarea { width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid #d4d4d8; border-radius: 8px; font-size: 14px; }
    textarea { min-height: 180px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    button { margin-top: 14px; padding: 10px 16px; border: 0; border-radius: 8px; background: #4f46e5; color: #fff; font-weight: 600; cursor: pointer; }
    button.secondary { background: #3f3f46; margin-left: 8px; }
    pre { background: #f4f4f5; padding: 12px; border-radius: 8px; overflow: auto; font-size: 12px; }
    .ok { color: #15803d; font-weight: 600; }
    .warn { color: #b45309; font-weight: 600; }
  </style>
</head>
<body>
  <h1>리일박스 카페24 스킨 에디터</h1>
  <div class="card">
    <div><strong>OAuth 토큰 상태:</strong> ${
      tokenInfo
        ? `<span class="ok">연결됨 (${selectedMall})</span> · 만료: ${tokenInfo.expires_at || '확인됨'}`
        : `<span class="warn">토큰 없음</span> · Cafe24 개발자센터에서 앱 테스트 실행을 먼저 진행하세요.`
    }</div>
    <div style="margin-top:8px;font-size:13px;color:#52525b;">Redirect URI: <code>${REDIRECT_URI}</code></div>
  </div>

  <form id="patchForm" class="card">
    <label for="mall_id">쇼핑몰 ID (mall_id)</label>
    <input id="mall_id" name="mall_id" value="${selectedMall}" placeholder="예: myshopid" required />

    <label for="skin_no">스킨 번호 (skin_no)</label>
    <input id="skin_no" name="skin_no" value="1" required />

    <label for="file_path">수정할 스킨 파일 경로 (file_path)</label>
    <input id="file_path" name="file_path" value="/layout/basic/main.html" required />

    <label for="snippet_html">삽입/교체할 HTML 조각 (마커 ${START_MARKER} ~ ${END_MARKER} 사이만 덮어쓰기)</label>
    <textarea id="snippet_html" name="snippet_html"><div class="realbox-banner">리일박스 영역</div></textarea>

    <button type="submit">부분 덮어쓰기 반영</button>
    <button type="button" class="secondary" id="refreshBtn">토큰 수동 갱신</button>
  </form>

  <div class="card">
    <strong>실행 결과</strong>
    <pre id="resultBox">대기 중...</pre>
  </div>

  <script>
    const resultBox = document.getElementById('resultBox');
    document.getElementById('patchForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      resultBox.textContent = '요청 중...';
      const payload = {
        mall_id: document.getElementById('mall_id').value,
        skin_no: document.getElementById('skin_no').value,
        file_path: document.getElementById('file_path').value,
        snippet_html: document.getElementById('snippet_html').value,
      };
      const res = await fetch('/api/skin/patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      resultBox.textContent = JSON.stringify(json, null, 2);
    });

    document.getElementById('refreshBtn').addEventListener('click', async () => {
      resultBox.textContent = '토큰 갱신 중...';
      const mall_id = document.getElementById('mall_id').value;
      const res = await fetch('/api/token/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mall_id }),
      });
      const json = await res.json();
      resultBox.textContent = JSON.stringify(json, null, 2);
    });
  </script>
</body>
</html>`);
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on port ${PORT}`);
});
