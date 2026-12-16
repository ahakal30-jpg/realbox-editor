const express = require('express');
const crypto = require('crypto');

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = process.env.PORT || 3000;
const CLIENT_ID = process.env.CAFE24_CLIENT_ID || '';
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.CAFE24_REDIRECT_URI || '';
const DEFAULT_SCOPE = process.env.CAFE24_SCOPE || 'mall.read_design,mall.write_design';

const authStateStore = new Map();
const tokenStore = new Map();
const rollbackStore = new Map();

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidMallId(mallId) {
  return typeof mallId === 'string' && /^[a-z0-9-]+$/i.test(mallId.trim());
}

function isValidCafe24Hmac(req, secret) {
  if (!secret || !req || !req.query || typeof req.query.hmac !== 'string' || !req.query.hmac.trim()) {
    return false;
  }

  const rawQuery = (req.originalUrl || '').split('?')[1] || '';
  if (!rawQuery) {
    return false;
  }

  const pairs = rawQuery
    .split('&')
    .filter((part) => part && !part.startsWith('hmac='))
    .sort();

  const message = pairs.join('&');
  const expected = crypto.createHmac('sha256', secret).update(message).digest('base64');
  const actual = decodeURIComponent(String(req.query.hmac)).trim();

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(actual, 'utf8');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function isSafeMediaUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^javascript:/i.test(trimmed) || /^data:text\/html/i.test(trimmed)) {
    return false;
  }
  return trimmed.startsWith('https://') || trimmed.startsWith('/');
}

function isSafeFilePath(filePath) {
  if (typeof filePath !== 'string') return false;
  const normalized = filePath.trim();
  if (!normalized || normalized.includes('..') || normalized.startsWith('http')) {
    return false;
  }
  return true;
}

app.get('/', (req, res) => {
  if (!isValidCafe24Hmac(req, CLIENT_SECRET)) {
    return res.status(401).send('유효하지 않은 앱 요청 서명(hmac)입니다.');
  }

  const mallId = String(req.query.mall_id || '').trim();
  const safeMallId = escapeHtml(mallId || '미입력');
  return res.send(`
    <div style="font-family: sans-serif; padding: 24px;">
      <h3>리일박스 에디터 연결 확인</h3>
      <p>쇼핑몰 ID: <strong>${safeMallId}</strong></p>
      <p>서버가 정상 실행 중입니다.</p>
    </div>
  `);
});

app.get('/auth/start', (req, res) => {
  const mallId = String(req.query.mall_id || '').trim();
  if (!isValidMallId(mallId)) {
    return res.status(400).json({ ok: false, message: '올바른 mall_id가 필요합니다.' });
  }
  if (!CLIENT_ID || !REDIRECT_URI) {
    return res.status(500).json({ ok: false, message: '서버 환경변수 설정을 확인하세요.' });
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

app.get('/auth/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || !state || typeof state !== 'string') {
      return res.status(400).send('인증 파라미터가 누락되었습니다.');
    }

    const record = authStateStore.get(state);
    authStateStore.delete(state);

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
      return res.status(400).json({ ok: false, message: '토큰 발급에 실패했습니다.' });
    }

    const expiresInSec = Number(tokenData.expires_in || 7200);
    tokenStore.set(mallId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
      expiresAt: Date.now() + expiresInSec * 1000,
      updatedAt: Date.now()
    });

    const safeMallId = escapeHtml(mallId);
    return res.send(`<h3>${safeMallId} 토큰 저장 완료</h3><p>이제 에디터로 돌아가 테스트를 진행하세요.</p>`);
  } catch (err) {
    return res.status(500).json({ ok: false, message: '인증 처리 중 오류가 발생했습니다.' });
  }
});

async function getValidAccessToken(mallId) {
  const current = tokenStore.get(mallId);
  if (!current) {
    throw new Error('저장된 토큰이 없습니다. 먼저 인증을 진행하세요.');
  }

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

function replaceMediaSourcesInHtml(html, replacements = []) {
  let updatedHtml = html;

  for (const item of replacements) {
    if (!item || !isSafeMediaUrl(item.newUrl)) {
      throw new Error('허용되지 않은 이미지/영상 URL이 포함되어 있습니다.');
    }
    if (typeof item.oldUrl === 'string' && item.oldUrl.trim()) {
      const escapedOld = item.oldUrl.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const attrRegex = new RegExp(`((?:src|poster)\\s*=\\s*["'])${escapedOld}(["'])`, 'g');
      updatedHtml = updatedHtml.replace(attrRegex, `$1${item.newUrl.trim()}$2`);
    }
  }

  return updatedHtml;
}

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
      rollbackStore.set(historyKey, {
        html: currentHtml,
        savedAt: Date.now()
      });
      nextHtml = replaceMediaSourcesInHtml(currentHtml, replacements);
    }

    const accessToken = await getValidAccessToken(mallId);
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
