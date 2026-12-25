/**
 * MISA AMIS Safe Auto-Editor for SA Vouchers (Chứng từ bán hàng)
 * Automates: Open voucher -> Bỏ ghi -> Sửa -> Toggle Chưa thu tiền / Thu tiền ngay (Tiền mặt)
 *            -> Update EVERY line's TK công nợ to 1388 (when switching to Chưa thu tiền)
 *            -> Verify -> Optional Cất & Đóng
 *
 * Includes strict verification at every step + Emergency Stop + 1-click Form Structure Inspector.
 */
(function (root) {
  'use strict';

  const reader = root.MisaVnpReader;
  const solver = root.MisaVnpSolver;

  let abortFlag = false;
  let running = false;

  function norm(s) {
    return String(s || '')
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function checkAbort() {
    if (abortFlag) {
      throw new Error('USER_ABORTED');
    }
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('#misa-vnp-panel')) return false;
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }

  const DISABLED_CLASS_TOKENS = new Set([
    'disabled',
    'is-disabled',
    'ms-disabled',
    'btn-disabled',
    'ms-button-disabled',
    'v-btn--disabled',
    'disable-btn'
  ]);

  function hasDisabledClassToken(el) {
    if (!el) return false;
    const tokens = String(el.className || '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return tokens.some((t) => DISABLED_CLASS_TOKENS.has(t));
  }

  function isDisabled(el) {
    if (!el || !el.isConnected) return true;
    if (el.disabled === true) return true;
    const attrDis = el.getAttribute('disabled');
    if (attrDis !== null && attrDis !== 'false') return true;
    if (el.getAttribute('aria-disabled') === 'true') return true;
    if (hasDisabledClassToken(el)) return true;
    const st = window.getComputedStyle(el);
    if (st.pointerEvents === 'none' || st.cursor === 'not-allowed') return true;
    const parentDisabled = el.closest('[disabled]:not([disabled="false"]), [aria-disabled="true"], .ms-button-disabled, .is-disabled');
    if (parentDisabled && parentDisabled !== el) return true;
    return false;
  }

  function isRadioDisabled(input, wrapper) {
    if (input) {
      const attrDis = input.getAttribute('disabled');
      if (input.disabled === true || (attrDis !== null && attrDis !== 'false')) return true;
      if (input.getAttribute('aria-disabled') === 'true') return true;
    }
    if (wrapper) {
      const wDis = wrapper.getAttribute('disabled');
      if ((wDis !== null && wDis !== 'false') || wrapper.getAttribute('aria-disabled') === 'true') return true;
      if (hasDisabledClassToken(wrapper)) return true;
      const wTokens = String(wrapper.className || '').toLowerCase().split(/\s+/);
      if (wTokens.includes('ms-radio-disabled') || wTokens.includes('readonly') || wTokens.includes('read-only')) return true;
      const st = window.getComputedStyle(wrapper);
      if (st.pointerEvents === 'none' || st.cursor === 'not-allowed') return true;
    }
    return false;
  }

  async function waitFor(fn, timeoutMs, intervalMs) {
    const start = Date.now();
    const step = intervalMs || 150;
    while (Date.now() - start < timeoutMs) {
      checkAbort();
      const val = fn();
      if (val) return val;
      await sleep(step);
    }
    return null;
  }

  function fireClick(el) {
    if (!el) return;
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    }
    const r = el.getBoundingClientRect();
    const cx = Math.round(r.left + r.width / 2);
    const cy = Math.round(r.top + r.height / 2);
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', opts));
    }
  }

  function fireFullPointerClick(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = Math.round(r.left + r.width / 2);
    const cy = Math.round(r.top + r.height / 2);
    const ptrOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: cx,
      clientY: cy,
      button: 0,
      buttons: 1,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true
    };
    const mouseOpts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: cx,
      clientY: cy,
      button: 0,
      buttons: 1
    };
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerenter', ptrOpts));
      el.dispatchEvent(new PointerEvent('pointerover', ptrOpts));
      el.dispatchEvent(new PointerEvent('pointerdown', ptrOpts));
    }
    el.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, ptrOpts, { buttons: 0 })));
    }
    el.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, mouseOpts, { buttons: 0 })));
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', Object.assign({}, mouseOpts, { buttons: 0 })));
    }
  }

  function setNativeInputValue(input, value) {
    const proto =
      input.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && typeof desc.set === 'function') {
      desc.set.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function pressKey(el, key, code, keyCode) {
    const opts = {
      key: key,
      code: code || key,
      keyCode: keyCode,
      which: keyCode,
      bubbles: true,
      cancelable: true
    };
    el.dispatchEvent(new KeyboardEvent('keydown', opts));
    el.dispatchEvent(new KeyboardEvent('keypress', opts));
    el.dispatchEvent(new KeyboardEvent('keyup', opts));
  }

  /**
   * Detect the currently open MISA voucher detail view/modal.
   * Identifies it by finding visible "Chưa thu tiền" and "Thu tiền ngay" controls,
   * and returns the FULL voucher scope (including bottom toolbar Bỏ ghi / Sửa / Cất / Ghi sổ).
   */
  function findVoucherDetailContainer() {
    const allElements = Array.from(document.querySelectorAll('label, span, div, button'));
    let unpaidEl = null;
    let paidEl = null;

    for (const el of allElements) {
      if (el.children.length > 3) continue;
      const t = norm(el.textContent);
      if (t !== 'chưa thu tiền' && t !== 'chua thu tien' && t !== 'thu tiền ngay' && t !== 'thu tien ngay') {
        continue;
      }
      if (!isVisible(el)) continue;
      if (t === 'chưa thu tiền' || t === 'chua thu tien') {
        unpaidEl = el;
      } else {
        paidEl = el;
      }
      if (unpaidEl && paidEl) break;
    }

    if (!unpaidEl || !paidEl) return null;

    // On MISA AMIS SPA route /app/popup/SAVoucherDetail/..., the entire viewport IS the voucher detail.
    // Returning document.body guarantees we never miss sibling header/footer bars (Bỏ ghi, Sửa, Cất, Ghi sổ, ✕).
    if (String(location.pathname || '').toLowerCase().includes('savoucherdetail')) {
      return document.body;
    }

    // Otherwise walk ALL THE WAY up to find the OUTERMOST full-height modal/popup container
    let cur = unpaidEl.parentElement;
    let outermostModal = null;
    while (cur && cur !== document.body) {
      if (cur.contains(paidEl)) {
        const cls = String(cur.className || '').toLowerCase();
        const r = cur.getBoundingClientRect();
        const isBigEnough = r.height >= window.innerHeight * 0.65 && r.width >= window.innerWidth * 0.65;
        if (
          isBigEnough &&
          (cls.includes('popup') ||
            cls.includes('modal') ||
            cls.includes('dialog') ||
            cur.getAttribute('role') === 'dialog')
        ) {
          outermostModal = cur;
        }
      }
      cur = cur.parentElement;
    }
    return outermostModal || document.body;
  }

  /**
   * Read the refNo of the currently open MISA voucher detail (e.g. "PT15746").
   * 1) Top-left title "Chứng từ bán hàng PT15746" (most unambiguous)
   * 2) Immediate input paired with label "Số chứng từ" (never grabs sibling date inputs)
   */
  function getCurrentlyOpenRefNo() {
    const detail = findVoucherDetailContainer();
    if (!detail) return null;

    const looksLikeDate = (s) => /\d{1,2}\/\d{1,2}\/\d{4}/.test(String(s || ''));

    // 1. Primary: top-left header "Chứng từ bán hàng PT15746"
    const headerEls = Array.from(detail.querySelectorAll('h1, h2, h3, .title, [class*="title"], span, div'));
    for (const el of headerEls) {
      if (!isVisible(el) || el.children.length > 3) continue;
      const r = el.getBoundingClientRect();
      if (r.top > 110) continue;
      const raw = (el.innerText || el.textContent || '').trim();
      const m = raw.match(/chứng\s*từ\s*bán\s*hàng\s+([A-Za-z0-9/_-]{2,30})/i);
      if (m && m[1] && !looksLikeDate(m[1])) return m[1].trim();
    }

    // 2. Fallback: input directly paired with "Số chứng từ" label (aligned right below it)
    const labels = Array.from(detail.querySelectorAll('label, span, div')).filter((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = norm(el.innerText || el.textContent);
      return t === 'số chứng từ' || t === 'so chung tu';
    });
    for (const lbl of labels) {
      const lr = lbl.getBoundingClientRect();
      // First check immediate parent only
      const directInp = lbl.parentElement ? lbl.parentElement.querySelector('input') : null;
      if (directInp && isVisible(directInp)) {
        const val = (directInp.value || '').trim();
        if (val.length >= 2 && !looksLikeDate(val)) return val;
      }
      // Otherwise find visible input directly below this label within 50px vertically and overlapping horizontally
      const nearby = Array.from(detail.querySelectorAll('input')).filter((inp) => {
        if (!isVisible(inp) || inp.type === 'radio' || inp.type === 'checkbox') return false;
        const ir = inp.getBoundingClientRect();
        return ir.top >= lr.top - 4 && ir.top <= lr.bottom + 42 && Math.abs(ir.left - lr.left) < 40;
      });
      if (nearby.length > 0) {
        nearby.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        const val = (nearby[0].value || '').trim();
        if (val.length >= 2 && !looksLikeDate(val)) return val;
      }
    }

    return null;
  }

  /**
   * Read the Số hóa đơn (invNo, e.g. "00005213") of the currently open MISA voucher detail.
   * 1) Blue numeric link next to "Tham chiếu" (e.g. "XK6071  00005213  ...")
   * 2) "Diễn giải" input containing "hóa đơn số 00005213"
   */
  function getCurrentlyOpenInvNo() {
    const detail = findVoucherDetailContainer();
    if (!detail) return null;

    // 1. Check "Tham chiếu" row links (numeric invoice number 5..12 digits)
    const refLabels = Array.from(detail.querySelectorAll('label, span, div')).filter((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = norm(el.innerText || el.textContent);
      return t === 'tham chiếu' || t === 'tham chieu';
    });
    for (const lbl of refLabels) {
      const lr = lbl.getBoundingClientRect();
      const links = Array.from(detail.querySelectorAll('a, span, button, div')).filter((el) => {
        if (!isVisible(el) || el === lbl || el.children.length > 1) return false;
        const r = el.getBoundingClientRect();
        return Math.abs(r.top - lr.top) < 28 && r.left >= lr.right - 6 && r.left <= lr.right + 420;
      });
      for (const el of links) {
        const txt = (el.innerText || el.textContent || '').trim();
        if (/^\d{5,12}$/.test(txt)) return txt;
      }
    }

    // 2. Check "Diễn giải" input ("... theo hóa đơn số 00005213")
    const inputs = Array.from(detail.querySelectorAll('input, textarea')).filter(isVisible);
    for (const inp of inputs) {
      const val = String(inp.value || '');
      const m = val.match(/hóa\s*đơn\s*(?:số\s*)?(\d{4,12})/i);
      if (m && m[1]) return m[1].trim();
    }

    return null;
  }

  /**
   * Read unified identity of the currently open voucher: prefers Số hóa đơn (invNo).
   */
  function getCurrentlyOpenIdentity() {
    if (!findVoucherDetailContainer()) return null;
    const invNo = getCurrentlyOpenInvNo() || '';
    const refNo = getCurrentlyOpenRefNo() || '';
    const key =
      reader && typeof reader.getVoucherKey === 'function'
        ? reader.getVoucherKey({ invNo: invNo, refNo: refNo })
        : invNo
          ? 'INV:' + invNo.toUpperCase()
          : refNo
            ? 'REF:' + refNo.toUpperCase()
            : '';
    const displayLabel = invNo ? `HĐ ${invNo}` : refNo;
    return { invNo: invNo, refNo: refNo, key: key, displayLabel: displayLabel };
  }

  /**
   * Check whether the currently open voucher detail matches targetVoucher ({ invNo, refNo } or string).
   * Matches by Số hóa đơn (invNo) FIRST (immutable even if MISA renumbers Số chứng từ).
   */
  function isVoucherCurrentlyOpen(targetVoucher) {
    const detail = findVoucherDetailContainer();
    if (!detail) return false;

    const openId = getCurrentlyOpenIdentity();
    if (!openId) return false;

    let targetInv = '';
    let targetRef = '';
    if (typeof targetVoucher === 'string') {
      const s = targetVoucher.trim();
      if (s.toUpperCase().startsWith('INV:')) targetInv = s.slice(4);
      else if (s.toUpperCase().startsWith('REF:')) targetRef = s.slice(4);
      else if (/^\d{4,12}$/.test(s)) targetInv = s;
      else targetRef = s;
    } else if (targetVoucher && typeof targetVoucher === 'object') {
      targetInv = String(targetVoucher.invNo || '').trim();
      targetRef = String(targetVoucher.refNo || '').trim();
      if (!targetInv && !targetRef && targetVoucher.key) {
        const ks = String(targetVoucher.key).trim();
        if (ks.toUpperCase().startsWith('INV:')) targetInv = ks.slice(4);
        else if (ks.toUpperCase().startsWith('REF:')) targetRef = ks.slice(4);
      }
    }

    if (targetInv && openId.invNo) {
      return norm(openId.invNo) === norm(targetInv);
    }
    if (targetRef && openId.refNo && norm(openId.refNo) === norm(targetRef)) {
      return true;
    }

    if (targetRef) {
      const targetNorm = norm(targetRef);
      const headerEls = Array.from(detail.querySelectorAll('h1, h2, h3, .title, [class*="title"], span, div'));
      for (const el of headerEls) {
        if (!isVisible(el) || el.children.length > 3) continue;
        const r = el.getBoundingClientRect();
        if (r.top > 130) continue;
        const t = norm(el.innerText || el.textContent);
        if (t && t.length <= 80 && t.includes(targetNorm)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Inspect the current UI phase of the open voucher detail:
   * 'EDITING' | 'POSTED_VIEW' | 'UNPOSTED_VIEW' | 'UNKNOWN' | null
   */
  function getOpenVoucherPhase() {
    const detail = findVoucherDetailContainer();
    if (!detail) return null;
    if (isEditModeActive(detail)) return 'EDITING';
    if (findButtonByText(detail, ['bỏ ghi'], false)) return 'POSTED_VIEW';
    if (findButtonByText(detail, ['ghi sổ'], false) || findButtonByText(detail, ['sửa'], false, ['sửa nhanh'])) {
      return 'UNPOSTED_VIEW';
    }
    return 'UNKNOWN';
  }

  /**
   * Detect any blocking MISA confirmation/warning popup dialog on top of the voucher
   * (e.g. "Cảnh báo: Chứng từ đã được kê lên bảng kê thuế GTGT... Bạn có muốn bỏ ghi không?"
   *  or "Cảnh báo: Hóa đơn này đã phát hành hóa đơn điện tử... Bạn có muốn sửa không?").
   */
  function findMessageDialog() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;

    const isDialogBoxSized = (el) => {
      const r = el.getBoundingClientRect();
      return r.width >= 240 && r.width <= vw * 0.72 && r.height >= 95 && r.height <= vh * 0.72;
    };

    // Pass 1: Known MISA / Vue dialog containers
    const selectors = [
      '.ms-message-box',
      '.ms-dialog',
      '.ms-popup-message',
      '.ms-message',
      '[role="alertdialog"]',
      '[role="dialog"]',
      '.v-dialog--active',
      '.el-message-box'
    ];
    for (const sel of selectors) {
      const els = Array.from(document.querySelectorAll(sel));
      for (const el of els) {
        if (!isVisible(el) || !isDialogBoxSized(el)) continue;
        const hasActionBtn = Boolean(
          findButtonByText(el, ['có', 'không', 'đồng ý', 'đóng', 'ok', 'xác nhận'], false)
        );
        if (hasActionBtn) return el;
      }
    }

    // Pass 2: Class-independent fallback — find centered modal holding "Có" / "Đồng ý" / "OK" / "Xác nhận"
    const confirmBtns = Array.from(
      document.querySelectorAll('button, [role="button"], .ms-button, [class*="ms-btn"]')
    ).filter((b) => {
      if (!isVisible(b)) return false;
      const r = b.getBoundingClientRect();
      if (r.top < 90 || r.bottom > vh - 85) return false;
      const t = getButtonLabel(b);
      return t === 'có' || t === 'đồng ý' || t === 'ok' || t === 'xác nhận' || t === 'tiếp tục';
    });

    for (const btn of confirmBtns) {
      let cur = btn.parentElement;
      while (cur && cur !== document.body) {
        if (isDialogBoxSized(cur)) {
          const txt = norm(cur.innerText || cur.textContent);
          if (txt.includes('chưa thu tiền') && txt.includes('thu tiền ngay')) {
            break;
          }
          const hasNoBtn = Boolean(findButtonByText(cur, ['không', 'hủy', 'đóng'], false));
          if (
            txt.includes('cảnh báo') ||
            txt.includes('thông báo') ||
            txt.includes('xác nhận') ||
            txt.includes('bạn có muốn') ||
            txt.includes('bảng kê thuế') ||
            txt.includes('hóa đơn điện tử') ||
            (hasNoBtn && txt.length >= 20 && txt.length <= 700)
          ) {
            return cur;
          }
        }
        cur = cur.parentElement;
      }
    }

    return null;
  }

  /**
   * Handle MISA's known safe confirmation/notice dialogs during Bỏ ghi, Sửa, Cất, and Ghi sổ.
   * Always blocks & throws on genuine validation/accounting errors!
   * Returns: 'CONFIRMED' | 'NONE' | throws Error.
   */
  async function handleKnownConfirmDialog(allowedKinds, stepLabel, log) {
    const dlg = findMessageDialog();
    if (!dlg) return 'NONE';

    const dlgRaw = (dlg.innerText || dlg.textContent || '').trim();
    const dlgText = norm(dlgRaw);

    // Special case: Voucher CANNOT be unposted because it has linked receipts/documents (e.g. "đã có phát sinh <Thu tiền>")
    const isLinkedVoucherLock =
      dlgText.includes('bỏ ghi sổ không thành công') ||
      dlgText.includes('phát sinh <thu tiền>') ||
      dlgText.includes('phát sinh thu tiền') ||
      dlgText.includes('phải xóa chứng từ liên quan') ||
      dlgText.includes('danh sách chứng từ liên quan');

    if (isLinkedVoucherLock) {
      // Dismiss cleanly ("Không" on warning popup, or "Đóng" on linked-vouchers list popup)
      const dismissBtn =
        findButtonByText(dlg, ['không', 'đóng', 'hủy'], false) ||
        dlg.querySelector('.mi-close, [title*="Đóng"], [aria-label="Close"]');
      if (dismissBtn && isVisible(dismissBtn)) {
        log('Phát hiện chứng từ có phát sinh liên quan (Thu tiền) → tự bấm "Không/Đóng" để đóng thông báo...');
        fireClick(dismissBtn);
        await sleep(300);
        await waitFor(() => !findMessageDialog(), 3000, 120);
      }
      const lockErr = new Error(
        `Phiếu không thể bỏ ghi do đã có phát sinh chứng từ liên quan (<Thu tiền>). Cần loại phiếu này và tìm phương án khác.`
      );
      lockErr.code = 'VOUCHER_LOCKED';
      lockErr.lockReason = dlgText.includes('thu tiền')
        ? 'Đã có phát sinh <Thu tiền>'
        : 'Có chứng từ liên quan không thể bỏ ghi';
      throw lockErr;
    }

    // Hard error blocklist: NEVER auto-dismiss real validation/locking errors!
    const hardErrorKeywords = [
      'không được để trống',
      'không hợp lệ',
      'khóa sổ',
      'đã khóa kỳ',
      'kỳ kế toán đã khóa',
      'không thể cất',
      'không thể ghi sổ',
      'không thể bỏ ghi',
      'ghi sổ không thành công',
      'cất không thành công',
      'thất bại',
      'chưa nhập',
      'chưa chọn',
      'không tồn tại trong danh mục',
      'số chứng từ đã tồn tại',
      'trùng số chứng từ'
    ];
    if (hardErrorKeywords.some((kw) => dlgText.includes(kw))) {
      throw new Error(`MISA báo lỗi khi ${stepLabel}: "${dlgRaw.slice(0, 220)}"`);
    }

    const isUnpostConfirm =
      allowedKinds.includes('unpost') &&
      (dlgText.includes('bạn có muốn bỏ ghi') ||
        dlgText.includes('muốn bỏ ghi không') ||
        (dlgText.includes('bỏ ghi') && dlgText.includes('bảng kê thuế')));

    const isEditConfirm =
      allowedKinds.includes('edit') &&
      (dlgText.includes('bạn có muốn sửa') ||
        dlgText.includes('muốn sửa không') ||
        dlgText.includes('phát hành hóa đơn điện tử'));

    const knownSavePostNotices = [
      'bạn có muốn cất',
      'bạn có muốn ghi sổ',
      'bạn có muốn tiếp tục',
      'có muốn tiếp tục không',
      'bảng kê thuế',
      'hóa đơn điện tử',
      'tự động đánh lại số',
      'số chứng từ sẽ được tự động',
      'cất và ghi sổ thành công',
      'ghi sổ thành công'
    ];
    const isSaveOrPostNotice =
      (allowedKinds.includes('save') || allowedKinds.includes('post')) &&
      knownSavePostNotices.some((kw) => dlgText.includes(kw));

    if (isUnpostConfirm || isEditConfirm || isSaveOrPostNotice) {
      const okBtn = findButtonByText(dlg, ['có', 'đồng ý', 'ok', 'xác nhận', 'tiếp tục'], false);
      if (okBtn && !isDisabled(okBtn)) {
        const okLabel = (okBtn.innerText || okBtn.textContent || 'OK').trim();
        const reason = isUnpostConfirm
          ? 'cảnh báo Bỏ ghi (bảng kê GTGT)'
          : isEditConfirm
            ? 'cảnh báo Sửa (HĐ điện tử)'
            : `thông báo khi ${stepLabel}`;
        log(`Tự bấm "${okLabel}" xác nhận ${reason}...`);
        fireClick(okBtn);
        await sleep(300);
        // Wait for dialog to close
        await waitFor(() => !findMessageDialog(), 4000, 120);
        await waitNoLoading(8000);
        return 'CONFIRMED';
      }
    }

    throw new Error(`MISA hiện cảnh báo khi ${stepLabel}: "${dlgRaw.slice(0, 220)}"`);
  }

  function getButtonLabel(el) {
    // Prefer innerText (ignores hidden nodes/tooltips) over textContent
    const raw = (el.innerText || el.textContent || el.getAttribute('title') || el.getAttribute('aria-label') || '').trim();
    return norm(raw);
  }

  function findButtonByText(container, exactTexts, allowPartial, excludeTexts) {
    const targets = exactTexts.map(norm);
    const excludes = (excludeTexts || []).map(norm);
    const scope = container || document;

    const isExcluded = (t) => excludes.length > 0 && excludes.some((ex) => t === ex || t.includes(ex));
    const isBtnSized = (el) => {
      const r = el.getBoundingClientRect();
      return r.width >= 16 && r.width <= 340 && r.height >= 16 && r.height <= 80;
    };

    const primaryCandidates = Array.from(
      scope.querySelectorAll('button, [role="button"], .ms-button, [class*="ms-btn"], .btn, a')
    ).filter((el) => isVisible(el) && isBtnSized(el));

    // Pass 1: exact text match (or button text with shortcut suffix like "Bỏ ghi (Ctrl + B)")
    const matchesTarget = (t) =>
      targets.includes(t) || targets.some((x) => t.startsWith(x + ' ('));

    for (const el of primaryCandidates) {
      const t = getButtonLabel(el);
      if (!t || isExcluded(t)) continue;
      if (matchesTarget(t)) return el;
    }

    // Pass 2: fallback clickable div/span with exact text (handles custom MISA Vue buttons)
    const fallbackCandidates = Array.from(scope.querySelectorAll('div, span')).filter((el) => {
      if (!isVisible(el) || el.children.length > 3 || !isBtnSized(el)) return false;
      const st = window.getComputedStyle(el);
      return st.cursor === 'pointer' || String(el.className || '').toLowerCase().includes('btn');
    });
    for (const el of fallbackCandidates) {
      const t = getButtonLabel(el);
      if (!t || isExcluded(t)) continue;
      if (matchesTarget(t)) {
        return el.closest('button, [role="button"], .ms-button, [class*="ms-btn"]') || el;
      }
    }

    // Pass 3: optional partial match
    if (allowPartial) {
      for (const el of primaryCandidates) {
        const t = getButtonLabel(el);
        if (!t || isExcluded(t)) continue;
        if (targets.some((x) => t.includes(x))) return el;
      }
    }
    return null;
  }

  /**
   * Detect the right boundary of MISA's voucher header (automatically handles BOTH layouts:
   * with a right-side ~44px vertical app rail AND full-width without any right rail).
   */
  function detectVoucherHeaderContext(detail) {
    const scope = detail || document;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;

    // 1. Find the INNERMOST (smallest area) visible element for "Hướng dẫn sử dụng"
    const helpMatches = Array.from(scope.querySelectorAll('span, a, button, div, label')).filter((el) => {
      if (!isVisible(el) || el.children.length > 4) return false;
      const r = el.getBoundingClientRect();
      if (r.top < -2 || r.top > 110 || r.width > 340) return false;
      const t = norm(el.innerText || el.textContent);
      return t === 'hướng dẫn sử dụng' || (t.startsWith('hướng dẫn sử dụng') && t.length <= 28);
    });

    helpMatches.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return ra.width * ra.height - rb.width * rb.height;
    });

    const helpInner = helpMatches[0] || null;
    let helpAnchor = helpInner;
    // Expand to immediate dropdown button wrapper (<= 240px wide) so we skip its internal "?" and "⌄" icons
    if (helpInner) {
      let cur = helpInner.parentElement;
      while (cur && cur !== document.body) {
        const cr = cur.getBoundingClientRect();
        if (cr.width <= 240 && cr.height <= 56 && norm(cur.innerText || cur.textContent).startsWith('hướng dẫn sử dụng')) {
          helpAnchor = cur;
          cur = cur.parentElement;
        } else {
          break;
        }
      }
    }

    // 2. Find the top voucher header bar container holding both left title & right toolbar icons
    let headerBar = null;
    if (helpAnchor) {
      let cur = helpAnchor.parentElement;
      while (cur && cur !== document.body) {
        const cr = cur.getBoundingClientRect();
        if (cr.top >= -4 && cr.top <= 24 && cr.height >= 28 && cr.height <= 110 && cr.width >= vw * 0.5) {
          headerBar = cur;
          break;
        }
        cur = cur.parentElement;
      }
    }

    // 3. Determine right boundary excluding any external narrow tall vertical app rail on the far right
    let maxRightX = vw + 2;
    if (headerBar) {
      maxRightX = Math.min(maxRightX, headerBar.getBoundingClientRect().right + 2);
    } else {
      const rails = Array.from(document.querySelectorAll('aside, nav, div')).filter((el) => {
        if (!isVisible(el)) return false;
        const r = el.getBoundingClientRect();
        return r.right >= vw - 4 && r.width >= 28 && r.width <= 76 && r.height >= vh * 0.55;
      });
      if (rails.length > 0) {
        rails.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        maxRightX = rails[0].getBoundingClientRect().left + 2;
      }
    }

    return {
      scope: headerBar || scope,
      headerBar: headerBar,
      helpAnchor: helpAnchor,
      helpRect: helpAnchor ? helpAnchor.getBoundingClientRect() : null,
      maxRightX: maxRightX,
      vw: vw
    };
  }

  function getClassStr(el) {
    if (!el) return '';
    if (typeof el.className === 'string') return el.className;
    if (el.getAttribute) return String(el.getAttribute('class') || '');
    return '';
  }

  function isInsideToast(el) {
    if (!el || !el.closest) return false;
    return Boolean(
      el.closest(
        '.ms-toast, .toast, .v-snack, .el-notification, .notification, [role="alert"], [class*="toast"], [class*="snackbar"], [class*="misa-notify"], [class*="misa-quickappdock"]'
      )
    );
  }

  function isInViewport(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    return r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh;
  }

  function buildCloseClickChain(el) {
    if (!el) return [];
    const chain = [];
    const pushUnique = (node) => {
      if (!node || !isVisible(node)) return;
      if (chain.includes(node)) return;
      const r = node.getBoundingClientRect();
      if (r.width > 80 || r.height > 70) return;
      chain.push(node);
    };

    // 1. Closest button / clickable header wrapper
    const clickableWrap = el.closest('button, [role="button"], .header-button, .ms-button, .button-close, .close-btn');
    if (clickableWrap) pushUnique(clickableWrap);

    // 2. The detected element itself
    pushUnique(el);

    // 3. Innermost visible icon child (mimics clicking center of icon so events bubble to Vue listener)
    const innerIcon = el.querySelector('svg, i, [class*="mi-"], [class*="icon"], div, span');
    if (innerIcon) pushUnique(innerIcon);

    // 4. Direct parent wrapper (in case @click is bound one level up on tooltip/button div)
    if (el.parentElement) pushUnique(el.parentElement);
    if (el.parentElement && el.parentElement.parentElement) pushUnique(el.parentElement.parentElement);

    return chain;
  }

  /**
   * Locate the close button ("Đóng" or top-right "✕" icon) on the MISA voucher detail header.
   * Returns { element, chain, method, meta } or null.
   */
  function findCloseVoucherCandidates(detail) {
    const textClose = findButtonByText(detail, ['đóng'], false);
    if (textClose && !isInsideToast(textClose) && isInViewport(textClose)) {
      return {
        element: textClose,
        chain: buildCloseClickChain(textClose),
        method: 'text-button',
        meta: {}
      };
    }

    const ctx = detectVoucherHeaderContext(detail);
    const { scope, helpRect, maxRightX, vw } = ctx;
    const minLeftX = helpRect ? helpRect.right - 2 : vw * 0.65;
    const helpMidY = helpRect ? (helpRect.top + helpRect.bottom) / 2 : 28;

    // Pass 1: Case-insensitive semantic match in top-right header (strictly to the right of "Hướng dẫn sử dụng")
    const allHeaderNodes = Array.from(scope.querySelectorAll('*'));
    const semanticMatches = [];

    for (const el of allHeaderNodes) {
      if (!isVisible(el) || isInsideToast(el)) continue;
      if (helpRect && ctx.helpAnchor && ctx.helpAnchor.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.top < -2 || r.top > 105) continue;
      if (r.left < minLeftX || r.right > maxRightX) continue;
      if (r.width < 8 || r.width > 64 || r.height < 8 || r.height > 64) continue;

      const title = norm(el.getAttribute('title') || el.getAttribute('data-tooltip') || el.getAttribute('data-original-title') || '');
      const aria = norm(el.getAttribute('aria-label') || '');
      const cls = getClassStr(el).toLowerCase();
      const txt = norm(el.innerText || el.textContent);

      const isTitleClose =
        title.includes('đóng') ||
        title.includes('close') ||
        title.includes('esc') ||
        aria.includes('đóng') ||
        aria.includes('close');
      const isClassClose =
        (cls.includes('close') && !cls.includes('disclose')) ||
        cls.includes('mi-cancel') ||
        cls.includes('icon-exit') ||
        cls.includes('btn-exit');
      const isTextClose = txt === '×' || txt === '✕' || txt === '✖' || txt === '⨯' || txt === 'x';

      if (isTitleClose || isClassClose || isTextClose) {
        semanticMatches.push({ el, rect: r, score: (isTitleClose ? 4 : 0) + (isClassClose ? 3 : 0) + (isTextClose ? 2 : 0) });
      }
    }

    if (semanticMatches.length > 0) {
      // Prefer right-most element (the actual top-right ✕), then highest semantic score
      semanticMatches.sort((a, b) => {
        const dx = b.rect.right - a.rect.right;
        if (Math.abs(dx) > 12) return dx;
        return b.score - a.score;
      });
      const best = semanticMatches[0].el;
      return {
        element: best,
        chain: buildCloseClickChain(best),
        method: 'semantic',
        meta: { maxRightX: Math.round(maxRightX), headerFound: Boolean(ctx.headerBar), helpFound: Boolean(helpRect) }
      };
    }

    // Pass 2: Geometric right-most icon cluster on the exact same row as "Hướng dẫn sử dụng"
    // Layout on MISA SAVoucherDetail header: [? Hướng dẫn sử dụng ⌄] [⌨] [⚙] [✕]
    const rowIcons = allHeaderNodes.filter((el) => {
      if (!isVisible(el) || isInsideToast(el)) return false;
      if (ctx.helpAnchor && (ctx.helpAnchor === el || ctx.helpAnchor.contains(el))) return false;
      if (el.children.length > 4) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.width > 58 || r.height < 8 || r.height > 58) return false;
      const midY = (r.top + r.bottom) / 2;
      if (Math.abs(midY - helpMidY) > 28) return false;
      if (r.left < minLeftX || r.right > maxRightX) return false;
      const txt = norm(el.innerText || el.textContent);
      if (txt.length > 2) return false;

      const st = window.getComputedStyle(el);
      const cls = getClassStr(el).toLowerCase();
      const tag = String(el.tagName || '').toUpperCase();
      return (
        st.cursor === 'pointer' ||
        tag === 'BUTTON' ||
        tag === 'SVG' ||
        tag === 'I' ||
        cls.includes('icon') ||
        cls.includes('mi') ||
        cls.includes('btn') ||
        cls.includes('tool') ||
        cls.includes('header')
      );
    });

    if (rowIcons.length > 0) {
      // Cluster icons horizontally by center-X (within 18px) so [⌨], [⚙], [✕] are clean buckets
      const clusters = [];
      for (const el of rowIcons) {
        const r = el.getBoundingClientRect();
        const cx = (r.left + r.right) / 2;
        let bucket = clusters.find((c) => Math.abs(c.cx - cx) <= 18);
        if (!bucket) {
          bucket = { cx: cx, maxRight: r.right, items: [] };
          clusters.push(bucket);
        }
        bucket.items.push(el);
        if (r.right > bucket.maxRight) bucket.maxRight = r.right;
      }

      // Pick the RIGHT-MOST cluster (always the ✕ close icon!)
      clusters.sort((a, b) => b.maxRight - a.maxRight);
      const rightMost = clusters[0].items;
      // Pick the clickable/outermost element inside this cluster (<= 58px)
      rightMost.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return rb.width * rb.height - ra.width * ra.height;
      });
      const best = rightMost[0];
      const chain = [];
      for (const node of buildCloseClickChain(best).concat(rightMost)) {
        if (node && isVisible(node) && !chain.includes(node)) {
          const r = node.getBoundingClientRect();
          if (r.width <= 80 && r.height <= 70) chain.push(node);
        }
      }
      return {
        element: best,
        chain: chain,
        method: helpRect ? 'geometric-help-row' : 'geometric-top-right',
        meta: {
          clusters: clusters.length,
          maxRightX: Math.round(maxRightX),
          headerFound: Boolean(ctx.headerBar),
          helpFound: Boolean(helpRect)
        }
      };
    }

    return null;
  }

  function findCloseVoucherButton(detail) {
    const found = findCloseVoucherCandidates(detail);
    return found ? found.element : null;
  }

  async function closeVoucherDetail(detail, log) {
    // Helper: check if voucher detail is GONE; if gone, wait cleanly for list table reload
    const waitDetailGone = async (ms) => {
      const gone = await waitFor(() => !findVoucherDetailContainer(), ms, 120);
      if (!gone) return false;
      // Voucher IS closed! Now wait cleanly for MISA list table to finish loading
      await waitFor(() => Boolean(reader.findVoucherTable()), 7000, 150);
      await waitNoLoading(6000);
      await sleep(250);
      return true;
    };

    const guardCloseDialog = () => {
      const dlg = findMessageDialog();
      if (dlg) {
        throw new Error(
          `MISA hiện hộp thoại khi đóng chứng từ: "${(dlg.innerText || '').trim().slice(0, 180)}". Đã dừng để bạn kiểm tra.`
        );
      }
    };

    // Layer 1: Locate top-right ✕ button (with full click-chain for Vue listeners)
    const found = findCloseVoucherCandidates(detail);
    if (found && found.chain && found.chain.length > 0) {
      const r0 = found.element.getBoundingClientRect();
      const clsPreview = getClassStr(found.element).trim().slice(0, 40);
      if (log) {
        log(
          `Đóng chứng từ (bấm nút ✕ [${found.method}]: <${found.element.tagName}${clsPreview ? '.' + clsPreview.replace(/\s+/g, '.') : ''}> @ ${Math.round(r0.left)},${Math.round(r0.top)})...`
        );
      }

      for (let i = 0; i < Math.min(4, found.chain.length); i++) {
        const target = found.chain[i];
        if (!target || !isVisible(target)) continue;
        fireFullPointerClick(target);
        await sleep(280);
        guardCloseDialog();
        if (await waitDetailGone(i === 0 ? 2200 : 1400)) return true;
      }
    } else if (log) {
      const ctx = detectVoucherHeaderContext(detail);
      log(
        `Chưa tìm thấy icon ✕ trên thanh tiêu đề (header=${Boolean(ctx.headerBar)}, help=${Boolean(ctx.helpRect)}, maxX=${Math.round(ctx.maxRightX)}) — thử phím ESC...`
      );
    }

    // Layer 2: Synthetic ESC shortcut (MISA's "Đóng (ESC)" hotkey — safe because our abort handler requires e.isTrusted)
    if (findVoucherDetailContainer() && !isEditModeActive(detail) && !findMessageDialog()) {
      if (log) log('Thử gửi phím tắt ESC để đóng chứng từ MISA...');
      const escTargets = [document.activeElement, detail, document.body, document, window].filter(Boolean);
      const uniqueTargets = Array.from(new Set(escTargets));
      for (const t of uniqueTargets) {
        const evOpts = {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true
        };
        t.dispatchEvent(new KeyboardEvent('keydown', evOpts));
        t.dispatchEvent(new KeyboardEvent('keyup', evOpts));
      }
      await sleep(300);
      guardCloseDialog();
      if (await waitDetailGone(2200)) return true;
    }

    // Layer 3: Safe Vue router history.back() when still in View mode on /SAVoucherDetail
    if (
      findVoucherDetailContainer() &&
      !isEditModeActive(detail) &&
      String(location.pathname || '').toLowerCase().includes('savoucherdetail')
    ) {
      if (log) log('Thử quay lại trang danh sách (history.back)...');
      window.history.back();
      await sleep(350);
      guardCloseDialog();
      if (await waitDetailGone(3500)) return true;
    }

    if (log) log('⚠️ Không tự đóng được màn hình chứng từ — bạn bấm nút ✕ góc trên phải giúp nhé (và có thể bấm nút "DOM" gửi mình để gắn chuẩn 100%).');
    return false;
  }

  /**
   * Find a radio option ("Chưa thu tiền", "Thu tiền ngay", "Tiền mặt") inside container.
   * Returns { clickTarget, input, checked, disabled, rect }.
   */
  function findRadioOption(container, labelText) {
    const target = norm(labelText);
    const els = Array.from(container.querySelectorAll('label, span, div'));

    for (const el of els) {
      if (!isVisible(el)) continue;
      if (el.children.length > 3) continue;
      const t = norm(el.innerText || el.textContent);
      if (t !== target) continue;

      const wrapper =
        el.closest('label, .ms-radio, .radio-item, .ms-radio-button, [role="radio"]') ||
        el.parentElement;
      const input = wrapper ? wrapper.querySelector('input[type="radio"]') : null;
      const checked = input
        ? Boolean(input.checked)
        : Boolean(
            wrapper &&
              (wrapper.getAttribute('aria-checked') === 'true' ||
                String(wrapper.className || '').toLowerCase().includes('checked') ||
                String(wrapper.className || '').toLowerCase().includes('active'))
          );
      const disabled = isRadioDisabled(input, wrapper || el);
      return {
        clickTarget: wrapper || el,
        input: input,
        checked: checked,
        disabled: disabled,
        rect: (wrapper || el).getBoundingClientRect()
      };
    }
    return null;
  }

  /**
   * Ensure payment method next to "Thu tiền ngay" is "Tiền mặt"
   * (MISA AMIS uses a dropdown/combobox [Tiền mặt ⌄] right beside the "Thu tiền ngay" radio).
   */
  async function ensureCashMethodSelected(detail, paidOpt, log) {
    // 1. Check dropdown/combobox right beside "Thu tiền ngay"
    if (paidOpt && paidOpt.rect) {
      const pr = paidOpt.rect;
      const inputs = Array.from(detail.querySelectorAll('input')).filter((inp) => {
        if (!isVisible(inp) || inp.type === 'radio' || inp.type === 'checkbox') return false;
        const r = inp.getBoundingClientRect();
        return Math.abs(r.top - pr.top) < 35 && r.left >= pr.right - 15 && r.left <= pr.right + 280;
      });

      if (inputs.length > 0) {
        inputs.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        const comboInput = inputs[0];
        const curVal = norm(comboInput.value || '');
        if (curVal === 'tiền mặt' || curVal === 'tien mat') {
          log('Phương thức thanh toán: Tiền mặt (đã chọn sẵn).');
          return;
        }

        log(`Đổi phương thức thanh toán "${comboInput.value || '(trống)'}" → Tiền mặt...`);
        const comboWrap = comboInput.closest('.ms-combobox, .combo-box, .ms-dropdown') || comboInput.parentElement;
        const trigger =
          (comboWrap && comboWrap.querySelector('.btn-dropdown, .combo-actions, [class*="arrow"], [class*="icon-down"]')) ||
          comboInput;
        fireClick(trigger);
        await sleep(250);

        const options = Array.from(
          document.querySelectorAll(
            '.combobox-item, .ms-combobox-item, .combo-dropdown-panel tr, .combo-dropdown-panel li, .dropdown-item, [role="option"]'
          )
        ).filter(isVisible);

        let picked = false;
        for (const opt of options) {
          const ot = norm(opt.innerText || opt.textContent);
          if (ot === 'tiền mặt' || ot === 'tien mat') {
            fireClick(opt);
            picked = true;
            break;
          }
        }
        await sleep(250);

        const afterVal = norm(comboInput.value || '');
        if (!picked && afterVal !== 'tiền mặt' && afterVal !== 'tien mat') {
          throw new Error(
            `Không chọn được phương thức "Tiền mặt" (đang là "${comboInput.value || ''}"). Đã dừng để tránh Cất sai.`
          );
        }
        return;
      }
    }

    // 2. Fallback: older radio layout
    const cashOpt = findRadioOption(detail, 'Tiền mặt');
    if (cashOpt && !cashOpt.checked) {
      log('Chọn phương thức: Tiền mặt...');
      fireClick(cashOpt.clickTarget);
      await sleep(300);
    }
  }

  /**
   * Ensure the bottom-left "Hiển thị tài khoản" switch is ON so "TK công nợ" column is visible in grid.
   */
  async function ensureShowAccountToggleOn(detail, log) {
    const labels = Array.from(detail.querySelectorAll('label, span, div')).filter((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = norm(el.innerText || el.textContent);
      return t === 'hiển thị tài khoản' || t === 'hien thi tai khoan';
    });
    if (labels.length === 0) return false;

    const lbl = labels[0];
    // Walk up up to 3 ancestors to locate the actual <input type="checkbox"> or switch control
    let wrap = lbl.closest('.ms-switch, label, .switch-box') || lbl.parentElement;
    let walker = lbl.parentElement;
    for (let depth = 0; depth < 3 && walker && detail.contains(walker); depth++) {
      if (walker.querySelector('input[type="checkbox"], [role="switch"], .ms-switch')) {
        wrap = walker;
        break;
      }
      walker = walker.parentElement;
    }
    if (!wrap) return false;

    const findSwitchParts = () => {
      const cb = wrap.querySelector('input[type="checkbox"]');
      const sw = wrap.querySelector('[role="switch"], .ms-switch, .switch, .ms-switch--slider');
      const swCls = sw ? String(sw.className || '').toLowerCase() : '';
      const wrapCls = String(wrap.className || '').toLowerCase();
      const isOn = cb
        ? Boolean(cb.checked)
        : sw
          ? sw.getAttribute('aria-checked') === 'true' ||
            swCls.includes('active') ||
            swCls.includes('checked')
          : wrapCls.includes('active') || wrapCls.includes('checked');
      return { cb, sw, isOn };
    };

    const initial = findSwitchParts();
    if (initial.isOn) return false;

    log('Bật công tắc "Hiển thị tài khoản" để hiện cột TK công nợ...');
    const clickTargets = [initial.cb, initial.sw, lbl].filter(Boolean);
    for (const target of clickTargets) {
      fireClick(target);
      await sleep(350);
      const after = findSwitchParts();
      if (after.isOn) {
        await sleep(300);
        return true;
      }
      if (target === initial.cb && initial.cb && !initial.cb.checked) {
        initial.cb.click();
        initial.cb.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(350);
        if (findSwitchParts().isOn) {
          await sleep(300);
          return true;
        }
      }
    }

    return true;
  }

  async function waitNoLoading(timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < (timeoutMs || 6000)) {
      checkAbort();
      const loaders = Array.from(
        document.querySelectorAll(
          '.ms-loading, .loading-svg, .v-overlay--active, .ms-spinner, [class*="loading-mask"]'
        )
      ).filter(isVisible);
      if (loaders.length === 0) return true;
      await sleep(150);
    }
    return false;
  }

  function isEditModeActive(detail) {
    const rUnpaid = findRadioOption(detail, 'Chưa thu tiền');
    const rPaid = findRadioOption(detail, 'Thu tiền ngay');
    const saveBtn = findButtonByText(detail, ['cất', 'cất và đóng', 'cất và thêm'], false);
    return Boolean(saveBtn && !isDisabled(saveBtn) && rUnpaid && !rUnpaid.disabled && rPaid && !rPaid.disabled);
  }

  /**
   * Open a voucher from the SAVoucher list table by Số hóa đơn (invNo) first (fallback refNo).
   * If this exact voucher is already open, reuses it directly.
   */
  async function openVoucherByRefNo(targetVoucher, log, pageHint) {
    const queryObj =
      typeof targetVoucher === 'string'
        ? { refNo: targetVoucher, invNo: /^\d{4,12}$/.test(targetVoucher.trim()) ? targetVoucher.trim() : '' }
        : targetVoucher || {};
    const label = queryObj.invNo
      ? `HĐ ${queryObj.invNo}${queryObj.refNo ? ' (' + queryObj.refNo + ')' : ''}`
      : queryObj.refNo || '(không rõ)';

    // Fast path: voucher is already open on screen!
    if (isVoucherCurrentlyOpen(queryObj)) {
      log(`Phiếu ${label} đang mở sẵn trên màn hình.`);
      await waitNoLoading(5000);
      await sleep(200);
      return findVoucherDetailContainer();
    }

    // If a DIFFERENT voucher detail is currently open, close it first (only if not in edit mode)
    const openDetail = findVoucherDetailContainer();
    if (openDetail) {
      if (isEditModeActive(openDetail)) {
        throw new Error(
          `Đang mở dở một chứng từ khác ở chế độ Sửa. Hãy Cất hoặc Hủy chứng từ đang mở trước khi chạy ${label}.`
        );
      }
      const closed = await closeVoucherDetail(openDetail, log);
      if (!closed) {
        throw new Error(`Không đóng được chứng từ đang mở để chuyển sang ${label}. Hãy đóng phiếu hiện tại rồi thử lại.`);
      }
    }

    const pageTag = pageHint && pageHint > 1 ? ` (Trang ${pageHint})` : '';
    log(`Đang tìm ${label}${pageTag} trên bảng MISA...`);
    const found = await reader.findAndScrollToVoucherRow(queryObj, pageHint);
    if (!found) {
      throw new Error(`Không tìm thấy dòng ${label}${pageTag} trên tất cả các trang MISA.`);
    }

    found.tr.classList.add('mvnp-hl-focus');
    await sleep(120);

    // Click the blue refNo link first (safe for both Paid & Unpaid rows; avoids clicking "Thu tiền")
    log(`Đang mở ${label}...`);
    fireClick(found.refLink);

    let detail = await waitFor(findVoucherDetailContainer, 4500, 150);

    // Fallback 1: double-click the row
    if (!detail) {
      found.tr.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      detail = await waitFor(findVoucherDetailContainer, 3500, 150);
    }

    // Fallback 2: click "Xem" button inside row's Chức năng cell (NEVER click "Thu tiền")
    if (!detail && found.cols.action !== -1) {
      const cells = Array.from(found.tr.querySelectorAll('td'));
      const actionCell = cells[found.cols.action];
      if (actionCell) {
        const viewBtn = findButtonByText(actionCell, ['xem'], false);
        if (viewBtn) {
          fireClick(viewBtn);
          detail = await waitFor(findVoucherDetailContainer, 4500, 150);
        }
      }
    }

    found.tr.classList.remove('mvnp-hl-focus');

    if (!detail) {
      throw new Error(
        `Đã click ${label} nhưng không nhận diện được màn hình Chứng từ bán hàng. Hãy mở 1 phiếu rồi bấm "DOM" gửi lại để tinh chỉnh.`
      );
    }

    await waitNoLoading(10000);
    // Wait until bottom toolbar action buttons AND voucher header data finish hydrating
    await waitFor(
      () =>
        findButtonByText(detail, ['bỏ ghi', 'ghi sổ', 'sửa', 'cất', 'cất và đóng'], false, ['sửa nhanh']),
      8000,
      150
    );
    await waitFor(() => Boolean(getCurrentlyOpenRefNo()), 4000, 150);
    await waitNoLoading(6000);
    await sleep(320);

    // Verify opened voucher actually matches targetVoucher (guards against virtual-table row shift)
    const openedId = getCurrentlyOpenIdentity();
    const normCode = (v) => String(v || '').trim().toUpperCase();
    const wantInv = normCode(targetVoucher.invNo);
    const gotInv = normCode(openedId.invNo);
    const wantRef = normCode(targetVoucher.refNo);
    const gotRef = normCode(openedId.refNo);
    const invMismatch = Boolean(wantInv && gotInv && wantInv !== gotInv);
    const refMismatch = Boolean(!wantInv && wantRef && gotRef && wantRef !== gotRef);
    if (invMismatch || refMismatch) {
      const gotLabel = openedId.displayLabel || gotInv || gotRef || '(không rõ)';
      try {
        await closeVoucherDetail(detail, log);
      } catch (_) {}
      throw new Error(
        `Mở nhầm chứng từ (${gotLabel} thay vì ${label}) do bảng MISA vừa cuộn lại — đã đóng để tránh sửa nhầm.`
      );
    }

    // Verify opened voucher total amount matches scanned snapshot when explicitly readable
    const wantAmount = Number(targetVoucher && targetVoucher.amount);
    if (Number.isFinite(wantAmount) && wantAmount > 0 && solver && typeof solver.parseMoneyVND === 'function') {
      const readOpenedTotal = () => {
        const candidates = Array.from(detail.querySelectorAll('div, span, td, p, label'));
        for (const el of candidates) {
          if (!el || !isVisible(el)) continue;
          const t = norm(el.textContent || '');
          if (t !== 'tổng tiền thanh toán' && t !== 'tổng thanh toán') continue;
          const parent = el.parentElement;
          const scopes = [el.nextElementSibling, parent, parent && parent.nextElementSibling, parent && parent.parentElement];
          for (const sc of scopes) {
            if (!sc || !isVisible(sc)) continue;
            const raw = String(sc.textContent || '').replace(/tổng\s*(?:tiền\s*)?thanh\s*toán/gi, '').trim();
            const m = raw.match(/\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d{4,}/);
            if (!m) continue;
            const parsed = solver.parseMoneyVND(m[0]);
            if (Number.isFinite(parsed) && parsed > 0) return parsed;
          }
        }
        return null;
      };
      const gotAmount = readOpenedTotal();
      if (gotAmount !== null && Math.abs(gotAmount - wantAmount) > 1) {
        try {
          await closeVoucherDetail(detail, log);
        } catch (_) {}
        throw new Error(
          `Số tiền trên phiếu ${label} đã thay đổi (${solver.formatMoneyVND(gotAmount)} khác snapshot ${solver.formatMoneyVND(wantAmount)}) — đã đóng để tránh sửa lệch.`
        );
      }
    }
    return detail;
  }

  function isLoadingOverlayVisible() {
    return Array.from(
      document.querySelectorAll(
        '.ms-loading, .loading-svg, .v-overlay--active, .ms-spinner, [class*="loading-mask"]'
      )
    ).some(isVisible);
  }

  /**
   * Check posting status (Đã ghi sổ vs Chưa ghi sổ) and put the opened voucher into Edit mode:
   * - If a confirmation dialog (Bỏ ghi / Sửa) is ALREADY open from manual click -> confirm "Có" first!
   * - If "Bỏ ghi" is shown (Đã ghi sổ) -> click "Bỏ ghi" -> auto-confirm VAT warning ("Có") -> wait until unposted.
   * - Then click "Sửa" -> auto-confirm E-invoice warning ("Có") -> wait until Edit mode ("Cất" enabled).
   * Returns { wasPosted: boolean }.
   */
  async function ensureEditMode(detail, log, track) {
    let wasPosted = false;

    // Step 0: If user manually clicked Bỏ ghi / Sửa and the MISA confirmation dialog is ALREADY sitting open, confirm it!
    if (findMessageDialog()) {
      const preRes = await handleKnownConfirmDialog(['unpost', 'edit'], 'tiếp tục chứng từ', log);
      if (preRes === 'CONFIRMED') {
        wasPosted = true;
        if (track) track.wasPosted = true;
        await sleep(350);
      }
    }

    // Wait for footer action buttons to hydrate (MISA can take 15-25s under heavy load).
    // If voucher header is already loaded with zero loading overlay continuously for 8s and no action button appears,
    // fail early with a clear locked-period / missing-permission message instead of waiting 30s.
    let noLoadingWithHeaderSince = 0;
    let lockedOrNoPerm = false;
    const readyAction = await waitFor(
      () => {
        const btn =
          isEditModeActive(detail) ||
          findButtonByText(detail, ['bỏ ghi', 'ghi sổ', 'sửa'], false, ['sửa nhanh']);
        if (btn) return btn;
        if (!isLoadingOverlayVisible() && Boolean(getCurrentlyOpenRefNo())) {
          if (!noLoadingWithHeaderSince) noLoadingWithHeaderSince = Date.now();
          if (Date.now() - noLoadingWithHeaderSince >= 8000) {
            lockedOrNoPerm = true;
            return '__LOCKED_OR_NO_PERM__';
          }
        } else {
          noLoadingWithHeaderSince = 0;
        }
        return false;
      },
      30000,
      180
    );
    if (!readyAction || lockedOrNoPerm) {
      if (lockedOrNoPerm) {
        throw new Error(
          'Không thấy nút Bỏ ghi / Sửa / Cất trên chứng từ (có thể kỳ kế toán đã khóa sổ hoặc tài khoản không có quyền sửa).'
        );
      }
      throw new Error(
        'MISA tải chi tiết chứng từ quá chậm (>30s) hoặc kỳ đã khóa sổ, chưa thấy nút Bỏ ghi / Sửa / Cất.'
      );
    }

    if (isEditModeActive(detail)) {
      log('Phiếu đã ở chế độ Sửa.');
      return { wasPosted: wasPosted, alreadyEditing: true };
    }

    // Step A: Check whether voucher is currently Posted ("Bỏ ghi" button visible)
    const unpostBtn = findButtonByText(detail, ['bỏ ghi'], false);
    if (unpostBtn) {
      if (isDisabled(unpostBtn)) {
        throw new Error('Nút "Bỏ ghi" đang bị khóa/vô hiệu hóa (kiểm tra kỳ kế toán đã khóa hay chưa).');
      }
      wasPosted = true;
      if (track) track.wasPosted = true;
      log('Kiểm tra: Phiếu đang Đã ghi sổ → bấm "Bỏ ghi" trước khi sửa...');
      fireClick(unpostBtn);

      // Wait for EITHER the VAT confirmation dialog ("Bạn có muốn bỏ ghi không?") OR unposting directly.
      // Auto-retries clicking "Bỏ ghi" up to 3 times if MISA dropped the click while still hydrating!
      let unpostDeadline = Date.now() + 18000;
      let lastClickAt = Date.now();
      let clickAttempts = 1;
      let unpostDone = false;
      let confirmedDialog = false;

      while (Date.now() < unpostDeadline) {
        checkAbort();
        await sleep(200);

        if (findMessageDialog()) {
          await handleKnownConfirmDialog(['unpost'], 'Bỏ ghi', log);
          confirmedDialog = true;
          unpostDeadline = Math.max(unpostDeadline, Date.now() + 14000);
          continue;
        }

        if (isEditModeActive(detail)) {
          unpostDone = true;
          break;
        }

        const stillUnpost = findButtonByText(detail, ['bỏ ghi'], false);
        const editNow = findButtonByText(detail, ['sửa'], false, ['sửa nhanh']);
        const postNow = findButtonByText(detail, ['ghi sổ'], false);
        if (!stillUnpost && (editNow || postNow)) {
          unpostDone = true;
          break;
        }

        // If MISA is actively loading, keep extending deadline rather than timing out prematurely
        if (isLoadingOverlayVisible()) {
          unpostDeadline = Math.max(unpostDeadline, Date.now() + 8000);
          continue;
        }

        // Retry clicking "Bỏ ghi" if no dialog & no loading appeared after 4.5s
        if (
          !confirmedDialog &&
          stillUnpost &&
          !isDisabled(stillUnpost) &&
          clickAttempts < 3 &&
          Date.now() - lastClickAt >= 4500
        ) {
          clickAttempts++;
          lastClickAt = Date.now();
          unpostDeadline = Math.max(unpostDeadline, Date.now() + 12000);
          log(`Chưa thấy phản hồi sau lần bấm "Bỏ ghi" #${clickAttempts - 1} → tự bấm lại lần #${clickAttempts}...`);
          fireFullPointerClick(stillUnpost);
        }
      }

      await waitNoLoading(10000);
      if (findMessageDialog()) {
        await handleKnownConfirmDialog(['unpost'], 'sau khi Bỏ ghi', log);
      }

      if (!unpostDone) {
        const stillUnpost = findButtonByText(detail, ['bỏ ghi'], false);
        if (stillUnpost) {
          throw new Error('Đã bấm "Bỏ ghi" (3 lần) nhưng phiếu chưa chuyển sang trạng thái Chưa ghi sổ.');
        }
      }

      log('Đã Bỏ ghi thành công (chuyển sang Chưa ghi sổ).');
      await sleep(250);
    } else {
      log('Kiểm tra: Phiếu đang Chưa ghi sổ (đã bỏ ghi sẵn) → tiến hành bấm "Sửa"...');
    }

    if (isEditModeActive(detail)) {
      return { wasPosted: wasPosted };
    }

    // Step B: Click "Sửa" (explicitly EXCLUDE "Sửa nhanh")
    const editBtn = await waitFor(
      () => {
        const b = findButtonByText(detail, ['sửa'], false, ['sửa nhanh']);
        return b && !isDisabled(b) ? b : null;
      },
      7500,
      150
    );

    if (!editBtn) {
      throw new Error(
        'Không tìm thấy nút "Sửa" đang bật trên chứng từ (hãy bấm "DOM" gửi mình để kiểm tra nút trên MISA).'
      );
    }

    log('Bấm "Sửa"...');
    fireClick(editBtn);

    // Wait for EITHER the E-invoice confirmation dialog ("Bạn có muốn sửa không?") OR Edit mode ready
    let editDeadline = Date.now() + 18000;
    let lastEditClickAt = Date.now();
    let editClickAttempts = 1;
    let editDialogConfirmed = false;
    let ready = false;
    while (Date.now() < editDeadline) {
      checkAbort();
      await sleep(200);

      if (findMessageDialog()) {
        await handleKnownConfirmDialog(['edit', 'unpost'], 'bấm Sửa', log);
        editDialogConfirmed = true;
        editDeadline = Math.max(editDeadline, Date.now() + 14000);
        continue;
      }

      if (isEditModeActive(detail)) {
        ready = true;
        break;
      }

      if (isLoadingOverlayVisible()) {
        editDeadline = Math.max(editDeadline, Date.now() + 8000);
        continue;
      }

      if (!editDialogConfirmed && editClickAttempts < 2 && Date.now() - lastEditClickAt >= 5000) {
        const curEditBtn = findButtonByText(detail, ['sửa'], false, ['sửa nhanh']);
        if (curEditBtn && !isDisabled(curEditBtn)) {
          editClickAttempts++;
          lastEditClickAt = Date.now();
          editDeadline = Math.max(editDeadline, Date.now() + 12000);
          log('Chưa thấy mở chế độ Sửa → tự bấm lại "Sửa"...');
          fireFullPointerClick(curEditBtn);
        }
      }
    }

    await waitNoLoading(10000);
    if (!ready) {
      ready = Boolean(await waitFor(() => isEditModeActive(detail), 4000, 150));
    }
    if (!ready) {
      throw new Error('Đã bấm "Sửa" nhưng form chưa chuyển sang trạng thái cho phép chỉnh sửa.');
    }
    log('Đã mở khóa form ở chế độ Sửa (nút Cất đã sẵn sàng).');
    return { wasPosted: wasPosted };
  }

  /**
   * Ensure the "Hàng tiền" / "Hạch toán" tab inside the voucher detail is active,
   * ensure "Hiển thị tài khoản" toggle is ON if needed, then locate its grid table
   * and the column index for "TK công nợ" / "TK tiền/công nợ" / "TK Nợ".
   */
  async function findAccountingTableAndDebtCol(detail, log) {
    // Click tab "Hàng tiền" or "Hạch toán" if visible
    const tabCandidates = Array.from(detail.querySelectorAll('li, a, button, div, span')).filter((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = norm(el.innerText || el.textContent);
      return t === 'hàng tiền' || t === 'hạch toán';
    });
    if (tabCandidates.length > 0) {
      fireClick(tabCandidates[0]);
      await sleep(250);
    }

    const scanTables = () => {
      const tables = Array.from(detail.querySelectorAll('table')).filter(isVisible);
      for (const table of tables) {
        const headers = Array.from(table.querySelectorAll('thead th, thead td'));
        if (headers.length < 3) continue;

        let debtCol = -1;
        let hasRevenueOrItem = false;

        headers.forEach((th, idx) => {
          const t = norm(th.innerText || th.textContent);
          if (
            debtCol === -1 &&
            (t.includes('tk công nợ') ||
              t.includes('tk cong no') ||
              t.includes('tài khoản công nợ') ||
              t === 'tk nợ' ||
              t.includes('tk tiền/công nợ') ||
              t.includes('tk tiền / công nợ') ||
              t.includes('tk công nợ/chi phí'))
          ) {
            debtCol = idx;
          }
          if (
            t.includes('tk doanh thu') ||
            t.includes('tk có') ||
            t.includes('mã hàng') ||
            t.includes('tên hàng') ||
            t.includes('thành tiền')
          ) {
            hasRevenueOrItem = true;
          }
        });

        if (debtCol !== -1 && hasRevenueOrItem) {
          return { table, debtCol };
        }
      }
      return null;
    };

    // Wait briefly for MISA to render the "TK công nợ" column after switching to Chưa thu tiền
    let grid = await waitFor(() => scanTables(), 2500, 150);
    if (grid) return grid;

    // Retry cycle (up to 2 attempts): turn on "Hiển thị tài khoản" & verify "Chưa thu tiền" radio
    for (let attempt = 1; attempt <= 2; attempt++) {
      const toggled = await ensureShowAccountToggleOn(detail, log);
      if (toggled) {
        grid = await waitFor(() => scanTables(), 3500, 150);
        if (grid) return grid;
      }

      if (attempt < 2) {
        const unpaidRadio = findRadioOption(detail, 'Chưa thu tiền');
        if (unpaidRadio && !unpaidRadio.checked) {
          log(`Thử chọn lại "Chưa thu tiền" (lần #${attempt + 1}) để hiện cột TK công nợ...`);
          fireClick(unpaidRadio.clickTarget || unpaidRadio.input);
          await sleep(600);
        }
        grid = await waitFor(() => scanTables(), 2000, 150);
        if (grid) return grid;
      }
    }

    log('Không tìm thấy cột "TK công nợ" / "TK Nợ" trong bảng Hàng tiền.');
    return null;
  }

  function getCellAccountValue(cell) {
    if (!cell) return '';
    const existingInput = cell.querySelector('input');
    return (existingInput ? existingInput.value : cell.innerText || cell.textContent || '').trim();
  }

  function getActiveDebtRows(table, debtCol) {
    const rows = Array.from(table.querySelectorAll('tbody tr')).filter(isVisible);
    const active = [];
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const tr = rows[rIdx];
      const trCls = String(tr.className || '').toLowerCase();
      if (trCls.includes('summary') || trCls.includes('total') || trCls.includes('footer')) continue;

      const rowText = norm(tr.innerText || tr.textContent);
      if (!rowText || rowText.startsWith('tổng')) continue;

      const cells = Array.from(tr.querySelectorAll('td'));
      const cell = cells[debtCol];
      if (!cell) continue;

      const currentVal = getCellAccountValue(cell);
      const firstCellText = ((cells[0] && (cells[0].innerText || cells[0].textContent)) || '').trim();

      // Skip summary / trailing empty row that has neither an account value nor a line number
      if (!currentVal && (!/^\d+$/.test(firstCellText) || rowText.length < 3)) continue;

      active.push({
        tr: tr,
        cell: cell,
        rowNum: rIdx + 1,
        currentVal: currentVal
      });
    }
    return active;
  }

  async function setSingleDebtCell(cell, rowNum, targetAccount, keepFocusOnCell, log) {
    const currentVal = getCellAccountValue(cell);
    log(`Dòng ${rowNum}: Đổi TK công nợ "${currentVal || '(trống)'}" → ${targetAccount}...`);

    fireClick(cell);
    await sleep(160);

    let input = cell.querySelector('input');
    if (!input) {
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      await sleep(160);
      input = cell.querySelector('input');
    }

    if (!input) {
      throw new Error(
        `Không mở được ô nhập TK công nợ tại dòng ${rowNum}. Hãy dừng và bấm nút "DOM" gửi lại để tinh chỉnh.`
      );
    }

    input.focus();
    input.select();
    setNativeInputValue(input, targetAccount);
    await sleep(280);

    // Look for visible combobox dropdown option matching 1388 (MISA Vue dropdown)
    const dropdownItems = Array.from(
      document.querySelectorAll(
        '.combobox-item, .ms-combobox-item, .combo-dropdown-panel tr, .combo-dropdown-panel li, [role="option"]'
      )
    ).filter(isVisible);

    let pickedDropdown = false;
    for (const opt of dropdownItems) {
      const optText = norm(opt.innerText || opt.textContent);
      if (optText === targetAccount || optText.startsWith(targetAccount + ' ') || optText.startsWith(targetAccount + '\t')) {
        fireClick(opt);
        pickedDropdown = true;
        break;
      }
    }

    if (!pickedDropdown) {
      pressKey(input, 'Enter', 'Enter', 13);
      await sleep(120);
      if (!keepFocusOnCell) {
        pressKey(input, 'Tab', 'Tab', 9);
      }
    }

    await sleep(220);

    const afterVal = getCellAccountValue(cell);
    if (!accountCodeEquals(afterVal, targetAccount)) {
      throw new Error(
        `Xác minh thất bại ở dòng ${rowNum}: TK công nợ hiện là "${afterVal}", chưa đổi thành "${targetAccount}". Đã dừng để tránh Cất sai!`
      );
    }
  }

  function accountCodeEquals(actualVal, targetAccount) {
    const actual = String(actualVal || '').trim().split(/[\s\-–—(:]/)[0].trim();
    const target = String(targetAccount || '').trim();
    return Boolean(target && actual === target);
  }

  function findCopyDownMenuItem() {
    const els = Array.from(document.querySelectorAll('li, div, span, button, a')).filter((el) => {
      if (!isVisible(el) || el.children.length > 3) return false;
      const t = norm(el.innerText || el.textContent);
      return (
        t === 'sao chép dữ liệu cho các dòng dưới' ||
        t.includes('sao chép dữ liệu cho các dòng dưới') ||
        t.includes('sao chep du lieu cho cac dong duoi')
      );
    });
    return els.length > 0 ? els[0] : null;
  }

  /**
   * Use MISA's native fast menu on Row 1's active "TK công nợ" cell:
   * Click the circular (⌄) action handle at the bottom-right corner of the cell (or right-click)
   * -> click "Sao chép dữ liệu cho các dòng dưới".
   */
  async function tryCopyDownDebtAccount(tr, cell, log) {
    // Ensure Row 1's TK công nợ cell is focused & hovered so MISA displays the (⌄) handle
    cell.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    fireClick(cell);
    const hoverOpts = { bubbles: true, cancelable: true, view: window };
    tr.dispatchEvent(new MouseEvent('mouseenter', hoverOpts));
    cell.dispatchEvent(new MouseEvent('mouseenter', hoverOpts));
    cell.dispatchEvent(new MouseEvent('mouseover', hoverOpts));
    await sleep(200);

    let menuItem = findCopyDownMenuItem();

    // Method 1: Locate the small circular (⌄) button hanging at the bottom-right corner of `cell`
    if (!menuItem) {
      const cr = cell.getBoundingClientRect();
      const handleCandidates = Array.from(
        document.querySelectorAll(
          'button, [role="button"], .mi, [class*="icon"], [class*="arrow"], [class*="action"], [class*="copy"], [class*="menu"], span, div, i'
        )
      ).filter((el) => {
        if (!isVisible(el)) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 10 || r.width > 38 || r.height < 10 || r.height > 38) return false;
        // Must sit at bottom-right corner / just below bottom edge of the cell (NOT the inner combobox arrow!)
        const nearRight = r.left >= cr.right - 28 && r.right <= cr.right + 22;
        const nearBottom = r.top >= cr.bottom - 14 && r.bottom <= cr.bottom + 26;
        if (!nearRight || !nearBottom) return false;
        // Ignore raw inputs
        if (el.tagName === 'INPUT') return false;
        return true;
      });

      // Prefer clickable/outer small icon handle closest to (cr.right, cr.bottom)
      if (handleCandidates.length > 0) {
        handleCandidates.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          const da = Math.hypot(ra.left + ra.width / 2 - cr.right, ra.top + ra.height / 2 - cr.bottom);
          const db = Math.hypot(rb.left + rb.width / 2 - cr.right, rb.top + rb.height / 2 - cr.bottom);
          return da - db;
        });

        for (let i = 0; i < Math.min(3, handleCandidates.length); i++) {
          fireClick(handleCandidates[i]);
          menuItem = await waitFor(findCopyDownMenuItem, 600, 100);
          if (menuItem) break;
        }
      }
    }

    // Method 2: Fallback right-click (contextmenu) directly on the cell
    if (!menuItem) {
      const cr = cell.getBoundingClientRect();
      cell.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          view: window,
          button: 2,
          buttons: 2,
          clientX: Math.round(cr.left + cr.width / 2),
          clientY: Math.round(cr.top + cr.height / 2)
        })
      );
      menuItem = await waitFor(findCopyDownMenuItem, 650, 100);
    }

    if (!menuItem) {
      return false;
    }

    log('⚡ Bấm "Sao chép dữ liệu cho các dòng dưới" để điền nhanh toàn bộ dòng...');
    fireClick(menuItem);
    await sleep(380);
    return true;
  }

  /**
   * Update EVERY active line item's "TK công nợ" cell to targetAccount (1388):
   * 1) Set Row 1 -> 1388.
   * 2) Use MISA's fast "Sao chép dữ liệu cho các dòng dưới" for Rows 2..N!
   * 3) Verify EVERY row === 1388 (automatically fills any missed row one-by-one as fallback).
   */
  async function setAllDebtAccounts(detail, targetAccount, log) {
    const grid = await findAccountingTableAndDebtCol(detail, log);
    if (!grid) {
      throw new Error(
        `Không tìm thấy cột "TK công nợ" để đổi sang ${targetAccount}. Hãy bấm nút "DOM" gửi lại để mình cập nhật đúng selector của MISA.`
      );
    }

    const { table, debtCol } = grid;
    let activeRows = getActiveDebtRows(table, debtCol);
    if (activeRows.length === 0) {
      throw new Error(
        `Không tìm thấy dòng hạch toán nào để đổi TK công nợ sang ${targetAccount}. Đã dừng để đảm bảo an toàn.`
      );
    }

    const allAlreadyOk = activeRows.every((r) => r.currentVal === targetAccount);
    if (allAlreadyOk) {
      log(`Tất cả ${activeRows.length} dòng đã có sẵn TK công nợ = ${targetAccount}.`);
      return;
    }

    // Step 1: Ensure Row 1 is set to targetAccount (keep focus on Row 1 cell for fast copy-down!)
    const hasMoreRows = activeRows.length >= 2;
    if (activeRows[0].currentVal !== targetAccount) {
      await setSingleDebtCell(activeRows[0].cell, activeRows[0].rowNum, targetAccount, hasMoreRows, log);
    }

    // Step 2: Fast copy-down to all rows below using MISA's native menu (1 click for 2..50+ rows!)
    let usedCopyDown = false;
    if (hasMoreRows) {
      activeRows = getActiveDebtRows(table, debtCol);
      const belowNeedUpdate = activeRows.slice(1).some((r) => r.currentVal !== targetAccount);
      if (belowNeedUpdate) {
        usedCopyDown = await tryCopyDownDebtAccount(activeRows[0].tr, activeRows[0].cell, log);
      }
    }

    // Step 3: Verify ALL rows (and seamlessly fall back to per-row edit for any row still not updated)
    activeRows = getActiveDebtRows(table, debtCol);
    let fallbackUpdated = 0;
    for (const row of activeRows) {
      checkAbort();
      if (row.currentVal === targetAccount) continue;
      if (usedCopyDown && fallbackUpdated === 0) {
        log('Một số dòng chưa tự sao chép, đang tự điền bổ sung từng dòng còn lại...');
      }
      await setSingleDebtCell(row.cell, row.rowNum, targetAccount, false, log);
      fallbackUpdated++;
    }

    // Final strict verification across every active row before allowing Cất
    const finalRows = getActiveDebtRows(table, debtCol);
    const badRows = finalRows.filter((r) => !accountCodeEquals(r.currentVal, targetAccount));
    if (badRows.length > 0) {
      throw new Error(
        `Xác minh cuối thất bại: dòng ${badRows[0].rowNum} vẫn có TK công nợ = "${badRows[0].currentVal}" (chưa phải ${targetAccount}). Đã dừng để tránh Cất sai!`
      );
    }

    if (usedCopyDown && fallbackUpdated === 0) {
      log(`✅ Đã sao chép nhanh & xác minh TK công nợ = ${targetAccount} trên 100% (${finalRows.length}/${finalRows.length} dòng)!`);
    } else {
      log(`✅ Đã xác minh TK công nợ = ${targetAccount} trên ${finalRows.length}/${finalRows.length} dòng.`);
    }
  }

  /**
   * Check if the currently open voucher ALREADY matches the target payment status
   * (and if PAID_TO_UNPAID, every active row already has TK công nợ === targetAccount).
   * Used when resuming mid-way (e.g. user already edited & clicked Cất, only Ghi sổ remains).
   */
  function doesOpenVoucherMatchTarget(detail, direction, targetAccount) {
    const rUnpaid = findRadioOption(detail, 'Chưa thu tiền');
    const rPaid = findRadioOption(detail, 'Thu tiền ngay');

    if (direction === 'UNPAID_TO_PAID') {
      if (!rPaid || !rPaid.checked) return false;
      // Check cash combobox right beside "Thu tiền ngay" if present
      if (rPaid.rect) {
        const pr = rPaid.rect;
        const inputs = Array.from(detail.querySelectorAll('input')).filter((inp) => {
          if (!isVisible(inp) || inp.type === 'radio' || inp.type === 'checkbox') return false;
          const r = inp.getBoundingClientRect();
          return Math.abs(r.top - pr.top) < 35 && r.left >= pr.right - 15 && r.left <= pr.right + 280;
        });
        if (inputs.length > 0) {
          inputs.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
          const v = norm(inputs[0].value || '');
          if (v && v !== 'tiền mặt' && v !== 'tien mat') return false;
        }
      }
      return true;
    }

    if (direction === 'PAID_TO_UNPAID') {
      if (!rUnpaid || !rUnpaid.checked) return false;
      // Verify visible TK công nợ rows match targetAccount
      const tables = Array.from(detail.querySelectorAll('table')).filter(isVisible);
      let checkedRows = 0;
      for (const table of tables) {
        const headers = Array.from(table.querySelectorAll('thead th, thead td'));
        const debtCol = headers.findIndex((th) => {
          const t = norm(th.innerText || th.textContent);
          return (
            t.includes('tk công nợ') ||
            t.includes('tk cong no') ||
            t.includes('tài khoản công nợ') ||
            t === 'tk nợ' ||
            t.includes('tk tiền/công nợ') ||
            t.includes('tk tiền / công nợ')
          );
        });
        if (debtCol === -1) continue;

        const rows = Array.from(table.querySelectorAll('tbody tr')).filter(isVisible);
        for (const tr of rows) {
          const trCls = String(tr.className || '').toLowerCase();
          if (trCls.includes('summary') || trCls.includes('total') || trCls.includes('footer')) continue;
          const cells = Array.from(tr.querySelectorAll('td'));
          const cell = cells[debtCol];
          if (!cell) continue;
          const existingInput = cell.querySelector('input');
          const curVal = (existingInput ? existingInput.value : cell.innerText || cell.textContent || '').trim();
          const firstCellText = ((cells[0] && (cells[0].innerText || cells[0].textContent)) || '').trim();
          if (!curVal && !/^\d+$/.test(firstCellText)) continue;
          checkedRows++;
          if (curVal !== String(targetAccount || '1388')) return false;
        }
        break;
      }
      return checkedRows > 0;
    }

    return false;
  }

  /**
   * Click "Ghi sổ" if the open voucher is currently in View mode & Unposted, and verify "Bỏ ghi" reappears.
   */
  async function postOpenVoucherIfNeeded(detail, refNo, log, requirePosted) {
    if (!findVoucherDetailContainer()) return true;
    await sleep(250);
    const alreadyPostedBtn = findButtonByText(detail, ['bỏ ghi'], false);
    const postBtn = findButtonByText(detail, ['ghi sổ'], false);

    if (alreadyPostedBtn) {
      log(`Xác nhận: Phiếu ${refNo} đang ở trạng thái Đã ghi sổ.`);
      return true;
    }

    if (postBtn && !isDisabled(postBtn)) {
      log(`Phiếu ${refNo} đang Chưa ghi sổ → bấm "Ghi sổ" để ghi lại...`);
      fireClick(postBtn);

      let postDeadline = Date.now() + 10000;
      let lastPostClickAt = Date.now();
      let postAttempts = 1;
      let postedOk = false;
      let postDialogCount = 0;
      while (Date.now() < postDeadline) {
        checkAbort();
        await sleep(180);

        if (findMessageDialog()) {
          postDialogCount++;
          if (postDialogCount > 3) {
            throw new Error(`Gặp quá nhiều hộp thoại khi Ghi sổ phiếu ${refNo}. Đã dừng để kiểm tra.`);
          }
          await handleKnownConfirmDialog(['post'], `Ghi sổ phiếu ${refNo}`, log);
          postDeadline = Math.max(postDeadline, Date.now() + 8000);
          lastPostClickAt = Date.now();
          continue;
        }

        if (isLoadingOverlayVisible()) {
          postDeadline = Math.max(postDeadline, Date.now() + 6000);
          continue;
        }

        if (findButtonByText(detail, ['bỏ ghi'], false)) {
          postedOk = true;
          break;
        }

        if (Date.now() - lastPostClickAt > 4000 && postAttempts < 2) {
          const retryPostBtn = findButtonByText(detail, ['ghi sổ'], false);
          if (retryPostBtn && !isDisabled(retryPostBtn)) {
            postAttempts++;
            log(`Chưa thấy phản hồi sau lần bấm "Ghi sổ" #1 → tự bấm lại lần #${postAttempts}...`);
            fireClick(retryPostBtn);
            lastPostClickAt = Date.now();
            postDeadline = Math.max(postDeadline, Date.now() + 8000);
          }
        }
      }

      await waitNoLoading(6000);
      if (findMessageDialog()) {
        await handleKnownConfirmDialog(['post'], `Ghi sổ phiếu ${refNo}`, log);
      }

      if (!postedOk) {
        postedOk = Boolean(findButtonByText(detail, ['bỏ ghi'], false));
      }
      if (!postedOk) {
        throw new Error(
          `Đã bấm "Ghi sổ" cho ${refNo} nhưng chưa thấy trạng thái chuyển sang Đã ghi sổ ("Bỏ ghi"). Đã dừng để bạn kiểm tra.`
        );
      }
      log(`✅ Đã Ghi sổ lại thành công phiếu ${refNo}!`);
      return true;
    }

    if (requirePosted) {
      throw new Error(
        `Phiếu ${refNo} đã Cất nhưng không thấy nút "Ghi sổ" lẫn "Bỏ ghi". Đã dừng để bạn kiểm tra.`
      );
    }
    return false;
  }

  /**
   * Process a single change item (supports seamless resume from ANY manual step):
   * { voucher: { refNo }, direction: 'UNPAID_TO_PAID' | 'PAID_TO_UNPAID', needsAccount1388 }
   */
  async function editSingleVoucher(changeItem, options, log) {
    const opts = Object.assign(
      {
        autoSave: false,
        closeAfterSave: true,
        debtAccount: '1388',
        fromResume: false
      },
      options || {}
    );

    const voucher = changeItem.voucher || {};
    const voucherKey = reader.getVoucherKey(voucher);
    const displayLabel = reader.getVoucherDisplayLabel(voucher);
    const refNo = displayLabel;
    const pageHint = voucher.pageNumber || 1;
    const debtAcc = opts.debtAccount || '1388';
    checkAbort();

    // 1. Open voucher (reuses if already open, finds row by Số hóa đơn first)
    const detail = await openVoucherByRefNo(voucher, log, pageHint);
    checkAbort();

    // Fast-path when resuming a voucher that is ALREADY in View mode with the target values (and no dialog open)
    if (!findMessageDialog() && !isEditModeActive(detail) && doesOpenVoucherMatchTarget(detail, changeItem.direction, debtAcc)) {
      const hasBoGhi = Boolean(findButtonByText(detail, ['bỏ ghi'], false));
      const hasGhiSo = Boolean(findButtonByText(detail, ['ghi sổ'], false));
      if (hasBoGhi) {
        if (!opts.autoSave && !opts.fromResume) {
          log(`✅ Phiếu ${displayLabel} đã đúng trạng thái & Đã ghi sổ sẵn (Chế độ An toàn: dừng tại đây để bạn kiểm tra).`);
          return { saved: true, stopSafeMode: true, key: voucherKey, refNo: voucher.refNo, invNo: voucher.invNo, displayLabel };
        }
        log(`✅ Phiếu ${displayLabel} đã có đúng trạng thái mục tiêu và đang Đã ghi sổ sẵn!`);
        if (opts.autoSave && opts.closeAfterSave) {
          await closeVoucherDetail(detail, log);
        }
        return { saved: true, key: voucherKey, refNo: voucher.refNo, invNo: voucher.invNo, displayLabel };
      }
      if (hasGhiSo) {
        if (opts.autoSave || opts.fromResume) {
          log(`Phiếu ${displayLabel} đã đúng dữ liệu mục tiêu & đã Cất — thực thi nốt bước "Ghi sổ"...`);
          await postOpenVoucherIfNeeded(detail, displayLabel, log, true);
          if (opts.autoSave && opts.closeAfterSave && findVoucherDetailContainer()) {
            await closeVoucherDetail(detail, log);
          }
          return { saved: true, key: voucherKey, refNo: voucher.refNo, invNo: voucher.invNo, displayLabel };
        }
      }
    }

    // 2. Check posting status (Đã ghi sổ -> Bỏ ghi trước; đã Bỏ ghi -> Sửa luôn; đang Sửa -> giữ nguyên)
    let editInfo;
    const track = { wasPosted: false };
    try {
      editInfo = await ensureEditMode(detail, log, track);
      checkAbort();
    } catch (err) {
      if (err && err.code === 'VOUCHER_LOCKED') {
        err.voucherKey = voucherKey;
        err.invNo = voucher.invNo || '';
        err.refNo = voucher.refNo || '';
        err.displayLabel = displayLabel;
        // Cleanly close the locked voucher back to the list view so we can immediately re-solve!
        try {
          if (findVoucherDetailContainer()) {
            await closeVoucherDetail(detail, log);
          }
        } catch (_) {}
      } else if (err && track.wasPosted) {
        const open = findVoucherDetailContainer();
        const stillPosted = open && !isEditModeActive(open) && findButtonByText(open, ['bỏ ghi'], false);
        if (!stillPosted) {
          err.leftUnposted = true;
          err.leftUnpostedLabel = displayLabel;
          log(`⚠️ Cảnh báo: Phiếu ${displayLabel} đã Bỏ ghi nhưng chưa kịp Ghi sổ lại.`);
        }
      }
      throw err;
    }

    try {
      // 3. Switch payment status
      if (changeItem.direction === 'UNPAID_TO_PAID') {
        const paidOpt = findRadioOption(detail, 'Thu tiền ngay');
        if (!paidOpt) {
          throw new Error('Không tìm thấy tùy chọn "Thu tiền ngay" trên chứng từ.');
        }
        if (!paidOpt.checked) {
          log(`Chuyển ${refNo}: Chưa thu tiền → Thu tiền ngay...`);
          fireClick(paidOpt.clickTarget);
          await sleep(450);

          const verifyPaid = findRadioOption(detail, 'Thu tiền ngay');
          if (verifyPaid && !verifyPaid.checked && verifyPaid.input) {
            fireClick(verifyPaid.input);
            await sleep(300);
          }
        } else {
          log(`Trạng thái "Thu tiền ngay" đã được chọn sẵn.`);
        }

        // Check unexpected dialog right after radio toggle
        const dlg = findMessageDialog();
        if (dlg) {
          throw new Error(`MISA hiện hộp thoại sau khi chọn Thu tiền ngay: "${(dlg.innerText || '').trim().slice(0, 180)}"`);
        }

        // Ensure "Tiền mặt" is selected in the combobox next to "Thu tiền ngay"
        await ensureCashMethodSelected(detail, findRadioOption(detail, 'Thu tiền ngay'), log);
      } else if (changeItem.direction === 'PAID_TO_UNPAID') {
        const unpaidOpt = findRadioOption(detail, 'Chưa thu tiền');
        if (!unpaidOpt) {
          throw new Error('Không tìm thấy tùy chọn "Chưa thu tiền" trên chứng từ.');
        }
        if (!unpaidOpt.checked) {
          log(`Chuyển ${refNo}: Tiền mặt → Chưa thu tiền...`);
          fireClick(unpaidOpt.clickTarget);
          await sleep(550);

          const verifyUnpaid = findRadioOption(detail, 'Chưa thu tiền');
          if (verifyUnpaid && !verifyUnpaid.checked && verifyUnpaid.input) {
            fireClick(verifyUnpaid.input);
            await sleep(350);
          }
        } else {
          log(`Trạng thái "Chưa thu tiền" đã được chọn sẵn.`);
        }

        const dlg = findMessageDialog();
        if (dlg) {
          throw new Error(`MISA hiện hộp thoại sau khi chọn Chưa thu tiền: "${(dlg.innerText || '').trim().slice(0, 180)}"`);
        }

        // 4. Update EVERY row's TK công nợ -> 1388 (automatically skips rows already 1388)
        await setAllDebtAccounts(detail, debtAcc, log);
      } else {
        throw new Error(`Hướng chuyển không xác định: ${changeItem.direction}`);
      }

      checkAbort();

      // 5. Save or stop for review
      if (!opts.autoSave) {
        log(
          `✅ Đã điền xong phiếu ${refNo} (chế độ An toàn - CHƯA bấm Cất). Bạn kiểm tra lại rồi bấm Cất (và Ghi sổ lại nếu cần) trên MISA nhé!`
        );
        return { saved: false, key: voucherKey, refNo: voucher.refNo, invNo: voucher.invNo, displayLabel };
      }

      // Auto-save mode: prefer standalone "Cất" first so we can verify & click "Ghi sổ" if not auto-posted
      const saveBtn =
        findButtonByText(detail, ['cất'], false) ||
        findButtonByText(detail, ['cất và đóng'], false);

      if (!saveBtn || isDisabled(saveBtn)) {
        throw new Error('Không tìm thấy nút "Cất" đang bật để lưu chứng từ.');
      }

      const saveLabel = (saveBtn.innerText || saveBtn.textContent || 'Cất').trim();
      log(`Đang bấm "${saveLabel}" cho ${refNo}...`);
      fireClick(saveBtn);

      // Wait for save completion while auto-confirming MISA's OK/Đồng ý/Có notice dialogs
      let saveDeadline = Date.now() + 20000;
      let lastSaveClickAt = Date.now();
      let saveAttempts = 1;
      let saveDialogCount = 0;
      while (Date.now() < saveDeadline) {
        checkAbort();
        await sleep(220);

        if (findMessageDialog()) {
          saveDialogCount++;
          if (saveDialogCount > 4) {
            throw new Error(`Gặp quá nhiều hộp thoại khi Cất phiếu ${refNo}. Đã dừng để bạn kiểm tra.`);
          }
          await handleKnownConfirmDialog(['save'], `Cất phiếu ${refNo}`, log);
          saveDeadline = Math.max(saveDeadline, Date.now() + 16000);
          lastSaveClickAt = Date.now();
          continue;
        }

        if (isLoadingOverlayVisible()) {
          saveDeadline = Math.max(saveDeadline, Date.now() + 10000);
          continue;
        }

        if (!findVoucherDetailContainer()) break;
        const unpostNow = findButtonByText(detail, ['bỏ ghi'], false);
        const postNow = findButtonByText(detail, ['ghi sổ'], false);
        if (unpostNow || postNow || !isEditModeActive(detail)) {
          // Brief pause in case a post-save OK notice pops up right as form exits Edit mode
          await sleep(350);
          if (findMessageDialog()) {
            saveDialogCount++;
            await handleKnownConfirmDialog(['save'], `sau khi Cất phiếu ${refNo}`, log);
          }
          break;
        }

        // If MISA ignored the click (still in Edit mode, no dialog, no loading) -> wait 10s before retrying "Cất"
        if (
          Date.now() - lastSaveClickAt > 10000 &&
          saveAttempts < 3 &&
          isEditModeActive(detail) &&
          !isLoadingOverlayVisible()
        ) {
          const retrySaveBtn =
            findButtonByText(detail, ['cất'], false) ||
            findButtonByText(detail, ['cất và đóng'], false);
          if (retrySaveBtn && !isDisabled(retrySaveBtn)) {
            saveAttempts++;
            log(`Chưa thấy phản hồi sau lần bấm "${saveLabel}" #${saveAttempts - 1} → tự bấm lại lần #${saveAttempts}...`);
            fireClick(retrySaveBtn);
            lastSaveClickAt = Date.now();
            saveDeadline = Math.max(saveDeadline, Date.now() + 14000);
          }
        }
      }

      const saveSettled = await waitNoLoading(12000);
      if (!saveSettled) {
        log(`⚠️ MISA vẫn đang tải sau 12s chờ lưu ${refNo} — kiểm tra kỹ trạng thái trước khi đi tiếp.`);
      }
      if (findMessageDialog()) {
        await handleKnownConfirmDialog(['save'], `sau khi Cất phiếu ${refNo}`, log);
      }

      if (findVoucherDetailContainer() && isEditModeActive(detail)) {
        throw new Error(
          `Đã bấm "${saveLabel}" (${saveAttempts} lần) cho ${refNo} nhưng MISA vẫn ở chế độ Sửa (chưa lưu được). Đã dừng để bạn kiểm tra.`
        );
      }

      // 6. Check posting state and re-post ("Ghi sổ" lại) if MISA left it unposted!
      await postOpenVoucherIfNeeded(detail, refNo, log, Boolean(editInfo && editInfo.wasPosted));

      // 6b. Re-verify saved payment status & debt account on the form before closing
      if (findVoucherDetailContainer() && !isEditModeActive(detail)) {
        if (!doesOpenVoucherMatchTarget(detail, changeItem.direction, debtAcc)) {
          throw new Error(
            `Đã Cất & Ghi sổ nhưng kiểm tra lại trên form ${displayLabel} không khớp trạng thái/TK mục tiêu. Đã dừng để bạn kiểm tra.`
          );
        }
      }

      // 7. Close voucher detail and return to SAVoucher list if requested
      if (opts.closeAfterSave && findVoucherDetailContainer()) {
        await closeVoucherDetail(detail, log);
      }

      await sleep(300);
      log(`✅ Hoàn tất ${displayLabel} (Cất & Ghi sổ)!`);
      return { saved: true, key: voucherKey, refNo: voucher.refNo, invNo: voucher.invNo, displayLabel };
    } catch (err) {
      const stillOpen = findVoucherDetailContainer();
      const isUnpostedNow =
        stillOpen &&
        (isEditModeActive(stillOpen) ||
          Boolean(findButtonByText(stillOpen, ['ghi sổ'], false)) ||
          !findButtonByText(stillOpen, ['bỏ ghi'], false));
      if (editInfo && editInfo.wasPosted && isUnpostedNow && err) {
        err.leftUnposted = true;
        err.leftUnpostedLabel = displayLabel;
        log(`⚠️ Cảnh báo: Phiếu ${displayLabel} đã Bỏ ghi nhưng chưa kịp Ghi sổ lại.`);
      }
      throw err;
    }
  }

  /**
   * Run a batch of changes sequentially.
   * If a voucher is ALREADY open and is part of the batch, prioritize it first to resume seamlessly!
   */
  async function runBatch(changeItems, options, callbacks) {
    if (running) {
      throw new Error('Đang có tiến trình tự động chạy.');
    }
    running = true;
    abortFlag = false;

    const log = (callbacks && callbacks.onLog) || (() => {});
    const onItemStart = (callbacks && callbacks.onItemStart) || (() => {});
    const onItemDone = (callbacks && callbacks.onItemDone) || (() => {});

    // Sort batch by pageNumber ascending to minimize MISA page switching; prioritize currently open invoice
    const openId = getCurrentlyOpenIdentity();
    const openKey = openId ? openId.key : '';
    const orderedItems = changeItems.slice().sort((a, b) => {
      if (openKey) {
        const aIsOpen = a.voucher && reader.getVoucherKey(a.voucher) === openKey;
        const bIsOpen = b.voucher && reader.getVoucherKey(b.voucher) === openKey;
        if (aIsOpen && !bIsOpen) return -1;
        if (!aIsOpen && bIsOpen) return 1;
      }
      // Phiếu dễ bị khóa (đang Chưa thu tiền) làm trước để phát hiện sớm nếu có <Thu tiền>
      const da = a.direction === 'UNPAID_TO_PAID' ? 0 : 1;
      const db = b.direction === 'UNPAID_TO_PAID' ? 0 : 1;
      if (da !== db) return da - db;
      const pa = (a.voucher && a.voucher.pageNumber) || 1;
      const pb = (b.voucher && b.voucher.pageNumber) || 1;
      if (pa !== pb) return pa - pb;
      return (a.originalIndex || 0) - (b.originalIndex || 0);
    });

    const completedKeys = [];
    try {
      for (let i = 0; i < orderedItems.length; i++) {
        checkAbort();
        const item = orderedItems[i];
        const key = reader.getVoucherKey(item.voucher);
        const label = reader.getVoucherDisplayLabel(item.voucher);
        const pInfo = item.voucher && item.voucher.pageNumber > 1 ? ` [Trang ${item.voucher.pageNumber}]` : '';
        log(`\n--- [${i + 1}/${orderedItems.length}] Xử lý ${label}${pInfo} (${item.shortLabel}) ---`);
        onItemStart(key, i + 1, orderedItems.length, item);
        const res = await editSingleVoucher(item, options, log);
        if (res.saved) {
          completedKeys.push(key);
          onItemDone(key, 'saved');
          if (res.stopSafeMode) break;
        } else {
          onItemDone(key, 'filled');
          // In safe (non-autoSave) mode, stop after filling 1 voucher so user can verify & click Cất
          if (orderedItems.length > 1) {
            log('⏸ Đang ở chế độ An toàn (không tự Cất), dừng sau phiếu này để bạn kiểm tra.');
          }
          break;
        }
      }
      return { ok: true, completedRefs: completedKeys, completedKeys: completedKeys };
    } catch (err) {
      if (err && err.message === 'USER_ABORTED') {
        log('🛑 Đã dừng khẩn cấp theo yêu cầu người dùng.');
        return {
          ok: false,
          aborted: true,
          leftUnposted: Boolean(err.leftUnposted),
          leftUnpostedLabel: err.leftUnpostedLabel || '',
          completedRefs: completedKeys,
          completedKeys: completedKeys
        };
      }
      if (err && err.code === 'VOUCHER_LOCKED') {
        const curOpen = getCurrentlyOpenIdentity();
        const lockedKey = err.voucherKey || (curOpen && curOpen.key) || '';
        const lockedInv = err.invNo || (curOpen && curOpen.invNo) || '';
        const lockedRef = err.refNo || (curOpen && curOpen.refNo) || '';
        const lockedLabel = err.displayLabel || (lockedInv ? `HĐ ${lockedInv}` : lockedRef);
        log(`🔒 ${lockedLabel} KHÔNG THỂ SỬA (${err.lockReason}) → sẽ tự loại bỏ & tìm phương án khác!`);
        return {
          ok: false,
          lockedVoucher: {
            key: lockedKey,
            invNo: lockedInv,
            refNo: lockedRef,
            displayLabel: lockedLabel,
            reason: err.lockReason || 'Không thể bỏ ghi (chứng từ liên quan)'
          },
          error: err.message,
          completedRefs: completedKeys,
          completedKeys: completedKeys
        };
      }
      log(`❌ LỖI: ${err.message || err}`);
      return {
        ok: false,
        error: err.message || String(err),
        leftUnposted: Boolean(err && err.leftUnposted),
        leftUnpostedLabel: (err && err.leftUnpostedLabel) || '',
        completedRefs: completedKeys,
        completedKeys: completedKeys
      };
    } finally {
      running = false;
    }
  }

  function abort() {
    abortFlag = true;
  }

  function isRunning() {
    return running;
  }

  /**
   * Capture sanitized structural DOM metadata of the open MISA voucher form (NO money/customer data)
   * so we can fine-tune selectors with 100% precision if needed.
   */
  function captureFormStructure() {
    const detail = findVoucherDetailContainer();
    const scope = detail || document.body;

    const buttons = Array.from(
      scope.querySelectorAll('button, [role="button"], .ms-button, [class*="ms-btn"]')
    )
      .filter(isVisible)
      .map((b) => {
        const r = b.getBoundingClientRect();
        return {
          tag: b.tagName,
          text: (b.innerText || b.textContent || '').trim().slice(0, 40),
          title: (b.getAttribute('title') || '').slice(0, 40),
          cls: String(b.className || '').slice(0, 80),
          disabled: isDisabled(b),
          pos: `${Math.round(r.left)},${Math.round(r.top)}`
        };
      })
      .filter((b) => b.text || b.title);

    const closeCandidate = detail ? findCloseVoucherCandidates(detail) : null;
    const detectedActions = detail
      ? {
          boGhi: Boolean(findButtonByText(detail, ['bỏ ghi'], false)),
          ghiSo: Boolean(findButtonByText(detail, ['ghi sổ'], false)),
          sua: Boolean(findButtonByText(detail, ['sửa'], false, ['sửa nhanh'])),
          cat: Boolean(findButtonByText(detail, ['cất'], false)),
          catVaDong: Boolean(findButtonByText(detail, ['cất và đóng'], false)),
          closeBtn: Boolean(closeCandidate && closeCandidate.element),
          closeDebug: closeCandidate
            ? {
                method: closeCandidate.method,
                tag: closeCandidate.element.tagName,
                cls: getClassStr(closeCandidate.element).slice(0, 80),
                title: (closeCandidate.element.getAttribute('title') || '').slice(0, 40),
                rect: (() => {
                  const r = closeCandidate.element.getBoundingClientRect();
                  return `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}x${Math.round(r.height)}`;
                })(),
                chainLen: closeCandidate.chain.length,
                meta: closeCandidate.meta
              }
            : null,
          editModeActive: isEditModeActive(detail)
        }
      : null;

    const radios = Array.from(scope.querySelectorAll('input[type="radio"], [role="radio"]'))
      .filter((el) => isVisible(el.closest('label, .ms-radio, div') || el))
      .map((el) => {
        const wrap = el.closest('label, .ms-radio, .radio-item') || el.parentElement;
        return {
          label: wrap ? (wrap.innerText || wrap.textContent || '').trim().slice(0, 50) : '',
          checked: Boolean(el.checked || el.getAttribute('aria-checked') === 'true'),
          disabled: isRadioDisabled(el.tagName === 'INPUT' ? el : null, wrap),
          wrapCls: wrap ? String(wrap.className || '').slice(0, 80) : ''
        };
      });

    const tables = Array.from(scope.querySelectorAll('table'))
      .filter(isVisible)
      .map((t) => {
        const headers = Array.from(t.querySelectorAll('thead th, thead td')).map((h) =>
          (h.innerText || h.textContent || '').trim().slice(0, 40)
        );
        const firstRow = t.querySelector('tbody tr');
        const cellMeta = firstRow
          ? Array.from(firstRow.querySelectorAll('td')).map((td) => ({
              cls: String(td.className || '').slice(0, 50),
              hasInput: Boolean(td.querySelector('input')),
              inputCls: td.querySelector('input')
                ? String(td.querySelector('input').className || '').slice(0, 50)
                : ''
            }))
          : [];
        return {
          tableCls: String(t.className || '').slice(0, 80),
          headers: headers,
          rowCount: t.querySelectorAll('tbody tr').length,
          firstRowCells: cellMeta
        };
      });

    const dialogs = [];
    const dlg = findMessageDialog();
    if (dlg) {
      dialogs.push({
        cls: String(dlg.className || '').slice(0, 80),
        text: (dlg.innerText || '').trim().slice(0, 200)
      });
    }

    let pagination = null;
    if (!detail && reader && typeof reader.getPaginationControls === 'function') {
      const p = reader.getPaginationControls();
      const btnInfo = (el) =>
        el
          ? {
              tag: el.tagName,
              cls: String(el.className || '').slice(0, 80),
              text: (el.innerText || el.textContent || '').trim().slice(0, 20),
              title: (el.getAttribute('title') || '').slice(0, 30)
            }
          : null;
      pagination = {
        found: p.found,
        expectedTotal: p.expectedTotal,
        pageSize: p.pageSize,
        currentPage: p.currentPage,
        totalPages: p.totalPages,
        firstBtn: btnInfo(p.firstBtn),
        prevBtn: btnInfo(p.prevBtn),
        nextBtn: btnInfo(p.nextBtn),
        lastBtn: btnInfo(p.lastBtn),
        pageButtonKeys: Array.from(p.pageButtons.keys())
      };
    }

    return {
      url: location.pathname,
      detailDetected: Boolean(detail),
      detailClass: detail ? String(detail.className || '').slice(0, 100) : null,
      detectedActions: detectedActions,
      filterInfo: !detail && reader && typeof reader.captureFilterStructure === 'function' ? reader.captureFilterStructure() : null,
      pagination: pagination,
      buttons: buttons.slice(0, 50),
      radios: radios.slice(0, 20),
      tables: tables.slice(0, 5),
      dialogs: dialogs
    };
  }

  /**
   * Safely close any open voucher detail popup (e.g. after a day fails mid-edit)
   * so subsequent days in a batch can still access the SAVoucher list & filter.
   */
  async function closeOpenVoucherIfAny(log) {
    const safeLog = typeof log === 'function' ? log : () => {};
    try {
      const dlg = findMessageDialog();
      if (dlg) {
        const dismissBtn =
          findButtonByText(dlg, ['không', 'đóng', 'hủy', 'ok'], false) ||
          dlg.querySelector('.mi-close, [title*="Đóng"], [aria-label="Close"]');
        if (dismissBtn && isVisible(dismissBtn)) {
          fireClick(dismissBtn);
          await sleep(300);
        }
      }

      const detail = findVoucherDetailContainer();
      if (!detail) return true;

      safeLog('Đang đóng phiếu đang mở để quay về danh sách...');
      try {
        await closeVoucherDetail(detail, safeLog);
      } catch (_) {
        // Ignore closeVoucherDetail timeout; check if a "save changes?" dialog appeared
      }

      const afterDlg = findMessageDialog();
      if (afterDlg) {
        const noBtn = findButtonByText(afterDlg, ['không', 'hủy', 'đóng'], false);
        if (noBtn && isVisible(noBtn)) {
          fireClick(noBtn);
          await waitFor(() => !findVoucherDetailContainer(), 5000, 150);
        }
      }

      return !findVoucherDetailContainer();
    } catch (_) {
      return !findVoucherDetailContainer();
    }
  }

  root.MisaVnpEditor = {
    openVoucherByRefNo: openVoucherByRefNo,
    editSingleVoucher: editSingleVoucher,
    runBatch: runBatch,
    abort: abort,
    isRunning: isRunning,
    getCurrentlyOpenRefNo: getCurrentlyOpenRefNo,
    getCurrentlyOpenInvNo: getCurrentlyOpenInvNo,
    getCurrentlyOpenIdentity: getCurrentlyOpenIdentity,
    getOpenVoucherPhase: getOpenVoucherPhase,
    findVoucherDetailContainer: findVoucherDetailContainer,
    findCloseVoucherCandidates: findCloseVoucherCandidates,
    closeVoucherDetail: closeVoucherDetail,
    closeOpenVoucherIfAny: closeOpenVoucherIfAny,
    isEditModeActive: isEditModeActive,
    captureFormStructure: captureFormStructure
  };
})(window);
