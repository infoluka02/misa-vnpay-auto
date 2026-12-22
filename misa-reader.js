/**
 * MISA AMIS Table Reader & Row Highlighter
 * Reads 100% of rows on /app/SA/SAVoucher (handles virtual scrolling + network API backup).
 */
(function (root) {
  'use strict';

  const solver = root.MisaVnpSolver;

  let lastApiCapture = null;
  let activeHighlightMap = new Map(); // voucherKey ("INV:00004462" | "REF:PT...") -> highlight kind
  let highlightObserver = null;
  let observedTableEl = null;
  let highlightTimer = null;

  function cleanInvNo(raw) {
    const s = String(raw || '').normalize('NFC').trim();
    if (!s || s === '-' || s === '—') return '';
    return s;
  }

  /**
   * Canonical immutable voucher identity:
   * Prefers Số hóa đơn ("INV:00004462") because MISA renumbers Số chứng từ when switching
   * between Chưa thu tiền and Thu tiền ngay; falls back to Số chứng từ ("REF:PT...") if un-invoiced.
   */
  function getVoucherKey(v) {
    if (!v) return '';
    if (typeof v === 'string') {
      const s = v.normalize('NFC').trim().toUpperCase();
      if (!s) return '';
      if (s.startsWith('INV:') || s.startsWith('REF:')) return s;
      if (/^\d{4,12}$/.test(s)) return 'INV:' + s;
      return 'REF:' + s;
    }
    const inv = cleanInvNo(v.invNo);
    if (inv) return 'INV:' + inv.toUpperCase();
    if (v.key && (String(v.key).startsWith('INV:') || String(v.key).startsWith('REF:'))) {
      return String(v.key).toUpperCase();
    }
    const ref = String(v.refNo || '').normalize('NFC').trim();
    return ref ? 'REF:' + ref.toUpperCase() : '';
  }

  function getVoucherDisplayLabel(v) {
    if (!v) return '';
    const inv = cleanInvNo(v.invNo);
    if (inv) return `HĐ ${inv}`;
    return String(v.refNo || v.key || '').trim();
  }

  function normalizeDateStr(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    // DD/MM/YYYY (optionally with time)
    const dm = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dm) {
      return `${dm[1].padStart(2, '0')}/${dm[2].padStart(2, '0')}/${dm[3]}`;
    }
    // YYYY-MM-DD (ISO from API)
    const ym = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (ym) {
      return `${ym[3].padStart(2, '0')}/${ym[2].padStart(2, '0')}/${ym[1]}`;
    }
    return '';
  }

  function dateToSortable(ddmmyyyy) {
    const parts = String(ddmmyyyy || '').split('/');
    if (parts.length !== 3) return ddmmyyyy;
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }

  function deriveDateKey(vouchers) {
    if (!Array.isArray(vouchers) || vouchers.length === 0) return null;
    const unique = new Set();
    for (const v of vouchers) {
      const d = normalizeDateStr(v && v.date);
      if (d) unique.add(d);
    }
    if (unique.size === 0) return null;
    const sorted = Array.from(unique).sort((a, b) => dateToSortable(a).localeCompare(dateToSortable(b)));
    if (sorted.length === 1) return sorted[0];
    return `${sorted[0]} → ${sorted[sorted.length - 1]}`;
  }

  function peekVisibleTable() {
    const tableInfo = findVoucherTable();
    if (!tableInfo) return { ok: false, dateKey: null, visibleRows: [] };
    const rowMap = new Map();
    extractVisibleRowsFromTable(tableInfo, rowMap, 1);
    const rows = Array.from(rowMap.values());
    return {
      ok: true,
      dateKey: deriveDateKey(rows),
      visibleRows: rows
    };
  }

  window.addEventListener('MISA_VNPAY_NET_LIST', (e) => {
    if (e && e.detail && Array.isArray(e.detail.items) && e.detail.items.length > 0) {
      lastApiCapture = e.detail;
    }
  });

  function normText(str) {
    return String(str || '')
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  /**
   * Locate the main MISA SA Voucher list table and dynamically map its column indexes.
   */
  function findVoucherTable() {
    const tables = Array.from(document.querySelectorAll('table'));
    let best = null;

    for (const table of tables) {
      if (!isVisible(table)) continue;
      // Ignore tables inside our own floating panel
      if (table.closest('#misa-vnp-panel')) continue;

      // Prefer tables not inside an open voucher detail modal (unless list is only table)
      const headerCells = Array.from(table.querySelectorAll('thead th, thead td'));
      if (headerCells.length < 4) continue;

      const cols = {
        date: -1,
        refNo: -1,
        invNo: -1,
        customer: -1,
        amount: -1,
        invStatus: -1,
        payStatus: -1,
        action: -1
      };

      headerCells.forEach((cell, idx) => {
        const t = normText(cell.innerText || cell.textContent);
        if (!t) return;
        if (cols.date === -1 && (t.includes('ngày hạch toán') || t.includes('ngay hach toan'))) {
          cols.date = idx;
        }
        if (cols.refNo === -1 && (t.includes('số chứng từ') || t.includes('so chung tu'))) {
          cols.refNo = idx;
        }
        if (cols.invNo === -1 && (t.includes('số hóa đơn') || t.includes('so hoa don'))) {
          cols.invNo = idx;
        }
        if (cols.customer === -1 && (t.includes('khách hàng') || t.includes('khach hang'))) {
          cols.customer = idx;
        }
        if (
          cols.amount === -1 &&
          (t.includes('tổng tiền thanh toán') ||
            t.includes('tong tien thanh toan') ||
            t === 'tổng tiền' ||
            t.includes('số tiền'))
        ) {
          cols.amount = idx;
        }
        if (cols.invStatus === -1 && (t.includes('tt lập hóa đơn') || t.includes('lập hóa đơn'))) {
          cols.invStatus = idx;
        }
        if (cols.payStatus === -1 && (t.includes('tt thanh toán') || t.includes('trạng thái thanh toán'))) {
          cols.payStatus = idx;
        }
        if (cols.action === -1 && (t.includes('chức năng') || t.includes('chuc nang'))) {
          cols.action = idx;
        }
      });

      if (cols.refNo !== -1 && cols.amount !== -1 && cols.payStatus !== -1) {
        best = { table, cols, headerCount: headerCells.length };
        break;
      }
    }

    return best;
  }

  let totalCountEl = null;

  function parseTotalCount(el) {
    // Lọc nhanh bằng textContent (không ép layout) trước khi đọc innerText
    const raw = el.textContent || '';
    if (raw.length > 200 || !/tổng\s*số/i.test(raw.normalize('NFC'))) return null;
    const txt = normText(el.innerText || raw);
    if (!txt || txt.length > 60) return null;
    const m = txt.match(/tổng\s*số\s*[:：]?\s*(\d[\d.,]*)/i);
    if (!m) return null;
    const n = Number(m[1].replace(/[.,]/g, ''));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  /**
   * Detect the footer "Tổng số: 29" on MISA list page.
   */
  function readExpectedTotalCount() {
    if (totalCountEl && isVisible(totalCountEl)) {
      const cached = parseTotalCount(totalCountEl);
      if (cached !== null) return cached;
    }
    totalCountEl = null;
    const candidates = document.querySelectorAll(
      '.total-record, .ms-pagination, .paging, .grid-footer, .ms-grid-footer, footer, span, div'
    );
    for (const el of candidates) {
      if (el.closest('#misa-vnp-panel') || el.children.length > 3) continue;
      const n = parseTotalCount(el);
      if (n !== null) {
        totalCountEl = el;
        return n;
      }
    }
    return null;
  }

  function isElementDisabled(el) {
    if (!el || !el.isConnected) return true;
    if (el.disabled) return true;
    if (el.getAttribute('disabled') !== null) return true;
    if (el.getAttribute('aria-disabled') === 'true') return true;
    const cls = String(el.className || '').toLowerCase();
    if (cls.includes('disabled') || cls.includes('disable') || cls.includes('inactive')) {
      return true;
    }
    const st = window.getComputedStyle(el);
    if (st.pointerEvents === 'none' || Number(st.opacity) < 0.45) return true;
    return false;
  }

  function fireClick(el) {
    if (!el) return;
    const opts = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.click();
  }

  /**
   * Locate MISA's bottom pagination bar ("Số dòng/trang [100]  |<  <  1  >  >|").
   * Uses both semantic matching and positional fallback around the page indicator.
   */
  function getPaginationControls() {
    // 1. Find the footer container holding "Số dòng/trang" (or pagination bar)
    let bar = null;
    const labelEls = Array.from(document.querySelectorAll('span, div, label, p')).filter((el) => {
      if (el.closest('#misa-vnp-panel') || !isVisible(el) || el.children.length > 2) return false;
      const t = normText(el.innerText || el.textContent);
      return t.includes('số dòng/trang') || t.includes('so dong/trang') || t.includes('bản ghi/trang');
    });

    if (labelEls.length > 0) {
      let cur = labelEls[0].parentElement;
      while (cur && cur !== document.body) {
        const rect = cur.getBoundingClientRect();
        // Walk up to the pagination strip / footer row
        if (rect.width > 240 && rect.height < 120) {
          bar = cur;
          // Prefer a wrapper that also holds arrows/numbers to the right of the page-size box
          if (cur.querySelectorAll('button, a, li, i, svg, [role="button"], .mi, [class*="icon"]').length >= 3) {
            break;
          }
        }
        cur = cur.parentElement;
      }
    }

    if (!bar) {
      bar =
        document.querySelector('.ms-pagination, .ms-paging, .grid-footer, .ms-grid-footer, .pagination') ||
        null;
      if (bar && (!isVisible(bar) || bar.closest('#misa-vnp-panel'))) bar = null;
    }

    const expectedTotal = readExpectedTotalCount();
    if (!bar) {
      return {
        found: false,
        bar: null,
        expectedTotal: expectedTotal,
        pageSize: null,
        currentPage: 1,
        totalPages: 1,
        firstBtn: null,
        prevBtn: null,
        nextBtn: null,
        lastBtn: null,
        pageButtons: new Map()
      };
    }

    // 2. Detect pageSize (e.g. 20, 50, 100) from the combobox near "Số dòng/trang"
    let pageSize = null;
    const sizeInputs = Array.from(bar.querySelectorAll('input, select')).filter(isVisible);
    for (const inp of sizeInputs) {
      const val = Number(String(inp.value || '').replace(/[^\d]/g, ''));
      if ([10, 15, 20, 25, 30, 50, 100, 200, 500].includes(val)) {
        pageSize = val;
        break;
      }
    }
    if (!pageSize) {
      // Fallback: check dropdown display text near "Số dòng/trang"
      const m = (bar.innerText || '').match(/số\s*dòng\/trang\s*(\d{2,3})/i);
      if (m) {
        const val = Number(m[1]);
        if (val >= 10 && val <= 1000) pageSize = val;
      }
    }

    // 3. Collect clickable navigation controls inside bar (excluding the page-size combobox and total-count box)
    const knownTotalPages =
      expectedTotal !== null && pageSize && pageSize > 0
        ? Math.max(1, Math.ceil(expectedTotal / pageSize))
        : null;
    const isInsideTotalBox = (el) => {
      if (!el) return false;
      if (el.closest('.ms-paging__left, [class*="paging__left"], [class*="total"]')) return true;
      const t = normText(el.innerText || el.textContent);
      return t.includes('tổng số');
    };
    const sizeBox =
      (sizeInputs[0] &&
        sizeInputs[0].closest('.ms-combobox, .combo-box, .ms-dropdown, .select-box, .page-size')) ||
      null;
    const sizeBoxRight = sizeBox ? sizeBox.getBoundingClientRect().right : 0;

    const allClickables = Array.from(
      bar.querySelectorAll(
        'button, a, li, [role="button"], .page-item, .page-index, .move, .mi, [class*="mi-"], [class*="page-"], [class*="paging"], [class*="btn-"], [class*="icon"], [class*="next"], [class*="prev"], [class*="first"], [class*="last"], [class*="arrow"], [class*="chevron"], i, svg'
      )
    ).filter((el) => {
      if (!isVisible(el)) return false;
      if (sizeBox && sizeBox.contains(el)) return false;
      if (isInsideTotalBox(el)) return false;
      const r = el.getBoundingClientRect();
      if (sizeBoxRight > 0 && r.left < sizeBoxRight - 2) return false;
      if (r.width > 90 || r.height > 60 || r.width < 6 || r.height < 6) return false;
      return true;
    });

    // Lift inner icons/svgs to their immediate small button wrapper if clickable
    const lifted = allClickables.map((el) => {
      const p = el.parentElement;
      if (p && p !== bar && (!sizeBox || !sizeBox.contains(p))) {
        const pr = p.getBoundingClientRect();
        const pst = window.getComputedStyle(p);
        if (
          pr.width <= 60 &&
          pr.height <= 45 &&
          (p.tagName === 'BUTTON' ||
            p.tagName === 'A' ||
            p.tagName === 'LI' ||
            pst.cursor === 'pointer' ||
            String(p.className || '').toLowerCase().includes('page'))
        ) {
          return p;
        }
      }
      return el;
    });

    const uniqueClickables = Array.from(new Set(lifted));

    // Deduplicate nested elements (keep outer clickable button/wrapper if parent is already in list)
    const controls = uniqueClickables.filter(
      (el) => !uniqueClickables.some((other) => other !== el && other.contains(el))
    );
    controls.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

    let firstBtn = null;
    let prevBtn = null;
    let nextBtn = null;
    let lastBtn = null;
    const pageButtons = new Map(); // pageNum -> element
    let currentPage = null;
    const pageNumberEls = [];

    for (const el of controls) {
      const txt = normText(el.innerText || el.textContent);
      const cls = String(el.className || '').toLowerCase();
      const title = normText(el.getAttribute('title') || el.getAttribute('aria-label') || '');
      const childIconCls = Array.from(el.querySelectorAll('i, span, svg, div'))
        .map((c) => String(c.className || '').toLowerCase())
        .join(' ');
      const meta = `${cls} ${title} ${childIconCls}`;

      if (/^\d+$/.test(txt)) {
        const pNum = Number(txt);
        const maxAllowedPage = knownTotalPages || 10000;
        if (pNum >= 1 && pNum <= maxAllowedPage) {
          pageButtons.set(pNum, el);
          pageNumberEls.push({ num: pNum, el: el, rect: el.getBoundingClientRect() });
          if (
            cls.includes('active') ||
            cls.includes('selected') ||
            cls.includes('current') ||
            el.getAttribute('aria-current') === 'page'
          ) {
            currentPage = pNum;
          }
          continue;
        }
      }

      if (!firstBtn && (meta.includes('first') || meta.includes('trang đầu') || txt === '|<' || txt === '«')) {
        firstBtn = el;
      } else if (!lastBtn && (meta.includes('last') || meta.includes('trang cuối') || txt === '>|' || txt === '»')) {
        lastBtn = el;
      } else if (
        !prevBtn &&
        (meta.includes('prev') || meta.includes('trước') || meta.includes('left') || txt === '<')
      ) {
        prevBtn = el;
      } else if (
        !nextBtn &&
        (meta.includes('next') || meta.includes('sau') || meta.includes('right') || txt === '>')
      ) {
        nextBtn = el;
      }
    }

    // Also look for standalone page number text/input between arrows if not caught as clickable
    if (pageNumberEls.length === 0) {
      const numNodes = Array.from(bar.querySelectorAll('span, div, input, b, strong')).filter((el) => {
        if (!isVisible(el) || el.children.length > 0) return false;
        if (sizeBox && sizeBox.contains(el)) return false;
        if (isInsideTotalBox(el)) return false;
        const r = el.getBoundingClientRect();
        if (sizeBoxRight > 0 && r.left < sizeBoxRight - 2) return false;
        const val = el.tagName === 'INPUT' ? String(el.value || '').trim() : normText(el.innerText || el.textContent);
        return /^\d+$/.test(val);
      });
      const maxAllowedPage = knownTotalPages || 10000;
      for (const el of numNodes) {
        const val = Number(el.tagName === 'INPUT' ? el.value : normText(el.innerText || el.textContent));
        if (val >= 1 && val <= maxAllowedPage) {
          pageNumberEls.push({ num: val, el: el, rect: el.getBoundingClientRect() });
          pageButtons.set(val, el);
        }
      }
    }

    if (currentPage === null && pageNumberEls.length > 0) {
      // If only 1 page number is shown (e.g. "1"), that's the current page; otherwise pick bold/highlighted or first
      if (pageNumberEls.length === 1) {
        currentPage = pageNumberEls[0].num;
      } else {
        const bold = pageNumberEls.find((p) => Number(window.getComputedStyle(p.el).fontWeight) >= 600);
        currentPage = bold ? bold.num : pageNumberEls[0].num;
      }
    }

    // Positional fallback: MISA layout is always [First |<] [Prev <] [Page Numbers] [Next >] [Last >|]
    if (pageNumberEls.length > 0 && (!prevBtn || !nextBtn)) {
      const minNumLeft = Math.min(...pageNumberEls.map((p) => p.rect.left));
      const maxNumRight = Math.max(...pageNumberEls.map((p) => p.rect.right));

      const nonNumControls = controls.filter((el) => {
        if (pageNumberEls.some((p) => p.el === el || el.contains(p.el))) return false;
        const c = String(el.className || '').toLowerCase();
        if (c.includes('ms-paging__left') || c.includes('total')) return false;
        const t = normText(el.innerText || el.textContent);
        if (t.includes('tổng số')) return false;
        return true;
      });
      const navControls = nonNumControls.filter((el) =>
        String(el.className || '').toLowerCase().includes('ms-paging__nav-btn')
      );
      const navPool = navControls.length >= 2 ? navControls : nonNumControls;

      const leftControls = navPool.filter((el) => el.getBoundingClientRect().right <= minNumLeft + 4);
      const rightControls = navPool.filter((el) => el.getBoundingClientRect().left >= maxNumRight - 4);

      if (leftControls.length >= 2) {
        if (!firstBtn) firstBtn = leftControls[0];
        if (!prevBtn) prevBtn = leftControls[leftControls.length - 1];
      } else if (leftControls.length === 1) {
        if (!prevBtn) prevBtn = leftControls[0];
      }

      if (rightControls.length >= 2) {
        if (!nextBtn) nextBtn = rightControls[0];
        if (!lastBtn) lastBtn = rightControls[rightControls.length - 1];
      } else if (rightControls.length === 1) {
        if (!nextBtn) nextBtn = rightControls[0];
      }
    }

    const totalPages =
      knownTotalPages !== null
        ? knownTotalPages
        : Math.max(1, currentPage || 1, ...Array.from(pageButtons.keys()));
    if (currentPage !== null && currentPage > totalPages) {
      currentPage = 1;
    }

    return {
      found: true,
      bar: bar,
      expectedTotal: expectedTotal,
      pageSize: pageSize,
      currentPage: currentPage || 1,
      totalPages: totalPages,
      firstBtn: firstBtn,
      prevBtn: prevBtn,
      nextBtn: nextBtn,
      lastBtn: lastBtn,
      pageButtons: pageButtons
    };
  }

  async function waitNoTableLoading(timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < (timeoutMs || 7000)) {
      const loaders = Array.from(
        document.querySelectorAll(
          '.ms-loading, .loading-svg, .ms-spinner, [class*="loading-mask"]'
        )
      ).filter(isVisible);
      if (loaders.length === 0) return true;
      await sleep(120);
    }
    return false;
  }

  function getTableFirstRowSignature(tableInfo) {
    if (!tableInfo || !tableInfo.table) return '';
    const rows = Array.from(tableInfo.table.querySelectorAll('tbody tr')).filter(
      (tr) => isVisible(tr) && !tr.classList.contains('tr-summary') && !tr.classList.contains('ms-tr-summary')
    );
    const refs = [];
    for (let i = 0; i < Math.min(3, rows.length); i++) {
      const cells = rows[i].querySelectorAll('td');
      const cell = cells[tableInfo.cols.refNo];
      if (cell) refs.push((cell.innerText || cell.textContent || '').trim());
    }
    return refs.join('|');
  }

  /**
   * Click a pagination button and wait until MISA finishes loading the new page.
   */
  async function clickPaginationAndWait(btn, prevPage, prevSig, timeoutMs) {
    if (!btn || isElementDisabled(btn)) return false;

    const prevApiTs = lastApiCapture ? lastApiCapture.timestamp : 0;
    fireClick(btn);

    const start = Date.now();
    const limit = timeoutMs || 8000;
    let changed = false;

    while (Date.now() - start < limit) {
      await sleep(140);
      await waitNoTableLoading(4000);

      const pState = getPaginationControls();
      const tInfo = findVoucherTable();
      const newSig = getTableFirstRowSignature(tInfo);
      const apiUpdated = lastApiCapture && lastApiCapture.timestamp > prevApiTs;

      if ((newSig && newSig !== prevSig) || pState.currentPage !== prevPage || apiUpdated) {
        changed = true;
        break;
      }
    }

    if (changed) {
      await waitNoTableLoading(4000);
      await sleep(220);
    }
    return changed;
  }

  /**
   * Navigate MISA list view directly to targetPage (1-based).
   */
  async function goToPage(targetPage) {
    const target = Math.max(1, Number(targetPage) || 1);
    let pState = getPaginationControls();
    if (!pState.found) return target === 1;
    if (pState.currentPage === target) return true;

    // 1. Direct numbered page button if visible (e.g. "1", "2", "3")
    const directBtn = pState.pageButtons.get(target);
    if (directBtn && !isElementDisabled(directBtn)) {
      const sig = getTableFirstRowSignature(findVoucherTable());
      const ok = await clickPaginationAndWait(directBtn, pState.currentPage, sig, 8000);
      if (ok && getPaginationControls().currentPage === target) return true;
    }

    // 2. Shortcut to Page 1 using First button (|<)
    if (target === 1 && pState.firstBtn && !isElementDisabled(pState.firstBtn)) {
      const sig = getTableFirstRowSignature(findVoucherTable());
      const ok = await clickPaginationAndWait(pState.firstBtn, pState.currentPage, sig, 8000);
      if (ok && getPaginationControls().currentPage === 1) return true;
    }

    // 3. Step sequentially via Next (>) or Prev (<)
    let guard = 0;
    while (guard < 40) {
      guard++;
      pState = getPaginationControls();
      if (pState.currentPage === target) return true;

      // Check again if target button appeared in pagination strip
      const dynBtn = pState.pageButtons.get(target);
      const sig = getTableFirstRowSignature(findVoucherTable());
      if (dynBtn && !isElementDisabled(dynBtn)) {
        const ok = await clickPaginationAndWait(dynBtn, pState.currentPage, sig, 8000);
        if (ok && getPaginationControls().currentPage === target) return true;
      }

      const stepBtn = target > pState.currentPage ? pState.nextBtn : pState.prevBtn;
      if (!stepBtn || isElementDisabled(stepBtn)) return false;

      const moved = await clickPaginationAndWait(stepBtn, pState.currentPage, sig, 8000);
      if (!moved) return false;
    }

    return getPaginationControls().currentPage === target;
  }

  /**
   * Find the scrollable container around the MISA table (supports both wrapper scroll & tbody scroll).
   */
  function findTableScroller(table) {
    const tbody = table.querySelector('tbody');
    if (tbody && tbody.scrollHeight > tbody.clientHeight + 8) {
      const st = window.getComputedStyle(tbody);
      if (st.overflowY === 'auto' || st.overflowY === 'scroll') return tbody;
    }

    let cur = table.parentElement;
    while (cur && cur !== document.body) {
      const st = window.getComputedStyle(cur);
      if (
        (st.overflowY === 'auto' || st.overflowY === 'scroll' || st.overflowY === 'overlay') &&
        cur.scrollHeight > cur.clientHeight + 8
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function extractVisibleRowsFromTable(tableInfo, rowMap, pageNumber) {
    const { table, cols } = tableInfo;
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    let added = 0;

    for (const tr of rows) {
      if (!isVisible(tr)) continue;
      // Skip MISA footer/summary rows ("Tổng")
      if (tr.classList.contains('tr-summary') || tr.classList.contains('ms-tr-summary')) continue;

      const cells = Array.from(tr.querySelectorAll('td'));
      if (cells.length <= Math.max(cols.refNo, cols.amount, cols.payStatus)) continue;

      const refText = (cells[cols.refNo].innerText || cells[cols.refNo].textContent || '').trim();
      const amountText = (cells[cols.amount].innerText || cells[cols.amount].textContent || '').trim();
      const statusText = (cells[cols.payStatus].innerText || cells[cols.payStatus].textContent || '').trim();

      if (!refText || normText(refText) === 'tổng' || normText(refText) === 'tổng cộng') continue;

      const amount = solver.parseMoneyVND(amountText);
      const statusType = solver.classifyPaymentStatus(statusText);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      if (statusType !== 'unpaid' && statusType !== 'paid' && statusType !== 'partial') continue;

      const invNo =
        cols.invNo !== -1 && cells[cols.invNo]
          ? (cells[cols.invNo].innerText || cells[cols.invNo].textContent || '').trim()
          : '';
      const date =
        cols.date !== -1 && cells[cols.date]
          ? (cells[cols.date].innerText || cells[cols.date].textContent || '').trim()
          : '';
      const customer =
        cols.customer !== -1 && cells[cols.customer]
          ? (cells[cols.customer].innerText || cells[cols.customer].textContent || '').trim()
          : '';
      const invStatus =
        cols.invStatus !== -1 && cells[cols.invStatus]
          ? (cells[cols.invStatus].innerText || cells[cols.invStatus].textContent || '').trim()
          : '';

      const cleanInv = cleanInvNo(invNo);
      let key = getVoucherKey({ invNo: cleanInv, refNo: refText });
      if (key && rowMap.has(key)) {
        const prev = rowMap.get(key);
        if (prev && refText && prev.refNo && prev.refNo !== refText) {
          key = `${key}#${refText.toUpperCase()}`;
        }
      }
      if (key && !rowMap.has(key)) {
        rowMap.set(key, {
          key: key,
          refNo: refText,
          invNo: cleanInv,
          date: date,
          customer: customer,
          amount: amount,
          amountText: amountText,
          statusText: statusText,
          isUnpaid: statusType === 'unpaid',
          statusType: statusType,
          invStatus: invStatus,
          pageNumber: pageNumber || 1
        });
        added++;
      }
    }

    return added;
  }

  /**
   * Attempt to normalize captured API items for the CURRENT page into the same voucher format,
   * ONLY if their voucher numbers match the currently visible DOM table.
   */
  function tryUseApiCapture(domRows, expectedPageRows, pageNumber) {
    if (!lastApiCapture || !Array.isArray(lastApiCapture.items)) return null;
    if (domRows.length === 0) return null;

    const sampleRefNos = new Set(domRows.map((r) => r.refNo.toUpperCase()));
    const rawItems = lastApiCapture.items;

    const getField = (obj, candidates) => {
      if (!obj || typeof obj !== 'object') return undefined;
      const lowerMap = Object.create(null);
      for (const k of Object.keys(obj)) {
        lowerMap[k.toLowerCase()] = obj[k];
      }
      for (let i = 0; i < candidates.length; i++) {
        const key = candidates[i];
        if (Object.prototype.hasOwnProperty.call(lowerMap, key)) {
          return lowerMap[key];
        }
      }
      return undefined;
    };

    const domByRef = new Map();
    for (const r of domRows) {
      if (r && r.refNo && Number.isFinite(r.amount) && r.amount > 0) {
        const k = r.refNo.toUpperCase();
        if (!domByRef.has(k)) domByRef.set(k, r.amount);
      }
    }

    const parsed = [];
    let overlapCount = 0;
    let amountMatchCount = 0;

    for (const item of rawItems) {
      const refNo = String(
        getField(item, ['refno', 'refno_finance', 'voucher_no', 'voucherno']) || ''
      ).trim();
      if (!refNo) continue;

      const amountRaw = getField(item, [
        'total_amount_oc',
        'total_amount',
        'total_sale_amount_oc',
        'total_sale_amount',
        'total_receipt_amount_oc',
        'total_receipt_amount',
        'totalamountoc',
        'totalamount'
      ]);
      const amount = solver.parseMoneyVND(amountRaw);

      const refKeyUpper = refNo.toUpperCase();
      if (sampleRefNos.has(refKeyUpper)) {
        overlapCount++;
        const domAmt = domByRef.get(refKeyUpper);
        if (Number.isFinite(amount) && Number.isFinite(domAmt) && Math.abs(amount - domAmt) <= 1) {
          amountMatchCount++;
        }
      }

      const statusTextRaw = getField(item, [
        'payment_status_name',
        'paid_status_name',
        'is_paid_text',
        'paymentstatusname'
      ]);
      let statusType = statusTextRaw ? solver.classifyPaymentStatus(statusTextRaw) : 'unknown';

      if (statusType === 'unknown') {
        const isPaid = getField(item, ['is_paid', 'ispaid']);
        if (typeof isPaid === 'boolean') {
          statusType = isPaid ? 'paid' : 'unpaid';
        }
      }

      if (!Number.isFinite(amount) || amount <= 0 || statusType === 'unknown') continue;

      const invNoClean = cleanInvNo(getField(item, ['inv_no', 'invno', 'inv_number', 'invoiceno', 'invoice_no']));
      parsed.push({
        key: getVoucherKey({ invNo: invNoClean, refNo: refNo }),
        refNo: refNo,
        invNo: invNoClean,
        date: String(getField(item, ['posted_date', 'refdate', 'posteddate']) || '').slice(0, 10),
        customer: String(getField(item, ['account_object_name', 'accountobjectname']) || '').trim(),
        amount: amount,
        amountText: solver.formatMoneyVND(amount),
        statusText: statusType === 'unpaid' ? 'Chưa thanh toán' : 'Đã thanh toán',
        isUnpaid: statusType === 'unpaid',
        statusType: statusType,
        invStatus: '',
        pageNumber: pageNumber || 1
      });
    }

    // Require strong overlap on BOTH refNo AND amount (>= 90%) to guarantee exact dataset & field mapping
    const amountMatchRatio = overlapCount > 0 ? amountMatchCount / overlapCount : 0;
    if (overlapCount >= Math.min(3, domRows.length) && amountMatchRatio >= 0.9 && parsed.length > domRows.length) {
      if (!expectedPageRows || parsed.length <= expectedPageRows + 5) {
        return parsed;
      }
    }
    return null;
  }

  /**
   * Scan 1 single page of the MISA table from top to bottom (handles virtual scrolling).
   * Returns { pageVouchers, usedApi }.
   */
  async function scanCurrentPageWithScroll(pageNumber, pageCap, onStep) {
    const tableInfo = findVoucherTable();
    if (!tableInfo) return { pageVouchers: [], usedApi: false };

    const pageRowMap = new Map();
    const scroller = findTableScroller(tableInfo.table);

    if (scroller) {
      const origScrollTop = scroller.scrollTop;
      scroller.scrollTop = 0;
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      await sleep(90);

      extractVisibleRowsFromTable(tableInfo, pageRowMap, pageNumber);
      if (onStep) onStep(pageRowMap.size);

      const step = Math.max(180, Math.floor(scroller.clientHeight * 0.65));
      let lastTop = -1;
      let guard = 0;

      while (guard < 120) {
        guard++;
        if (pageCap && pageRowMap.size >= pageCap) break;

        const maxTop = scroller.scrollHeight - scroller.clientHeight;
        if (maxTop <= 2 || scroller.scrollTop >= maxTop - 2) break;

        const nextTop = Math.min(maxTop, scroller.scrollTop + step);
        if (Math.abs(nextTop - lastTop) < 1) break;
        lastTop = nextTop;

        scroller.scrollTop = nextTop;
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
        await sleep(85);

        extractVisibleRowsFromTable(tableInfo, pageRowMap, pageNumber);
        if (onStep) onStep(pageRowMap.size);
      }

      scroller.scrollTop = origScrollTop;
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      await sleep(60);
    } else {
      extractVisibleRowsFromTable(tableInfo, pageRowMap, pageNumber);
      if (onStep) onStep(pageRowMap.size);
    }

    let pageVouchers = Array.from(pageRowMap.values());
    let usedApi = false;

    if (pageCap && pageVouchers.length < pageCap) {
      const apiVouchers = tryUseApiCapture(pageVouchers, pageCap, pageNumber);
      if (apiVouchers && apiVouchers.length > pageVouchers.length) {
        pageVouchers = apiVouchers;
        usedApi = true;
      }
    }

    return { pageVouchers: pageVouchers, usedApi: usedApi };
  }

  /**
   * Read ALL vouchers across ALL pages of the MISA table (multi-page + virtual scroll + API backup).
   */
  async function readAllVouchers(onProgress) {
    const initialTable = findVoucherTable();
    if (!initialTable) {
      // Handle valid empty-day state on /app/SA/SAVoucher ("Không có dữ liệu" / Tổng số: 0)
      const onSaVoucher = String(location.pathname || '').toLowerCase().includes('/sa/savoucher');
      const expectedZero = readExpectedTotalCount() === 0;
      const hasEmptyMsg = Array.from(document.querySelectorAll('div, span, p')).some((el) => {
        if (el.closest('#misa-vnp-panel') || !isVisible(el) || el.children.length > 2) return false;
        const t = normText(el.innerText || el.textContent);
        return t === 'không có dữ liệu' || t === 'khong co du lieu';
      });
      if (onSaVoucher && (expectedZero || hasEmptyMsg)) {
        return {
          ok: true,
          vouchers: [],
          expectedTotal: 0,
          pageSize: 100,
          pagesScanned: 1,
          totalPages: 1,
          source: 'DOM',
          warning: null,
          isEmptyDay: true
        };
      }
      return {
        ok: false,
        error:
          'Không tìm thấy bảng Chứng từ bán hàng MISA. Hãy đảm bảo bạn đang ở màn hình Bán hàng (actapp.misa.vn/app/SA/SAVoucher).'
      };
    }

    let pState = getPaginationControls();
    const expectedTotal = pState.expectedTotal;
    const pageSize = pState.pageSize;
    const startPage = pState.currentPage || 1;
    const estimatedTotalPages = pState.totalPages || 1;

    // If user is currently viewing Page 2+, jump back to Page 1 so we scan cleanly from Page 1..N
    if (pState.found && startPage > 1) {
      if (onProgress) onProgress(0, expectedTotal, 1, estimatedTotalPages);
      await goToPage(1);
      await waitNoTableLoading(5000);
      pState = getPaginationControls();
    }

    const allRowMap = new Map();
    const maxPagesSafety = Math.min(50, Math.max(estimatedTotalPages + 2, 20));
    let pagesScanned = 0;
    let usedApiAny = false;
    let currentPageNum = pState.currentPage || 1;
    let paginationFailed = false;

    for (let stepIdx = 0; stepIdx < maxPagesSafety; stepIdx++) {
      await waitNoTableLoading(6000);
      pState = getPaginationControls();
      currentPageNum = pState.currentPage || stepIdx + 1;
      pagesScanned++;

      const expectedRemaining =
        expectedTotal !== null ? Math.max(0, expectedTotal - allRowMap.size) : null;
      const pageCap =
        pageSize && expectedRemaining !== null
          ? Math.min(pageSize, expectedRemaining)
          : pageSize || expectedRemaining || null;

      const beforeSize = allRowMap.size;
      const { pageVouchers, usedApi } = await scanCurrentPageWithScroll(
        currentPageNum,
        pageCap,
        (inPageCount) => {
          if (onProgress) {
            onProgress(
              beforeSize + inPageCount,
              expectedTotal,
              currentPageNum,
              pState.totalPages || estimatedTotalPages
            );
          }
        }
      );

      if (usedApi) usedApiAny = true;

      let newlyAddedOnPage = 0;
      for (const v of pageVouchers) {
        let k = getVoucherKey(v);
        if (k && allRowMap.has(k)) {
          const prev = allRowMap.get(k);
          if (prev && v.refNo && prev.refNo && prev.refNo !== v.refNo) {
            k = `${k}#${String(v.refNo).trim().toUpperCase()}`;
            v.key = k;
          }
        }
        if (k && !allRowMap.has(k)) {
          allRowMap.set(k, v);
          newlyAddedOnPage++;
        }
      }

      if (onProgress) {
        onProgress(
          allRowMap.size,
          expectedTotal,
          currentPageNum,
          pState.totalPages || estimatedTotalPages
        );
      }

      // Stop if we already collected all expected rows
      if (expectedTotal !== null && allRowMap.size >= expectedTotal) break;

      // Refresh pagination state after scroll
      pState = getPaginationControls();
      const hasMoreByCount = expectedTotal !== null && allRowMap.size < expectedTotal;
      const nextBtnAvailable = pState.nextBtn && !isElementDisabled(pState.nextBtn);
      const nextDirectBtn = pState.pageButtons.get(currentPageNum + 1);
      const nextDirectAvailable = nextDirectBtn && !isElementDisabled(nextDirectBtn);

      if (!nextBtnAvailable && !nextDirectAvailable) {
        if (hasMoreByCount) paginationFailed = true;
        break;
      }

      // Prevent infinite loop if a page transition produced 0 new rows after page 1
      if (stepIdx > 0 && newlyAddedOnPage === 0) break;

      // Navigate to the next page
      const prevSig = getTableFirstRowSignature(findVoucherTable());
      const triggerBtn = nextBtnAvailable ? pState.nextBtn : nextDirectBtn;
      const moved = await clickPaginationAndWait(triggerBtn, currentPageNum, prevSig, 8000);
      if (!moved) {
        if (hasMoreByCount) paginationFailed = true;
        break;
      }
    }

    // Restore original starting page (typically Page 1) if we flipped pages
    if (pagesScanned > 1) {
      const targetReturnPage = startPage >= 1 ? startPage : 1;
      await goToPage(targetReturnPage);
      await waitNoTableLoading(4000);
    }

    const vouchers = Array.from(allRowMap.values());
    const source = usedApiAny ? 'DOM+API' : 'DOM';

    let warning = null;
    if (expectedTotal !== null && vouchers.length < expectedTotal) {
      warning = paginationFailed
        ? `Mới đọc được ${vouchers.length}/${expectedTotal} chứng từ (${pagesScanned} trang) do không chuyển tiếp được trang kế. Bạn hãy bấm "Copy DOM Form" ngay ở màn hình danh sách gửi mình để cập nhật nút chuyển trang.`
        : `Đọc được ${vouchers.length}/${expectedTotal} chứng từ qua ${pagesScanned} trang (có thể có chứng từ số tiền = 0 hoặc trạng thái khác).`;
    }

    return {
      ok: true,
      vouchers: vouchers,
      expectedTotal: expectedTotal,
      pageSize: pageSize,
      pagesScanned: pagesScanned,
      totalPages: Math.max(pagesScanned, estimatedTotalPages),
      source: source,
      warning: warning
    };
  }

  /**
   * Search for a voucher on the currently visible page only (auto-scrolls virtual table).
   * Matches by Số hóa đơn (invNo) FIRST (immutable even when MISA renumbers Số chứng từ),
   * falling back to Số chứng từ (refNo) if invNo is absent.
   * Always returns the clickable blue Số chứng từ link to open the voucher safely.
   */
  async function findRowOnCurrentPage(targetQuery) {
    const tableInfo = findVoucherTable();
    if (!tableInfo) return null;

    let targetInv = '';
    let targetRef = '';
    if (typeof targetQuery === 'string') {
      const s = targetQuery.trim();
      if (s.toUpperCase().startsWith('INV:')) targetInv = normText(s.slice(4));
      else if (s.toUpperCase().startsWith('REF:')) targetRef = normText(s.slice(4));
      else if (/^\d{4,12}$/.test(s)) targetInv = normText(s);
      else targetRef = normText(s);
    } else if (targetQuery && typeof targetQuery === 'object') {
      targetInv = normText(cleanInvNo(targetQuery.invNo));
      targetRef = normText(targetQuery.refNo);
      if (!targetInv && !targetRef && targetQuery.key) {
        const ks = String(targetQuery.key).trim();
        if (ks.toUpperCase().startsWith('INV:')) targetInv = normText(ks.slice(4));
        else if (ks.toUpperCase().startsWith('REF:')) targetRef = normText(ks.slice(4));
      }
    }

    const searchVisible = () => {
      const rows = Array.from(tableInfo.table.querySelectorAll('tbody tr'));
      for (const tr of rows) {
        if (!isVisible(tr)) continue;
        const cells = Array.from(tr.querySelectorAll('td'));
        const refCell = cells[tableInfo.cols.refNo];
        if (!refCell) continue;

        let matched = false;
        if (targetInv && tableInfo.cols.invNo !== -1 && cells[tableInfo.cols.invNo]) {
          const invTxt = normText(cleanInvNo(cells[tableInfo.cols.invNo].innerText || cells[tableInfo.cols.invNo].textContent));
          if (invTxt && invTxt === targetInv) matched = true;
        }
        if (!matched && !targetInv && targetRef) {
          const refTxt = normText(refCell.innerText || refCell.textContent);
          if (refTxt && refTxt === targetRef) matched = true;
        }
        // Secondary fallback: if invNo column is hidden on MISA, match by refNo
        if (!matched && targetInv && tableInfo.cols.invNo === -1 && targetRef) {
          const refTxt = normText(refCell.innerText || refCell.textContent);
          if (refTxt && refTxt === targetRef) matched = true;
        }

        if (matched) {
          const refLink =
            refCell.querySelector('a, button, [role="button"], .link, span') || refCell;
          return { tr, cell: refCell, refLink, cols: tableInfo.cols, table: tableInfo.table };
        }
      }
      return null;
    };

    let found = searchVisible();
    if (found) {
      found.tr.scrollIntoView({ block: 'center', behavior: 'instant' });
      return found;
    }

    const scroller = findTableScroller(tableInfo.table);
    if (!scroller) return null;

    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
    await sleep(90);

    found = searchVisible();
    if (found) {
      found.tr.scrollIntoView({ block: 'center', behavior: 'instant' });
      return found;
    }

    const step = Math.max(180, Math.floor(scroller.clientHeight * 0.65));
    let guard = 0;
    while (guard < 120) {
      guard++;
      const maxTop = scroller.scrollHeight - scroller.clientHeight;
      if (scroller.scrollTop >= maxTop - 2) break;
      scroller.scrollTop = Math.min(maxTop, scroller.scrollTop + step);
      scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      await sleep(85);

      found = searchVisible();
      if (found) {
        found.tr.scrollIntoView({ block: 'center', behavior: 'instant' });
        return found;
      }
    }

    return null;
  }

  /**
   * Locate refNo across pages:
   * 1) Try current page first (fast path)
   * 2) Jump to targetPageHint (recorded during scan) if provided
   * 3) Sweep remaining pages 1..totalPages if row shifted after edits
   */
  async function findAndScrollToVoucherRow(refNo, targetPageHint) {
    const visitedPages = new Set();
    const curState = getPaginationControls();
    const curPage = curState.currentPage || 1;

    // 1. Check current page first
    visitedPages.add(curPage);
    let found = await findRowOnCurrentPage(refNo);
    if (found) return found;

    // If only 1 page exists, no need to paginate
    const totalPages = curState.totalPages || 1;
    const hasNext = curState.nextBtn && !isElementDisabled(curState.nextBtn);
    const hasPrev = curState.prevBtn && !isElementDisabled(curState.prevBtn);
    if (totalPages <= 1 && !hasNext && !hasPrev) return null;

    // 2. Jump directly to targetPageHint if we know which page the voucher was scanned on
    const hint = Number(targetPageHint) || 0;
    if (hint >= 1 && !visitedPages.has(hint)) {
      const ok = await goToPage(hint);
      if (ok) {
        visitedPages.add(hint);
        found = await findRowOnCurrentPage(refNo);
        if (found) return found;
      }
    }

    // 3. Fallback sweep across all other pages (handles row shifts after edits)
    const maxPages = Math.min(30, Math.max(totalPages, hint));
    for (let p = 1; p <= maxPages; p++) {
      if (visitedPages.has(p)) continue;
      const ok = await goToPage(p);
      if (!ok) break;
      visitedPages.add(p);
      found = await findRowOnCurrentPage(refNo);
      if (found) return found;
    }

    return null;
  }

  function paintHighlightsNow() {
    const tableInfo = findVoucherTable();
    if (!tableInfo) return;
    const rows = Array.from(tableInfo.table.querySelectorAll('tbody tr'));

    for (const tr of rows) {
      tr.classList.remove(
        'mvnp-hl-keep',
        'mvnp-hl-unpaid-to-paid',
        'mvnp-hl-paid-to-unpaid',
        'mvnp-hl-locked'
      );
      if (activeHighlightMap.size === 0) continue;
      const cells = Array.from(tr.querySelectorAll('td'));
      const refCell = cells[tableInfo.cols.refNo];
      if (!refCell) continue;
      const invCell = tableInfo.cols.invNo !== -1 ? cells[tableInfo.cols.invNo] : null;
      const invVal = invCell ? cleanInvNo(invCell.innerText || invCell.textContent) : '';
      const refVal = (refCell.innerText || refCell.textContent || '').trim();

      const invKey = invVal ? 'INV:' + invVal.toUpperCase() : '';
      const refKey = refVal ? 'REF:' + refVal.toUpperCase() : '';
      const kind =
        (invKey && activeHighlightMap.get(invKey)) ||
        (refKey && activeHighlightMap.get(refKey)) ||
        null;
      if (kind === 'keep') tr.classList.add('mvnp-hl-keep');
      else if (kind === 'unpaid-to-paid') tr.classList.add('mvnp-hl-unpaid-to-paid');
      else if (kind === 'paid-to-unpaid') tr.classList.add('mvnp-hl-paid-to-unpaid');
      else if (kind === 'locked') tr.classList.add('mvnp-hl-locked');
    }
  }

  function schedulePaintHighlights() {
    if (highlightTimer) return;
    highlightTimer = setTimeout(() => {
      highlightTimer = null;
      paintHighlightsNow();
    }, 120);
  }

  function bindHighlightObserver(tableInfo) {
    if (!tableInfo || !tableInfo.table) return;
    if (observedTableEl === tableInfo.table && highlightObserver) return;

    if (highlightObserver) {
      highlightObserver.disconnect();
      highlightObserver = null;
    }

    observedTableEl = tableInfo.table;
    const scroller = findTableScroller(tableInfo.table);
    if (scroller && !scroller.__mvnpScrollBound) {
      scroller.__mvnpScrollBound = true;
      scroller.addEventListener('scroll', schedulePaintHighlights, { passive: true });
    }
    highlightObserver = new MutationObserver(schedulePaintHighlights);
    highlightObserver.observe(tableInfo.table.parentElement || tableInfo.table, {
      childList: true,
      subtree: true
    });
  }

  function rebindAndPaintHighlights() {
    if (activeHighlightMap.size === 0) return;
    const tableInfo = findVoucherTable();
    if (!tableInfo) return;
    bindHighlightObserver(tableInfo);
    paintHighlightsNow();
  }

  function setHighlightsFromSolution(solution, doneKeySet, lockedKeySet) {
    activeHighlightMap = new Map();
    const doneNormSet = new Set();
    if (doneKeySet) {
      for (const r of doneKeySet) {
        const k = getVoucherKey(r);
        if (k) doneNormSet.add(k);
      }
    }
    const lockedNormSet = new Set();
    if (lockedKeySet) {
      for (const r of lockedKeySet) {
        const k = getVoucherKey(r);
        if (k) lockedNormSet.add(k);
      }
    }

    if (solution) {
      for (const v of solution.keptUnpaid || []) {
        const k = getVoucherKey(v);
        if (k) {
          activeHighlightMap.set(k, lockedNormSet.has(k) ? 'locked' : 'keep');
        }
      }
      for (const ch of solution.changes || []) {
        const k = getVoucherKey(ch && ch.voucher);
        if (!k) continue;
        if (lockedNormSet.has(k)) {
          activeHighlightMap.set(k, 'locked');
        } else if (doneNormSet.has(k)) {
          // Completed items: PAID_TO_UNPAID is now Unpaid (yellow keep); UNPAID_TO_PAID is now Paid (clear highlight)
          if (ch.direction === 'PAID_TO_UNPAID') {
            activeHighlightMap.set(k, 'keep');
          } else {
            activeHighlightMap.delete(k);
          }
        } else {
          activeHighlightMap.set(
            k,
            ch.direction === 'UNPAID_TO_PAID' ? 'unpaid-to-paid' : 'paid-to-unpaid'
          );
        }
      }
    }
    for (const k of lockedNormSet) {
      activeHighlightMap.set(k, 'locked');
    }

    paintHighlightsNow();

    if (activeHighlightMap.size === 0) {
      if (highlightObserver) {
        highlightObserver.disconnect();
        highlightObserver = null;
      }
      observedTableEl = null;
      return;
    }

    const tableInfo = findVoucherTable();
    if (tableInfo) {
      bindHighlightObserver(tableInfo);
    }
  }

  function clearHighlights() {
    setHighlightsFromSolution(null);
  }

  // ---------- MISA List Filter ("Bộ lọc") & Refresh Automation ----------
  function setNativeInputValue(input, value) {
    const proto = window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && typeof desc.set === 'function') {
      desc.set.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function getElClassStr(el) {
    if (!el) return '';
    if (typeof el.className === 'string') return el.className;
    if (el.getAttribute) return String(el.getAttribute('class') || '');
    return '';
  }

  function findFilterDrawer() {
    // 1. Direct MISA filter panel selector (includes BOTH body and .ms-filter-panel__footer!)
    const directPanel = Array.from(
      document.querySelectorAll('.ms-filter-panel, [class*="ms-filter-panel"], [class*="filter-panel"]')
    ).find((el) => {
      if (el.closest('#misa-vnp-panel') || !isVisible(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 260 || r.height < 260) return false;
      const txt = normText(el.innerText || el.textContent);
      return txt.includes('từ ngày') || txt.includes('tu ngay') || Boolean(el.querySelector('.ms-filter-panel__footer'));
    });
    if (directPanel) return directPanel;

    // 2. Fallback: walk ALL THE WAY up from "Từ ngày" to the OUTERMOST drawer container (so footer is included!)
    const vw = window.innerWidth || 1280;
    const labels = Array.from(document.querySelectorAll('label, span, div')).filter((el) => {
      if (el.closest('#misa-vnp-panel') || !isVisible(el) || el.children.length > 2) return false;
      const t = normText(el.innerText || el.textContent);
      return t === 'từ ngày' || t === 'tu ngay';
    });

    for (const fromLbl of labels) {
      let outermost = null;
      let cur = fromLbl.parentElement;
      while (cur && cur !== document.body) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 260 && r.width <= 720 && r.height >= 260 && r.right >= vw * 0.5) {
          const txt = normText(cur.innerText || cur.textContent);
          if (
            (txt.includes('bộ lọc') || txt.includes('bo loc')) &&
            (txt.includes('đến ngày') || txt.includes('den ngay'))
          ) {
            outermost = cur;
          }
        }
        cur = cur.parentElement;
      }
      if (outermost) return outermost;
    }
    return null;
  }

  function getVisibleTableHeaderTop(tableInfo) {
    if (!tableInfo || !tableInfo.table) return 260;
    const thead = tableInfo.table.querySelector('thead');
    const scroller = findTableScroller(tableInfo.table);
    const candidates = [];
    if (thead && isVisible(thead)) {
      const tt = thead.getBoundingClientRect().top;
      if (tt > 40) candidates.push(tt);
    }
    if (scroller && isVisible(scroller)) {
      const st = scroller.getBoundingClientRect().top;
      if (st > 40) candidates.push(st);
    }
    const rawTop = tableInfo.table.getBoundingClientRect().top;
    if (rawTop > 40) candidates.push(rawTop);
    return candidates.length > 0 ? Math.max(140, Math.min(...candidates)) : 260;
  }

  function findToolbarIconButton(kind) {
    const tableInfo = findVoucherTable();
    const tableTop = getVisibleTableHeaderTop(tableInfo);

    // 0. Direct MISA list-toolbar class match (works at ANY scroll offset of page or table!)
    const directSel =
      kind === 'filter'
        ? '.ls-toolbar-icon-btn.ls-filter, .ls-filter, [class*="ls-toolbar"] [class*="filter"]'
        : '.ls-toolbar-icon-btn.ls-refresh, .ls-refresh, [class*="ls-toolbar"] [class*="refresh"]';
    const directHits = Array.from(document.querySelectorAll(directSel)).filter((el) => {
      if (el.closest('#misa-vnp-panel') || !isVisible(el)) return false;
      if (tableInfo && tableInfo.table.contains(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 10 && r.width <= 72 && r.height >= 10 && r.height <= 64 && r.top >= -10 && r.top <= 280;
    });
    if (directHits.length > 0) {
      return directHits[0];
    }

    // 1. Semantic match in toolbar strip above the list table
    const candidates = Array.from(
      document.querySelectorAll('button, [role="button"], div, span, a, i')
    ).filter((el) => {
      if (el.closest('#misa-vnp-panel') || !isVisible(el)) return false;
      if (tableInfo && tableInfo.table.contains(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.top < -5 || r.bottom > tableTop + 16) return false;
      if (r.width < 12 || r.width > 64 || r.height < 12 || r.height > 54) return false;

      const title = normText(
        el.getAttribute('title') || el.getAttribute('aria-label') || el.getAttribute('data-tooltip') || ''
      );
      const cls = getElClassStr(el).toLowerCase();
      const txt = normText(el.innerText || el.textContent);

      if (kind === 'filter') {
        if (txt.includes('xóa điều kiện lọc')) return false;
        return (
          cls.includes('ls-filter') ||
          title === 'lọc' ||
          title.includes('bộ lọc') ||
          title.includes('lọc dữ liệu') ||
          cls.includes('mi-filter') ||
          cls.includes('icon-filter') ||
          cls.includes('btn-filter') ||
          cls.includes('filter-icon')
        );
      }
      if (kind === 'refresh') {
        return (
          cls.includes('ls-refresh') ||
          title.includes('nạp') ||
          title.includes('làm mới') ||
          title.includes('tải lại') ||
          title.includes('refresh') ||
          title.includes('reload') ||
          cls.includes('mi-refresh') ||
          cls.includes('mi-reload') ||
          cls.includes('icon-refresh') ||
          cls.includes('btn-refresh')
        );
      }
      return false;
    });

    if (candidates.length > 0) {
      // Prefer clickable parent wrapper if compact
      candidates.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
      const best = candidates[0];
      return best.closest('button, [role="button"], .ms-button, .toolbar-item') || best;
    }

    // 2. Geometric fallback anchored to the "Thêm bằng AI" / "Thêm" buttons on the toolbar row
    // MISA toolbar order: [... ✨] [↻ Refresh] [Export] [Print] [⚙ Settings] [🔻 Lọc] [Thêm bằng AI] [Thêm ⌄]
    const anchorBtns = Array.from(document.querySelectorAll('button, div, span')).filter((el) => {
      if (el.closest('#misa-vnp-panel') || !isVisible(el) || el.children.length > 3) return false;
      const r = el.getBoundingClientRect();
      if (r.top < -5 || r.bottom > tableTop + 16) return false;
      const t = normText(el.innerText || el.textContent);
      return t === 'thêm bằng ai' || t === 'thêm';
    });

    if (anchorBtns.length > 0) {
      anchorBtns.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      const ar = anchorBtns[0].getBoundingClientRect();
      const midY = (ar.top + ar.bottom) / 2;

      const rowIcons = Array.from(document.querySelectorAll('button, [role="button"], div, span, i')).filter((el) => {
        if (el.closest('#misa-vnp-panel') || !isVisible(el) || el.children.length > 3) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 14 || r.width > 46 || r.height < 14 || r.height > 46) return false;
        const my = (r.top + r.bottom) / 2;
        if (Math.abs(my - midY) > 22) return false;
        if (r.right > ar.left + 4 || r.left < ar.left - 340) return false;
        const st = window.getComputedStyle(el);
        const cls = getElClassStr(el).toLowerCase();
        return st.cursor === 'pointer' || el.tagName === 'BUTTON' || cls.includes('mi') || cls.includes('icon');
      });

      // Cluster by X-center so nested icon+wrapper collapse into 1 toolbar button
      const clusters = [];
      for (const el of rowIcons) {
        const r = el.getBoundingClientRect();
        const cx = (r.left + r.right) / 2;
        let bucket = clusters.find((c) => Math.abs(c.cx - cx) <= 16);
        if (!bucket) {
          bucket = { cx, items: [] };
          clusters.push(bucket);
        }
        bucket.items.push(el);
      }
      // Sort left-to-right
      clusters.sort((a, b) => a.cx - b.cx);

      if (kind === 'filter' && clusters.length >= 1) {
        // Funnel icon is immediately to the LEFT of "Thêm bằng AI" (right-most icon cluster)
        const rightMost = clusters[clusters.length - 1].items;
        rightMost.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
        return rightMost[0];
      }
      if (kind === 'refresh' && clusters.length >= 5) {
        // Order from right: [-1]=Lọc, [-2]=Settings, [-3]=Print, [-4]=Export, [-5]=Refresh
        const refCluster = clusters[clusters.length - 5].items;
        refCluster.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
        return refCluster[0];
      }
    }

    return null;
  }

  function findInputBelowLabel(scope, labelTargets) {
    const targets = labelTargets.map(normText);
    const labels = Array.from(scope.querySelectorAll('label, span, div')).filter((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = normText(el.innerText || el.textContent);
      return targets.includes(t);
    });

    for (const lbl of labels) {
      const lr = lbl.getBoundingClientRect();
      const inputs = Array.from(scope.querySelectorAll('input')).filter((inp) => {
        if (!isVisible(inp) || inp.type === 'checkbox' || inp.type === 'radio') return false;
        const ir = inp.getBoundingClientRect();
        return ir.top >= lr.top - 4 && ir.top <= lr.bottom + 52 && Math.abs(ir.left - lr.left) <= 45;
      });
      if (inputs.length > 0) {
        inputs.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          const da = Math.abs(ra.left - lr.left) + Math.abs(ra.top - lr.bottom);
          const db = Math.abs(rb.left - lr.left) + Math.abs(rb.top - lr.bottom);
          return da - db;
        });
        return inputs[0];
      }
    }
    return null;
  }

  async function setFilterDropdownValue(drawer, labelTargets, desiredText, log) {
    const inp = findInputBelowLabel(drawer, labelTargets);
    if (!inp) return false;

    const desiredNorm = normText(desiredText);
    if (normText(inp.value) === desiredNorm) return true;

    const wrap = inp.closest('.ms-combobox, .combo-box, .ms-dropdown, .ms-input') || inp.parentElement;
    const trigger =
      (wrap && wrap.querySelector('.btn-dropdown, .combo-actions, [class*="arrow"], [class*="icon-down"], .mi-arrow-dropdown')) ||
      inp;

    fireClick(trigger);
    await sleep(280);

    const options = Array.from(
      document.querySelectorAll(
        '.combobox-item, .ms-combobox-item, .ms-combobox__item, .combo-dropdown-panel tr, .combo-dropdown-panel li, .ms-dropdown-item, .dropdown-item, .ms-select-item, [role="option"], .ms-popper li, .ms-popper tr'
      )
    ).filter((el) => !el.closest('#misa-vnp-panel') && el !== inp && isVisible(el));

    let picked = false;
    for (const opt of options) {
      if (normText(opt.innerText || opt.textContent) === desiredNorm) {
        fireClick(opt);
        picked = true;
        break;
      }
    }

    if (!picked && !inp.readOnly) {
      inp.focus();
      setNativeInputValue(inp, desiredText);
      await sleep(220);
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    }

    await sleep(260);
    if (log && normText(inp.value) === desiredNorm) {
      log(`Bộ lọc: đặt "${labelTargets[0]}" → "${desiredText}".`);
    }
    return normText(inp.value) === desiredNorm;
  }

  async function setFilterDateInput(inp, dateStr) {
    if (!inp) return false;
    inp.focus();
    if (typeof inp.select === 'function') inp.select();
    await sleep(60);
    setNativeInputValue(inp, dateStr);
    await sleep(100);
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    inp.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    inp.dispatchEvent(new Event('blur', { bubbles: true }));
    await sleep(120);
    return String(inp.value || '').trim().includes(dateStr);
  }

  function findFilterSubmitButton(drawer) {
    // 1. Direct MISA filter apply button (data-testid & .ms-filter-panel__footer)
    const directApply = Array.from(
      document.querySelectorAll(
        'button[data-testid*="showfilterpanel-btn-apply"], .ms-filter-panel__footer button.ms-button-primary, .ms-filter-panel__footer button'
      )
    ).find((b) => {
      if (b.closest('#misa-vnp-panel') || !isVisible(b)) return false;
      const t = normText(b.innerText || b.textContent);
      return t === 'lọc' || t === 'loc' || t === 'áp dụng' || t === 'ap dung';
    });
    if (directApply) return directApply;

    // 2. Search inside drawer (or right-side viewport) for exact "Lọc" / "Áp dụng" primary button
    const scope = drawer || document;
    const btns = Array.from(
      scope.querySelectorAll('button, [role="button"], .ms-button, [class*="ms-btn"]')
    ).filter((b) => !b.closest('#misa-vnp-panel') && isVisible(b));

    for (const b of btns) {
      const t = normText(b.innerText || b.textContent);
      if (t === 'lọc' || t === 'loc' || t === 'áp dụng' || t === 'ap dung' || t === 'tìm kiếm') {
        return b;
      }
    }

    // 3. Global fallback: primary "Lọc" button near the bottom-right when drawer is open
    const globalApply = Array.from(document.querySelectorAll('button')).find((b) => {
      if (b.closest('#misa-vnp-panel') || !isVisible(b)) return false;
      const t = normText(b.innerText || b.textContent);
      if (t !== 'lọc' && t !== 'áp dụng') return false;
      const r = b.getBoundingClientRect();
      return r.left > (window.innerWidth || 1280) * 0.5 && r.top > 300;
    });
    if (globalApply) return globalApply;

    // 4. Fallback: bottom-right primary button (excluding "Bộ lọc mặc định", "Đặt lại", "Hủy", "Đóng")
    if (drawer) {
      const bottomBtns = btns.filter((b) => {
        const t = normText(b.innerText || b.textContent);
        if (
          !t ||
          t.includes('bộ lọc mặc định') ||
          t.includes('đặt lại') ||
          t.includes('hủy') ||
          t.includes('đóng') ||
          t.includes('xóa')
        ) {
          return false;
        }
        const r = b.getBoundingClientRect();
        return r.top > drawer.getBoundingClientRect().top + drawer.getBoundingClientRect().height * 0.6;
      });
      if (bottomBtns.length > 0) {
        bottomBtns.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
        return bottomBtns[0];
      }
    }
    return null;
  }

  function getActiveFilterBarText() {
    const tableInfo = findVoucherTable();
    const tableTop = getVisibleTableHeaderTop(tableInfo);
    const chunks = [];
    const els = Array.from(document.querySelectorAll('div, span, a')).filter((el) => {
      if (el.closest('#misa-vnp-panel') || !isVisible(el) || el.children.length > 3) return false;
      const r = el.getBoundingClientRect();
      return r.top >= -5 && r.bottom <= tableTop + 12;
    });
    for (const el of els) {
      const t = normText(el.innerText || el.textContent);
      if (t && (t.includes('ngày hạch toán') || t.includes('tt thanh toán') || /\d{2}\/\d{2}\/\d{4}/.test(t))) {
        chunks.push(t);
      }
    }
    return chunks.join(' | ');
  }

  /**
   * Automatically open MISA's "Bộ lọc" drawer, set Trạng thái ghi sổ = Tất cả,
   * Trạng thái thanh toán = Tất cả, Thời gian = Tùy chọn, Từ ngày = Đến ngày = dateStr (DD/MM/YYYY),
   * click "Lọc", and wait for the list table to reload!
   */
  async function applyMisaDateFilter(dateStr, opts, log) {
    const cleanDate = normalizeDateStr(dateStr);
    if (!cleanDate) {
      throw new Error(`Định dạng ngày lọc không hợp lệ: "${dateStr}"`);
    }
    const ensureAllPayment = !opts || opts.allPaymentStatuses !== false;

    // 1. Open "Bộ lọc" drawer if not already visible
    let drawer = findFilterDrawer();
    if (!drawer) {
      const filterIcon = findToolbarIconButton('filter');
      if (!filterIcon) {
        throw new Error(
          'Không tìm thấy biểu tượng phễu "Lọc" trên thanh công cụ MISA. Hãy đảm bảo đang ở màn hình Danh sách Bán hàng.'
        );
      }
      if (log) log(`Mở Bộ lọc MISA để lọc ngày ${cleanDate}...`);
      fireClick(filterIcon);
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        await sleep(150);
        drawer = findFilterDrawer();
        if (drawer) break;
      }
      if (!drawer) {
        throw new Error('Đã bấm nút Lọc nhưng không nhận diện được bảng "Bộ lọc" MISA.');
      }
      await sleep(220);
    }

    // 2. Ensure "Trạng thái ghi sổ = Tất cả", "Trạng thái thanh toán = Tất cả", "Thời gian = Tùy chọn"
    await setFilterDropdownValue(drawer, ['trạng thái ghi sổ', 'trang thai ghi so'], 'Tất cả', log);
    if (ensureAllPayment) {
      await setFilterDropdownValue(drawer, ['trạng thái thanh toán', 'trang thai thanh toan'], 'Tất cả', log);
    }
    await setFilterDropdownValue(drawer, ['thời gian', 'thoi gian'], 'Tùy chọn', log);

    // 3. Fill Từ ngày & Đến ngày = cleanDate
    const fromInp = findInputBelowLabel(drawer, ['từ ngày', 'tu ngay']);
    const toInp = findInputBelowLabel(drawer, ['đến ngày', 'den ngay']);
    if (!fromInp || !toInp) {
      throw new Error('Không tìm thấy ô nhập "Từ ngày" / "Đến ngày" trong Bộ lọc MISA.');
    }

    const okFrom = await setFilterDateInput(fromInp, cleanDate);
    const okTo = await setFilterDateInput(toInp, cleanDate);
    if (!okFrom || !okTo) {
      throw new Error(
        `Điền ngày lọc thất bại (Từ ngày="${fromInp.value}", Đến ngày="${toInp.value}", kỳ vọng "${cleanDate}").`
      );
    }

    // 4. Click "Lọc" submit button at bottom of drawer
    const submitBtn = findFilterSubmitButton(drawer);
    if (!submitBtn) {
      throw new Error(
        'Không tìm thấy nút xác nhận "Lọc" ở cuối bảng Bộ lọc. Hãy mở Bộ lọc rồi bấm nút "DOM" gửi mình kiểm tra.'
      );
    }

    const prevSig = getTableFirstRowSignature(findVoucherTable());
    const prevApiTs = lastApiCapture ? lastApiCapture.timestamp : 0;
    if (log) log(`Áp dụng Bộ lọc ngày ${cleanDate} (Tất cả trạng thái thanh toán)...`);
    fireClick(submitBtn);

    // Wait for drawer to close and table to reload
    const waitEnd = Date.now() + 10000;
    while (Date.now() < waitEnd) {
      await sleep(180);
      await waitNoTableLoading(5000);
      const drawerClosed = !findFilterDrawer();
      const newSig = getTableFirstRowSignature(findVoucherTable());
      const apiFresh = lastApiCapture && lastApiCapture.timestamp > prevApiTs;
      const barTxt = getActiveFilterBarText();
      const hasDateChip = /\d{2}\/\d{2}\/\d{4}/.test(barTxt);
      if (drawerClosed && (barTxt.includes(cleanDate) || (!hasDateChip && (newSig !== prevSig || apiFresh)))) {
        break;
      }
    }

    await waitNoTableLoading(6000);
    await sleep(450);

    if (findFilterDrawer()) {
      throw new Error(`Bảng Bộ lọc MISA vẫn chưa đóng sau khi bấm Lọc ngày ${cleanDate}.`);
    }

    // Verify filter chip reflects target date (if chip bar is visible)
    let barAfter = getActiveFilterBarText();
    if (barAfter && /\d{2}\/\d{2}\/\d{4}/.test(barAfter) && !barAfter.includes(cleanDate)) {
      await sleep(500);
      barAfter = getActiveFilterBarText();
      if (barAfter && /\d{2}\/\d{2}\/\d{4}/.test(barAfter) && !barAfter.includes(cleanDate)) {
        throw new Error(`Bộ lọc MISA chưa chuyển sang ngày ${cleanDate} (đang hiển thị: "${barAfter.slice(0, 120)}").`);
      }
    }
    return true;
  }

  /**
   * Click MISA's Refresh ("Nạp / Làm mới" ↻) icon on the list toolbar and wait for reload.
   */
  async function refreshVoucherList(log) {
    const refreshBtn = findToolbarIconButton('refresh');
    const prevApiTs = lastApiCapture ? lastApiCapture.timestamp : 0;
    if (refreshBtn) {
      if (log) log('Bấm Làm mới (↻) trên MISA để nạp lại dữ liệu mới nhất...');
      fireClick(refreshBtn);
      await sleep(300);
      await waitNoTableLoading(8000);
      const waitApi = Date.now() + 2500;
      while (Date.now() < waitApi) {
        if (lastApiCapture && lastApiCapture.timestamp > prevApiTs) break;
        await sleep(150);
      }
      await waitNoTableLoading(5000);
      await sleep(350);
      return true;
    }
    return false;
  }

  function captureFilterStructure() {
    const drawer = findFilterDrawer();
    const filterIcon = findToolbarIconButton('filter');
    const refreshIcon = findToolbarIconButton('refresh');
    const describe = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        tag: el.tagName,
        cls: getElClassStr(el).slice(0, 80),
        title: (el.getAttribute('title') || '').slice(0, 40),
        text: (el.innerText || el.textContent || '').trim().slice(0, 40),
        pos: `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}x${Math.round(r.height)}`
      };
    };
    return {
      filterIcon: describe(filterIcon),
      refreshIcon: describe(refreshIcon),
      activeFilterBar: getActiveFilterBarText(),
      drawerOpen: Boolean(drawer),
      drawerSubmitBtn: drawer ? describe(findFilterSubmitButton(drawer)) : null,
      drawerFromInput: drawer ? describe(findInputBelowLabel(drawer, ['từ ngày', 'tu ngay'])) : null,
      drawerToInput: drawer ? describe(findInputBelowLabel(drawer, ['đến ngày', 'den ngay'])) : null
    };
  }

  root.MisaVnpReader = {
    getVoucherKey: getVoucherKey,
    getVoucherDisplayLabel: getVoucherDisplayLabel,
    findVoucherTable: findVoucherTable,
    readExpectedTotalCount: readExpectedTotalCount,
    getPaginationControls: getPaginationControls,
    goToPage: goToPage,
    readAllVouchers: readAllVouchers,
    findAndScrollToVoucherRow: findAndScrollToVoucherRow,
    normalizeDateStr: normalizeDateStr,
    deriveDateKey: deriveDateKey,
    peekVisibleTable: peekVisibleTable,
    rebindAndPaintHighlights: rebindAndPaintHighlights,
    setHighlightsFromSolution: setHighlightsFromSolution,
    clearHighlights: clearHighlights,
    applyMisaDateFilter: applyMisaDateFilter,
    refreshVoucherList: refreshVoucherList,
    captureFilterStructure: captureFilterStructure
  };
})(window);
