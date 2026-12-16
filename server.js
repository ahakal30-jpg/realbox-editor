require('dotenv').config();
const express = require('express');
const crypto = require('crypto');

const app = express();
app.use(express.json({ limit: '1mb' }));

// 환경 변수에서 민감 정보 읽기 (코드나 프론트엔드에 직접 적지 않음)
const PORT = process.env.PORT || 3000;
const CLIENT_ID = process.env.CAFE24_CLIENT_ID || '';
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.CAFE24_REDIRECT_URI || '';
const DEFAULT_SCOPE = process.env.CAFE24_SCOPE || 'mall.read_design,mall.write_design';

// 서버 메모리 저장소 (실운영에서는 DB나 암호화된 저장소로 교체 권장)
const authStateStore = new Map(); // state -> { mallId, createdAt }
const tokenStore = new Map();     // mallId -> { accessToken, refreshToken, expiresAt, updatedAt }
const rollbackStore = new Map();  // `${mallId}:${skinNo}:${filePath}` -> previousSources

// 1) mall_id 형식 검증
function isValidMallId(mallId) {
  return typeof mallId === 'string' && /^[a-z0-9-]+$/i.test(mallId.trim());
}

// 2) 이미지·영상 소스 URL 안전 검증 (https:// 또는 루트 상대경로만 허용)
function isSafeMediaUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^javascript:/i.test(trimmed) || /^data:text\/html/i.test(trimmed)) {
    return false;
  }
  return trimmed.startsWith('https://') || trimmed.startsWith('/');
}

// 3) 파일 경로 안전 검증 (상위 경로 이동 ../ 차단)
function isSafeFilePath(filePath) {
  if (typeof filePath !== 'string') return false;
  const normalized = filePath.trim();
  if (!normalized || normalized.includes('..') || normalized.startsWith('http')) {
    return false;
  }
  return true;
}

// 4) 카페24 인증 시작 (state 생성 후 인증코드 요청 URL 반환)
app.get('/auth/start', (req, res) => {
  const mallId = (req.query.mall_id || '').trim();
  if (!isValidMallId(mallId)) {
    return res.status(400).json({ ok: false, message: '올바른 mall_id가 필요합니다.' });
  }
  if (!CLIENT_ID || !REDIRECT_URI) {
    return res.status(500).json({ ok: false, message: '서버 환경변수(CLIENT_ID, REDIRECT_URI)를 확인하세요.' });
  }

  const state = crypto.randomBytes(16).toString('hex');
  authStateStore.set(state, { mallId, createdAt: Date.now() });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    state,
    redirect_uri: REDIRECT_URI,
    scope: DEFAULT_SCOPE
  });

  const authorizeUrl = `https://${mallId}.cafe24api.com/api/v2/oauth/authorize?${params.toString()}`;
  return res.json({ ok: true, authorizeUrl });
});

// 5) 카페24 OAuth 콜백 (state 검증 및 액세스 토큰 발급)
app.get('/auth/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || !state || typeof state !== 'string') {
      return res.status(400).send('인증 파라미터(code, state)가 누락되었습니다.');
    }

    const record = authStateStore.get(state);
    authStateStore.delete(state); // 일회성 검증 후 즉시 삭제

    if (!record || Date.now() - record.createdAt > 10 * 60 * 1000) {
      return res.status(400).send('인증 state가 만료되었거나 올바르지 않습니다.');
    }

    const mallId = record.mallId;
    const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');

    const tokenRes = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: REDIRECT_URI
      }).toString()
    });

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.status(400).json({ ok: false, message: '토큰 발급 실패', detail: tokenData });
    }

    const expiresInSec = Number(tokenData.expires_in || 7200);
    tokenStore.set(mallId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
      expiresAt: Date.now() + expiresInSec * 1000,
      updatedAt: Date.now()
    });

    return res.send(`<h3>${mallId} 토큰 저장 완료</h3><p>이제 에디터로 돌아가 테스트를 진행하세요.</p>`);
  } catch (err) {
    return res.status(500).json({ ok: false, message: '콜백 처리 중 오류 발생', error: err.message });
  }
});

