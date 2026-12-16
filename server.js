const express = require('express');
const crypto = require('crypto');
const app = express();

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const CLIENT_ID = process.env.CAFE24_CLIENT_ID || 'fDU6TYLkd6VQpPhtQ2hXZH';
const CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.CAFE24_REDIRECT_URI || 'https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app/auth/callback';

const tokenStore = new Map();
const savedBannerStore = new Map();

function verifyCafe24Hmac(queryObj = {}) {
  if (!CLIENT_SECRET || !queryObj.hmac) return false;
  const { hmac, ...rest } = queryObj;
  const sortedQuery = Object.keys(rest)
    .sort()
    .map((key) => `${key}=${Array.isArray(rest[key]) ? rest[key].join(',') : rest[key]}`)
    .join('&');

  const digest = crypto
    .createHmac('sha256', CLIENT_SECRET)
    .update(sortedQuery)
    .digest('base64');

  const a = Buffer.from(String(hmac));
  const b = Buffer.from(digest);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.use((req, res, next) => {
  if (req.path === '/' || req.path === '/api/banner/overwrite' || req.path === '/auth/callback') {
    return next();
  }
  if (req.query && req.query.hmac && !verifyCafe24Hmac(req.query)) {
    return res.status(401).send('유효하지 않은 앱 요청 서명(hmac)입니다.');
  }
  return next();
});

app.get('/', (req, res) => {
  return res.status(200).json({
    ok: true,
    service: 'reelbox-editor-server',
    endpoints: ['/auth/callback', '/api/banner/overwrite']
  });
});

async function saveMallToken(mallId, tokenData) {
  tokenStore.set(mallId, { ...tokenData, updatedAt: Date.now() });
}

async function getValidMallToken(mallId) {
  const saved = tokenStore.get(mallId);
  if (saved && saved.access_token) {
    if (!saved.expires_at || Date.now() < saved.expires_at - 60000) {
      return saved.access_token;
    }
    if (saved.refresh_token && CLIENT_SECRET) {
      const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
      const r = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: saved.refresh_token
        })
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.access_token) {
        const nextData = {
          access_token: j.access_token,
          refresh_token: j.refresh_token || saved.refresh_token,
          expires_at: j.expires_at ? Date.parse(j.expires_at) : Date.now() + 7000 * 1000
        };
        await saveMallToken(mallId, nextData);
        return nextData.access_token;
      }
    }
  }
  return process.env[`CAFE24_TOKEN_${mallId}`] || '';
}

app.get('/auth/callback', async (req, res) => {
  try {
    const code = req.query.code;
    const mallId = req.query.mall_id || req.query.state || 'ecudemo414557';
    if (!code) return res.status(400).json({ ok: false, message: '인증코드(code)가 없습니다.' });
    if (!CLIENT_SECRET) return res.status(500).json({ ok: false, message: 'CAFE24_CLIENT_SECRET 환경변수가 필요합니다.' });

    const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: String(code),
      redirect_uri: REDIRECT_URI
    });

    const tokenRes = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });
    const tokenJson = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenJson.access_token) {
      return res.status(tokenRes.status || 400).json({ ok: false, tokenError: tokenJson });
    }

    await saveMallToken(mallId, {
      access_token: tokenJson.access_token,
      refresh_token: tokenJson.refresh_token,
      expires_at: tokenJson.expires_at ? Date.parse(tokenJson.expires_at) : Date.now() + 7000 * 1000
    });

    return res.status(200).json({ ok: true, mallId, tokenSaved: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err) });
  }
});

function overwriteImageTagHtml(html, oldSrc, newSrc) {
  if (!html || !newSrc) return html;
  const nextTag = `<img src="${newSrc}">`;
  if (oldSrc) {
    const safeOld = oldSrc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exactImgTagRegex = new RegExp(`<img\\b[^>]*?\\bsrc\\s*=\\s*["']${safeOld}["'][^>]*\\/?>`, 'gi');
    if (exactImgTagRegex.test(html)) {
      return html.replace(exactImgTagRegex, nextTag);
    }
  }
  const firstImgTagRegex = /<img\b[^>]*>/i;
  if (firstImgTagRegex.test(html)) {
    return html.replace(firstImgTagRegex, nextTag);
  }
  return html;
}

