/**
 * MAIN-world passive network observer for MISA AMIS (actapp.misa.vn).
 * Captures SA Voucher grid paging JSON responses without modifying any request or response.
 */
(function () {
  'use strict';

  if (window.__misaVnpPageHookInstalled) return;
  window.__misaVnpPageHookInstalled = true;

  function looksLikeVoucherRow(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    const keys = Object.keys(obj);
    if (keys.length < 4) return false;
    const lowerKeys = keys.map((k) => k.toLowerCase());
    const hasRef = lowerKeys.some(
      (k) =>
        k === 'refno' ||
        k === 'refno_finance' ||
        k === 'voucher_no' ||
        k === 'voucherno' ||
        k === 'inv_no' ||
        k === 'invno'
    );
    const hasAmount = lowerKeys.some(
      (k) =>
        k.includes('total_amount') ||
        k.includes('total_sale_amount') ||
        k.includes('total_receipt') ||
        k.includes('totalamount') ||
        k.includes('totalsaleamount') ||
        k.includes('amount_oc')
    );
    return hasRef && hasAmount;
  }

  function extractVoucherArray(json) {
    if (!json || typeof json !== 'object') return null;

    const candidates = [
      json.Data && json.Data.PageData,
      json.Data && json.Data.Data,
      json.Data && json.Data.Items,
      json.Data,
      json.data && json.data.pageData,
      json.data && json.data.PageData,
      json.data && json.data.data,
      json.data,
      json.PageData,
      json.pageData
    ];

    for (let i = 0; i < candidates.length; i++) {
      const arr = candidates[i];
      if (Array.isArray(arr) && arr.length > 0 && looksLikeVoucherRow(arr[0])) {
        const total =
          (json.Data && (json.Data.Total || json.Data.TotalRecord || json.Data.total)) ||
          (json.data && (json.data.total || json.data.Total)) ||
          json.Total ||
          arr.length;
        return { items: arr, total: Number(total) || arr.length };
      }
    }
    return null;
  }

  function emitIfVoucherList(url, json) {
    try {
      const found = extractVoucherArray(json);
      if (!found) return;
      window.dispatchEvent(
        new CustomEvent('MISA_VNPAY_NET_LIST', {
          detail: {
            url: String(url || ''),
            timestamp: Date.now(),
            total: found.total,
            items: found.items
          }
        })
      );
    } catch (_) {
      // Ignore passive observer errors
    }
  }

  // Hook fetch passively
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      const promise = origFetch.apply(this, args);
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
        if (reqUrl.includes('misa.vn') || reqUrl.startsWith('/')) {
          promise
            .then((res) => {
              if (!res || !res.ok) return;
              const ct = (res.headers && res.headers.get('content-type')) || '';
              if (!ct.includes('json')) return;
              const cl = Number((res.headers && res.headers.get('content-length')) || 0);
              if (cl > 15_000_000) return;
              return res
                .clone()
                .text()
                .then((txt) => {
                  if (!txt || txt.length > 15_000_000) return;
                  emitIfVoucherList(reqUrl, JSON.parse(txt));
                })
                .catch(() => {});
            })
            .catch(() => {});
        }
      } catch (_) {}
      return promise;
    };
  }

  // Hook XMLHttpRequest passively
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__mvnpUrl = url;
    return origOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', function () {
      try {
        const url = String(this.__mvnpUrl || '');
        if (!url.includes('misa.vn') && !url.startsWith('/')) return;
        const ct = (this.getResponseHeader && this.getResponseHeader('content-type')) || '';
        if (!ct.includes('json')) return;
        if (this.responseType && this.responseType !== '' && this.responseType !== 'text') return;
        if (!this.responseText || this.responseText.length > 15_000_000) return;
        const json = JSON.parse(this.responseText);
        emitIfVoucherList(url, json);
      } catch (_) {}
    });
    return origSend.apply(this, args);
  };
})();
