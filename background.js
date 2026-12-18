/**
 * MISA VNPay Auto — MV3 Background Service Worker
 * Relays anonymized error telemetry to Google Apps Script Web App cleanly
 * (immune to MISA page CSP & CORS redirects from script.google.com -> script.googleusercontent.com).
 */
'use strict';

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'MVNP_SEND_TELEMETRY') return false;

  const url = String(msg.url || '').trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/i.test(url)) {
    sendResponse({ ok: false, error: 'URL Apps Script không hợp lệ (cần dạng https://script.google.com/macros/s/.../exec).' });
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
          return { ok: true, row: parsed.row || null };
        }
        return {
          ok: false,
          error: (parsed && parsed.error) || `HTTP ${resp.status}: ${text.slice(0, 120)}`
        };
      } catch (err) {
        return { ok: false, error: (err && err.message) || String(err) };
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let res = await postOnce();
      if (!res.ok) {
        res = await postOnce();
      }
      sendResponse(res);
    } catch (err) {
      sendResponse({ ok: false, error: (err && err.message) || String(err) });
    }
  })();

  return true; // keep message channel open for async response
});
