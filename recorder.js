/**
 * MISA VNPay Auto - Privacy-Safe UI Action Recorder
 * Records real user click/input/keyboard/dialog/route steps on MISA AMIS
 * so selectors & workflows can be refined to 100% accuracy without leaking
 * customer names, invoice descriptions, or money amounts.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'mvnp_recorded_steps_v1';
  const MAX_STEPS = 250;

  let recording = false;
  let startedAt = 0;
  let steps = [];
  let onUpdateCb = null;
  let lastPath = '';
  let routeTimer = null;
  let dialogObserver = null;
  let lastDialogSig = '';
  let inputTimers = new WeakMap();

  function norm(s) {
    return String(s || '')
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function maskUrl(pathname) {
    return String(pathname || '')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':uuid')
      .replace(/\/\d{4,}/g, '/:id');
  }

  function isOwnUi(el) {
    if (!el || !el.closest) return false;
    return Boolean(el.closest('#misa-vnp-panel') || el.closest('#misa-vnp-launcher'));
  }

  function isVisible(el) {
    if (!el || !el.isConnected || isOwnUi(el)) return false;
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  function getRegion(rect) {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const v = rect.top < 120 ? 'top' : rect.bottom > vh - 95 ? 'bottom' : 'mid';
    const h = rect.left < vw * 0.33 ? 'left' : rect.right > vw * 0.67 ? 'right' : 'center';
    return `${v}-${h}`;
  }

  function shortClasses(el) {
    if (!el) return '';
    return String(el.className || '')
      .trim()
      .split(/\s+/)
      .filter((c) => c && !c.startsWith('mvnp-'))
      .slice(0, 6)
      .join(' ')
      .slice(0, 100);
  }

  function buildShortSelector(el) {
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur !== document.body && depth < 4) {
      let seg = cur.tagName ? cur.tagName.toLowerCase() : '';
      if (!seg) break;
      if (cur.id && !/\d{5,}/.test(cur.id)) {
        seg += `#${cur.id}`;
      } else {
        const cls = String(cur.className || '')
          .trim()
          .split(/\s+/)
          .filter((c) => c && !c.startsWith('mvnp-') && c.length < 36)
          .slice(0, 2);
        if (cls.length) seg += '.' + cls.join('.');
      }
      parts.unshift(seg);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ');
  }

  /**
   * Sanitize user-typed values: keep safe accounting/UI literals (account codes like 1388/131,
   * payment options like "Tiền mặt"), mask arbitrary text/numbers/names.
   */
  function sanitizeValue(val) {
    const s = norm(val);
    if (!s) return '';
    // Keep account codes (3-6 digits, e.g. 131, 1388, 1111)
    if (/^\d{3,6}$/.test(s)) return s;
    // Keep known safe UI keywords
    const lower = s.toLowerCase();
    const safeWords = [
      'tiền mặt',
      'chuyển khoản',
      'tiền gửi',
      'chưa thu tiền',
      'thu tiền ngay',
      'bán hàng hóa trong nước',
      'theo mặt hàng'
    ];
    if (safeWords.some((w) => lower === w)) return s;
    if (/^\d{1,3}([.,]\d{3})*([.,]\d+)?$/.test(s)) return '<amount>';
    return `<text len=${s.length}>`;
  }

  /**
   * If element is inside a table cell (<td>), return its column header and row index
   * instead of private row text.
   */
  function getTableCellContext(el) {
    const td = el.closest ? el.closest('td, th') : null;
    if (!td) return null;
    const tr = td.closest('tr');
    const table = td.closest('table');
    if (!tr || !table) return null;

    const cells = Array.from(tr.children);
    const colIdx = cells.indexOf(td);
    const headers = Array.from(table.querySelectorAll('thead th, thead td'));
    const colHeader =
      colIdx >= 0 && headers[colIdx]
        ? norm(headers[colIdx].innerText || headers[colIdx].textContent).slice(0, 40)
        : '';

    const tbody = td.closest('tbody');
    const rowIdx = tbody ? Array.from(tbody.querySelectorAll('tr')).indexOf(tr) : -1;

    return {
      tableCls: shortClasses(table).slice(0, 60),
      colIdx: colIdx,
      colHeader: colHeader,
      rowIdx: rowIdx
    };
  }

  /**
   * Extract a safe UI label for the clicked/interacted element.
   */
  function getSafeUiText(el, cellCtx) {
    if (!el) return '';
    // Inside a data table cell (not header): avoid capturing customer names or amounts
    if (cellCtx && cellCtx.rowIdx >= 0) {
      const colLower = cellCtx.colHeader.toLowerCase();
      const raw = norm(el.innerText || el.textContent);
      // Allow account codes / status words / action button names in cells
      if (
        colLower.includes('tk ') ||
        colLower.includes('tài khoản') ||
        colLower.includes('chức năng') ||
        colLower.includes('thanh toán')
      ) {
        return raw.slice(0, 40);
      }
      if (/^[A-Z]{1,4}\d{3,}$/i.test(raw)) {
        return '<voucher_ref>';
      }
      return raw ? `<cell:${cellCtx.colHeader || cellCtx.colIdx}>` : '';
    }

    const raw = norm(el.innerText || el.textContent);
    if (!raw) return '';
    // Keep short UI labels (buttons, radios, tabs, dropdown options, menus)
    if (raw.length <= 50) {
      // Mask voucher numbers in titles like "Chứng từ bán hàng PT15747"
      return raw.replace(/\b[A-Z]{2,4}\d{4,}\b/g, '<REF>');
    }
    return raw.slice(0, 45) + '…';
  }

  /**
   * Snapshot currently visible action buttons (especially bottom footer bar).
   */
  function snapshotVisibleButtons() {
    const btns = Array.from(
      document.querySelectorAll('button, [role="button"], .ms-button, [class*="ms-btn"]')
    ).filter(isVisible);

    const vh = window.innerHeight || 720;
    const footer = [];
    const seen = new Set();

    for (const b of btns) {
      const r = b.getBoundingClientRect();
      if (r.top < vh - 120) continue;
      const label = norm(b.innerText || b.textContent || b.getAttribute('title') || '').slice(0, 35);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      const disabled = Boolean(
        b.disabled ||
          b.getAttribute('disabled') !== null ||
          b.getAttribute('aria-disabled') === 'true' ||
          String(b.className || '').toLowerCase().includes('disabled')
      );
      footer.push(disabled ? `${label}[disabled]` : label);
    }
    return footer;
  }

  function describeElement(rawTarget) {
    if (!rawTarget || rawTarget.nodeType !== 1) return null;
    // Lift inner span/svg inside a button/label/radio/dropdown item to its meaningful interactive host
    const host =
      rawTarget.closest(
        'button, [role="button"], .ms-button, [class*="ms-btn"], label, .ms-radio, [role="radio"], [role="option"], .combobox-item, .ms-combobox-item, .dropdown-item, a, input, select, textarea, td'
      ) || rawTarget;

    const r = host.getBoundingClientRect();
    const cellCtx = getTableCellContext(host);
    const parent = host.parentElement;

    const info = {
      tag: host.tagName,
      cls: shortClasses(host),
      parentCls: parent ? shortClasses(parent).slice(0, 60) : '',
      selector: buildShortSelector(host),
      region: getRegion(r),
      pos: `${Math.round(r.left)},${Math.round(r.top)} (${Math.round(r.width)}x${Math.round(r.height)})`
    };

    const role = host.getAttribute('role');
    if (role) info.role = role;
    if (host.tagName === 'INPUT') {
      info.inputType = host.type || 'text';
      if (host.type === 'radio' || host.type === 'checkbox') {
        info.checked = Boolean(host.checked);
      } else {
        info.value = sanitizeValue(host.value);
      }
    }
    const title = norm(host.getAttribute('title') || host.getAttribute('aria-label') || '');
    if (title) info.title = title.slice(0, 50);

    const text = getSafeUiText(host, cellCtx);
    if (text) info.text = text;
    if (cellCtx) info.cell = cellCtx;

    // If inside a dropdown panel, mark that explicitly
    const dropdown = host.closest(
      '.combo-dropdown-panel, .ms-dropdown-menu, .dropdown-menu, [role="listbox"], .v-menu__content'
    );
    if (dropdown) {
      info.inDropdown = shortClasses(dropdown).slice(0, 60) || 'dropdown';
    }

    return info;
  }

  function pushStep(step) {
    if (!recording) return;
    if (steps.length >= MAX_STEPS) {
      steps.shift();
    }
    const entry = Object.assign(
      {
        idx: steps.length + 1,
        tMs: Date.now() - startedAt,
        url: maskUrl(location.pathname)
      },
      step
    );
    steps.push(entry);
    persistSteps();
    if (onUpdateCb) {
      try {
        onUpdateCb(steps.length, entry);
      } catch (_) {}
    }
  }

  function persistSteps() {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ startedAt: startedAt, steps: steps }));
    } catch (_) {}
  }

  function handleClick(e) {
    if (!recording || isOwnUi(e.target)) return;
    const desc = describeElement(e.target);
    if (!desc) return;
    const footerBefore = snapshotVisibleButtons();
    const stepObj = {
      type: 'click',
      target: desc,
      footerButtons: footerBefore
    };
    pushStep(stepObj);

    // Capture footer buttons shortly after click so we see state transition (e.g. Bỏ ghi -> Sửa + Ghi sổ)
    setTimeout(() => {
      if (!recording) return;
      const footerAfter = snapshotVisibleButtons();
      if (JSON.stringify(footerAfter) !== JSON.stringify(footerBefore)) {
        pushStep({
          type: 'ui_state_changed',
          footerButtons: footerAfter
        });
      }
    }, 650);
  }

  function handleDblClick(e) {
    if (!recording || isOwnUi(e.target)) return;
    const desc = describeElement(e.target);
    if (!desc) return;
    pushStep({
      type: 'dblclick',
      target: desc
    });
  }

  function handleChange(e) {
    if (!recording || isOwnUi(e.target)) return;
    const desc = describeElement(e.target);
    if (!desc) return;
    pushStep({
      type: 'change',
      target: desc
    });
  }

  function handleInput(e) {
    if (!recording || isOwnUi(e.target)) return;
    const target = e.target;
    if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) return;
    const prevTimer = inputTimers.get(target);
    if (prevTimer) clearTimeout(prevTimer);
    const timer = setTimeout(() => {
      if (!recording) return;
      const desc = describeElement(target);
      if (desc) {
        pushStep({
          type: 'input',
          target: desc
        });
      }
    }, 350);
    inputTimers.set(target, timer);
  }

  function handleKeyDown(e) {
    if (!recording || isOwnUi(e.target)) return;
    const special = ['Enter', 'Tab', 'Escape', 'ArrowDown', 'ArrowUp'];
    if (!special.includes(e.key)) return;
    const desc = describeElement(e.target);
    pushStep({
      type: 'keydown',
      key: e.key,
      target: desc
    });
  }

  function checkRouteChange() {
    if (!recording) return;
    const cur = maskUrl(location.pathname);
    if (cur !== lastPath) {
      lastPath = cur;
      setTimeout(() => {
        if (!recording) return;
        pushStep({
          type: 'route_change',
          footerButtons: snapshotVisibleButtons()
        });
      }, 400);
    }
  }

  function watchDialogs() {
    if (dialogObserver) dialogObserver.disconnect();
    dialogObserver = new MutationObserver(() => {
      if (!recording) return;
      const dlgSelectors =
        '.ms-message-box, .ms-dialog, .ms-popup-message, [role="alertdialog"], .v-dialog--active, .el-message-box';
      const dlgs = Array.from(document.querySelectorAll(dlgSelectors)).filter((el) => {
        if (!isVisible(el)) return false;
        const r = el.getBoundingClientRect();
        return !(r.width > window.innerWidth * 0.75 && r.height > window.innerHeight * 0.75);
      });
      if (dlgs.length === 0) {
        lastDialogSig = '';
        return;
      }
      const dlg = dlgs[0];
      const dlgBtns = Array.from(dlg.querySelectorAll('button, [role="button"], .ms-button'))
        .filter(isVisible)
        .map((b) => norm(b.innerText || b.textContent).slice(0, 30))
        .filter(Boolean);
      const dlgText = norm(dlg.innerText || '').slice(0, 140);
      const sig = `${shortClasses(dlg)}|${dlgBtns.join(',')}|${dlgText.slice(0, 50)}`;
      if (sig && sig !== lastDialogSig) {
        lastDialogSig = sig;
        pushStep({
          type: 'dialog_appeared',
          dialogCls: shortClasses(dlg),
          dialogButtons: dlgBtns,
          dialogText: dlgText
        });
      }
    });
    dialogObserver.observe(document.body, { childList: true, subtree: true });
  }

  function start(onUpdate) {
    if (recording) return;
    recording = true;
    startedAt = Date.now();
    steps = [];
    onUpdateCb = onUpdate || null;
    lastPath = maskUrl(location.pathname);
    lastDialogSig = '';

    document.addEventListener('click', handleClick, true);
    document.addEventListener('dblclick', handleDblClick, true);
    document.addEventListener('change', handleChange, true);
    document.addEventListener('input', handleInput, true);
    document.addEventListener('keydown', handleKeyDown, true);

    routeTimer = setInterval(checkRouteChange, 400);
    watchDialogs();

    pushStep({
      type: 'record_start',
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      footerButtons: snapshotVisibleButtons()
    });
  }

  function stop() {
    if (!recording) return exportPayload();
    pushStep({
      type: 'record_stop',
      footerButtons: snapshotVisibleButtons()
    });
    recording = false;

    document.removeEventListener('click', handleClick, true);
    document.removeEventListener('dblclick', handleDblClick, true);
    document.removeEventListener('change', handleChange, true);
    document.removeEventListener('input', handleInput, true);
    document.removeEventListener('keydown', handleKeyDown, true);

    if (routeTimer) {
      clearInterval(routeTimer);
      routeTimer = null;
    }
    if (dialogObserver) {
      dialogObserver.disconnect();
      dialogObserver = null;
    }

    return exportPayload();
  }

  function exportPayload() {
    return {
      recorderVersion: '1.1',
      capturedAt: new Date().toISOString(),
      stepCount: steps.length,
      steps: steps.slice()
    };
  }

  function exportJson() {
    return JSON.stringify(exportPayload(), null, 2);
  }

  function isRecording() {
    return recording;
  }

  function getStepCount() {
    return steps.length;
  }

  root.MisaVnpRecorder = {
    start: start,
    stop: stop,
    isRecording: isRecording,
    getStepCount: getStepCount,
    exportPayload: exportPayload,
    exportJson: exportJson
  };
})(window);