async function resolveDefaultSkinNo(mallId, token, providedSkinNo) {
  const cleanNo = String(providedSkinNo || '').trim();
  const isNumericSkinNo = /^\d+$/.test(cleanNo);
  if (isNumericSkinNo) return cleanNo;

  try {
    const res = await fetch(`https://${mallId}.cafe24api.com/api/v2/admin/themes`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Cafe24-Api-Version': '2026-12-01'
      }
    });
    const json = await res.json().catch(() => ({}));
    const themes = Array.isArray(json.themes) ? json.themes : [];
    const defaultTheme =
      themes.find((t) => t && (t.is_default === true || t.default === true)) ||
      themes.find((t) => t && (String(t.skin_code || '').includes('skin1') || String(t.theme_name || '').toLowerCase().includes('island'))) ||
      themes[0];

    if (defaultTheme) {
      const foundId = defaultTheme.skin_no || defaultTheme.skinNo || defaultTheme.theme_id;
      if (foundId !== undefined && foundId !== null && String(foundId).trim() !== '') {
        return String(foundId).trim();
      }
    }
  } catch (_) {}

  return cleanNo || 'skin-skin1';
}

app.post('/api/banner/overwrite', async (req, res) => {
  try {
    const {
      mallId = 'ecudemo414557',
      skinNo = 'skin-skin1',
      filePath = 'editor.html',
      oldSrc = '',
      newSrc = '',
      currentHtml = '',
      updatedHtml = ''
    } = req.body || {};

    const cleanFilePath = String(filePath || 'editor.html').trim() || 'editor.html';
    const nextHtml = updatedHtml || overwriteImageTagHtml(currentHtml, oldSrc, newSrc);
    const storeKey = `${mallId}:${skinNo}:${cleanFilePath}`;
    savedBannerStore.set(storeKey, {
      mallId,
      skinNo,
      filePath: cleanFilePath,
      oldSrc,
      newSrc,
      imgTag: `<img src="${newSrc}">`,
      updatedHtml: nextHtml,
      savedAt: new Date().toISOString()
    });

    const token = await getValidMallToken(mallId);
    if (!token) {
      return res.status(200).json({
        ok: true,
        saved: true,
        accountApplied: false,
        mallId,
        skinNo,
        resolvedSkinNo: skinNo,
        filePath: cleanFilePath,
        oldSrc,
        newSrc,
        registeredImageUrl: newSrc,
        updatedImgTag: `<img src="${newSrc}">`,
        updatedHtml: nextHtml,
        message: '서버에 저장 완료. 카페24 계정 스킨 반영을 위해 /auth/callback 토큰을 연결하세요.'
      });
    }

    const resolvedSkinNo = await resolveDefaultSkinNo(mallId, token, skinNo);
    const putUrl = `https://${mallId}.cafe24api.com/api/v2/admin/themes/${resolvedSkinNo}/files`;
    const putRes = await fetch(putUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Cafe24-Api-Version': '2026-12-01'
      },
      body: JSON.stringify({
        request: {
          filename: cleanFilePath,
          content: nextHtml
        }
      })
    });
    const putJson = await putRes.json().catch(() => ({}));

    return res.status(200).json({
      ok: putRes.ok,
      saved: true,
      accountApplied: putRes.ok,
      skinApplied: putRes.ok,
      mallId,
      skinNo: resolvedSkinNo,
      resolvedSkinNo,
      filePath: cleanFilePath,
      oldSrc,
      newSrc,
      registeredImageUrl: newSrc,
      updatedImgTag: `<img src="${newSrc}">`,
      updatedHtml: nextHtml,
      cafe24: putJson,
      message: putRes.ok
        ? '카페24 대표디자인 스킨 파일 반영 완료'
        : '카페24 스킨 API 호출 실패 — filePath(대상 파일 경로), cafe24 응답, 토큰/권한을 확인하세요.'
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      saved: false,
      accountApplied: false,
      error: String(err)
    });
  }
});

app.listen(process.env.PORT || 3000);
