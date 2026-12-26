/**
 * MISA VNPay Auto — MV3 Background Service Worker
 * Relays anonymized error telemetry to Google Apps Script Web App cleanly
 * (immune to MISA page CSP & CORS redirects from script.google.com -> script.googleusercontent.com).
 */
'use strict';

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'MVNP_SEND_TELEMETRY') return false;
  if (!sender || sender.id !== chrome.runtime.id) {
    sendResponse({ ok: false, error: 'Unauthorized sender.' });
    return false;
  }

  const url = String(msg.url || '').trim();
  const isAppsScript = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/i.test(url);
  const isCfWorker = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev(?:\/.*)?$/i.test(url);
  if (!isAppsScript && !isCfWorker) {
    sendResponse({ ok: false, error: 'URL telemetry không hợp lệ (cần Apps Script /exec hoặc Cloudflare Worker).' });
    return false;
  }

  (async () => {
    const postOnce = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(msg.payload || {}),
          redirect: 'follow',
          cache: 'no-store',
          signal: controller.signal
        });
        const text = await resp.text();
        let parsed = null;
        try {
          parsed = JSON.parse(text);
        } catch (_) {}
        if (resp.ok && parsed && parsed.ok === true) {
          return { ok: true, row: parsed.row || null, retryable: false };
        }
        return {
          ok: false,
          retryable: resp.status >= 500 || resp.status === 429,
          error: (parsed && parsed.error) || `HTTP ${resp.status}: ${text.slice(0, 120)}`
        };
      } catch (err) {
        return { ok: false, retryable: true, error: (err && err.message) || String(err) };
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let res = await postOnce();
      if (!res.ok && res.retryable) {
        await new Promise((r) => setTimeout(r, 800));
        res = await postOnce();
      }
      sendResponse({ ok: res.ok, row: res.row, error: res.error });
    } catch (err) {
      sendResponse({ ok: false, error: (err && err.message) || String(err) });
    }
  })();

  return true; // keep message channel open for async response
});