// 6) 만료 임박 시 액세스 토큰 재발급 헬퍼
async function getValidAccessToken(mallId) {
  const current = tokenStore.get(mallId);
  if (!current) {
    throw new Error('저장된 토큰이 없습니다. 먼저 인증을 진행하세요.');
  }

  // 만료 5분 전이면 refresh_token으로 재발급
  if (Date.now() > current.expiresAt - 5 * 60 * 1000 && current.refreshToken) {
    const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
    const refreshRes = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: current.refreshToken
      }).toString()
    });

    const refreshData = await refreshRes.json();
    if (refreshRes.ok && refreshData.access_token) {
      const expiresInSec = Number(refreshData.expires_in || 7200);
      const nextToken = {
        accessToken: refreshData.access_token,
        refreshToken: refreshData.refresh_token || current.refreshToken,
        expiresAt: Date.now() + expiresInSec * 1000,
        updatedAt: Date.now()
      };
      tokenStore.set(mallId, nextToken);
      return nextToken.accessToken;
    }
  }

  return current.accessToken;
}

// 7) HTML 내 이미지·영상 소스(src, poster, <source>)만 선별 치환
function replaceMediaSourcesInHtml(html, replacements = []) {
  let updatedHtml = html;

  for (const item of replacements) {
    if (!item || !isSafeMediaUrl(item.newUrl)) {
      throw new Error('허용되지 않은 이미지/영상 URL이 포함되어 있습니다.');
    }
    if (typeof item.oldUrl === 'string' && item.oldUrl.trim()) {
      const escapedOld = item.oldUrl.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // src="...", poster="...", <source src="..."> 값 치환
      const attrRegex = new RegExp(`((?:src|poster)\\s*=\\s*["'])${escapedOld}(["'])`, 'g');
      updatedHtml = updatedHtml.replace(attrRegex, `$1${item.newUrl.trim()}$2`);
    }
  }

  return updatedHtml;
}

// 8) 덮어쓰기 저장 및 직전 상태 되돌리기 API
app.post('/api/banner/overwrite', async (req, res) => {
  try {
    const {
      mallId,
      skinNo = '1',
      filePath,
      currentHtml,
      replacements = [],
      isRollback = false
    } = req.body || {};

    if (!isValidMallId(mallId)) {
      return res.status(400).json({ ok: false, message: 'mallId가 올바르지 않습니다.' });
    }
    if (!isSafeFilePath(filePath)) {
      return res.status(400).json({ ok: false, message: '허용되지 않은 파일 경로입니다.' });
    }
    if (typeof currentHtml !== 'string') {
      return res.status(400).json({ ok: false, message: '대상 HTML 내용이 필요합니다.' });
    }

    const historyKey = `${mallId}:${skinNo}:${filePath}`;
    let nextHtml = currentHtml;

    if (isRollback) {
      const prevSnapshot = rollbackStore.get(historyKey);
      if (!prevSnapshot || typeof prevSnapshot.html !== 'string') {
        return res.status(400).json({ ok: false, message: '되돌릴 이전 상태가 없습니다.' });
      }
      nextHtml = prevSnapshot.html;
    } else {
      // 덮어쓰기 직전 원본 HTML 스냅샷 저장
      rollbackStore.set(historyKey, {
        html: currentHtml,
        savedAt: Date.now()
      });
      nextHtml = replaceMediaSourcesInHtml(currentHtml, replacements);
    }

    // 토큰 확보 (만료 임박 시 자동 재발급)
    const accessToken = await getValidAccessToken(mallId);

    // 실제 카페24 Admin API 호출 지점 (스킨/페이지 수정 엔드포인트와 연동)
    // 필요에 따라 기존에 쓰시던 카페24 API 호출 함수로 연결하세요.
    const apiUrl = `https://${mallId}.cafe24api.com/api/v2/admin/themes/${skinNo}/pages`;

    return res.json({
      ok: true,
      isRollback,
      mallId,
      skinNo,
      filePath,
      apiTarget: apiUrl,
      hasToken: Boolean(accessToken),
      updatedHtml: nextHtml
    });
  } catch (err) {
    return res.status(400).json({ ok: false, message: err.message || '처리 중 오류 발생' });
  }
});

app.listen(PORT, () => {
  console.log(`Banner Manager server running on port ${PORT}`);
});
