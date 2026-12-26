/**
 * MISA VNPay Auto — Privacy-First Anonymized Error Telemetry
 *
 * Guarantees:
 * - Strips UUIDs, invoice numbers (6..12 digits), voucher codes (PT/BH/XK...),
 *   formatted VND money amounts, and dates before sending.
 * - NEVER sends customer names, company names, Excel file contents, or money totals.
 * - Deduplicates identical errors (60s window) & rate-limits (max 25/hour).
 * - Toggleable ON/OFF anytime by the user; webhook URL can be baked at release-build time
 *   (via GitHub Secret ERROR_WEBHOOK_URL) or configured locally in Settings.
 */
(function (root) {
  'use strict';

  // Replaced automatically during GitHub Actions build if Secret ERROR_WEBHOOK_URL is set.
  const BUILTIN_WEBHOOK_URL = '__MVNP_ERROR_WEBHOOK_URL__';
  const STORAGE_KEYS = {
    enabled: 'mvnp_telemetry_enabled',
    url: 'mvnp_telemetry_url',
    machineId: 'mvnp_machine_id'
  };

  const state = {
    loaded: false,
    enabled: true,
    customUrl: '',
    machineId: '',
    recentFingerprints: new Map(), // fingerprint -> timestamp
    sentTimestamps: [],
    runTimestamps: []
  };

  function isValidTelemetryUrl(url) {
    const u = String(url || '').trim();
    return (
      /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(\?.*)?$/i.test(u) ||
      /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev(?:\/.*)?$/i.test(u)
    );
  }

  function isValidAppsScriptUrl(url) {
    return isValidTelemetryUrl(url);
  }

  function getBuiltinUrl() {
    if (typeof BUILTIN_WEBHOOK_URL === 'string' && isValidTelemetryUrl(BUILTIN_WEBHOOK_URL)) {
      return BUILTIN_WEBHOOK_URL;
    }
    return '';
  }

  function getActiveUrl() {
    return getBuiltinUrl() || (state.customUrl || '').trim();
  }

  function getVersion() {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) {
        return chrome.runtime.getManifest().version || '2.1.0';
      }
    } catch (_) {}
    return '2.1.0';
  }

  function generateMachineId() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return 'PC-' + crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
      }
    } catch (_) {}
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'PC-';
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }

  function loadConfig(cb) {
    const finish = (data) => {
      if (data && typeof data[STORAGE_KEYS.enabled] === 'boolean') {
        state.enabled = data[STORAGE_KEYS.enabled];
      }
      if (data && typeof data[STORAGE_KEYS.url] === 'string') {
        state.customUrl = data[STORAGE_KEYS.url].trim();
      }
      if (data && typeof data[STORAGE_KEYS.machineId] === 'string' && data[STORAGE_KEYS.machineId]) {
        state.machineId = data[STORAGE_KEYS.machineId];
      } else {
        state.machineId = generateMachineId();
        try {
          if (chrome && chrome.storage && chrome.storage.local) {
            chrome.storage.local.set({ [STORAGE_KEYS.machineId]: state.machineId });
          }
        } catch (_) {}
      }
      state.loaded = true;
      if (cb) cb(getConfig());
    };

    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(
          [STORAGE_KEYS.enabled, STORAGE_KEYS.url, STORAGE_KEYS.machineId],
          finish
        );
        return;
      }
    } catch (_) {}
    finish({});
  }

  function saveConfig(patch) {
    if (patch && typeof patch.enabled === 'boolean') {
      state.enabled = patch.enabled;
    }
    if (patch && typeof patch.customUrl === 'string') {
      state.customUrl = patch.customUrl.trim();
    }
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({
          [STORAGE_KEYS.enabled]: state.enabled,
          [STORAGE_KEYS.url]: state.customUrl
        });
      }
    } catch (_) {}
    return getConfig();
  }

  function getConfig() {
    const builtin = getBuiltinUrl();
    const activeUrl = getActiveUrl();
    return {
      enabled: state.enabled,
      customUrl: state.customUrl,
      builtinConfigured: Boolean(builtin),
      activeUrl: activeUrl,
      ready: state.enabled && isValidAppsScriptUrl(activeUrl),
      machineId: state.machineId || 'PC-0000'
    };
  }

  /**
   * Strictly strip all accounting & personal identifiers before any remote transmission.
   */
  function sanitizeText(raw, maxLen) {
    let s = String(raw == null ? '' : raw);
    // Strip UUIDs
    s = s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
    // Strip Vietnamese voucher refs & invoice numbers (HĐ 1234, Số hóa đơn 1234, PT08167, NVK00012...)
    s = s.replace(/\b(?:HĐ|HD|Số\s+hóa\s+đơn|So\s+hoa\s+don)\s*\d{1,12}\b/gi, 'HĐ <num>');
    s = s.replace(/\b(?:PT|BH|XK|NK|PC|NVK|HD|HĐ)[A-Z0-9/_-]{3,16}\b/gi, '<ref>');
    // Strip Vietnamese tax codes (10 digits or 10-3 branch), phone numbers, and standalone invoice numbers (5..12 digits)
    s = s.replace(/\b\d{10}(?:-\d{3})?\b/g, '<taxcode>');
    s = s.replace(/\b0\d{2,3}[\s.-]?\d{3}[\s.-]?\d{3,4}\b/g, '<phone>');
    s = s.replace(/\b\d{5,12}\b/g, '<num>');
    // Strip company names (CÔNG TY / CONG TY ...)
    s = s.replace(/\b(?:CÔNG\s+TY|CONG\s+TY)\b[^|;\n"']{2,60}/gi, '<company>');
    // Strip customer names with or without colon / Vietnamese diacritics
    s = s.replace(/((?:khách hàng|khach hang|kh|người mua|nguoi mua|đơn vị|don vi)\s*(?:[:=]\s*|\s+))[^|;\n"']{2,60}/gi, '$1<customer>');
    // Strip formatted VND money amounts (1.922.000, 48.182.749, 38.281,50, 5000đ, 50đ)
    s = s.replace(/\b\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?\s*(?:đ|₫|vnd)(?![A-Za-z0-9_])/gi, '<amt>đ');
    s = s.replace(/\b\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?\b/g, '<amt>');
    // Strip dates (DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD, YYYY/MM/DD)
    s = s.replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, '<date>');
    s = s.replace(/\b\d{4}[/.-]\d{2}[/.-]\d{2}\b/g, '<date>');
    // Strip email addresses
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>');
    s = s.replace(/\s+/g, ' ').trim();
    const limit = maxLen || 600;
    return s.length > limit ? s.slice(0, limit) + '…' : s;
  }

  function sanitizePath(pathname) {
    return String(pathname || '')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
      .replace(/\/\d{5,}/g, '/<id>')
      .slice(0, 120);
  }

  function buildSanitizedDomContext() {
    const ctx = {};
    try {
      if (root.MisaVnpEditor && typeof root.MisaVnpEditor.captureFormStructure === 'function') {
        const snap = root.MisaVnpEditor.captureFormStructure();
        ctx.detailDetected = Boolean(snap.detailDetected);
        if (snap.detectedActions) ctx.detectedActions = snap.detectedActions;
        if (snap.filterInfo) {
          ctx.filterInfo = {
            filterIcon: snap.filterInfo.filterIcon,
            refreshIcon: snap.filterInfo.refreshIcon,
            drawerOpen: snap.filterInfo.drawerOpen,
            drawerSubmitBtn: snap.filterInfo.drawerSubmitBtn,
            hasFrom: Boolean(snap.filterInfo.drawerFromInput),
            hasTo: Boolean(snap.filterInfo.drawerToInput)
          };
        }
        if (snap.pagination) {
          ctx.pagination = {
            found: snap.pagination.found,
            currentPage: snap.pagination.currentPage,
            totalPages: snap.pagination.totalPages
          };
        }
        if (snap.dialogs && snap.dialogs.length > 0) {
          // Do not transmit free-form dialog text (may contain customer names/amounts without prefixes)
          ctx.dialogs = snap.dialogs.map((d) => ({
            cls: d.cls,
            hasText: Boolean(d.text)
          }));
        }
        if (Array.isArray(snap.buttons) && snap.buttons.length > 0) {
          ctx.visibleButtons = snap.buttons.slice(0, 20).map((b) => {
            const item = {
              t: sanitizeText(b.text || b.title || '', 28),
              c: String(b.cls || '').trim().split(/\s+/).slice(0, 3).join(' ').slice(0, 40)
            };
            if (b.disabled) item.d = 1;
            return item;
          });
        }
        if (Array.isArray(snap.tables) && snap.tables.length > 0) {
          const hdrs = snap.tables
            .slice(0, 3)
            .map((t) =>
              (Array.isArray(t.headers) ? t.headers : [])
                .map((h) => sanitizeText(h, 24))
                .filter(Boolean)
                .slice(0, 18)
            )
            .filter((arr) => arr.length > 0);
          if (hdrs.length > 0) ctx.tableHeaders = hdrs;
        }
        if (Array.isArray(snap.radios) && snap.radios.length > 0) {
          ctx.radioLabels = snap.radios.slice(0, 8).map((r) => ({
            l: sanitizeText(r.label || '', 30),
            ck: Boolean(r.checked),
            d: Boolean(r.disabled)
          }));
        }
      }
    } catch (_) {}
    return ctx;
  }

  function canSendNow(fingerprint, bypassRateLimit) {
    if (bypassRateLimit) return true;
    const now = Date.now();
    // Deduplicate identical error within 60 seconds
    const prev = state.recentFingerprints.get(fingerprint);
    if (prev && now - prev < 60 * 1000) return false;
    state.recentFingerprints.set(fingerprint, now);

    // Prune older than 1 hour and cap at 25/hour
    state.sentTimestamps = state.sentTimestamps.filter((ts) => now - ts < 3600 * 1000);
    if (state.sentTimestamps.length >= 25) return false;
    state.sentTimestamps.push(now);
    return true;
  }

  function sendViaBackground(url, payload) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
          chrome.runtime.sendMessage(
            { type: 'MVNP_SEND_TELEMETRY', url: url, payload: payload },
            (resp) => {
              if (chrome.runtime.lastError) {
                resolve({ ok: false, error: chrome.runtime.lastError.message });
              } else {
                resolve(resp || { ok: false, error: 'Không nhận được phản hồi từ background worker.' });
              }
            }
          );
          return;
        }
      } catch (err) {
        resolve({ ok: false, error: (err && err.message) || String(err) });
        return;
      }
      resolve({ ok: false, error: 'chrome.runtime không khả dụng.' });
    });
  }

  /**
   * Report an anonymized error event to Google Sheets (non-blocking, never throws).
   */
  async function reportError(source, step, errOrMsg, extraContext, options) {
    if (!state.loaded) {
      await new Promise((resolve) => loadConfig(resolve));
    }
    const opts = options || {};
    if (!state.enabled && !opts.force) return { ok: false, skipped: 'disabled' };
    const url = getActiveUrl();
    if (!isValidAppsScriptUrl(url)) return { ok: false, skipped: 'no_url' };

    const rawMsg =
      errOrMsg && typeof errOrMsg === 'object'
        ? errOrMsg.message || String(errOrMsg)
        : String(errOrMsg || '');

    // Ignore normal user-initiated stops or expected locked-voucher business flows
    if (
      !opts.force &&
      (rawMsg === 'USER_ABORTED' ||
        rawMsg === 'BATCH_ABORTED' ||
        (errOrMsg && errOrMsg.code === 'VOUCHER_LOCKED'))
    ) {
      return { ok: false, skipped: 'expected_flow' };
    }

    const cleanMsg = sanitizeText(rawMsg, 600);
    const cleanStep = sanitizeText(step || '', 80);
    const fingerprint = `${source}|${cleanStep}|${cleanMsg.slice(0, 120)}`;
    if (!canSendNow(fingerprint, Boolean(opts.force))) {
      return { ok: false, skipped: 'dedup_or_rate_limit' };
    }

    const domCtx = opts.includeDom === false ? {} : buildSanitizedDomContext();
    const extraClean = {};
    if (extraContext && typeof extraContext === 'object') {
      for (const k of Object.keys(extraContext)) {
        const v = extraContext[k];
        if (Array.isArray(v)) {
          extraClean[k] = v.slice(-15).map((item) => sanitizeText(item, 180));
        } else if (typeof v === 'string') {
          extraClean[k] = sanitizeText(v, 220);
        } else if (typeof v === 'number' || typeof v === 'boolean') {
          extraClean[k] = v;
        }
      }
    }

    // Put recentLogs & extraClean BEFORE domCtx and progressively trim so BOTH logs and DOM hints fit < 3400 chars
    let contextObj = Object.assign({}, extraClean, domCtx);
    if (JSON.stringify(contextObj).length > 3400) {
      const compactDom = Object.assign({}, domCtx);
      if (compactDom.detectedActions && compactDom.detectedActions.closeDebug) {
        compactDom.detectedActions = Object.assign({}, compactDom.detectedActions);
        delete compactDom.detectedActions.closeDebug;
      }
      if (Array.isArray(compactDom.visibleButtons) && compactDom.visibleButtons.length > 12) {
        compactDom.visibleButtons = compactDom.visibleButtons.slice(0, 12);
      }
      contextObj = Object.assign({}, extraClean, compactDom);
      while (Array.isArray(contextObj.recentLogs) && contextObj.recentLogs.length > 6 && JSON.stringify(contextObj).length > 3400) {
        contextObj.recentLogs = contextObj.recentLogs.slice(1);
      }
    }
    if (JSON.stringify(contextObj).length > 3400) {
      contextObj = Object.assign({}, extraClean);
      while (Array.isArray(contextObj.recentLogs) && contextObj.recentLogs.length > 3 && JSON.stringify(contextObj).length > 3400) {
        contextObj.recentLogs = contextObj.recentLogs.slice(1);
      }
    }

    const payload = {
      version: 'v' + getVersion(),
      machineId: state.machineId || 'PC-0000',
      source: String(source || 'unknown').slice(0, 40),
      step: cleanStep,
      message: cleanMsg,
      status: opts.status || 'NEW',
      misaPath: sanitizePath(typeof location !== 'undefined' ? location.pathname : ''),
      viewport:
        typeof window !== 'undefined' ? `${window.innerWidth || 0}x${window.innerHeight || 0}` : '',
      context: contextObj
    };

    const res = await sendViaBackground(url, payload);
    if (!res.ok && typeof console !== 'undefined' && console.warn) {
      console.warn('[MISA VNPay Telemetry] reportError failed:', res.error || res.skipped || res);
    }
    return res;
  }

  /**
   * Report an anonymized run summary (OK / WARN / ABORTED) after completing a single day or batch.
   * Sends only counts & flags (no DOM, no logs, no money amounts, no dates).
   */
  async function reportRun(source, status, summary) {
    if (!state.loaded) {
      await new Promise((resolve) => loadConfig(resolve));
    }
    if (!state.enabled) return { ok: false, skipped: 'disabled' };
    const url = getActiveUrl();
    if (!isValidAppsScriptUrl(url)) return { ok: false, skipped: 'no_url' };

    const now = Date.now();
    state.runTimestamps = state.runTimestamps.filter((ts) => now - ts < 3600 * 1000);
    if (state.runTimestamps.length >= 60) return { ok: false, skipped: 'rate_limit' };
    state.runTimestamps.push(now);

    const cleanSummary = {};
    let msg = '';
    if (summary && typeof summary === 'object') {
      if (typeof summary.message === 'string') msg = sanitizeText(summary.message, 240);
      for (const k of Object.keys(summary)) {
        if (k === 'message') continue;
        const v = summary[k];
        if (typeof v === 'number' || typeof v === 'boolean') {
          cleanSummary[k] = v;
        } else if (typeof v === 'string') {
          cleanSummary[k] = sanitizeText(v, 80);
        }
      }
    }

    const payload = {
      version: 'v' + getVersion(),
      machineId: state.machineId || 'PC-0000',
      source: String(source || 'run_summary').slice(0, 40),
      step: String(status || 'OK').toUpperCase(),
      message: msg || `${source} (${status})`,
      status: String(status || 'OK').toUpperCase(),
      misaPath: sanitizePath(typeof location !== 'undefined' ? location.pathname : ''),
      viewport:
        typeof window !== 'undefined' ? `${window.innerWidth || 0}x${window.innerHeight || 0}` : '',
      context: cleanSummary
    };

    const res = await sendViaBackground(url, payload);
    if (!res.ok && typeof console !== 'undefined' && console.warn) {
      console.warn('[MISA VNPay Telemetry] reportRun failed:', res.error || res.skipped || res);
    }
    return res;
  }

  async function sendTestPing() {
    return reportRun('test_ping', 'TEST_OK', { message: 'Kiểm tra kết nối Tracking Google Sheets thành công!' });
  }

  // Capture unexpected uncaught JS exceptions coming strictly from our own extension scripts
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('error', (ev) => {
      try {
        const src = String((ev && ev.filename) || '');
        if (!src.startsWith('chrome-extension://')) return;
        const msg = (ev && ev.message) || 'Uncaught extension error';
        reportError('uncaught_error', src.split('/').pop() || 'script', msg, {
          line: ev.lineno || 0,
          col: ev.colno || 0
        });
      } catch (_) {}
    });

    window.addEventListener('unhandledrejection', (ev) => {
      try {
        const reason = ev && ev.reason;
        const stack = String((reason && reason.stack) || '');
        if (!stack.includes('chrome-extension://')) return;
        reportError('unhandled_rejection', 'promise', reason || 'Unhandled rejection', {
          stackTop: sanitizeText(stack.split('\n').slice(0, 3).join(' | '), 260)
        });
      } catch (_) {}
    });
  }

  loadConfig();

  root.MisaVnpTelemetry = {
    loadConfig,
    saveConfig,
    getConfig,
    isValidAppsScriptUrl,
    isValidTelemetryUrl,
    sanitizeText,
    reportError,
    reportRun,
    sendTestPing
  };
})(typeof window !== 'undefined' ? window : globalThis);
