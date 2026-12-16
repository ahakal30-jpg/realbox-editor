(() => {
  if (window.__REALBOX_RUNTIME_LOADED__) return;
  window.__REALBOX_RUNTIME_LOADED__ = true;

  const API_BASE = "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app";
  const DEFAULT_MALL_ID = "realbox30";

  function getMallId() {
    try {
      const srcEl = document.getElementById("dbj-runtime");
      if (srcEl && srcEl.src) {
        const u = new URL(srcEl.src, window.location.origin);
        const qMall = u.searchParams.get("mall_id");
        if (qMall) return qMall;
      }
      const pageParams = new URLSearchParams(window.location.search);
      if (pageParams.get("mall_id")) return pageParams.get("mall_id");
      if (window.CAFE24 && window.CAFE24.SHOP && window.CAFE24.SHOP.getMallID) {
        return window.CAFE24.SHOP.getMallID();
      }
    } catch (_) {}
    return DEFAULT_MALL_ID;
  }

  function isVideoUrl(url) {
    return /\.(mp4|webm|ogg)(\?|$)/i.test(String(url || ""));
  }

  function fetchWithTimeout(url, timeoutMs = 5000) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    return fetch(url, {
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    }).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  async function ensureTokenConnection(mallId) {
    try {
      const res = await fetchWithTimeout(
        `${API_BASE}/api/token-status?mall_id=${encodeURIComponent(mallId)}`,
        4000
      );
      if (!res.ok) return { ok: false, connected: false };
      const status = await res.json();
      if (status && status.connected === false && status.refresh_token_expired === false) {
        await fetchWithTimeout(`${API_BASE}/auth/refresh`, 4000).catch(() => null);
      }
      return status;
    } catch (_) {
      return { ok: false, connected: false };
    }
  }

  function renderGroupItems(selectorClass, groupData) {
    const items = ((groupData && groupData.items) || []).filter(
      (it) => it && it.active !== false && it.mediaUrl
    );
    if (!items.length) return;

    const targets = document.querySelectorAll("." + CSS.escape(selectorClass));
    if (!targets.length) return;

    targets.forEach((container) => {
      const frag = document.createDocumentFragment();
      items.forEach((it) => {
        const mediaEl = document.createElement(isVideoUrl(it.mediaUrl) ? "video" : "img");
        mediaEl.src = it.mediaUrl;
        mediaEl.style.width = "100%";
        mediaEl.style.display = "block";

        if (isVideoUrl(it.mediaUrl)) {
          mediaEl.autoplay = true;
          mediaEl.muted = true;
          mediaEl.loop = true;
          mediaEl.playsInline = true;
        } else {
          mediaEl.alt = it.text1 || "";
          mediaEl.loading = "lazy";
        }

        if (it.linkUrl) {
          const link = document.createElement("a");
          link.href = it.linkUrl;
          link.appendChild(mediaEl);
          frag.appendChild(link);
        } else {
          frag.appendChild(mediaEl);
        }
      });
      container.replaceChildren(frag);
    });
  }

  async function run() {
    const mallId = getMallId();
    await ensureTokenConnection(mallId);

    try {
      const res = await fetchWithTimeout(
        `${API_BASE}/api/data?mall_id=${encodeURIComponent(mallId)}&v=${Date.now()}`,
        5000
      );
      if (!res.ok) return;
      const groups = await res.json();
      Object.entries(groups || {}).forEach(([cls, groupData]) => {
        renderGroupItems(cls, groupData);
      });
    } catch (err) {
      console.error("[Realbox Runtime] 데이터 연결 실패:", err);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run, { once: true });
  } else {
    run();
  }
})();
