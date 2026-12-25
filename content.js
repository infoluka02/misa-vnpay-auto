/**
 * MISA VNPay Auto Reconcile - Floating Panel UI & Orchestrator
 */
(function () {
  'use strict';

  if (window.__misaVnpUiMounted) return;
  window.__misaVnpUiMounted = true;

  const solver = window.MisaVnpSolver;
  const reader = window.MisaVnpReader;
  const editor = window.MisaVnpEditor;
  const recorder = window.MisaVnpRecorder;
  const xlsx = window.MisaVnpXlsx;
  const batch = window.MisaVnpBatch;
  const telemetry = window.MisaVnpTelemetry;

  const ACTIVE_TARGETS_KEY = 'mvnp_active_targets_v1';
  const DATE_PLANS_KEY = 'mvnp_date_plans_v1';
  const BATCH_REPORT_KEY = 'mvnp_last_batch_report_v1';
  const UPDATE_CACHE_KEY = 'mvnp_update_check_v1';
  const UPDATE_JSON_URL = 'https://infoluka02.github.io/misa-vnpay-auto/version.json';
  const MAX_SAVED_DATES = 30;
  const EXT_VERSION =
    (typeof chrome !== 'undefined' &&
      chrome.runtime &&
      typeof chrome.runtime.getManifest === 'function' &&
      chrome.runtime.getManifest().version) ||
    '2.2.16';

  const vKey = (v) => (reader && typeof reader.getVoucherKey === 'function' ? reader.getVoucherKey(v) : '');
  const vLabel = (v) =>
    reader && typeof reader.getVoucherDisplayLabel === 'function'
      ? reader.getVoucherDisplayLabel(v)
      : (v && (v.invNo ? `HĐ ${v.invNo}` : v.refNo)) || '';

  const state = {
    vouchers: [],
    readMeta: null,
    result: null,
    solutionIndex: 0,
    selectedRefs: new Set(), // stores canonical voucherKey ("INV:00004462" | "REF:PT...")
    doneStatus: new Map(), // voucherKey -> 'filled' | 'saved'
    lockedRefs: new Map(), // voucherKey -> { key, invNo, refNo, label, reason }
    savedTargets: new Map(), // voucherKey -> minimal change item restored from sessionStorage
    datePlans: {}, // dateKey (e.g. "05/08/2026") -> saved reconciliation plan
    datePlansLoaded: false,
    activeDateKey: null,
    activeRunningKey: '', // voucherKey currently being edited (for live card indicator)
    batchLiveMeta: null, // { dateKey, dayIndex, totalDays, stepLabel } while batch runs
    usingSavedPlan: false,
    lastAutoPeekDate: null,
    resumeSignature: '',
    manualResumeDir: 'UNPAID_TO_PAID',
    logs: []
  };

  // Restore last active targets from sessionStorage (keyed by Số hóa đơn first)
  try {
    const raw = sessionStorage.getItem(ACTIVE_TARGETS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item && item.voucher) {
            const k = vKey(item.voucher);
            if (k) state.savedTargets.set(k, item);
          }
        }
      }
    }
  } catch (_) {}

  function persistActiveTargets(sol) {
    try {
      if (!sol || !Array.isArray(sol.changes)) return;
      const minimal = sol.changes.map((c) => ({
        voucher: {
          key: vKey(c.voucher),
          refNo: c.voucher.refNo,
          invNo: c.voucher.invNo || '',
          pageNumber: c.voucher.pageNumber || 1
        },
        direction: c.direction,
        amount: c.amount,
        shortLabel: c.shortLabel || (c.direction === 'UNPAID_TO_PAID' ? 'Chưa TT → Đã TT' : 'Đã TT → Chưa TT (TK 1388)'),
        needsAccount1388: Boolean(c.needsAccount1388)
      }));
      state.savedTargets.clear();
      for (const m of minimal) {
        const k = vKey(m.voucher);
        if (k) state.savedTargets.set(k, m);
      }
      sessionStorage.setItem(ACTIVE_TARGETS_KEY, JSON.stringify(minimal));
    } catch (_) {}
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function timeStr() {
    const d = new Date();
    return d.toTimeString().slice(0, 8);
  }

  function svgIcon(id, cls) {
    return `<svg class="mvnp-svg ${cls || ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
  }

  // Create launcher pill + panel
  const launcher = document.createElement('button');
  launcher.id = 'misa-vnp-launcher';
  launcher.type = 'button';
  launcher.title = 'Mở MISA VNPay Auto (kéo thả để di chuyển)';
  launcher.innerHTML = '<svg class="mvnp-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>';

  // Restore saved launcher position if user dragged it earlier
  const LAUNCHER_POS_KEY = 'mvnp_launcher_pos_v1';
  try {
    const rawPos = localStorage.getItem(LAUNCHER_POS_KEY);
    if (rawPos) {
      const pos = JSON.parse(rawPos);
      if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)) {
        const clampedL = Math.max(8, Math.min(window.innerWidth - 150, pos.left));
        const clampedT = Math.max(8, Math.min(window.innerHeight - 48, pos.top));
        launcher.style.right = 'auto';
        launcher.style.bottom = 'auto';
        launcher.style.left = clampedL + 'px';
        launcher.style.top = clampedT + 'px';
      }
    }
  } catch (_) {}

  const panel = document.createElement('div');
  panel.id = 'misa-vnp-panel';
  panel.className = 'hidden';
  panel.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" style="display:none;" aria-hidden="true">
      <symbol id="mvnp-i-bolt" viewBox="0 0 24 24"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></symbol>
      <symbol id="mvnp-i-cal" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></symbol>
      <symbol id="mvnp-i-gear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></symbol>
      <symbol id="mvnp-i-expand" viewBox="0 0 24 24"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></symbol>
      <symbol id="mvnp-i-shrink" viewBox="0 0 24 24"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></symbol>
      <symbol id="mvnp-i-min" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
      <symbol id="mvnp-i-close" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></symbol>
      <symbol id="mvnp-i-upload" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></symbol>
      <symbol id="mvnp-i-clip" viewBox="0 0 24 24"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></symbol>
      <symbol id="mvnp-i-play" viewBox="0 0 24 24"><polygon points="6 3 20 12 6 21 6 3"/></symbol>
      <symbol id="mvnp-i-stop" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1"/></symbol>
      <symbol id="mvnp-i-dl" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></symbol>
      <symbol id="mvnp-i-list" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></symbol>
      <symbol id="mvnp-i-lock" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></symbol>
      <symbol id="mvnp-i-term" viewBox="0 0 24 24"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></symbol>
      <symbol id="mvnp-i-trash" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></symbol>
      <symbol id="mvnp-i-eye" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></symbol>
      <symbol id="mvnp-i-chev" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></symbol>
    </svg>

    <div class="mvnp-header" id="mvnp-drag-handle">
      <div class="mvnp-title">
        <div class="mvnp-brand-icon">${svgIcon('mvnp-i-bolt')}</div>
        <span>VNPay Đối chiếu</span>
        <span class="mvnp-badge">v${esc(EXT_VERSION)}</span>
      </div>
      <div class="mvnp-header-actions">
        <button class="mvnp-icon-btn" id="mvnp-btn-history" type="button" title="Lịch sử phương án đã lưu theo từng ngày">
          ${svgIcon('mvnp-i-cal')}
          <span class="mvnp-badge-count" id="mvnp-hist-count">0</span>
        </button>
        <button class="mvnp-icon-btn" id="mvnp-btn-settings" type="button" title="Cài đặt &amp; Công cụ hỗ trợ (TK 1388)">
          ${svgIcon('mvnp-i-gear')}
        </button>
        <button class="mvnp-icon-btn" id="mvnp-btn-expand" type="button" title="Mở rộng 2 cột (760px)">
          ${svgIcon('mvnp-i-expand')}
        </button>
        <button class="mvnp-icon-btn" id="mvnp-btn-minimize" type="button" title="Thu gọn thành nút nổi">
          ${svgIcon('mvnp-i-min')}
        </button>
      </div>
    </div>

    <div class="mvnp-mode-tabs">
      <div class="mvnp-seg-ctrl">
        <button type="button" id="mvnp-tab-single" class="mvnp-mode-tab active">
          ${svgIcon('mvnp-i-bolt', 'sm')}
          <span>Một ngày</span>
        </button>
        <button type="button" id="mvnp-tab-batch" class="mvnp-mode-tab">
          ${svgIcon('mvnp-i-list', 'sm')}
          <span>Nhiều ngày</span>
        </button>
      </div>
    </div>

    <div id="mvnp-update-box" style="display:none;"></div>

    <div class="mvnp-body-wrap">
      <div class="mvnp-main-grid">
        <div class="mvnp-top-section" id="mvnp-single-top">
          <div id="mvnp-batch-live-bar" style="display:none;"></div>
          <div id="mvnp-resume-box" style="display:none;"></div>

          <div class="mvnp-card">
            <div class="mvnp-card-title">Tổng VNPay cuối ngày</div>
            <div class="mvnp-row">
              <input
                id="mvnp-target-input"
                class="mvnp-input"
                type="text"
                inputmode="decimal"
                placeholder="VD: 2.833.025"
                autocomplete="off"
              />
              <button id="mvnp-btn-solve" class="mvnp-btn mvnp-btn-primary" type="button" style="height:36px;">Tìm phương án</button>
            </div>
          </div>

          <div id="mvnp-pinned-box" style="display:none;"></div>
          <div id="mvnp-locked-box" style="display:none;"></div>
          <div id="mvnp-status-box"></div>
          <div id="mvnp-summary-box"></div>
        </div>

        <div class="mvnp-mid-section" id="mvnp-mid-section" style="display:none;">
          <div id="mvnp-solutions-box"></div>
          <div id="mvnp-list-box"></div>
        </div>

        <div class="mvnp-batch-view" id="mvnp-batch-view" style="display:none;">
          <input type="file" id="mvnp-batch-file" accept=".xlsx,.csv,.tsv,.txt" style="display:none;" />

          <div id="mvnp-batch-stepper" class="mvnp-stepper">
            <div class="mvnp-step-item active" data-step="1"><span class="mvnp-step-num">1</span><span>Nạp dữ liệu</span></div>
            <div class="mvnp-step-line"></div>
            <div class="mvnp-step-item" data-step="2"><span class="mvnp-step-num">2</span><span>Chọn ngày</span></div>
            <div class="mvnp-step-line"></div>
            <div class="mvnp-step-item" data-step="3"><span class="mvnp-step-num">3</span><span>Tùy chọn</span></div>
          </div>

          <div class="mvnp-card">
            <div class="mvnp-card-title">
              <span>1. Nạp dữ liệu</span>
              <button type="button" id="mvnp-batch-toggle-cols" class="mvnp-link-btn" style="display:none;">Chỉnh cột</button>
            </div>
            <div class="mvnp-row" style="gap:6px;">
              <button id="mvnp-batch-btn-upload" class="mvnp-btn mvnp-btn-primary" type="button" style="flex:1;">
                ${svgIcon('mvnp-i-upload', 'sm')}
                <span>Tải Excel / CSV</span>
              </button>
              <button id="mvnp-batch-btn-paste-toggle" class="mvnp-btn mvnp-btn-secondary" type="button" style="flex:1;" title="Dán trực tiếp bảng copy từ Excel">
                ${svgIcon('mvnp-i-clip', 'sm')}
                <span>Dán từ Excel</span>
              </button>
            </div>

            <div id="mvnp-batch-paste-box" style="display:none;flex-direction:column;gap:6px;">
              <textarea id="mvnp-batch-paste-input" class="mvnp-batch-paste" placeholder="Copy các dòng từ Excel (gồm cột Ngày &amp; Mục tiêu) rồi Ctrl+V vào đây..."></textarea>
              <button id="mvnp-batch-btn-parse-paste" class="mvnp-btn mvnp-btn-primary mvnp-btn-xs" type="button">
                Phân tích dữ liệu đã dán
              </button>
            </div>

            <div id="mvnp-batch-cfg" style="display:none;flex-direction:column;gap:8px;">
              <div id="mvnp-batch-sheet-row" class="mvnp-batch-field" style="display:none;">
                <label>Trang tính (Sheet)</label>
                <select id="mvnp-batch-sheet" class="mvnp-batch-select"></select>
              </div>
              <div class="mvnp-batch-grid">
                <div class="mvnp-batch-field">
                  <label>Cột Ngày</label>
                  <select id="mvnp-batch-col-date" class="mvnp-batch-select"></select>
                </div>
                <div class="mvnp-batch-field">
                  <label>Cột Mục tiêu Chưa TT</label>
                  <select id="mvnp-batch-col-target" class="mvnp-batch-select"></select>
                </div>
                <div class="mvnp-batch-field">
                  <label>Cột ghi chú &quot;ok&quot; (bỏ qua)</label>
                  <select id="mvnp-batch-col-status" class="mvnp-batch-select"></select>
                </div>
                <div class="mvnp-batch-field">
                  <label>Định dạng ngày chữ</label>
                  <select id="mvnp-batch-date-order" class="mvnp-batch-select">
                    <option value="MDY">M/D/YYYY (Mỹ - 7/13/2026)</option>
                    <option value="DMY">D/M/YYYY (Việt - 13/07/2026)</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div id="mvnp-batch-status"></div>

          <div id="mvnp-batch-queue-wrap" class="mvnp-card" style="display:none;">
            <div class="mvnp-batch-toolbar">
              <span id="mvnp-batch-count-lbl"><strong>0 ngày</strong></span>
              <div class="mvnp-row" style="gap:4px;">
                <button type="button" id="mvnp-batch-sel-pending" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs">Chưa OK</button>
                <button type="button" id="mvnp-batch-sel-all" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs">Tất cả</button>
                <button type="button" id="mvnp-batch-sel-none" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs">Bỏ chọn</button>
                <button type="button" id="mvnp-batch-clear" class="mvnp-icon-btn" style="width:24px;height:24px;color:#dc2626;" title="Xóa toàn bộ dữ liệu danh sách đã lưu">
                  ${svgIcon('mvnp-i-trash', 'sm')}
                </button>
              </div>
            </div>
            <div class="mvnp-batch-range-bar">
              <select id="mvnp-batch-month" class="mvnp-batch-select" style="width:94px;" title="Chọn nhanh theo tháng">
                <option value="">Tháng...</option>
              </select>
              <input id="mvnp-batch-from" class="mvnp-batch-date-input" type="text" placeholder="Từ DD/MM" title="Ví dụ: 14/07 hoặc 14/07/2026" />
              <span style="color:#64748b;font-size:11px;">→</span>
              <input id="mvnp-batch-to" class="mvnp-batch-date-input" type="text" placeholder="Đến DD/MM" title="Ví dụ: 31/07 hoặc 31/07/2026" />
              <button type="button" id="mvnp-batch-sel-range" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" title="Chỉ chọn các ngày trong khoảng Từ → Đến">Chọn</button>
              <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:#334155;cursor:pointer;" title="Bỏ qua ngày đã ghi ok hoặc đã khớp">
                <input id="mvnp-batch-skip-ok" type="checkbox" checked />
                <span>Trừ &quot;ok&quot;</span>
              </label>
            </div>
            <div class="mvnp-batch-hint">Mẹo: Chọn Tháng / Từ–Đến, hoặc giữ <strong>Shift + Click</strong> để chọn cả đoạn.</div>
            <div id="mvnp-batch-list" class="mvnp-batch-list"></div>
          </div>

          <div id="mvnp-batch-run-opts" class="mvnp-card">
            <div class="mvnp-card-title">3. Tùy chọn chạy</div>
            <div class="mvnp-row-between">
              <span style="font-size:12.5px;">Lệch cho phép ≤</span>
              <div class="mvnp-row" style="gap:4px;">
                <input id="mvnp-batch-tol" class="mvnp-input-small" type="number" min="0" step="100" value="0" />
                <span style="font-size:12px;color:#64748b;">đ</span>
              </div>
            </div>
            <label class="mvnp-switch-wrap">
              <input id="mvnp-batch-check-only" class="mvnp-switch-input" type="checkbox" />
              <span class="mvnp-switch"></span>
              <span>Chỉ đối chiếu (không sửa phiếu)</span>
            </label>
            <label class="mvnp-switch-wrap">
              <input id="mvnp-batch-auto-view" class="mvnp-switch-input" type="checkbox" checked />
              <span class="mvnp-switch"></span>
              <span>Tự mở tab Một ngày để theo dõi</span>
            </label>
          </div>
        </div>
      </div>

    <!-- Sticky Bottom Dock -->
    <div class="mvnp-dock-section" id="mvnp-dock-section" style="display:none;">
      <div class="mvnp-options" id="mvnp-auto-controls" style="display:none;">
        <div class="mvnp-row-between">
          <label class="mvnp-switch-wrap">
            <input id="mvnp-autosave" class="mvnp-switch-input" type="checkbox" />
            <span class="mvnp-switch"></span>
            <span>Tự Cất &amp; Ghi sổ</span>
          </label>
          <div class="mvnp-row" style="gap:6px;">
            <button id="mvnp-btn-run-all" class="mvnp-btn mvnp-btn-warning" type="button">
              Điền thử phiếu đầu (An toàn)
            </button>
            <button id="mvnp-btn-stop" class="mvnp-btn mvnp-btn-danger" type="button" disabled title="Dừng (ESC)">
              Dừng
            </button>
          </div>
        </div>
      </div>

      <div id="mvnp-batch-actions" class="mvnp-batch-actions" style="display:none;">
        <div class="mvnp-row-between">
          <button id="mvnp-batch-btn-export" class="mvnp-btn mvnp-btn-info mvnp-btn-xs" type="button" style="display:none;height:32px;">
            Xuất báo cáo
          </button>
          <div id="mvnp-batch-run-group" class="mvnp-row" style="gap:6px;margin-left:auto;">
            <button id="mvnp-batch-btn-run" class="mvnp-btn mvnp-btn-warning" type="button">
              Chạy 0 ngày
            </button>
            <button id="mvnp-batch-btn-stop" class="mvnp-btn mvnp-btn-danger" type="button" disabled title="Dừng (ESC)">
              Dừng
            </button>
          </div>
        </div>
      </div>

      <div id="mvnp-log-wrap" class="mvnp-log-bar" style="display:none;">
        <div class="mvnp-log-head">
          <button id="mvnp-log-toggle" class="mvnp-log-toggle" type="button">
            ${svgIcon('mvnp-i-term', 'sm')}
            <span id="mvnp-log-title">Nhật ký (0)</span>
            ${svgIcon('mvnp-i-chev', 'sm mvnp-chev')}
          </button>
          <div class="mvnp-row" style="gap:4px;">
            <button id="mvnp-btn-copy-log" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" type="button" title="Copy toàn bộ nội dung Nhật ký vào Clipboard">Copy</button>
            <button id="mvnp-btn-clear-log" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" type="button" title="Xóa lịch sử Nhật ký đã lưu">Xóa</button>
          </div>
        </div>
        <div id="mvnp-log-box" class="mvnp-log" style="display:none;"></div>
      </div>
    </div>

    <!-- Overlay Drawer: Cài đặt (covers body + dock) -->
    <div class="mvnp-drawer" id="mvnp-settings-drawer" inert>
      <div class="mvnp-drawer-head">
        <span>Cài đặt</span>
        <button type="button" class="mvnp-icon-btn" id="mvnp-btn-close-settings" title="Đóng">${svgIcon('mvnp-i-close')}</button>
      </div>
      <div class="mvnp-drawer-body">
        <div class="mvnp-card">
          <div class="mvnp-card-title">Đối chiếu</div>
          <div class="mvnp-row-between">
            <span>Tối đa ô chuyển</span>
            <input id="mvnp-max-changes" class="mvnp-input-small" type="number" min="1" max="20" value="10" />
          </div>
          <div class="mvnp-row-between">
            <span>TK công nợ mặc định</span>
            <input id="mvnp-debt-acc" class="mvnp-input-small" type="text" value="1388" />
          </div>
        </div>

        <div class="mvnp-card">
          <div class="mvnp-card-title">Gửi lỗi ẩn danh</div>
          <label class="mvnp-switch-wrap">
            <input id="mvnp-tel-enabled" class="mvnp-switch-input" type="checkbox" checked />
            <span class="mvnp-switch"></span>
            <span>Tự gửi lỗi &amp; tóm tắt lần chạy (ẩn danh)</span>
          </label>
          <div style="font-size:11.5px;color:#64748b;">Trạng thái: <strong id="mvnp-tel-status">Đang kiểm tra...</strong></div>
        </div>

        <div class="mvnp-card">
          <div class="mvnp-card-title">Công cụ hỗ trợ</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <button id="mvnp-btn-clear-hl" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" type="button" style="height:30px;">Xóa màu bảng</button>
            <button id="mvnp-btn-copy-res" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" type="button" style="height:30px;">Copy kết quả</button>
            <button id="mvnp-btn-record" class="mvnp-btn mvnp-btn-rec mvnp-btn-xs" type="button" style="height:30px;" title="Ghi lại các bước thao tác tay trên MISA (ẩn danh) để tinh chỉnh tool">Record thao tác</button>
            <button id="mvnp-btn-debug-dom" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" type="button" style="height:30px;" title="Copy cấu trúc nút/bảng hiện tại trên màn hình MISA">Copy DOM</button>
          </div>
        </div>

        <div class="mvnp-card">
          <div class="mvnp-card-title">Giao diện</div>
          <div class="mvnp-row-between">
            <span>Vị trí bảng</span>
            <select id="mvnp-dock-side" class="mvnp-batch-select" style="width:140px;">
              <option value="right">Bên phải (mặc định)</option>
              <option value="left">Bên trái</option>
            </select>
          </div>
          <label class="mvnp-switch-wrap">
            <input id="mvnp-push-page" class="mvnp-switch-input" type="checkbox" />
            <span class="mvnp-switch"></span>
            <span>Đẩy trang MISA sang bên (tránh che bảng)</span>
          </label>
        </div>

        <div class="mvnp-card">
          <div class="mvnp-card-title">Phiên bản</div>
          <div class="mvnp-row-between">
            <span>MISA VNPay Auto <strong>v${esc(EXT_VERSION)}</strong></span>
            <button id="mvnp-btn-check-upd" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" type="button">Kiểm tra cập nhật</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Overlay Drawer: Lịch sử (covers body + dock) -->
    <div class="mvnp-drawer" id="mvnp-history-drawer" inert>
      <div class="mvnp-drawer-head">
        <span>Lịch sử đã lưu</span>
        <button type="button" class="mvnp-icon-btn" id="mvnp-btn-close-history" title="Đóng">${svgIcon('mvnp-i-close')}</button>
      </div>
      <div id="mvnp-history-body" class="mvnp-drawer-body"></div>
    </div>
  `;

  document.body.appendChild(launcher);
  document.body.appendChild(panel);

  // DOM refs
  const elTabSingle = panel.querySelector('#mvnp-tab-single');
  const elTabBatch = panel.querySelector('#mvnp-tab-batch');
  const elSingleTop = panel.querySelector('#mvnp-single-top');
  const elBatchView = panel.querySelector('#mvnp-batch-view');
  const elBatchFile = panel.querySelector('#mvnp-batch-file');
  const elBatchBtnUpload = panel.querySelector('#mvnp-batch-btn-upload');
  const elBatchBtnPasteToggle = panel.querySelector('#mvnp-batch-btn-paste-toggle');
  const elBatchPasteBox = panel.querySelector('#mvnp-batch-paste-box');
  const elBatchPasteInput = panel.querySelector('#mvnp-batch-paste-input');
  const elBatchBtnParsePaste = panel.querySelector('#mvnp-batch-btn-parse-paste');
  const elBatchStatus = panel.querySelector('#mvnp-batch-status');
  const elBatchCfg = panel.querySelector('#mvnp-batch-cfg');
  const elBatchSheetRow = panel.querySelector('#mvnp-batch-sheet-row');
  const elBatchSheet = panel.querySelector('#mvnp-batch-sheet');
  const elBatchColDate = panel.querySelector('#mvnp-batch-col-date');
  const elBatchColTarget = panel.querySelector('#mvnp-batch-col-target');
  const elBatchColStatus = panel.querySelector('#mvnp-batch-col-status');
  const elBatchDateOrder = panel.querySelector('#mvnp-batch-date-order');
  const elBatchTol = panel.querySelector('#mvnp-batch-tol');
  const elBatchCheckOnly = panel.querySelector('#mvnp-batch-check-only');
  const elBatchAutoView = panel.querySelector('#mvnp-batch-auto-view');
  const elBatchLiveBar = panel.querySelector('#mvnp-batch-live-bar');
  const elBatchQueueWrap = panel.querySelector('#mvnp-batch-queue-wrap');
  const elBatchCountLbl = panel.querySelector('#mvnp-batch-count-lbl');
  const elBatchSelPending = panel.querySelector('#mvnp-batch-sel-pending');
  const elBatchSelAll = panel.querySelector('#mvnp-batch-sel-all');
  const elBatchSelNone = panel.querySelector('#mvnp-batch-sel-none');
  const elBatchClear = panel.querySelector('#mvnp-batch-clear');
  const elBatchMonth = panel.querySelector('#mvnp-batch-month');
  const elBatchFrom = panel.querySelector('#mvnp-batch-from');
  const elBatchTo = panel.querySelector('#mvnp-batch-to');
  const elBatchSelRange = panel.querySelector('#mvnp-batch-sel-range');
  const elBatchSkipOk = panel.querySelector('#mvnp-batch-skip-ok');
  const elBatchList = panel.querySelector('#mvnp-batch-list');
  const elBatchActions = panel.querySelector('#mvnp-batch-actions');
  const elBatchRunGroup = panel.querySelector('#mvnp-batch-run-group');
  const elBatchBtnRun = panel.querySelector('#mvnp-batch-btn-run');
  const elBatchBtnStop = panel.querySelector('#mvnp-batch-btn-stop');
  const elBatchBtnExport = panel.querySelector('#mvnp-batch-btn-export');

  const elTarget = panel.querySelector('#mvnp-target-input');
  const elBtnHistory = panel.querySelector('#mvnp-btn-history');
  const elHistCount = panel.querySelector('#mvnp-hist-count');
  const elHistoryDrawer = panel.querySelector('#mvnp-history-drawer');
  const elHistoryBody = panel.querySelector('#mvnp-history-body');
  const elBtnCloseHistory = panel.querySelector('#mvnp-btn-close-history');
  const elUpdateBox = panel.querySelector('#mvnp-update-box');
  const elPinnedBox = panel.querySelector('#mvnp-pinned-box');
  const elLockedBox = panel.querySelector('#mvnp-locked-box');
  const elSettingsDrawer = panel.querySelector('#mvnp-settings-drawer');
  const elBtnCloseSettings = panel.querySelector('#mvnp-btn-close-settings');
  const elBtnSettings = panel.querySelector('#mvnp-btn-settings');
  const elBtnExpand = panel.querySelector('#mvnp-btn-expand');
  const elMaxChanges = panel.querySelector('#mvnp-max-changes');
  const elDebtAcc = panel.querySelector('#mvnp-debt-acc');
  const elTelEnabled = panel.querySelector('#mvnp-tel-enabled');
  const elTelStatus = panel.querySelector('#mvnp-tel-status');
  const elBtnCheckUpd = panel.querySelector('#mvnp-btn-check-upd');
  const elDockSide = panel.querySelector('#mvnp-dock-side');
  const elPushPage = panel.querySelector('#mvnp-push-page');
  const elBatchToggleCols = panel.querySelector('#mvnp-batch-toggle-cols');
  const elBatchStepper = panel.querySelector('#mvnp-batch-stepper');
  const elBtnSolve = panel.querySelector('#mvnp-btn-solve');
  const elStatus = panel.querySelector('#mvnp-status-box');
  const elResume = panel.querySelector('#mvnp-resume-box');
  const elSummary = panel.querySelector('#mvnp-summary-box');
  const elMidSection = panel.querySelector('#mvnp-mid-section');
  const elSolutions = panel.querySelector('#mvnp-solutions-box');
  const elList = panel.querySelector('#mvnp-list-box');
  const elDockSection = panel.querySelector('#mvnp-dock-section');
  const elAutoControls = panel.querySelector('#mvnp-auto-controls');
  const elAutoSave = panel.querySelector('#mvnp-autosave');
  const elBtnRunAll = panel.querySelector('#mvnp-btn-run-all');
  const elBtnStop = panel.querySelector('#mvnp-btn-stop');
  const elLogWrap = panel.querySelector('#mvnp-log-wrap');
  const elLogToggle = panel.querySelector('#mvnp-log-toggle');
  const elLogTitle = panel.querySelector('#mvnp-log-title');
  const elLog = panel.querySelector('#mvnp-log-box');
  const elBtnClearHl = panel.querySelector('#mvnp-btn-clear-hl');
  const elBtnCopyRes = panel.querySelector('#mvnp-btn-copy-res');
  const elBtnRecord = panel.querySelector('#mvnp-btn-record');
  const elBtnDebugDom = panel.querySelector('#mvnp-btn-debug-dom');
  const elBtnMinimize = panel.querySelector('#mvnp-btn-minimize');

  let logExpanded = false;

  function syncSettingsBadge() {
    const acc = (elDebtAcc.value || '1388').trim() || '1388';
    elBtnSettings.title = `Cài đặt & Công cụ hỗ trợ (TK ${acc})`;
  }

  function syncDockVisibility() {
    const isBatchTab = elTabBatch.classList.contains('active');
    const hasAuto = !isBatchTab && elAutoControls.style.display !== 'none';
    const hasBatchBar =
      isBatchTab && (elBatchActions.style.display !== 'none' || elBatchBtnExport.style.display !== 'none');
    const hasLog = elLogWrap.style.display !== 'none';
    if (isBatchTab) {
      elAutoControls.style.display = 'none';
    } else {
      elBatchActions.style.display = 'none';
      elBatchBtnExport.style.display = 'none';
    }
    elDockSection.style.display = hasAuto || hasBatchBar || hasLog ? 'flex' : 'none';
  }

  function setLogExpanded(open) {
    logExpanded = Boolean(open);
    elLog.style.display = logExpanded ? 'block' : 'none';
    elLogToggle.classList.toggle('open', logExpanded);
    elLogTitle.textContent = `Nhật ký (${state.logs.length})`;
    if (logExpanded) {
      elLog.scrollTop = elLog.scrollHeight;
    }
  }

  // Restore saved preferences + date history plans
  function loadDatePlans(callback) {
    const finish = (plans) => {
      state.datePlans = plans && typeof plans === 'object' ? plans : {};
      state.datePlansLoaded = true;
      renderHistoryDrawer();
      if (callback) callback();
    };
    try {
      if (chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(
          ['mvnp_last_target', 'mvnp_debt_acc', 'mvnp_max_changes', DATE_PLANS_KEY],
          (data) => {
            if (data && data.mvnp_last_target && !elTarget.value) elTarget.value = data.mvnp_last_target;
            if (data && data.mvnp_debt_acc) elDebtAcc.value = data.mvnp_debt_acc;
            if (data && data.mvnp_max_changes) elMaxChanges.value = data.mvnp_max_changes;
            syncSettingsBadge();
            let plans = data && data[DATE_PLANS_KEY];
            if (!plans) {
              try {
                const raw = localStorage.getItem(DATE_PLANS_KEY);
                if (raw) plans = JSON.parse(raw);
              } catch (_) {}
            }
            finish(plans);
          }
        );
        return;
      }
    } catch (_) {}

    try {
      const raw = localStorage.getItem(DATE_PLANS_KEY);
      finish(raw ? JSON.parse(raw) : {});
    } catch (_) {
      finish({});
    }
  }

  function persistDatePlans(changedDateKey) {
    // Prune to newest MAX_SAVED_DATES
    const keys = Object.keys(state.datePlans);
    if (keys.length > MAX_SAVED_DATES) {
      keys.sort((a, b) => {
        const ta = (state.datePlans[a] && state.datePlans[a].savedAt) || '';
        const tb = (state.datePlans[b] && state.datePlans[b].savedAt) || '';
        return tb.localeCompare(ta);
      });
      for (let i = MAX_SAVED_DATES; i < keys.length; i++) {
        delete state.datePlans[keys[i]];
      }
    }

    try {
      localStorage.setItem(DATE_PLANS_KEY, JSON.stringify(state.datePlans));
    } catch (_) {}
    try {
      if (chrome && chrome.storage && chrome.storage.local) {
        const obj = {};
        obj[DATE_PLANS_KEY] = state.datePlans;
        chrome.storage.local.set(obj);
      }
    } catch (_) {}
    if (changedDateKey && state.datePlans[changedDateKey] && typeof syncBatchItemFromDatePlan === 'function') {
      syncBatchItemFromDatePlan(changedDateKey, state.datePlans[changedDateKey]);
    }
    renderHistoryDrawer();
  }

  function saveCurrentPlanForDate(dateKey) {
    if (!dateKey || !state.result || !state.result.ok) return;
    const sol = getActiveSolution();
    if (!sol) return;

    const doneKeys = [];
    for (const ch of sol.changes || []) {
      const k = vKey(ch.voucher);
      if (k && state.doneStatus.get(k) === 'saved') {
        doneKeys.push(k);
      }
    }

    state.datePlans[dateKey] = {
      dateKey: dateKey,
      savedAt: new Date().toISOString(),
      target: state.result.target,
      targetRaw: elTarget.value.trim() || solver.formatMoneyVND(state.result.target),
      debtAccount: elDebtAcc.value.trim() || '1388',
      maxChanges: Number(elMaxChanges.value) || 10,
      validCount: state.result.validCount || 0,
      sumUnpaid: state.result.sumUnpaid || 0,
      initialNeed: state.result.initialNeed || 0,
      finalSum: sol.finalSum || 0,
      diff: sol.diff || 0,
      foundExact: Boolean(state.result.foundExact),
      keptUnpaidRefs: (sol.keptUnpaid || []).map((v) => vKey(v)).filter(Boolean),
      changes: (sol.changes || []).map((ch) => ({
        key: vKey(ch.voucher),
        refNo: ch.voucher.refNo || '',
        invNo: ch.voucher.invNo || '',
        amount: ch.amount,
        pageNumber: ch.voucher.pageNumber || 1,
        direction: ch.direction,
        needsAccount1388: Boolean(ch.needsAccount1388),
        shortLabel:
          ch.shortLabel ||
          (ch.direction === 'UNPAID_TO_PAID' ? 'Chưa TT → Đã TT' : 'Đã TT → Chưa TT (TK 1388)')
      })),
      doneRefs: doneKeys,
      lockedRefs: Array.from(state.lockedRefs.values())
    };

    persistDatePlans(dateKey);
  }

  function renderLockedBar() {
    if (!state.lockedRefs || state.lockedRefs.size === 0) {
      elLockedBox.style.display = 'none';
      elLockedBox.innerHTML = '';
      return;
    }
    const items = Array.from(state.lockedRefs.values());
    elLockedBox.style.display = 'block';
    elLockedBox.innerHTML = `
      <div class="mvnp-locked-bar">
        <span style="font-weight:700;">🔒 Đã loại (không sửa):</span>
        ${items
          .map((it) => {
            const k = it.key || vKey(it);
            const lbl = it.label || vLabel(it);
            return `
              <span class="mvnp-locked-chip" title="${esc(it.reason || 'Không thể sửa')}">
                ${esc(lbl)}
                <button type="button" class="mvnp-unlock-btn" data-key="${esc(k)}" title="Bỏ khóa ${esc(lbl)}">✕</button>
              </span>
            `;
          })
          .join('')}
      </div>
    `;

    elLockedBox.querySelectorAll('.mvnp-unlock-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const k = btn.getAttribute('data-key');
        if (!k) return;
        const prev = state.lockedRefs.get(k);
        state.lockedRefs.delete(k);
        if (state.activeDateKey && state.datePlans[state.activeDateKey]) {
          saveCurrentPlanForDate(state.activeDateKey);
        }
        renderLockedBar();
        addLog(`🔓 Đã bỏ khóa ${(prev && prev.label) || k}. Đang tìm lại phương án...`);
        await resolveAlternativeFromCurrentState(null);
      });
    });
  }

  function normalizeLockedEntry(target, reason) {
    if (typeof target === 'string') {
      const k = vKey(target);
      const isInv = k.startsWith('INV:');
      const invNo = isInv ? k.slice(4) : '';
      const refNo = !isInv && k.startsWith('REF:') ? k.slice(4) : '';
      return {
        key: k,
        invNo: invNo,
        refNo: refNo,
        label: invNo ? `HĐ ${invNo}` : refNo || target,
        reason: reason || 'Không thể bỏ ghi (chứng từ liên quan)'
      };
    }
    const k = vKey(target);
    const invNo = (target && target.invNo) || '';
    const refNo = (target && target.refNo) || '';
    const label = (target && target.displayLabel) || (invNo ? `HĐ ${invNo}` : refNo || k);
    return {
      key: k,
      invNo: invNo,
      refNo: refNo,
      label: label,
      reason: reason || (target && target.reason) || 'Không thể bỏ ghi (chứng từ liên quan)'
    };
  }

  /**
   * Exclude an un-editable/locked voucher (keyed by Số hóa đơn first)
   * and immediately find an alternative reconciliation plan without touching it!
   */
  async function lockVoucherAndFindAlternative(targetVoucher, reason) {
    const entry = normalizeLockedEntry(targetVoucher, reason);
    if (!entry.key) return;
    state.lockedRefs.set(entry.key, entry);
    state.selectedRefs.delete(entry.key);
    renderLockedBar();

    const notice = { key: entry.key, label: entry.label, reason: entry.reason };
    await resolveAlternativeFromCurrentState(notice);
  }

  async function resolveAlternativeFromCurrentState(lockedNotice) {
    const onListPage = Boolean(
      reader.findVoucherTable() &&
        (!editor.findVoucherDetailContainer || !editor.findVoucherDetailContainer())
    );

    if (onListPage) {
      await handleSolve(true, { lockedNotice: lockedNotice });
      return;
    }

    // Fallback when still viewing a voucher detail: re-solve immediately from cached vouchers in memory!
    const rawTarget = elTarget.value.trim();
    const target = solver.parseMoneyVND(rawTarget);
    if (Array.isArray(state.vouchers) && state.vouchers.length > 0 && Number.isFinite(target) && target >= 0) {
      const adjustedVouchers = state.vouchers.map((v) => {
        const copy = Object.assign({}, v);
        const k = vKey(v);
        if (state.doneStatus.get(k) === 'saved') {
          const prevPlan = state.activeDateKey && state.datePlans[state.activeDateKey];
          const plannedItem = prevPlan && (prevPlan.changes || []).find((c) => vKey(c) === k);
          if (plannedItem) {
            copy.isUnpaid = plannedItem.direction === 'PAID_TO_UNPAID';
            copy.statusType = copy.isUnpaid ? 'unpaid' : 'paid';
          }
        }
        return copy;
      });

      const savedAlreadyKeys = [];
      for (const [k, st] of state.doneStatus.entries()) {
        if (st === 'saved') savedAlreadyKeys.push(k);
      }
      const maxChanges = Math.max(1, Math.min(20, Number(elMaxChanges.value) || 10));
      const solveRes = solver.solveReconciliation(adjustedVouchers, target, {
        maxChanges: maxChanges,
        timeLimitMs: 5000,
        maxSolutions: 5,
        excludedRefs: Array.from(new Set([...Array.from(state.lockedRefs.keys()), ...savedAlreadyKeys]))
      });

      state.doneStatus.clear();
      state.result = solveRes;
      state.solutionIndex = 0;
      state.usingSavedPlan = false;

      if (solveRes.ok) {
        syncSelectionFromSolution();
        if (state.activeDateKey) saveCurrentPlanForDate(state.activeDateKey);
        renderResult();
        if (solveRes.foundExact && solveRes.solutions[0] && solveRes.solutions[0].changeCount === 0) {
        if (telemetry && typeof telemetry.reportRun === 'function') {
          telemetry.reportRun('single_done', 'OK', {
            message: 'Đã khớp sẵn 100%',
            validCount: solveRes.validCount || 0,
            changeCount: 0
          });
        }
      }

      if (lockedNotice) {
          const sol = getActiveSolution();
          setStatus(
            'warn',
            `🔒 <strong>${esc(lockedNotice.label)}</strong> không thể sửa (${esc(lockedNotice.reason)}). Đã tự loại và tìm ra phương án thay thế mới (${sol ? sol.changeCount : 0} phiếu, lệch ${sol ? esc(solver.formatMoneyVND(sol.diff)) : '0'})!`
          );
        }
        return;
      }
    }

    if (state.activeDateKey && state.datePlans[state.activeDateKey]) {
      saveCurrentPlanForDate(state.activeDateKey);
    }
    if (lockedNotice) {
      setStatus(
        'warn',
        `🔒 Đã loại <strong>${esc(lockedNotice.label)}</strong> (${esc(lockedNotice.reason)}). Hãy đóng phiếu về danh sách rồi bấm <strong>Tìm ngay</strong> để tìm phương án thay thế không đụng tới ${esc(lockedNotice.label)}!`
      );
    }
  }

  function deleteDatePlan(dateKey) {
    if (!dateKey || !state.datePlans[dateKey]) return;
    delete state.datePlans[dateKey];
    if (state.activeDateKey === dateKey) {
      state.usingSavedPlan = false;
    }
    persistDatePlans();
    renderPinnedBar();
  }

  function isVoucherMatchingPlanDone(liveVoucher, direction) {
    if (!liveVoucher) return false;
    if (direction === 'UNPAID_TO_PAID') {
      return !liveVoucher.isUnpaid && liveVoucher.statusType === 'paid';
    }
    if (direction === 'PAID_TO_UNPAID') {
      return liveVoucher.isUnpaid && liveVoucher.statusType === 'unpaid';
    }
    return false;
  }

  /**
   * Restore a saved date plan into panel state and re-verify against live MISA rows
   * by Số hóa đơn (invNo) FIRST — immune to MISA renumbering Số chứng từ!
   */
  function applySavedPlan(plan, liveVouchers, isFullScan, readMeta) {
    if (!plan) return { doneCount: 0, pendingCount: 0, totalCount: 0 };

    const liveByKey = new Map();
    const liveByRef = new Map();
    for (const v of liveVouchers || []) {
      const k = vKey(v);
      if (k) liveByKey.set(k, v);
      if (v && v.refNo) liveByRef.set(String(v.refNo).trim().toUpperCase(), v);
    }

    const savedDoneSet = new Set();
    for (const r of plan.doneRefs || []) {
      const k = vKey(r);
      if (k) savedDoneSet.add(k);
      savedDoneSet.add(String(r || '').trim().toUpperCase());
    }

    state.doneStatus.clear();
    state.selectedRefs.clear();
    state.lockedRefs.clear();
    for (const lk of plan.lockedRefs || []) {
      const entry = normalizeLockedEntry(lk, lk && lk.reason);
      if (entry.key) state.lockedRefs.set(entry.key, entry);
    }

    const changes = [];
    let pendingPaidToUnpaid = false;
    let pendingDelta = 0;
    let doneCount = 0;
    let missingCount = 0;

    for (let i = 0; i < (plan.changes || []).length; i++) {
      const item = plan.changes[i];
      const itemKey = vKey(item);
      const itemRefUpper = String(item.refNo || '').trim().toUpperCase();
      // Match live row by Số hóa đơn (itemKey) FIRST, fallback to refNo only if older plan had no invNo
      const live = liveByKey.get(itemKey) || (!item.invNo && itemRefUpper ? liveByRef.get(itemRefUpper) : null);

      const voucherObj = live
        ? Object.assign({}, live, { key: vKey(live) })
        : {
            key: itemKey,
            refNo: item.refNo || '',
            invNo: item.invNo || '',
            amount: item.amount,
            pageNumber: item.pageNumber || 1,
            isUnpaid: item.direction === 'UNPAID_TO_PAID',
            statusType: item.direction === 'UNPAID_TO_PAID' ? 'unpaid' : 'paid',
            statusText: item.direction === 'UNPAID_TO_PAID' ? 'Chưa thanh toán' : 'Đã thanh toán'
          };

      const finalKey = vKey(voucherObj);
      if (live) {
        item.key = finalKey;
        item.invNo = voucherObj.invNo || item.invNo || '';
        item.refNo = voucherObj.refNo || item.refNo || '';
      }
      let isDone = false;
      if (live) {
        isDone = isVoucherMatchingPlanDone(live, item.direction);
      } else if (isFullScan) {
        missingCount++;
        isDone = savedDoneSet.has(finalKey) || savedDoneSet.has(itemRefUpper);
      } else {
        isDone = savedDoneSet.has(finalKey) || savedDoneSet.has(itemRefUpper);
      }

      if (isDone) {
        doneCount++;
        state.doneStatus.set(finalKey, 'saved');
      } else {
        state.selectedRefs.add(finalKey);
        if (item.direction === 'PAID_TO_UNPAID') {
          pendingPaidToUnpaid = true;
          pendingDelta += Number(item.amount) || 0;
        } else {
          pendingDelta -= Number(item.amount) || 0;
        }
      }

      changes.push({
        voucher: voucherObj,
        direction: item.direction,
        amount: voucherObj.amount || item.amount,
        needsAccount1388: item.direction === 'PAID_TO_UNPAID',
        shortLabel:
          item.shortLabel ||
          (item.direction === 'UNPAID_TO_PAID' ? 'Chưa TT → Đã TT' : 'Đã TT → Chưa TT (TK 1388)'),
        originalIndex: i,
        duplicatePeers: []
      });
    }

    // Compute live summary metrics if we have a full scan
    let sumUnpaid = plan.sumUnpaid || 0;
    let validCount = plan.validCount || 0;
    let initialNeed = plan.initialNeed || 0;
    let finalSum = plan.finalSum || 0;
    let diff = plan.diff || 0;
    let keptUnpaid = (plan.keptUnpaidRefs || []).map((r) => {
      const k = vKey(r);
      return k.startsWith('INV:') ? { key: k, invNo: k.slice(4), refNo: '' } : { key: k, invNo: '', refNo: r };
    });

    if (isFullScan && Array.isArray(liveVouchers) && liveVouchers.length > 0) {
      let liveUnpaidSum = 0;
      let liveValid = 0;
      const changeKeySet = new Set(changes.map((c) => vKey(c.voucher)));
      const liveKept = [];
      for (const v of liveVouchers) {
        if (v.statusType !== 'unpaid' && v.statusType !== 'paid') continue;
        liveValid++;
        if (v.isUnpaid) {
          liveUnpaidSum += v.amount;
          if (!changeKeySet.has(vKey(v))) {
            liveKept.push(v);
          }
        }
      }
      sumUnpaid = liveUnpaidSum;
      validCount = liveValid;
      initialNeed = plan.target - liveUnpaidSum;
      finalSum = liveUnpaidSum + pendingDelta;
      diff = plan.target - finalSum;
      keptUnpaid = liveKept;
    }

    elTarget.value = plan.targetRaw || solver.formatMoneyVND(plan.target);
    if (plan.debtAccount) {
      elDebtAcc.value = plan.debtAccount;
      syncSettingsBadge();
    }

    state.activeDateKey = plan.dateKey;
    state.usingSavedPlan = true;
    state.readMeta = readMeta || state.readMeta;
    state.solutionIndex = 0;
    state.result = {
      ok: true,
      target: plan.target,
      validCount: validCount,
      sumUnpaid: sumUnpaid,
      initialNeed: initialNeed,
      foundExact: Math.abs(diff) === 0,
      timedOut: false,
      elapsedMs: 0,
      skipped: [],
      fromSavedPlan: true,
      isFullScan: Boolean(isFullScan),
      missingCount: missingCount,
      solutions: [
        {
          changes: changes,
          keptUnpaid: keptUnpaid,
          changeCount: changes.length,
          finalSum: finalSum,
          diff: diff,
          hasPaidToUnpaid: pendingPaidToUnpaid || changes.some((c) => c.direction === 'PAID_TO_UNPAID')
        }
      ]
    };

    // Update persisted doneRefs (canonical keys) & fresh refNos in storage
    plan.doneRefs = changes.filter((c) => state.doneStatus.get(vKey(c.voucher)) === 'saved').map((c) => vKey(c.voucher));
    persistDatePlans(plan.dateKey);
    renderResult();

    return {
      doneCount: doneCount,
      pendingCount: changes.length - doneCount,
      totalCount: changes.length
    };
  }

  function renderPinnedBar() {
    const dk = state.activeDateKey;
    if (!dk || !state.result || !state.result.ok) {
      elPinnedBox.style.display = 'none';
      elPinnedBox.innerHTML = '';
      return;
    }
    const sol = getActiveSolution();
    const total = (sol && sol.changes && sol.changes.length) || 0;
    let done = 0;
    if (sol && sol.changes) {
      for (const ch of sol.changes) {
        if (state.doneStatus.get(vKey(ch.voucher)) === 'saved') done++;
      }
    }
    const pending = Math.max(0, total - done);
    const hasSaved = Boolean(state.datePlans[dk]);
    const progressTxt =
      total === 0
        ? 'Đã khớp 0 phiếu'
        : pending === 0
          ? `✅ Xong ${done}/${total}`
          : `Xong ${done}/${total} • còn ${pending}`;

    elPinnedBox.style.display = 'block';
    elPinnedBox.innerHTML = `
      <div class="mvnp-pinned-bar">
        <span><strong>📌 Ngày ${esc(dk)}</strong> • ${esc(progressTxt)}</span>
        <button
          id="mvnp-btn-reset-date"
          class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs"
          type="button"
          title="Xóa phương án đã lưu của ngày ${esc(dk)} và chạy thuật toán tìm lại từ đầu"
        >
          🗑 ${hasSaved ? 'Xóa & Tìm mới' : 'Tìm mới'}
        </button>
      </div>
    `;

    const btnReset = elPinnedBox.querySelector('#mvnp-btn-reset-date');
    if (btnReset) {
      btnReset.addEventListener('click', async () => {
        deleteDatePlan(dk);
        addLog(`🗑 Đã xóa phương án lưu ngày ${dk} — đang tìm phương án mới...`);
        await handleSolve(true);
      });
    }
  }

  function renderHistoryDrawer() {
    const keys = Object.keys(state.datePlans).sort((a, b) => {
      const ta = (state.datePlans[a] && state.datePlans[a].savedAt) || '';
      const tb = (state.datePlans[b] && state.datePlans[b].savedAt) || '';
      return tb.localeCompare(ta);
    });

    if (elHistCount) elHistCount.textContent = String(keys.length);
    if (!elHistoryBody) return;

    if (keys.length === 0) {
      elHistoryBody.innerHTML =
        '<div style="font-size:12px;color:#64748b;text-align:center;padding:12px;">Chưa có ngày nào được lưu. Bấm "Tìm phương án" để tự lưu theo ngày.</div>';
      return;
    }

    elHistoryBody.innerHTML = `
      <div class="mvnp-row-between" style="font-size:11.5px;color:#475569;font-weight:600;">
        <span>Phương án đã lưu (${keys.length} ngày)</span>
        <button id="mvnp-btn-clear-all-hist" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" type="button">
          Xóa hết
        </button>
      </div>
      ${keys
        .map((dk) => {
          const p = state.datePlans[dk];
          const total = (p.changes && p.changes.length) || 0;
          const done = (p.doneRefs && p.doneRefs.length) || 0;
          const isActive = state.activeDateKey === dk;
          return `
            <div class="mvnp-history-item ${isActive ? 'active' : ''}">
              <div style="min-width:0;">
                <div><strong>${esc(dk)}</strong> · <span class="mvnp-num">${esc(solver.formatMoneyVND(p.target))}</span></div>
                <div style="font-size:11px;color:#64748b;">
                  ${total === 0 ? 'Khớp sẵn' : `Đã xong ${done}/${total} phiếu`}
                </div>
              </div>
              <div class="mvnp-row" style="gap:4px;">
                <button type="button" class="mvnp-btn mvnp-btn-primary mvnp-btn-xs mvnp-hist-load" data-dk="${esc(dk)}">Mở lại</button>
                <button type="button" class="mvnp-icon-btn mvnp-hist-del" data-dk="${esc(dk)}" title="Xóa lịch sử ngày này" style="width:24px;height:24px;color:#dc2626;">${svgIcon('mvnp-i-trash', 'sm')}</button>
              </div>
            </div>
          `;
        })
        .join('')}
    `;

    const clearAllBtn = elHistoryBody.querySelector('#mvnp-btn-clear-all-hist');
    if (clearAllBtn) {
      clearAllBtn.addEventListener('click', () => {
        state.datePlans = {};
        state.usingSavedPlan = false;
        persistDatePlans();
        renderPinnedBar();
        setStatus('info', '🗑 Đã xóa toàn bộ lịch sử phương án đã lưu.');
      });
    }

    elHistoryBody.querySelectorAll('.mvnp-hist-load').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dk = btn.getAttribute('data-dk');
        const plan = state.datePlans[dk];
        if (!plan) return;
        const peek = reader.peekVisibleTable ? reader.peekVisibleTable() : { ok: false, visibleRows: [] };
        const liveRows = peek.ok && peek.dateKey === dk ? peek.visibleRows : [];
        const stats = applySavedPlan(plan, liveRows, false, null);
        elHistoryDrawer.classList.remove('open');
        elBtnHistory.classList.remove('active');
        setStatus(
          'info',
          `📌 Đã nạp phương án ngày <strong>${esc(dk)}</strong> (${stats.doneCount}/${stats.totalCount} xong, còn ${stats.pendingCount} phiếu). Bấm <strong>Tìm phương án</strong> khi đang lọc ngày ${esc(dk)} để đối chiếu đủ toàn bảng.`
        );
      });
    });

    elHistoryBody.querySelectorAll('.mvnp-hist-del').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dk = btn.getAttribute('data-dk');
        deleteDatePlan(dk);
        setStatus('info', `🗑 Đã xóa phương án lưu ngày <strong>${esc(dk)}</strong>. Lần bấm "Tìm phương án" tới sẽ tìm lại từ đầu.`);
      });
    });
  }

  loadDatePlans();

  // Lightweight online update check against GitHub Pages version.json (cached 15m per tab)
  function compareSemver(a, b) {
    const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va !== vb) return va > vb ? 1 : -1;
    }
    return 0;
  }

  function showUpdateBannerIfNewer(meta) {
    if (meta && meta.version && compareSemver(meta.version, EXT_VERSION) > 0) {
      const url = meta.pageUrl || 'https://infoluka02.github.io/misa-vnpay-auto/';
      elUpdateBox.style.display = 'block';
      elUpdateBox.innerHTML = `
        <div class="mvnp-update-banner">
          <span>Có bản mới v${esc(meta.version)} (hiện tại v${esc(EXT_VERSION)})</span>
          <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Cập nhật ↗</a>
        </div>
      `;
      launcher.classList.add('has-update');
      launcher.title = `Có bản mới v${meta.version} — bấm để mở`;
      return true;
    }
    return false;
  }

  async function checkForOnlineUpdate(force) {
    try {
      if (!force) {
        const cachedRaw = sessionStorage.getItem(UPDATE_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached && Date.now() - cached.checkedAt < 15 * 60 * 1000) {
            showUpdateBannerIfNewer(cached.meta);
            return false;
          }
        }
      }
      const resp = await fetch(`${UPDATE_JSON_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) return false;
      const meta = await resp.json();
      sessionStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify({ checkedAt: Date.now(), meta: meta }));
      return showUpdateBannerIfNewer(meta);
    } catch (_) {
      return false;
    }
  }

  setTimeout(() => checkForOnlineUpdate(false), 2500);

  function savePrefs() {
    syncSettingsBadge();
    try {
      if (chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({
          mvnp_last_target: elTarget.value.trim(),
          mvnp_debt_acc: elDebtAcc.value.trim() || '1388',
          mvnp_max_changes: Number(elMaxChanges.value) || 10
        });
      }
    } catch (_) {}
  }

  const LOG_STORAGE_KEY = 'mvnp_log_history_v1';
  const LOG_MAX_LINES = 250;
  let logSaveTimer = null;

  function flushLogsToStorage() {
    if (logSaveTimer) {
      clearTimeout(logSaveTimer);
      logSaveTimer = null;
    }
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [LOG_STORAGE_KEY]: state.logs.slice(-LOG_MAX_LINES) });
      }
    } catch (_) {}
  }

  function scheduleLogsSave(immediate) {
    if (immediate) {
      flushLogsToStorage();
      return;
    }
    if (logSaveTimer) return;
    logSaveTimer = setTimeout(flushLogsToStorage, 600);
  }

  function addLog(msg, autoOpen) {
    const line = `[${timeStr()}] ${msg}`;
    state.logs.push(line);
    if (state.logs.length > LOG_MAX_LINES) state.logs.splice(0, state.logs.length - LOG_MAX_LINES);
    elLogWrap.style.display = 'block';
    elLog.textContent = state.logs.join('\n');
    const isErrLine = String(msg || '').includes('❌');
    if (autoOpen || isErrLine) {
      setLogExpanded(true);
    } else {
      elLogTitle.textContent = `Nhật ký (${state.logs.length})`;
      if (logExpanded) elLog.scrollTop = elLog.scrollHeight;
    }
    scheduleLogsSave(isErrLine);
    syncDockVisibility();
  }

  // Restore persisted log history so logs survive F5 / reload for debugging
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get([LOG_STORAGE_KEY], (data) => {
        const saved = data && Array.isArray(data[LOG_STORAGE_KEY]) ? data[LOG_STORAGE_KEY] : [];
        if (saved.length > 0 && state.logs.length === 0) {
          state.logs = saved.slice(-LOG_MAX_LINES);
          elLogWrap.style.display = 'block';
          elLog.textContent = state.logs.join('\n');
          elLogTitle.textContent = `Nhật ký (${state.logs.length})`;
          syncDockVisibility();
        }
      });
    }
  } catch (_) {}

  // Sync Telemetry opt-out switch & status in Settings Drawer
  function updateTelemetryUi(cfg) {
    if (elTelEnabled && cfg) elTelEnabled.checked = Boolean(cfg.enabled);
    if (elTelStatus && cfg) {
      if (!cfg.enabled) {
        elTelStatus.textContent = 'Đã tắt';
        elTelStatus.style.color = '#64748b';
      } else if (cfg.activeUrl) {
        elTelStatus.textContent = 'Đã kết nối';
        elTelStatus.style.color = '#16a34a';
      } else {
        elTelStatus.textContent = 'Chưa gắn URL (bản local)';
        elTelStatus.style.color = '#d97706';
      }
    }
  }
  if (telemetry && typeof telemetry.loadConfig === 'function') {
    telemetry.loadConfig((cfg) => {
      updateTelemetryUi(cfg);
      if (cfg && cfg.enabled && !cfg.activeUrl) {
        addLog('⚠️ Chưa có URL Google Sheet Tracking (chỉ tự gắn ở bản build GitHub) — log lỗi đang lưu cục bộ trên máy.');
      }
    });
  }
  if (elTelEnabled && telemetry && typeof telemetry.saveConfig === 'function') {
    elTelEnabled.addEventListener('change', () => {
      const cfg = telemetry.saveConfig({ enabled: Boolean(elTelEnabled.checked) });
      updateTelemetryUi(cfg);
    });
  }
  if (elBtnCheckUpd) {
    elBtnCheckUpd.addEventListener('click', async () => {
      elBtnCheckUpd.disabled = true;
      elBtnCheckUpd.textContent = 'Đang kiểm tra...';
      const hasNew = await checkForOnlineUpdate(true);
      elBtnCheckUpd.disabled = false;
      elBtnCheckUpd.textContent = hasNew ? 'Đã thấy bản mới!' : 'Đang dùng bản mới nhất';
      setTimeout(() => {
        elBtnCheckUpd.textContent = 'Kiểm tra cập nhật';
      }, 2500);
    });
  }

  function setStatus(kind, html) {
    if (!html) {
      elStatus.innerHTML = '';
      return;
    }
    elStatus.innerHTML = `<div class="mvnp-alert mvnp-alert-${kind}">${html}</div>`;
  }

  function getActiveSolution() {
    if (!state.result || !state.result.ok || !state.result.solutions.length) return null;
    return state.result.solutions[state.solutionIndex] || state.result.solutions[0];
  }

  function syncSelectionFromSolution() {
    state.selectedRefs = new Set();
    const sol = getActiveSolution();
    if (!sol) return;
    for (const ch of sol.changes) {
      const k = vKey(ch.voucher);
      if (k) state.selectedRefs.add(k);
    }
  }

  function updateRunningUi(isRunning) {
    elBtnSolve.disabled = isRunning;
    elBtnRunAll.disabled = isRunning;
    elBtnStop.disabled = !isRunning;
    panel.querySelectorAll('.mvnp-item-action-btn, #mvnp-btn-resume-now, #mvnp-btn-resume-lock').forEach((b) => {
      b.disabled = isRunning;
    });
  }

  function findPlannedChangeForIdentity(identity) {
    if (!identity) return null;
    const k = typeof identity === 'string' ? vKey(identity) : identity.key || vKey(identity);
    const refUpper =
      typeof identity === 'object' && identity.refNo ? String(identity.refNo).trim().toUpperCase() : '';
    const sol = getActiveSolution();
    if (sol && Array.isArray(sol.changes)) {
      const hitByKey = k && sol.changes.find((c) => c.voucher && vKey(c.voucher) === k);
      if (hitByKey) return hitByKey;
      if (refUpper) {
        const hitByRef = sol.changes.find(
          (c) => c.voucher && String(c.voucher.refNo || '').trim().toUpperCase() === refUpper
        );
        if (hitByRef) return hitByRef;
      }
    }
    if (k && state.savedTargets.has(k)) return state.savedTargets.get(k);
    if (refUpper) {
      for (const m of state.savedTargets.values()) {
        if (m && m.voucher && String(m.voucher.refNo || '').trim().toUpperCase() === refUpper) return m;
      }
    }
    return null;
  }

  function phaseLabel(phase) {
    if (phase === 'POSTED_VIEW') return 'Đã ghi sổ (sẽ Bỏ ghi → Sửa)';
    if (phase === 'UNPOSTED_VIEW') return 'Đã bỏ ghi (chờ Sửa / Ghi sổ)';
    if (phase === 'EDITING') return 'Đang ở chế độ Sửa';
    return 'Đang mở chứng từ';
  }

  function refreshResumeBanner(force) {
    if (panel.classList.contains('hidden')) return;
    if (batch && batch.isRunning()) return;
    const hasDetail = Boolean(editor.findVoucherDetailContainer && editor.findVoucherDetailContainer());
    if (!hasDetail) {
      if (state.resumeSignature !== 'NONE') {
        state.resumeSignature = 'NONE';
        elResume.style.display = 'none';
        elResume.innerHTML = '';
        const sol = getActiveSolution();
        if (!sol || !sol.changes || sol.changes.length === 0) {
          elAutoControls.style.display = 'none';
          syncDockVisibility();
        }
      }
      return;
    }

    const openId =
      (editor.getCurrentlyOpenIdentity && editor.getCurrentlyOpenIdentity()) || {
        invNo: '',
        refNo: (editor.getCurrentlyOpenRefNo && editor.getCurrentlyOpenRefNo()) || '',
        key: '',
        displayLabel: ''
      };
    const openDisplay = openId.displayLabel || openId.refNo || '(phiếu đang mở)';
    const openSubRef = openId.invNo && openId.refNo ? ` (${openId.refNo})` : '';
    const phase = (editor.getOpenVoucherPhase && editor.getOpenVoucherPhase()) || 'UNKNOWN';
    const planned = findPlannedChangeForIdentity(openId);
    const debtAcc = elDebtAcc.value.trim() || '1388';
    const isRunningNow = editor.isRunning();
    const dir = planned ? planned.direction : state.manualResumeDir;
    const sig = `${openId.key || openDisplay}|${openId.refNo}|${phase}|${planned ? 'P' : 'M'}|${dir}|${debtAcc}|${isRunningNow ? 1 : 0}`;

    const sol = getActiveSolution();
    const hasList = Boolean(sol && sol.changes && sol.changes.length > 0);
    elAutoControls.style.display = 'flex';
    elBtnRunAll.style.display = hasList ? '' : 'none';
    syncDockVisibility();

    if (!force && sig === state.resumeSignature) return;
    state.resumeSignature = sig;

    const dirBadgeHtml = planned
      ? planned.direction === 'UNPAID_TO_PAID'
        ? '<span class="mvnp-tag mvnp-tag-pink">💵 Chưa TT → Đã TT (Tiền mặt)</span>'
        : `<span class="mvnp-tag mvnp-tag-green">🔷 Đã TT → Chưa TT | TK ${esc(debtAcc)}</span>`
      : `<select id="mvnp-resume-dir" style="font-size:11.5px;padding:3px 6px;border-radius:6px;border:1px solid #94a3b8;background:#fff;">
           <option value="UNPAID_TO_PAID" ${state.manualResumeDir === 'UNPAID_TO_PAID' ? 'selected' : ''}>💵 Chưa TT → Đã TT (Tiền mặt)</option>
           <option value="PAID_TO_UNPAID" ${state.manualResumeDir === 'PAID_TO_UNPAID' ? 'selected' : ''}>🔷 Đã TT → Chưa TT (TK ${esc(debtAcc)})</option>
         </select>`;

    elResume.style.display = 'block';
    elResume.innerHTML = `
      <div class="mvnp-resume-box">
        <div class="mvnp-resume-meta">
          <span><strong>📂 Đang mở: ${esc(openDisplay)}</strong><span style="color:#64748b;font-weight:400;">${esc(openSubRef)}</span></span>
          <span class="mvnp-tag mvnp-tag-amber">${esc(phaseLabel(phase))}</span>
        </div>
        <div class="mvnp-row" style="justify-content:space-between;flex-wrap:wrap;gap:5px;">
          <div>${dirBadgeHtml}</div>
          <div class="mvnp-row" style="gap:4px;">
            <button
              id="mvnp-btn-resume-lock"
              class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs"
              type="button"
              ${isRunningNow ? 'disabled' : ''}
              title="Loại hóa đơn này (không thể bỏ ghi/sửa) và tìm phương án thay thế khác"
            >
              🔒 Loại
            </button>
            <button
              id="mvnp-btn-resume-now"
              class="mvnp-btn mvnp-btn-info mvnp-btn-xs"
              type="button"
              ${isRunningNow ? 'disabled' : ''}
              title="Nhận diện bước hiện tại (đã Bỏ ghi / đang Sửa / đã Cất...) và chạy tiếp các bước còn lại"
            >
              ▶ Tiếp tục bước dở
            </button>
          </div>
        </div>
      </div>
    `;

    const selDir = elResume.querySelector('#mvnp-resume-dir');
    if (selDir) {
      selDir.addEventListener('change', () => {
        state.manualResumeDir = selDir.value;
      });
    }

    const btnResumeLock = elResume.querySelector('#mvnp-btn-resume-lock');
    if (btnResumeLock) {
      btnResumeLock.addEventListener('click', async () => {
        const curId = (editor.getCurrentlyOpenIdentity && editor.getCurrentlyOpenIdentity()) || openId;
        if (!curId || !curId.key) return;
        addLog(`🔒 Người dùng loại ${curId.displayLabel || curId.refNo} → tìm phương án thay thế...`);
        await lockVoucherAndFindAlternative(curId, 'Không sửa được / đã loại thủ công');
      });
    }

    const btnResume = elResume.querySelector('#mvnp-btn-resume-now');
    if (btnResume) {
      btnResume.addEventListener('click', async () => {
        const curId = (editor.getCurrentlyOpenIdentity && editor.getCurrentlyOpenIdentity()) || openId;
        const matched = findPlannedChangeForIdentity(curId);
        const chosenDir = matched ? matched.direction : state.manualResumeDir;
        const changeItem = matched || {
          voucher: { key: curId.key, invNo: curId.invNo, refNo: curId.refNo, pageNumber: 1 },
          direction: chosenDir,
          amount: 0,
          shortLabel:
            chosenDir === 'UNPAID_TO_PAID' ? 'Chưa TT → Đã TT (Tiền mặt)' : `Đã TT → Chưa TT (TK ${debtAcc})`,
          needsAccount1388: chosenDir === 'PAID_TO_UNPAID'
        };
        await executeChanges([changeItem], { fromResume: true });
      });
    }
  }

  function renderResult() {
    const res = state.result;
    if (!res || !res.ok) {
      elSummary.innerHTML = '';
      elSolutions.innerHTML = '';
      elList.innerHTML = '';
      elMidSection.style.display = 'none';
      elAutoControls.style.display = 'none';
      renderPinnedBar();
      renderLockedBar();
      syncDockVisibility();
      refreshResumeBanner(true);
      return;
    }

    const sol = getActiveSolution();
    persistActiveTargets(sol);

    const doneKeySet = new Set();
    for (const [k, st] of state.doneStatus.entries()) {
      if (st === 'saved') doneKeySet.add(k);
    }
    const lockedKeySet = new Set(Array.from(state.lockedRefs.keys()));
    reader.setHighlightsFromSolution(sol, doneKeySet, lockedKeySet);
    renderPinnedBar();
    renderLockedBar();

    const diffClass = sol.diff === 0 ? 'ok' : 'err';
    const needSign = res.initialNeed > 0 ? '+' : '';
    const needHint =
      res.initialNeed < 0
        ? 'Âm: Chưa TT → Đã TT'
        : res.initialNeed > 0
          ? `Dương: Đã TT → Chưa TT (TK ${elDebtAcc.value.trim() || '1388'})`
          : 'Đã khớp!';

    const pagesInfo =
      state.readMeta && state.readMeta.pagesScanned > 1
        ? ` / ${state.readMeta.pagesScanned} trang`
        : '';

    const sumLabel = res.fromSavedPlan && res.isFullScan ? 'Chưa TT hiện tại' : 'Chưa TT ban đầu';
    const needLabel = res.fromSavedPlan && res.isFullScan ? 'Còn lệch hiện tại' : 'Chênh lệch ban đầu';

    elSummary.innerHTML = `
      <div class="mvnp-summary">
        <div>
          <div class="mvnp-stat-label">Mục tiêu VNPay</div>
          <div class="mvnp-stat-val">${esc(solver.formatMoneyVND(res.target))}</div>
        </div>
        <div>
          <div class="mvnp-stat-label">${sumLabel} (${res.validCount} phiếu${esc(pagesInfo)})</div>
          <div class="mvnp-stat-val">${esc(solver.formatMoneyVND(res.sumUnpaid))}</div>
        </div>
        <div>
          <div class="mvnp-stat-label">${needLabel}</div>
          <div class="mvnp-stat-val ${res.initialNeed === 0 ? 'ok' : 'warn'}" title="${esc(needHint)}">
            ${esc(needSign + solver.formatMoneyVND(res.initialNeed))}
          </div>
        </div>
        <div>
          <div class="mvnp-stat-label">Tổng sau chọn (Lệch)</div>
          <div class="mvnp-stat-val ${diffClass}">
            ${esc(solver.formatMoneyVND(sol.finalSum))} (${esc(solver.formatMoneyVND(sol.diff))})
          </div>
        </div>
      </div>
      <div class="mvnp-legend" style="margin-top:6px;">
        <span class="mvnp-legend-chip mvnp-legend-keep">Giữ Chưa TT</span>
        <span class="mvnp-legend-chip mvnp-legend-u2p">💵 Chưa → Đã (TM)</span>
        <span class="mvnp-legend-chip mvnp-legend-p2u">🔷 Đã → Chưa (TK ${esc(elDebtAcc.value.trim() || '1388')})</span>
        ${
          sol.diff !== 0 || !res.foundExact
            ? '<button type="button" id="mvnp-btn-why-diff" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs" style="margin-left:auto;">❓ Vì sao lệch</button>'
            : ''
        }
      </div>
      <div id="mvnp-why-diff-box" style="display:none;margin-top:6px;padding:7px 9px;border-radius:7px;background:#fffbeb;border:1px solid #fde68a;font-size:11px;color:#78350f;line-height:1.45;"></div>
    `;

    const btnWhyDiff = elSummary.querySelector('#mvnp-btn-why-diff');
    const boxWhyDiff = elSummary.querySelector('#mvnp-why-diff-box');
    if (btnWhyDiff && boxWhyDiff) {
      btnWhyDiff.addEventListener('click', () => {
        if (boxWhyDiff.style.display !== 'none') {
          boxWhyDiff.style.display = 'none';
          return;
        }
        const totalRead = Array.isArray(state.vouchers) ? state.vouchers.length : res.validCount || 0;
        const skippedCount = Array.isArray(res.skipped) ? res.skipped.length : 0;
        const lockedCount = state.lockedRefs ? state.lockedRefs.size : res.lockedCount || 0;
        const pages = (state.readMeta && state.readMeta.pagesScanned) || 1;
        const diffAbs = Math.abs(Number(sol.diff) || 0);
        const hints = [];
        if (skippedCount > 0) hints.push(`Có ${skippedCount} dòng bị bỏ qua (thanh toán một phần / âm / 0đ).`);
        if (lockedCount > 0) hints.push(`Có ${lockedCount} phiếu khóa không được đụng tới.`);
        if (diffAbs > 0 && diffAbs <= 5000) hints.push('Lệch nhỏ có thể do làm tròn/phí hoặc khách chuyển dư/thiếu lẻ.');
        if (diffAbs > 5000) hints.push('Kiểm tra lại Bộ lọc MISA (đã chọn "Tất cả" TT thanh toán chưa) hoặc giao dịch VNPay cuối ngày bị đẩy sang hôm sau.');
        boxWhyDiff.innerHTML = `
          <div><strong>Chẩn đoán nhanh:</strong> Quét ${totalRead} phiếu (${pages} trang) • Hợp lệ: ${res.validCount || 0} • Bỏ qua: ${skippedCount} • Khóa: ${lockedCount}</div>
          <div style="margin-top:3px;"><strong>Lệch còn lại:</strong> ${esc(solver.formatMoneyVND(sol.diff))}đ</div>
          <div style="margin-top:3px;">💡 ${esc(hints.join(' '))}</div>
        `;
        boxWhyDiff.style.display = 'block';
      });
    }

    // Status banner
    const warnings = [];
    if (state.readMeta && state.readMeta.warning) warnings.push(state.readMeta.warning);
    if (res.skipped && res.skipped.length > 0) {
      warnings.push(`Bỏ qua ${res.skipped.length} dòng không hợp lệ / thanh toán một phần.`);
    }
    if (res.timedOut && !res.foundExact) {
      warnings.push('Hết 5 giây tìm kiếm — đang hiển thị tổ hợp gần nhất.');
    }

    const totalChanges = sol.changes.length;
    const doneChanges = sol.changes.filter((c) => state.doneStatus.get(vKey(c.voucher)) === 'saved').length;
    const pendingChanges = Math.max(0, totalChanges - doneChanges);

    if (res.fromSavedPlan) {
      if (totalChanges > 0 && pendingChanges === 0) {
        setStatus(
          'ok',
          `🎉 <strong>Hoàn tất ${doneChanges}/${totalChanges} phiếu</strong> của ngày ${esc(state.activeDateKey || '')}! (Lệch hiện tại: <strong>${esc(solver.formatMoneyVND(res.initialNeed))}</strong>)`
        );
      } else {
        const extraNotes = [];
        if (res.missingCount > 0) {
          extraNotes.push(`Có ${res.missingCount} phiếu không thấy trên bảng hiện tại.`);
        }
        if (warnings.length) extraNotes.push(...warnings.map(esc));
        if (extraNotes.length > 0) {
          setStatus('info', extraNotes.join('<br/>'));
        } else {
          setStatus('', '');
        }
      }
    } else if (res.foundExact && sol.changeCount === 0) {
      setStatus('ok', '✅ <strong>Tổng Chưa thanh toán hiện tại đã KHỚP 100%</strong>, không cần sửa phiếu nào!');
    } else if (res.foundExact) {
      let msg = `✅ Tìm thấy tổ hợp <strong>KHỚP 100%</strong> với <strong>${sol.changeCount} phiếu</strong> cần chuyển trạng thái (${res.elapsedMs || 0}ms).`;
      if (sol.hasPaidToUnpaid) {
        msg += `<br/>⚠️ Có phiếu <strong>Đã TT → Chưa TT</strong>: sẽ tự đổi <strong>TK công nợ → ${esc(elDebtAcc.value.trim() || '1388')}</strong>.`;
      }
      if (warnings.length) msg += '<br/>' + warnings.map(esc).join('<br/>');
      setStatus('ok', msg);
    } else {
      let msg = `⚠️ Không tìm thấy tổ hợp khớp tuyệt đối (còn lệch <strong>${esc(solver.formatMoneyVND(sol.diff))}</strong>).`;
      if (warnings.length) msg += '<br/>' + warnings.map(esc).join('<br/>');
      setStatus('warn', msg);
    }

    // Multiple solutions tabs
    if (res.solutions.length > 1) {
      elSolutions.innerHTML = `
        <div class="mvnp-label" style="margin-bottom:4px;">Có ${res.solutions.length} phương án cùng khớp (${sol.changeCount} phiếu):</div>
        <div class="mvnp-sol-tabs">
          ${res.solutions
            .map(
              (_, idx) => `
                <button
                  type="button"
                  class="mvnp-sol-tab ${idx === state.solutionIndex ? 'active' : ''}"
                  data-sol-idx="${idx}"
                >Phương án ${idx + 1}</button>
              `
            )
            .join('')}
        </div>
      `;
      elSolutions.querySelectorAll('.mvnp-sol-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.solutionIndex = Number(btn.getAttribute('data-sol-idx')) || 0;
          syncSelectionFromSolution();
          if (state.activeDateKey && state.datePlans[state.activeDateKey]) {
            saveCurrentPlanForDate(state.activeDateKey);
          }
          renderResult();
        });
      });
    } else {
      elSolutions.innerHTML = '';
    }

    // Change items list
    if (sol.changes.length === 0) {
      elList.innerHTML = '';
      elMidSection.style.display = batchState.mode === 'batch' ? 'none' : res.solutions.length > 1 ? 'flex' : 'none';
      elAutoControls.style.display = 'none';
      syncDockVisibility();
      refreshResumeBanner(true);
      return;
    }

    elMidSection.style.display = batchState.mode === 'batch' ? 'none' : 'flex';
    elAutoControls.style.display = batchState.mode === 'batch' ? 'none' : 'flex';
    syncDockVisibility();
    const debtAcc = elDebtAcc.value.trim() || '1388';
    const isAnyRunning = editor.isRunning() || Boolean(batch && batch.isRunning());

    elList.innerHTML = `
      <div class="mvnp-list">
        ${sol.changes
          .map((ch, idx) => {
            const key = vKey(ch.voucher);
            const mainLabel = vLabel(ch.voucher);
            const subRef = ch.voucher.invNo && ch.voucher.refNo ? ch.voucher.refNo : '';
            const isChecked = state.selectedRefs.has(key);
            const done = state.doneStatus.get(key);
            const isNowRunning = Boolean(state.activeRunningKey && state.activeRunningKey === key);
            const dirClass =
              ch.direction === 'UNPAID_TO_PAID' ? 'dir-unpaid-to-paid' : 'dir-paid-to-unpaid';
            const tagHtml =
              ch.direction === 'UNPAID_TO_PAID'
                ? '<span class="mvnp-tag mvnp-tag-pink">💵 Chưa TT → Đã TT (Tiền mặt)</span>'
                : `<span class="mvnp-tag mvnp-tag-green">🔷 Đã TT → Chưa TT | TK ${esc(debtAcc)}</span>`;
            const doneHtml = isNowRunning
              ? '<span class="mvnp-tag mvnp-tag-running">🔄 Đang chạy...</span>'
              : done === 'saved'
                ? '<span class="mvnp-tag mvnp-tag-amber">✔ Đã xong</span>'
                : done === 'filled'
                  ? '<span class="mvnp-tag mvnp-tag-amber">✎ Đã điền</span>'
                  : '';

            const peerHtml =
              ch.duplicatePeers && ch.duplicatePeers.length > 0
                ? `<div style="font-size:11px;color:#92400e;">
                    ⚠️ Trùng số tiền với:
                    <select class="mvnp-peer-select" data-change-idx="${idx}" style="font-size:11px;padding:1px 4px;border-radius:4px;border:1px solid #cbd5e1;">
                      <option value="${esc(key)}" selected>${esc(mainLabel)}${subRef ? ' (' + esc(subRef) + ')' : ''} (đang chọn)</option>
                      ${ch.duplicatePeers
                        .map((p) => {
                          const pk = vKey(p);
                          const pl = vLabel(p);
                          const pr = p.invNo && p.refNo ? ' (' + esc(p.refNo) + ')' : '';
                          return `<option value="${esc(pk)}">${esc(pl)}${pr}</option>`;
                        })
                        .join('')}
                    </select>
                  </div>`
                : '';

            const showPageBadge =
              (state.readMeta && state.readMeta.pagesScanned > 1) ||
              (ch.voucher.pageNumber && ch.voucher.pageNumber > 1);
            const pageBadgeHtml = showPageBadge
              ? `<span style="font-size:10.5px;background:#e2e8f0;color:#334155;padding:1px 5px;border-radius:4px;font-weight:600;">Tr.${esc(ch.voucher.pageNumber || 1)}</span>`
              : '';

            return `
              <div class="mvnp-item ${dirClass} ${done ? 'done' : ''} ${isNowRunning ? 'running' : ''}" data-item-key="${esc(key)}">
                <div class="mvnp-item-top">
                  <label style="display:flex;align-items:center;gap:6px;cursor:pointer;flex-wrap:wrap;">
                    <input type="checkbox" class="mvnp-item-cb" data-key="${esc(key)}" ${isChecked ? 'checked' : ''} ${isAnyRunning ? 'disabled' : ''} />
                    <span class="mvnp-ref">${esc(mainLabel)}</span>
                    ${pageBadgeHtml}
                    ${subRef ? `<span style="font-size:11px;color:#64748b;">${esc(subRef)}</span>` : ''}
                  </label>
                  <span class="mvnp-amount">${esc(solver.formatMoneyVND(ch.amount))}</span>
                </div>
                <div class="mvnp-row" style="justify-content:space-between;flex-wrap:nowrap;gap:4px;">
                  <div style="display:flex;gap:3px;align-items:center;flex-wrap:wrap;min-width:0;">
                    ${tagHtml}
                    ${doneHtml}
                  </div>
                  <div style="display:flex;gap:3px;flex-shrink:0;">
                    <button
                      type="button"
                      class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs mvnp-item-action-btn mvnp-btn-lock"
                      data-change-idx="${idx}"
                      ${isAnyRunning ? 'disabled' : ''}
                      title="Loại ${esc(mainLabel)} (không thể sửa/bỏ ghi) và tìm phương án thay thế"
                    >
                      🔒
                    </button>
                    <button type="button" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs mvnp-item-action-btn mvnp-btn-open" data-change-idx="${idx}" ${isAnyRunning ? 'disabled' : ''}>
                      Mở
                    </button>
                    <button type="button" class="mvnp-btn mvnp-btn-primary mvnp-btn-xs mvnp-item-action-btn mvnp-btn-edit-one" data-change-idx="${idx}" ${isAnyRunning ? 'disabled' : ''}>
                      Tự sửa
                    </button>
                  </div>
                </div>
                ${peerHtml}
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    // Bind checkboxes
    elList.querySelectorAll('.mvnp-item-cb').forEach((cb) => {
      cb.addEventListener('change', () => {
        const k = cb.getAttribute('data-key');
        if (cb.checked) state.selectedRefs.add(k);
        else state.selectedRefs.delete(k);
        updateRunAllLabel();
      });
    });

    // Bind peer swapper (swap identical-amount voucher by canonical key)
    elList.querySelectorAll('.mvnp-peer-select').forEach((sel) => {
      sel.addEventListener('change', () => {
        const idx = Number(sel.getAttribute('data-change-idx'));
        const newKey = sel.value;
        const ch = sol.changes[idx];
        if (!ch || newKey === vKey(ch.voucher)) return;
        const peerIdx = ch.duplicatePeers.findIndex((p) => vKey(p) === newKey);
        if (peerIdx === -1) return;

        const oldVoucher = ch.voucher;
        const newVoucher = ch.duplicatePeers[peerIdx];
        const oldKey = vKey(oldVoucher);
        const targetKey = vKey(newVoucher);
        // Swap in-place
        ch.duplicatePeers[peerIdx] = oldVoucher;
        ch.voucher = newVoucher;

        // Keep selection updated
        if (state.selectedRefs.has(oldKey)) {
          state.selectedRefs.delete(oldKey);
          state.selectedRefs.add(targetKey);
        }

        // Update keptUnpaid if UNPAID_TO_PAID
        if (ch.direction === 'UNPAID_TO_PAID') {
          const kuIdx = sol.keptUnpaid.findIndex((v) => vKey(v) === targetKey);
          if (kuIdx !== -1) sol.keptUnpaid[kuIdx] = oldVoucher;
        }

        if (state.activeDateKey && state.datePlans[state.activeDateKey]) {
          saveCurrentPlanForDate(state.activeDateKey);
        }
        renderResult();
      });
    });

    // Bind "🔒" (lock & find alternative) buttons
    elList.querySelectorAll('.mvnp-btn-lock').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-change-idx'));
        const ch = sol.changes[idx];
        if (!ch) return;
        addLog(`🔒 Loại ${vLabel(ch.voucher)} khỏi danh sách sửa → tìm phương án khác...`);
        await lockVoucherAndFindAlternative(ch.voucher, 'Đã loại thủ công');
      });
    });

    // Bind "Mở" buttons
    elList.querySelectorAll('.mvnp-btn-open').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-change-idx'));
        const ch = sol.changes[idx];
        if (!ch) return;
        try {
          updateRunningUi(true);
          await editor.openVoucherByRefNo(ch.voucher, addLog, ch.voucher.pageNumber);
        } catch (err) {
          addLog(`❌ ${err.message || err}`);
        } finally {
          updateRunningUi(false);
        }
      });
    });

    // Bind "Tự sửa" (single item) buttons
    elList.querySelectorAll('.mvnp-btn-edit-one').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-change-idx'));
        const ch = sol.changes[idx];
        if (!ch) return;
        await executeChanges([ch]);
      });
    });

    updateRunAllLabel();
    refreshResumeBanner(true);
  }

  function updateRunAllLabel() {
    const sol = getActiveSolution();
    if (!sol) return;
    const count = sol.changes.filter((c) => state.selectedRefs.has(vKey(c.voucher))).length;
    if (elAutoSave.checked) {
      elBtnRunAll.textContent = `Sửa & Ghi sổ (${count} phiếu)`;
    } else {
      elBtnRunAll.textContent = 'Điền thử phiếu đầu (An toàn)';
    }
  }

  async function executeChanges(changeItems, extraOpts) {
    if (!changeItems.length) {
      setStatus('warn', 'Chưa chọn phiếu nào để sửa.');
      return;
    }

    if (!extraOpts || !extraOpts.fromResume) {
      const readWarn = state.readMeta && state.readMeta.warning;
      const skippedCnt = state.result && Array.isArray(state.result.skipped) ? state.result.skipped.length : 0;
      if (readWarn || skippedCnt > 0) {
        const warnParts = [];
        if (readWarn) warnParts.push(`• ${readWarn}`);
        if (skippedCnt > 0) warnParts.push(`• Có ${skippedCnt} phiếu thanh toán một phần / trạng thái lạ bị bỏ qua khỏi tổng.`);
        const okProceed = window.confirm(
          `Cảnh báo an toàn dữ liệu ngày ${state.activeDateKey || ''}:\n${warnParts.join('\n')}\n\nBạn có chắc chắn vẫn muốn sửa phiếu không?`
        );
        if (!okProceed) {
          setStatus('warn', 'Đã hủy chạy do cảnh báo dữ liệu đọc bảng.');
          return;
        }
      }
    }

    const opts = Object.assign(
      {
        autoSave: Boolean(elAutoSave.checked),
        closeAfterSave: true,
        debtAccount: elDebtAcc.value.trim() || '1388',
        fromResume: false
      },
      extraOpts || {}
    );

    savePrefs();
    updateRunningUi(true);
    setLogExpanded(true);
    try {
      const res = await editor.runBatch(changeItems, opts, {
        onLog: addLog,
        onItemStart: (voucherKey) => {
          state.activeRunningKey = vKey(voucherKey);
          renderResult();
        },
        onItemDone: (voucherKey, status) => {
          const k = vKey(voucherKey);
          if (!k) return;
          if (state.activeRunningKey === k) state.activeRunningKey = '';
          state.doneStatus.set(k, status);
          if (status === 'saved') {
            state.selectedRefs.delete(k);
          }
          if (state.activeDateKey && state.datePlans[state.activeDateKey]) {
            saveCurrentPlanForDate(state.activeDateKey);
          }
          renderResult();
        }
      });

      const unpostedMsg = res.leftUnposted
        ? `<br>⚠️ Phiếu <strong>${esc(res.leftUnpostedLabel)}</strong> đã Bỏ ghi nhưng CHƯA Ghi sổ lại. Hãy kiểm tra trên MISA.`
        : '';

      if (res.ok) {
        if (opts.autoSave || (opts.fromResume && res.completedRefs.length > 0)) {
          setStatus(
            'ok',
            `✅ Đã hoàn tất sửa, Cất & Ghi sổ xong ${res.completedRefs.length}/${changeItems.length} phiếu. Bạn có thể bấm Làm mới trên MISA rồi bấm "Tìm ngay" để xác nhận lệch = 0!`
          );
        } else {
          setStatus(
            'info',
            '⏸ Đã điền xong form ở <strong>chế độ An toàn</strong> (chưa bấm Cất). Kiểm tra trên MISA rồi bấm Cất (và Ghi sổ lại nếu cần); khi thấy ổn định hãy tick "Tự bấm Cất, Ghi sổ & Đóng" để chạy toàn bộ.'
          );
        }
        if (telemetry && typeof telemetry.reportRun === 'function') {
          telemetry.reportRun('single_done', 'OK', {
            completedCount: res.completedRefs ? res.completedRefs.length : 0,
            totalItems: changeItems.length,
            autoSave: Boolean(opts.autoSave),
            fromResume: Boolean(opts.fromResume)
          });
        }
      } else if (res.aborted) {
        setStatus('warn', `🛑 Đã dừng khẩn cấp theo yêu cầu của bạn.${unpostedMsg}`);
        if (telemetry && typeof telemetry.reportRun === 'function') {
          telemetry.reportRun('single_done', 'ABORTED', {
            completedCount: res.completedRefs ? res.completedRefs.length : 0,
            totalItems: changeItems.length,
            autoSave: Boolean(opts.autoSave),
            leftUnposted: Boolean(res.leftUnposted)
          });
        }
      } else if (res.lockedVoucher && (res.lockedVoucher.key || res.lockedVoucher.invNo || res.lockedVoucher.refNo)) {
        // Automatically exclude locked voucher (keyed by Số hóa đơn!) and find an alternative plan
        if (telemetry && typeof telemetry.reportRun === 'function') {
          telemetry.reportRun('single_done', 'WARN', {
            message: 'Gặp phiếu khóa khi sửa 1 ngày',
            completedCount: res.completedRefs ? res.completedRefs.length : 0,
            totalItems: changeItems.length
          });
        }
        updateRunningUi(false);
        await lockVoucherAndFindAlternative(res.lockedVoucher, res.lockedVoucher.reason);
        return;
      } else {
        setStatus('err', `❌ Dừng vì gặp lỗi: ${esc(res.error)}${unpostedMsg}`);
        if (telemetry && typeof telemetry.reportError === 'function') {
          telemetry.reportError('single_edit_error', opts.fromResume ? 'resume' : 'edit', res.error, {
            autoSave: Boolean(opts.autoSave),
            recentLogs: state.logs.slice(-10)
          });
        }
      }
    } finally {
      state.activeRunningKey = '';
      updateRunningUi(false);
      renderResult();
      refreshResumeBanner(true);
    }
  }

  // Main Solve button (reuses saved plan for the date unless target changed or forceFresh === true)
  async function handleSolve(forceFresh, solveMeta) {
    if (editor.isRunning() || (batch && batch.isRunning())) {
      setStatus('warn', '⏳ Đang có tiến trình tự động chạy — vui lòng chờ xong hoặc bấm Dừng (ESC).');
      return;
    }
    const isForce = forceFresh === true;
    const lockedNotice = solveMeta && solveMeta.lockedNotice;
    const rawTarget = elTarget.value.trim();
    const target = solver.parseMoneyVND(rawTarget);
    if (!Number.isFinite(target) || target < 0) {
      setStatus('err', 'Vui lòng nhập số tiền tổng VNPay hợp lệ (VD: 2833025 hoặc 2.833.025).');
      elTarget.focus();
      return;
    }

    savePrefs();
    elBtnSolve.disabled = true;
    setStatus('info', '⏳ Đang quét toàn bộ chứng từ trên bảng MISA...');

    try {
      const readRes = await reader.readAllVouchers((loaded, total, page, totalPages) => {
        const pageTxt = totalPages && totalPages > 1 ? ` (Trang ${page}/${totalPages})` : '';
        setStatus(
          'info',
          `⏳ Đang quét bảng MISA${pageTxt}: ${loaded}${total ? '/' + total : ''} chứng từ...`
        );
      });

      if (!readRes.ok) {
        setStatus('err', esc(readRes.error));
        if (telemetry && typeof telemetry.reportError === 'function') {
          telemetry.reportError('single_solve_error', 'read_table', readRes.error, {
            recentLogs: state.logs.slice(-10)
          });
        }
        return;
      }

      state.vouchers = readRes.vouchers;
      state.readMeta = readRes;

      const dateKey = (reader.deriveDateKey && reader.deriveDateKey(readRes.vouchers)) || 'Chung';
      const switchedDate = Boolean(state.activeDateKey && state.activeDateKey !== dateKey);
      state.lastAutoPeekDate = dateKey;
      const existingPlan = state.datePlans[dateKey];

      // Reuse saved plan for this date only when target matches, user didn't force fresh search,
      // and either the saved plan is already close (|diff| <= 5000) or already has completed edits.
      const savedSol = existingPlan && existingPlan.solutions && existingPlan.solutions[existingPlan.selectedIdx || 0];
      const savedRawDiff = existingPlan && Number.isFinite(Number(existingPlan.diff))
        ? existingPlan.diff
        : savedSol
          ? savedSol.diff
          : Infinity;
      const savedDiffAbs = Math.abs(Number(savedRawDiff));
      const canReuseSavedPlan = Boolean(existingPlan && existingPlan.target === target);
      if (!isForce && canReuseSavedPlan) {
        const stats = applySavedPlan(existingPlan, readRes.vouchers, true, readRes);
        if (stats.doneCount > 0 || savedDiffAbs <= 5000) {
          const pagesNote = readRes.pagesScanned > 1 ? `, ${readRes.pagesScanned} trang` : '';
          addLog(
            `Áp dụng lại phương án lưu ngày ${dateKey} (${readRes.vouchers.length} phiếu${pagesNote}): đã xong ${stats.doneCount}/${stats.totalCount}, còn ${stats.pendingCount} phiếu.`
          );
          return;
        }
        addLog(
          `🔄 Phương án lưu cũ ngày ${dateKey} chưa sửa phiếu nào (0/${stats.totalCount}) và còn lệch ${solver.formatMoneyVND(savedDiffAbs)}đ → tự tính lại phương án mới...`
        );
      }

      // If switched to a completely different date, restore lockedRefs for that date;
      // otherwise keep current lockedRefs (and merge any persisted lockedRefs).
      if (switchedDate) {
        state.lockedRefs.clear();
      }
      if (existingPlan && Array.isArray(existingPlan.lockedRefs)) {
        for (const lk of existingPlan.lockedRefs) {
          const entry = normalizeLockedEntry(lk, lk && lk.reason);
          if (entry.key && !state.lockedRefs.has(entry.key)) {
            state.lockedRefs.set(entry.key, entry);
          }
        }
      }

      // Fresh solve for this date (or new target), ALWAYS excluding locked/immutable vouchers
      // (and already-saved vouchers when re-solving due to a locked voucher)!
      const savedDoneKeys = [];
      if (solveMeta && solveMeta.lockedNotice) {
        for (const [k, st] of state.doneStatus.entries()) {
          if (st === 'saved') savedDoneKeys.push(k);
        }
      }
      state.doneStatus.clear();
      const maxChanges = Math.max(1, Math.min(20, Number(elMaxChanges.value) || 10));
      const excludedRefs = Array.from(new Set([...Array.from(state.lockedRefs.keys()), ...savedDoneKeys]));
      const solveRes = solver.solveReconciliation(readRes.vouchers, target, {
        maxChanges: maxChanges,
        timeLimitMs: 5000,
        maxSolutions: 5,
        excludedRefs: excludedRefs
      });

      state.result = solveRes;
      state.solutionIndex = 0;
      state.activeDateKey = dateKey;
      state.usingSavedPlan = false;

      if (!solveRes.ok) {
        setStatus('err', esc(solveRes.error));
        if (telemetry && typeof telemetry.reportError === 'function') {
          telemetry.reportError('single_solve_error', 'solve', solveRes.error, {
            validCount: solveRes.validCount || 0,
            recentLogs: state.logs.slice(-10)
          });
        }
        renderResult();
        return;
      }

      syncSelectionFromSolution();
      saveCurrentPlanForDate(dateKey);
      renderResult();

      if (solveRes.foundExact && solveRes.solutions[0] && solveRes.solutions[0].changeCount === 0) {
        if (telemetry && typeof telemetry.reportRun === 'function') {
          telemetry.reportRun('single_done', 'OK', {
            message: 'Đã khớp sẵn 100%',
            validCount: solveRes.validCount || 0,
            changeCount: 0
          });
        }
      }

      if (lockedNotice) {
        const sol = getActiveSolution();
        const lockedLbl = lockedNotice.label || lockedNotice.refNo || '';
        setStatus(
          'warn',
          `🔒 <strong>${esc(lockedLbl)}</strong> không thể bỏ ghi (${esc(lockedNotice.reason)}). Đã tự loại <strong>${esc(lockedLbl)}</strong> và tìm ra phương án thay thế mới: <strong>${sol ? sol.changeCount : 0} phiếu</strong> (lệch <strong>${sol ? esc(solver.formatMoneyVND(sol.diff)) : '0'}</strong>)!`
        );
      }

      const pagesNote = readRes.pagesScanned > 1 ? `, ${readRes.pagesScanned} trang` : '';
      const lockNote = excludedRefs.length > 0 ? `, loại ${excludedRefs.length} phiếu khóa` : '';
      addLog(
        `Đối chiếu mới & đã lưu ngày ${dateKey} (${readRes.vouchers.length} phiếu${pagesNote}${lockNote}, nguồn ${readRes.source}): Mục tiêu ${solver.formatMoneyVND(target)}, Chưa TT ${solver.formatMoneyVND(solveRes.sumUnpaid)}, cần đổi ${solveRes.solutions[0].changeCount} phiếu.`
      );
    } catch (err) {
      setStatus('err', `Lỗi đọc/đối chiếu: ${esc(err.message || err)}`);
      if (telemetry && typeof telemetry.reportError === 'function') {
        telemetry.reportError('single_solve_error', 'read_or_solve', err);
      }
    } finally {
      elBtnSolve.disabled = false;
    }
  }

  // Wire events: draggable launcher pill (drag to move, click without drag to open)
  let lDragging = false;
  let lMoved = false;
  let lStartX = 0;
  let lStartY = 0;
  let lOrigLeft = 0;
  let lOrigTop = 0;

  launcher.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    lDragging = true;
    lMoved = false;
    const rect = launcher.getBoundingClientRect();
    lStartX = e.clientX;
    lStartY = e.clientY;
    lOrigLeft = rect.left;
    lOrigTop = rect.top;
  });

  window.addEventListener('mousemove', (e) => {
    if (!lDragging) return;
    const dx = e.clientX - lStartX;
    const dy = e.clientY - lStartY;
    if (!lMoved && Math.hypot(dx, dy) < 5) return;
    lMoved = true;
    const maxL = window.innerWidth - launcher.offsetWidth - 6;
    const maxT = window.innerHeight - launcher.offsetHeight - 6;
    const nextL = Math.max(6, Math.min(maxL, lOrigLeft + dx));
    const nextT = Math.max(6, Math.min(maxT, lOrigTop + dy));
    launcher.style.right = 'auto';
    launcher.style.bottom = 'auto';
    launcher.style.left = nextL + 'px';
    launcher.style.top = nextT + 'px';
  });

  window.addEventListener('mouseup', () => {
    if (!lDragging) return;
    lDragging = false;
    if (lMoved) {
      try {
        const r = launcher.getBoundingClientRect();
        localStorage.setItem(LAUNCHER_POS_KEY, JSON.stringify({ left: Math.round(r.left), top: Math.round(r.top) }));
      } catch (_) {}
    }
  });

  function setDrawerOpen(drawerEl, btnEl, open) {
    if (!drawerEl) return;
    drawerEl.classList.toggle('open', Boolean(open));
    drawerEl.inert = !open;
    if (btnEl) btnEl.classList.toggle('active', Boolean(open));
  }

  launcher.addEventListener('click', () => {
    if (lMoved) {
      lMoved = false;
      return;
    }
    launcher.classList.add('hidden');
    panel.classList.remove('hidden');
    applyPanelDocking();
    refreshResumeBanner(true);
    syncTableAndAutoRestore();
    if (!editor.findVoucherDetailContainer || !editor.findVoucherDetailContainer()) {
      elTarget.focus();
    }
  });

  elBtnHistory.addEventListener('click', () => {
    const open = !elHistoryDrawer.classList.contains('open');
    setDrawerOpen(elHistoryDrawer, elBtnHistory, open);
    setDrawerOpen(elSettingsDrawer, elBtnSettings, false);
    if (open) renderHistoryDrawer();
  });

  elBtnSettings.addEventListener('click', () => {
    const open = !elSettingsDrawer.classList.contains('open');
    setDrawerOpen(elSettingsDrawer, elBtnSettings, open);
    setDrawerOpen(elHistoryDrawer, elBtnHistory, false);
  });

  if (elBtnCloseSettings) {
    elBtnCloseSettings.addEventListener('click', () => {
      setDrawerOpen(elSettingsDrawer, elBtnSettings, false);
    });
  }

  if (elBtnCloseHistory) {
    elBtnCloseHistory.addEventListener('click', () => {
      setDrawerOpen(elHistoryDrawer, elBtnHistory, false);
    });
  }

  elLogToggle.addEventListener('click', () => {
    setLogExpanded(!logExpanded);
  });

  const elBtnCopyLog = panel.querySelector('#mvnp-btn-copy-log');
  if (elBtnCopyLog) {
    elBtnCopyLog.addEventListener('click', async () => {
      const txt = state.logs.join('\n');
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        const orig = elBtnCopyLog.textContent;
        elBtnCopyLog.textContent = '✓ Đã copy';
        setTimeout(() => {
          elBtnCopyLog.textContent = orig;
        }, 1500);
      } catch (_) {}
    });
  }

  const elBtnClearLog = panel.querySelector('#mvnp-btn-clear-log');
  if (elBtnClearLog) {
    elBtnClearLog.addEventListener('click', () => {
      state.logs = [];
      elLog.textContent = '';
      elLogTitle.textContent = 'Nhật ký (0)';
      elLogWrap.style.display = 'none';
      flushLogsToStorage();
      syncDockVisibility();
    });
  }

  const WIDE_MODE_KEY = 'mvnp_wide_mode_v1';
  const DOCK_SIDE_KEY = 'mvnp_dock_side_v1';
  const PUSH_PAGE_KEY = 'mvnp_push_page_v1';

  function clampPanelToViewport() {
    if (!panel.style.left) return;
    const curL = parseFloat(panel.style.left);
    const curT = parseFloat(panel.style.top);
    const maxL = Math.max(6, window.innerWidth - panel.offsetWidth - 6);
    const maxT = Math.max(6, window.innerHeight - 80);
    if (Number.isFinite(curL)) panel.style.left = Math.max(6, Math.min(maxL, curL)) + 'px';
    if (Number.isFinite(curT)) panel.style.top = Math.max(6, Math.min(maxT, curT)) + 'px';
  }

  function applyPanelDocking() {
    const side = (elDockSide && elDockSide.value) === 'left' ? 'left' : 'right';
    const push = Boolean(elPushPage && elPushPage.checked);
    panel.classList.toggle('mvnp-dock-left', side === 'left');
    if (panel.classList.contains('hidden') || !push) {
      document.documentElement.style.marginLeft = '';
      document.documentElement.style.marginRight = '';
    } else {
      const px = (panel.classList.contains('mvnp-wide') ? 776 : 416) + 'px';
      if (side === 'left') {
        document.documentElement.style.marginLeft = px;
        document.documentElement.style.marginRight = '';
      } else {
        document.documentElement.style.marginRight = px;
        document.documentElement.style.marginLeft = '';
      }
    }
  }

  try {
    if (elDockSide && localStorage.getItem(DOCK_SIDE_KEY) === 'left') elDockSide.value = 'left';
    if (elPushPage && localStorage.getItem(PUSH_PAGE_KEY) === '1') elPushPage.checked = true;
  } catch (_) {}

  if (elDockSide) {
    elDockSide.addEventListener('change', () => {
      panel.style.left = '';
      panel.style.top = '';
      panel.style.height = '';
      panel.style.right = '';
      panel.style.bottom = '';
      try { localStorage.setItem(DOCK_SIDE_KEY, elDockSide.value); } catch (_) {}
      applyPanelDocking();
    });
  }
  if (elPushPage) {
    elPushPage.addEventListener('change', () => {
      try { localStorage.setItem(PUSH_PAGE_KEY, elPushPage.checked ? '1' : '0'); } catch (_) {}
      applyPanelDocking();
    });
  }

  function applyWideMode(isWide) {
    panel.classList.toggle('mvnp-wide', Boolean(isWide));
    if (elBtnExpand) {
      elBtnExpand.innerHTML = svgIcon(isWide ? 'mvnp-i-shrink' : 'mvnp-i-expand');
      elBtnExpand.title = isWide ? 'Thu hẹp (400px)' : 'Mở rộng 2 cột (760px)';
    }
    clampPanelToViewport();
    applyPanelDocking();
  }
  try {
    if (localStorage.getItem(WIDE_MODE_KEY) === '1') {
      applyWideMode(true);
    }
  } catch (_) {}
  applyPanelDocking();
  window.addEventListener('resize', clampPanelToViewport);

  if (elBtnExpand) {
    elBtnExpand.addEventListener('click', () => {
      const nextWide = !panel.classList.contains('mvnp-wide');
      applyWideMode(nextWide);
      try {
        localStorage.setItem(WIDE_MODE_KEY, nextWide ? '1' : '0');
      } catch (_) {}
    });
  }

  elBtnMinimize.addEventListener('click', () => {
    panel.classList.add('hidden');
    launcher.classList.remove('hidden');
    applyPanelDocking();
  });

  elBtnSolve.addEventListener('click', () => handleSolve(false));
  elTarget.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleSolve(false);
  });

  elAutoSave.addEventListener('change', () => {
    updateRunAllLabel();
    refreshResumeBanner(true);
  });
  elDebtAcc.addEventListener('change', () => {
    savePrefs();
    refreshResumeBanner(true);
  });

  elBtnRunAll.addEventListener('click', async () => {
    const sol = getActiveSolution();
    if (!sol) return;
    const items = sol.changes.filter((c) => {
      const k = vKey(c.voucher);
      return state.selectedRefs.has(k) && state.doneStatus.get(k) !== 'saved';
    });
    await executeChanges(items);
  });

  elBtnStop.addEventListener('click', () => {
    if (batch && batch.isRunning()) batch.abort();
    editor.abort();
    addLog('Đang gửi lệnh dừng khẩn cấp...');
  });

  // Global ESC emergency stop when automation is running, or close open drawer
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted || e.key !== 'Escape') return;
    if (editor.isRunning() || (batch && batch.isRunning())) {
      if (batch && batch.isRunning()) batch.abort();
      if (editor.isRunning()) editor.abort();
      addLog('Nhấn ESC — kích hoạt dừng khẩn cấp!');
      return;
    }
    if (elSettingsDrawer.classList.contains('open')) {
      setDrawerOpen(elSettingsDrawer, elBtnSettings, false);
    } else if (elHistoryDrawer.classList.contains('open')) {
      setDrawerOpen(elHistoryDrawer, elBtnHistory, false);
    }
  });

  elBtnClearHl.addEventListener('click', () => {
    reader.clearHighlights();
    addLog('Đã xóa màu đánh dấu trên bảng MISA.');
  });

  elBtnCopyRes.addEventListener('click', async () => {
    const sol = getActiveSolution();
    const res = state.result;
    if (!sol || !res) {
      setStatus('warn', 'Chưa có kết quả đối chiếu để copy.');
      return;
    }
    const debtAcc = elDebtAcc.value.trim() || '1388';
    const lines = [
      `KET QUA DOI CHIEU VNPAY (${new Date().toLocaleDateString('vi-VN')}):`,
      `- Muc tieu VNP: ${solver.formatMoneyVND(res.target)}`,
      `- Tong Chua TT ban dau: ${solver.formatMoneyVND(res.sumUnpaid)}`,
      `- Tong sau chon: ${solver.formatMoneyVND(sol.finalSum)} (Lech: ${solver.formatMoneyVND(sol.diff)})`,
      `- So phieu can chuyen: ${sol.changeCount}`
    ];
    for (const ch of sol.changes) {
      const note =
        ch.direction === 'UNPAID_TO_PAID'
          ? 'Chua TT -> Da TT (Tien mat)'
          : `Da TT -> Chua TT [Sua TK cong no -> ${debtAcc}]`;
      const invPart = ch.voucher.invNo ? `HD ${ch.voucher.invNo}` : ch.voucher.refNo;
      const refPart = ch.voucher.invNo && ch.voucher.refNo ? ` | ${ch.voucher.refNo}` : '';
      lines.push(`  • ${invPart}${refPart} | ${solver.formatMoneyVND(ch.amount)} | ${note}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setStatus('ok', '📋 Đã copy kết quả đối chiếu vào Clipboard.');
    } catch (_) {
      addLog(lines.join('\n'));
      setStatus('info', 'Đã xuất kết quả vào khung log bên dưới.');
    }
  });

  if (elBtnRecord && recorder) {
    elBtnRecord.addEventListener('click', async () => {
      if (!recorder.isRecording()) {
        recorder.start((count, lastStep) => {
          elBtnRecord.textContent = `Dừng & Copy (${count})`;
          if (lastStep && lastStep.type === 'click' && lastStep.target) {
            const label =
              lastStep.target.text ||
              lastStep.target.title ||
              (lastStep.target.cell ? `Ô [${lastStep.target.cell.colHeader}]` : lastStep.target.tag);
            addLog(`[REC #${count}] Click: ${label}`);
          } else if (lastStep && lastStep.type === 'dialog_appeared') {
            addLog(`[REC #${count}] Hộp thoại MISA: ${(lastStep.dialogButtons || []).join(' / ')}`);
          }
        });
        elBtnRecord.classList.add('recording');
        elBtnRecord.textContent = `Dừng & Copy (${recorder.getStepCount()})`;
        setStatus(
          'warn',
          '<strong>Đang ghi thao tác trên MISA...</strong> Bạn cứ thao tác tay 1 vòng hoàn chỉnh (Bỏ ghi → Sửa → đổi trạng thái/TK 1388 → Cất → Ghi sổ → Đóng), xong bấm <strong>Dừng &amp; Copy</strong> để gửi lại (đã ẩn tên KH &amp; số tiền).'
        );
        addLog('Bắt đầu ghi thao tác (Record)...');
      } else {
        const payload = recorder.stop();
        elBtnRecord.classList.remove('recording');
        elBtnRecord.textContent = 'Record thao tác';
        const json = JSON.stringify(payload, null, 2);
        try {
          await navigator.clipboard.writeText(json);
          setStatus(
            'ok',
            `📋 Đã dừng ghi & copy <strong>${payload.stepCount} bước thao tác</strong> vào Clipboard! Bạn chỉ cần dán (Ctrl+V) gửi vào chat để cập nhật tool chuẩn 100%.`
          );
          addLog(`⏹ Dừng ghi — đã copy ${payload.stepCount} bước vào Clipboard.`);
        } catch (_) {
          addLog(json);
          setStatus(
            'info',
            `⏹ Đã dừng ghi (${payload.stepCount} bước) và xuất JSON vào khung log bên dưới.`
          );
        }
      }
    });
  }

  /**
   * When on the MISA list table (/app/SA/SAVoucher):
   * 1) Rebind & keep highlights painted after returning from a voucher detail view.
   * 2) Auto-restore a saved plan whenever the filtered MISA date matches a saved date.
   * 3) Live-sync visible rows so manually edited vouchers automatically mark "✔ Đã xong"!
   */
  function syncTableAndAutoRestore() {
    if (!state.datePlansLoaded || editor.isRunning() || (batch && batch.isRunning())) return;
    if (editor.findVoucherDetailContainer && editor.findVoucherDetailContainer()) return;

    if (reader.rebindAndPaintHighlights) {
      reader.rebindAndPaintHighlights();
    }

    if (!reader.peekVisibleTable) return;
    const peek = reader.peekVisibleTable();
    if (!peek.ok || !peek.dateKey) return;

    // 1. Auto-restore saved plan when entering/switching to a date that has a saved plan
    if (peek.dateKey !== state.lastAutoPeekDate) {
      state.lastAutoPeekDate = peek.dateKey;
      const saved = state.datePlans[peek.dateKey];
      if (saved && state.activeDateKey !== peek.dateKey) {
        const stats = applySavedPlan(saved, peek.visibleRows, false, null);
        addLog(
          `📌 Tự động nạp phương án đã lưu ngày ${peek.dateKey} (${stats.doneCount}/${stats.totalCount} xong, còn ${stats.pendingCount} phiếu).`
        );
        return;
      }
    }

    // 2. Live-sync manual edits on visible rows by Số hóa đơn (immune to MISA renumbering Số chứng từ!)
    if (state.activeDateKey === peek.dateKey && state.result && state.result.ok) {
      const sol = getActiveSolution();
      if (!sol || !sol.changes || sol.changes.length === 0) return;

      const visByKey = new Map();
      for (const v of peek.visibleRows) {
        const k = vKey(v);
        if (k) visByKey.set(k, v);
      }

      let changed = false;
      for (const ch of sol.changes) {
        const k = vKey(ch.voucher);
        if (!k) continue;
        const live = visByKey.get(k);
        if (!live) continue;

        // Keep refNo fresh if MISA renumbered Số chứng từ (e.g. PT05843 -> PT16028)
        if (live.refNo && ch.voucher.refNo !== live.refNo) {
          ch.voucher.refNo = live.refNo;
          changed = true;
        }

        const doneNow = isVoucherMatchingPlanDone(live, ch.direction);
        const wasDone = state.doneStatus.get(k) === 'saved';

        if (doneNow && !wasDone) {
          state.doneStatus.set(k, 'saved');
          state.selectedRefs.delete(k);
          changed = true;
        } else if (!doneNow && wasDone) {
          state.doneStatus.delete(k);
          state.selectedRefs.add(k);
          changed = true;
        }
      }

      if (changed) {
        if (state.datePlans[state.activeDateKey]) {
          saveCurrentPlanForDate(state.activeDateKey);
        }
        renderResult();
      }
    }
  }

  // Live watcher for open voucher Resume bar + list table auto-restore & manual-edit sync
  setInterval(() => {
    if (panel.classList.contains('hidden')) return;
    refreshResumeBanner(false);
    syncTableAndAutoRestore();
  }, 750);

  elBtnDebugDom.addEventListener('click', async () => {
    const snap = editor.captureFormStructure();
    const json = JSON.stringify(snap, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setStatus(
        'info',
        `📋 Đã copy cấu trúc DOM Form (${snap.detailDetected ? 'đã nhận diện màn hình phiếu' : 'màn hình danh sách'}) vào Clipboard. Bạn có thể dán gửi lại nếu cần tinh chỉnh nút bấm MISA.`
      );
    } catch (_) {
      addLog(json);
      setStatus('info', 'Đã in cấu trúc DOM vào khung log.');
    }
  });

  // Draggable header (only lock fixed coordinates once moved >= 5px)
  const dragHandle = panel.querySelector('#mvnp-drag-handle');
  let dragging = false;
  let panelMoved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOrigLeft = 0;
  let dragOrigTop = 0;
  let dragOrigHeight = 0;

  dragHandle.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true;
    panelMoved = false;
    const rect = panel.getBoundingClientRect();
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragOrigLeft = rect.left;
    dragOrigTop = rect.top;
    dragOrigHeight = rect.height;
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (!panelMoved && Math.hypot(dx, dy) < 5) return;
    if (!panelMoved) {
      panelMoved = true;
      panel.style.height = dragOrigHeight + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    }
    const maxL = Math.max(6, window.innerWidth - panel.offsetWidth - 6);
    const maxT = Math.max(6, window.innerHeight - 80);
    panel.style.left = Math.max(6, Math.min(maxL, dragOrigLeft + dx)) + 'px';
    panel.style.top = Math.max(6, Math.min(maxT, dragOrigTop + dy)) + 'px';
  });

  window.addEventListener('mouseup', () => {
    dragging = false;
  });

  // =========================================================================
  // Multi-Day Batch Autopilot Tab (Upload Excel/CSV -> Auto-Filter -> Edit -> Re-check -> Export .xlsx)
  // =========================================================================
  const batchState = {
    mode: 'single', // 'single' | 'batch'
    workbook: null, // { sheetNames, sheets }
    activeSheet: '',
    rows: [],
    analysis: null,
    items: [],
    lastClickedIdx: -1,
    lastReport: null // { summaryRows, detailRows, savedAt }
  };

  function setBatchStatus(kind, html) {
    if (!html) {
      elBatchStatus.innerHTML = '';
      return;
    }
    elBatchStatus.innerHTML = `<div class="mvnp-alert mvnp-alert-${kind}">${html}</div>`;
  }

  function switchPanelTab(mode) {
    batchState.mode = mode === 'batch' ? 'batch' : 'single';
    const isBatch = batchState.mode === 'batch';
    panel.classList.toggle('mvnp-mode-batch', isBatch);
    elTabSingle.classList.toggle('active', !isBatch);
    elTabBatch.classList.toggle('active', isBatch);
    elSingleTop.style.display = isBatch ? 'none' : '';
    elBatchView.style.display = isBatch ? 'flex' : 'none';
    if (isBatch) {
      elMidSection.style.display = 'none';
      elAutoControls.style.display = 'none';
      elBatchActions.style.display = batchState.items.length > 0 ? 'flex' : 'none';
      updateBatchExportButton();
    } else {
      elBatchActions.style.display = 'none';
      elBatchBtnExport.style.display = 'none';
      const sol = getActiveSolution();
      const hasChanges = Boolean(sol && sol.changes && sol.changes.length > 0);
      elMidSection.style.display = hasChanges ? 'flex' : 'none';
      elAutoControls.style.display = hasChanges ? 'flex' : 'none';
      refreshResumeBanner(true);
    }
    syncDockVisibility();
  }

  elTabSingle.addEventListener('click', () => switchPanelTab('single'));
  elTabBatch.addEventListener('click', () => switchPanelTab('batch'));

  const BATCH_STATE_KEY = 'misaVnpBatchState_v1';

  function saveBatchQueueState() {
    try {
      if (!chrome || !chrome.storage || !chrome.storage.local) return;
      const cleanItems = (batchState.items || []).map((it) => ({
        id: it.id,
        rowNum: it.rowNum,
        dateKey: it.dateKey,
        target: it.target,
        fileNote: it.fileNote || '',
        markedOk: Boolean(it.markedOk),
        selected: Boolean(it.selected),
        status: it.status === 'running' ? 'pending' : it.status || 'pending',
        progressText: it.status === 'running' ? '' : it.progressText || '',
        result: it.result || null
      }));
      const payload = {
        items: cleanItems,
        tol: Math.max(0, Number(elBatchTol.value) || 0),
        checkOnly: Boolean(elBatchCheckOnly.checked),
        autoView: elBatchAutoView ? Boolean(elBatchAutoView.checked) : true,
        savedAt: new Date().toISOString()
      };
      const obj = {};
      obj[BATCH_STATE_KEY] = payload;
      chrome.storage.local.set(obj);
    } catch (_) {}
  }

  function syncBatchItemFromDatePlan(dateKey, plan) {
    if (!dateKey || !plan || !Array.isArray(batchState.items) || !batchState.items.length) return false;
    const item = batchState.items.find((x) => x.dateKey === dateKey);
    if (!item) return false;
    const sol = plan.solutions && plan.solutions[plan.selectedIdx || 0];
    const changes = Array.isArray(plan.changes)
      ? plan.changes
      : sol && Array.isArray(sol.changes)
        ? sol.changes
        : [];
    const rawDiff = sol ? sol.diff : plan.diff;
    const diffAbs = Number.isFinite(Number(rawDiff)) ? Math.abs(Number(rawDiff)) : Infinity;
    const tol = Math.max(0, Number(elBatchTol.value) || 0);
    const totalCount = changes.length;
    const doneKeys = Array.isArray(plan.doneRefs)
      ? plan.doneRefs
      : Array.isArray(plan.doneKeys)
        ? plan.doneKeys
        : [];
    const doneAll = totalCount > 0 && doneKeys.length >= totalCount;
    if (doneAll && diffAbs <= tol) {
      item.status = 'ok_fixed';
      item.selected = false;
      item.progressText = `Đã xong (${totalCount}/${totalCount} phiếu)`;
      renderBatchList();
      saveBatchQueueState();
      return true;
    }
    return false;
  }

  // Restore last saved batch queue & report from storage so user keeps progress across F5/Reload
  try {
    if (chrome && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get([BATCH_REPORT_KEY, BATCH_STATE_KEY, 'mvnp_batch_tol'], (data) => {
        if (data && Number.isFinite(Number(data.mvnp_batch_tol))) {
          elBatchTol.value = String(data.mvnp_batch_tol);
        }
        if (data && data[BATCH_REPORT_KEY] && Array.isArray(data[BATCH_REPORT_KEY].summaryRows)) {
          batchState.lastReport = data[BATCH_REPORT_KEY];
          updateBatchExportButton();
        }
        const savedBatch = data && data[BATCH_STATE_KEY];
        if (savedBatch && Array.isArray(savedBatch.items) && savedBatch.items.length > 0 && !batchState.items.length) {
          if (Number.isFinite(Number(savedBatch.tol))) {
            elBatchTol.value = String(savedBatch.tol);
          }
          if (typeof savedBatch.checkOnly === 'boolean') {
            elBatchCheckOnly.checked = savedBatch.checkOnly;
          }
          if (elBatchAutoView && typeof savedBatch.autoView === 'boolean') {
            elBatchAutoView.checked = savedBatch.autoView;
          }
          batchState.items = savedBatch.items;
          // Cross-sync with any completed days from tab "1 ngày"
          if (state.datePlans) {
            for (const it of batchState.items) {
              const p = state.datePlans[it.dateKey];
              if (p) {
                const sol = p.solutions && p.solutions[p.selectedIdx || 0];
                const pChanges = Array.isArray(p.changes) ? p.changes : sol && Array.isArray(sol.changes) ? sol.changes : [];
                const pDone = Array.isArray(p.doneRefs) ? p.doneRefs : Array.isArray(p.doneKeys) ? p.doneKeys : [];
                const rawDiff = Number.isFinite(Number(p.diff)) ? p.diff : sol ? sol.diff : Infinity;
                const totalC = pChanges.length;
                const doneC = pDone.length;
                const diffAbs = Math.abs(Number(rawDiff));
                const tol = Math.max(0, Number(elBatchTol.value) || 0);
                if (totalC > 0 && doneC >= totalC && diffAbs <= tol) {
                  it.status = 'ok_fixed';
                  it.selected = false;
                  it.progressText = `Đã xong (${totalC}/${totalC} phiếu)`;
                }
              }
            }
          }
          populateBatchMonthOptions();
          renderBatchList();
          const selCount = batchState.items.filter((x) => x.selected).length;
          setBatchStatus(
            'info',
            `📌 Đã khôi phục <strong>${batchState.items.length} ngày</strong> đã lưu (đang chọn <strong>${selCount} ngày</strong>). Bấm <strong>🗑 Xóa</strong> nếu muốn xóa danh sách này.`
          );
        }
      });
    }
  } catch (_) {}

  function saveLastBatchReport(summaryRows, detailRows) {
    batchState.lastReport = {
      summaryRows: summaryRows || [],
      detailRows: detailRows || [],
      savedAt: new Date().toISOString()
    };
    try {
      if (chrome && chrome.storage && chrome.storage.local) {
        const obj = {};
        obj[BATCH_REPORT_KEY] = batchState.lastReport;
        chrome.storage.local.set(obj);
      }
    } catch (_) {}
    updateBatchExportButton();
  }

  function updateBatchExportButton() {
    const rep = batchState.lastReport;
    const hasRep = Boolean(rep && Array.isArray(rep.summaryRows) && rep.summaryRows.length > 0);
    const hasItems = Boolean(batchState.items && batchState.items.length > 0);
    if (batchState.mode === 'batch' && hasRep) {
      elBatchBtnExport.style.display = 'inline-flex';
      elBatchBtnExport.textContent = `Xuất báo cáo (${rep.summaryRows.length} ngày)`;
    } else {
      elBatchBtnExport.style.display = 'none';
    }
    if (batchState.mode === 'batch') {
      elBatchActions.style.display = hasItems || hasRep ? 'flex' : 'none';
      if (elBatchRunGroup) elBatchRunGroup.style.display = hasItems ? 'flex' : 'none';
    }
    syncDockVisibility();
  }

  function updateBatchStepper(isRunningNow) {
    if (!elBatchStepper) return;
    const hasItems = batchState.items && batchState.items.length > 0;
    const s1 = elBatchStepper.querySelector('[data-step="1"]');
    const s2 = elBatchStepper.querySelector('[data-step="2"]');
    const s3 = elBatchStepper.querySelector('[data-step="3"]');
    if (!s1 || !s2 || !s3) return;
    s1.className = 'mvnp-step-item ' + (hasItems ? 'done' : 'active');
    s2.className = 'mvnp-step-item ' + (isRunningNow ? 'done' : hasItems ? 'active' : '');
    s3.className = 'mvnp-step-item ' + (isRunningNow ? 'active' : '');
  }

  function updateBatchRunLabel() {
    const selCount = batchState.items.filter((it) => it.selected).length;
    const isCheckOnly = Boolean(elBatchCheckOnly.checked);
    elBatchCountLbl.innerHTML = `<strong>Đã chọn ${selCount}/${batchState.items.length} ngày</strong>`;
    elBatchBtnRun.textContent = isCheckOnly
      ? `Đối chiếu (${selCount} ngày)`
      : `Chạy ${selCount} ngày`;
    elBatchBtnRun.disabled = selCount === 0 || (batch && batch.isRunning());
  }

  function batchBadgeFor(item) {
    if (item.status === 'running') {
      return { rowCls: 'st-running', html: `<span class="mvnp-batch-badge mvnp-batch-badge-run">🔄 ${esc(item.progressText || 'Đang chạy...')}</span>` };
    }
    if (item.status === 'ok_existing') {
      return { rowCls: 'st-ok', html: '<span class="mvnp-batch-badge mvnp-batch-badge-ok">✅ Khớp sẵn</span>' };
    }
    if (item.status === 'ok_fixed') {
      const cnt = (item.result && item.result.editedCount) || 0;
      return { rowCls: 'st-ok', html: `<span class="mvnp-batch-badge mvnp-batch-badge-ok">✅ Khớp (${cnt} HĐ)</span>` };
    }
    if (item.status === 'skipped_empty') {
      return { rowCls: 'st-warn', html: '<span class="mvnp-batch-badge mvnp-batch-badge-warn">⚠️ 0 đơn</span>' };
    }
    if (item.status === 'skipped_tolerance' || item.status === 'warn_after') {
      const lbl = (item.result && item.result.statusLabel) || 'Lệch / Bỏ qua';
      return { rowCls: 'st-warn', html: `<span class="mvnp-batch-badge mvnp-batch-badge-warn">⚠️ ${esc(lbl)}</span>` };
    }
    if (item.status === 'error') {
      return { rowCls: 'st-err', html: '<span class="mvnp-batch-badge mvnp-batch-badge-err">❌ Lỗi</span>' };
    }
    return { rowCls: '', html: '<span class="mvnp-batch-badge mvnp-batch-badge-wait">⏳ Chờ</span>' };
  }

  function renderBatchList() {
    updateBatchStepper(Boolean(batch && batch.isRunning()));
    if (!batchState.items.length) {
      elBatchQueueWrap.style.display = 'none';
      if (elBatchRunGroup) elBatchRunGroup.style.display = 'none';
      updateBatchExportButton();
      elBatchList.innerHTML = '';
      syncDockVisibility();
      return;
    }

    elBatchQueueWrap.style.display = 'flex';
    elBatchActions.style.display = batchState.mode === 'batch' ? 'flex' : 'none';
    if (elBatchRunGroup) elBatchRunGroup.style.display = 'flex';
    syncDockVisibility();
    const isRunningNow = Boolean(batch && batch.isRunning());

    elBatchList.innerHTML = batchState.items
      .map((item, idx) => {
        const b = batchBadgeFor(item);
        let subLeft = item.markedOk
          ? `File: "${esc(item.fileNote)}" (tự bỏ tick)`
          : item.fileNote
            ? `File: ${esc(item.fileNote)}`
            : `Dòng ${item.rowNum}`;
        if (item.result && Number.isFinite(item.result.afterUnpaid)) {
          subLeft = `Sau sửa: ${esc(solver.formatMoneyVND(item.result.afterUnpaid))} (lệch ${esc(solver.formatMoneyVND(item.result.finalDiff))})`;
        } else if (item.result && item.result.note) {
          subLeft = esc(item.result.note.slice(0, 52));
        }

        return `
          <div class="mvnp-batch-row ${b.rowCls}" data-batch-id="${esc(item.id)}">
            <div class="mvnp-batch-row-top">
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:700;color:#0f172a;">
                <input type="checkbox" class="mvnp-batch-cb" data-idx="${idx}" ${item.selected ? 'checked' : ''} ${isRunningNow ? 'disabled' : ''} />
                <span>${esc(item.dateKey)}</span>
              </label>
              <div class="mvnp-row" style="gap:4px;align-items:center;">
                <span style="font-weight:700;color:#0f766e;">${esc(solver.formatMoneyVND(item.target))}</span>
                <button
                  type="button"
                  class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs mvnp-batch-inspect"
                  data-idx="${idx}"
                  ${isRunningNow ? 'disabled' : ''}
                  title="Mở ngày ${esc(item.dateKey)} sang tab 1 ngày để xem, thêm/bớt hoặc sửa tay"
                  style="padding:1px 5px;font-size:10.5px;"
                >
                  👁
                </button>
              </div>
            </div>
            <div class="mvnp-batch-row-sub">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0;" title="${esc((item.result && item.result.note) || item.fileNote || '')}">${subLeft}</span>
              ${b.html}
            </div>
          </div>
        `;
      })
      .join('');

    elBatchList.querySelectorAll('.mvnp-batch-cb').forEach((cb) => {
      cb.addEventListener('click', (ev) => {
        const idx = Number(cb.getAttribute('data-idx'));
        if (!batchState.items[idx]) return;
        const checked = cb.checked;
        if (ev.shiftKey && batchState.lastClickedIdx >= 0 && batchState.lastClickedIdx < batchState.items.length) {
          const lo = Math.min(batchState.lastClickedIdx, idx);
          const hi = Math.max(batchState.lastClickedIdx, idx);
          for (let i = lo; i <= hi; i += 1) {
            batchState.items[i].selected = checked;
            const peerCb = elBatchList.querySelector(`.mvnp-batch-cb[data-idx="${i}"]`);
            if (peerCb) peerCb.checked = checked;
          }
        } else {
          batchState.items[idx].selected = checked;
        }
        batchState.lastClickedIdx = idx;
        updateBatchRunLabel();
        saveBatchQueueState();
      });
    });

    elBatchList.querySelectorAll('.mvnp-batch-inspect').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-idx'));
        const item = batchState.items[idx];
        if (!item || (batch && batch.isRunning()) || editor.isRunning()) return;
        switchPanelTab('single');
        elTarget.value = solver.formatMoneyVND(item.target);
        setStatus('info', `⏳ Đang mở ngày <strong>${esc(item.dateKey)}</strong> sang tab 1 ngày...`);
        try {
          const peek = reader.peekVisibleTable ? reader.peekVisibleTable() : { ok: false };
          if (!peek.ok || peek.dateKey !== item.dateKey) {
            await reader.applyMisaDateFilter(item.dateKey, { allPaymentStatuses: true }, addLog);
          }
          await handleSolve(false);
        } catch (err) {
          setStatus('err', `❌ Không lọc được ngày ${esc(item.dateKey)}: ${esc((err && err.message) || err)}`);
        }
      });
    });

    updateBatchRunLabel();
  }

  function rebuildBatchItemsFromSelectors() {
    if (!batchState.rows.length || !batchState.analysis || !xlsx) return;
    const cfg = {
      dataStartRow: batchState.analysis.dataStartRow,
      dateCol: Number(elBatchColDate.value) || 0,
      targetCol: Number(elBatchColTarget.value) || 1,
      statusCol: Number(elBatchColStatus.value),
      dateOrder: elBatchDateOrder.value || 'DMY'
    };
    batchState.items = xlsx.extractBatchItems(batchState.rows, cfg);
    if (batchState.items.length === 0) {
      setBatchStatus(
        'warn',
        '⚠️ Không đọc được dòng (Ngày + Số tiền) hợp lệ nào với cặp cột đang chọn. Hãy thử đổi <strong>Cột Ngày</strong> / <strong>Cột Mục tiêu</strong> ở trên.'
      );
    } else {
      const selCount = batchState.items.filter((it) => it.selected).length;
      const skippedOk = batchState.items.length - selCount;
      setBatchStatus(
        'ok',
        `✅ Đã nạp <strong>${batchState.items.length} ngày</strong> (chọn sẵn <strong>${selCount} ngày chưa OK</strong>${skippedOk > 0 ? `, tự bỏ qua ${skippedOk} ngày đã ghi "ok"` : ''}). Kiểm tra ngày DD/MM/YYYY bên dưới rồi bấm Chạy!`
      );
    }
    batchState.lastClickedIdx = -1;
    populateBatchMonthOptions();
    renderBatchList();
    saveBatchQueueState();
  }

  function dateKeyToNum(dateKey) {
    const m = String(dateKey || '').trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (!m) return null;
    return Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]);
  }

  function getDefaultListYear() {
    for (const it of batchState.items) {
      const m = String(it.dateKey || '').match(/(\d{4})$/);
      if (m) return Number(m[1]);
    }
    return new Date().getFullYear();
  }

  function parseFlexibleDateNum(raw, fallbackYear) {
    const s = String(raw || '').trim();
    if (!s) return null;
    let m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (m) {
      return Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]);
    }
    m = s.match(/^(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2}))?$/);
    if (m) {
      const yr = m[3] ? 2000 + Number(m[3]) : fallbackYear;
      return yr * 10000 + Number(m[2]) * 100 + Number(m[1]);
    }
    return null;
  }

  function populateBatchMonthOptions() {
    if (!elBatchMonth) return;
    const monthCounts = new Map();
    for (const it of batchState.items) {
      const m = String(it.dateKey || '').match(/^(\d{1,2})\/(\d{2})\/(\d{4})$/);
      if (!m) continue;
      const key = `${m[2]}/${m[3]}`;
      monthCounts.set(key, (monthCounts.get(key) || 0) + 1);
    }
    const entries = Array.from(monthCounts.entries()).sort((a, b) => {
      const [ma, ya] = a[0].split('/').map(Number);
      const [mb, yb] = b[0].split('/').map(Number);
      return ya !== yb ? ya - yb : ma - mb;
    });
    elBatchMonth.innerHTML = ['<option value="">Tháng...</option>']
      .concat(entries.map(([k, cnt]) => `<option value="${esc(k)}">T${esc(k)} (${cnt})</option>`))
      .join('');
    elBatchFrom.value = '';
    elBatchTo.value = '';
  }

  function applyBatchRangeSelection(fromNum, toNum) {
    const skipOk = elBatchSkipOk ? Boolean(elBatchSkipOk.checked) : true;
    let matched = 0;
    batchState.items.forEach((it) => {
      const n = dateKeyToNum(it.dateKey);
      const inRange =
        n !== null &&
        (fromNum === null || n >= fromNum) &&
        (toNum === null || n <= toNum);
      const isOkDone = it.markedOk || it.status === 'ok_existing' || it.status === 'ok_fixed';
      const shouldSelect = inRange && (!skipOk || !isOkDone);
      it.selected = shouldSelect;
      if (shouldSelect) matched += 1;
    });
    renderBatchList();
    saveBatchQueueState();
    return matched;
  }

  function populateBatchConfigForRows(rows) {
    if (!xlsx) return;
    batchState.rows = rows || [];
    const analysis = xlsx.analyzeSheetMatrix(batchState.rows);
    if (!analysis.ok) {
      batchState.analysis = null;
      batchState.items = [];
      elBatchCfg.style.display = 'none';
      setBatchStatus('err', `❌ ${esc(analysis.error)}`);
      renderBatchList();
      return;
    }

    batchState.analysis = analysis;
    if (elBatchToggleCols) elBatchToggleCols.style.display = 'inline-flex';
    elBatchCfg.style.display = 'none';

    const colOptsHtml = analysis.colHeaders
      .map((h) => `<option value="${h.index}">${esc(h.label)}</option>`)
      .join('');
    elBatchColDate.innerHTML = colOptsHtml;
    elBatchColTarget.innerHTML = colOptsHtml;
    elBatchColStatus.innerHTML = `<option value="-1">— Không lọc theo cột ok —</option>` + colOptsHtml;

    elBatchColDate.value = String(analysis.dateCol);
    elBatchColTarget.value = String(analysis.targetCol);
    elBatchColStatus.value = String(analysis.statusCol);
    elBatchDateOrder.value = analysis.inferredDateOrder || 'DMY';

    rebuildBatchItemsFromSelectors();
  }

  elBatchBtnUpload.addEventListener('click', () => {
    elBatchFile.value = '';
    elBatchFile.click();
  });

  elBatchFile.addEventListener('change', async () => {
    const file = elBatchFile.files && elBatchFile.files[0];
    if (!file || !xlsx) return;

    setBatchStatus('info', `⏳ Đang đọc file <strong>${esc(file.name)}</strong>...`);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx')) {
        const buf = await file.arrayBuffer();
        const wb = await xlsx.parseXlsxBuffer(buf);
        batchState.workbook = wb;
        batchState.activeSheet = wb.sheetNames[0];
        if (wb.sheetNames.length > 1) {
          elBatchSheetRow.style.display = 'flex';
          elBatchSheet.innerHTML = wb.sheetNames
            .map((s) => `<option value="${esc(s)}">${esc(s)}</option>`)
            .join('');
          elBatchSheet.value = batchState.activeSheet;
        } else {
          elBatchSheetRow.style.display = 'none';
        }
        populateBatchConfigForRows(wb.sheets[batchState.activeSheet] || []);
      } else {
        const text = await file.text();
        batchState.workbook = null;
        elBatchSheetRow.style.display = 'none';
        const rows = xlsx.parseDelimitedText(text);
        populateBatchConfigForRows(rows);
      }
      elBatchPasteBox.style.display = 'none';
    } catch (err) {
      setBatchStatus('err', `❌ Không đọc được file: ${esc((err && err.message) || err)}`);
    }
  });

  elBatchBtnPasteToggle.addEventListener('click', () => {
    const show = elBatchPasteBox.style.display === 'none';
    elBatchPasteBox.style.display = show ? 'flex' : 'none';
    if (show) elBatchPasteInput.focus();
  });

  elBatchBtnParsePaste.addEventListener('click', () => {
    if (!xlsx) return;
    const raw = elBatchPasteInput.value || '';
    if (!raw.trim()) {
      setBatchStatus('warn', 'Vui lòng dán bảng dữ liệu từ Excel trước khi bấm Phân tích.');
      return;
    }
    batchState.workbook = null;
    elBatchSheetRow.style.display = 'none';
    const rows = xlsx.parseDelimitedText(raw);
    populateBatchConfigForRows(rows);
    elBatchPasteBox.style.display = 'none';
  });

  elBatchSheet.addEventListener('change', () => {
    if (!batchState.workbook) return;
    batchState.activeSheet = elBatchSheet.value;
    populateBatchConfigForRows(batchState.workbook.sheets[batchState.activeSheet] || []);
  });

  [elBatchColDate, elBatchColTarget, elBatchColStatus, elBatchDateOrder].forEach((sel) => {
    sel.addEventListener('change', rebuildBatchItemsFromSelectors);
  });

  elBatchCheckOnly.addEventListener('change', updateBatchRunLabel);
  elBatchTol.addEventListener('change', () => {
    try {
      if (chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ mvnp_batch_tol: Math.max(0, Number(elBatchTol.value) || 0) });
      }
    } catch (_) {}
  });

  elBatchSelPending.addEventListener('click', () => {
    batchState.items.forEach((it) => {
      it.selected = !it.markedOk && it.status !== 'ok_existing' && it.status !== 'ok_fixed';
    });
    renderBatchList();
    saveBatchQueueState();
  });

  elBatchSelAll.addEventListener('click', () => {
    batchState.items.forEach((it) => {
      it.selected = true;
    });
    renderBatchList();
    saveBatchQueueState();
  });

  elBatchSelNone.addEventListener('click', () => {
    batchState.items.forEach((it) => {
      it.selected = false;
    });
    renderBatchList();
    saveBatchQueueState();
  });

  if (elBatchClear) {
    elBatchClear.addEventListener('click', () => {
      if (batch && batch.isRunning()) return;
      if (!window.confirm('Xóa toàn bộ danh sách ngày & báo cáo đang lưu trong tab Theo danh sách?')) {
        return;
      }
      batchState.workbook = null;
      batchState.activeSheet = '';
      batchState.rows = [];
      batchState.analysis = null;
      batchState.items = [];
      batchState.lastClickedIdx = -1;
      batchState.lastReport = null;
      elBatchCfg.style.display = 'none';
      if (elBatchToggleCols) elBatchToggleCols.style.display = 'none';
      elBatchStatus.innerHTML = '';
      elBatchStatus.className = '';
      renderBatchList();
      updateBatchExportButton();
      try {
        if (chrome && chrome.storage && chrome.storage.local) {
          chrome.storage.local.remove([BATCH_STATE_KEY, BATCH_REPORT_KEY]);
        }
      } catch (_) {}
      setBatchStatus('info', '🗑 Đã xóa toàn bộ dữ liệu danh sách đã lưu.');
    });
  }

  if (elBatchMonth) {
    elBatchMonth.addEventListener('change', () => {
      const val = elBatchMonth.value;
      if (!val) return;
      const [mm, yyyy] = val.split('/').map(Number);
      const inMonth = batchState.items
        .map((it) => ({ item: it, num: dateKeyToNum(it.dateKey) }))
        .filter((x) => {
          if (x.num === null) return false;
          const y = Math.floor(x.num / 10000);
          const m = Math.floor((x.num % 10000) / 100);
          return y === yyyy && m === mm;
        })
        .sort((a, b) => a.num - b.num);
      if (inMonth.length === 0) return;
      elBatchFrom.value = inMonth[0].item.dateKey;
      elBatchTo.value = inMonth[inMonth.length - 1].item.dateKey;
      const count = applyBatchRangeSelection(inMonth[0].num, inMonth[inMonth.length - 1].num);
      setBatchStatus(
        'info',
        `📅 Đã chọn <strong>${count} ngày</strong> trong tháng <strong>${esc(val)}</strong>${elBatchSkipOk.checked ? ' (đã trừ ngày "ok")' : ''}.`
      );
    });
  }

  function handleSelectRangeClick() {
    const yr = getDefaultListYear();
    const rawFrom = elBatchFrom.value.trim();
    const rawTo = elBatchTo.value.trim();
    if (!rawFrom && !rawTo) {
      setBatchStatus('warn', '⚠️ Nhập ít nhất 1 ô <strong>Từ</strong> hoặc <strong>Đến</strong> (ví dụ 14/07 → 31/07).');
      return;
    }
    let fromNum = rawFrom ? parseFlexibleDateNum(rawFrom, yr) : null;
    let toNum = rawTo ? parseFlexibleDateNum(rawTo, yr) : null;
    if ((rawFrom && fromNum === null) || (rawTo && toNum === null)) {
      setBatchStatus('warn', '⚠️ Định dạng ngày chưa đúng. Dùng <strong>DD/MM</strong> hoặc <strong>DD/MM/YYYY</strong>.');
      return;
    }
    if (fromNum !== null && toNum !== null && fromNum > toNum) {
      const tmp = fromNum;
      fromNum = toNum;
      toNum = tmp;
    }
    const count = applyBatchRangeSelection(fromNum, toNum);
    setBatchStatus(
      'info',
      `📅 Đã chọn <strong>${count} ngày</strong> trong khoảng đã nhập${elBatchSkipOk.checked ? ' (đã trừ ngày "ok")' : ''}.`
    );
  }

  if (elBatchSelRange) {
    elBatchSelRange.addEventListener('click', handleSelectRangeClick);
  }
  [elBatchFrom, elBatchTo].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        handleSelectRangeClick();
      }
    });
  });

  function renderBatchLiveBar() {
    const meta = state.batchLiveMeta;
    const isRunningBatch = Boolean(batch && batch.isRunning());
    if (!meta || !isRunningBatch) {
      elBatchLiveBar.style.display = 'none';
      elBatchLiveBar.innerHTML = '';
      return;
    }
    elBatchLiveBar.style.display = 'block';
    elBatchLiveBar.innerHTML = `
      <div class="mvnp-batch-live-bar">
        <div style="min-width:0;flex:1;">
          <div style="font-weight:700;color:#1e3a8a;">🔄 Đang chạy lô [${meta.dayIndex}/${meta.totalDays}: ${esc(meta.dateKey)}]</div>
          <div style="font-size:10.5px;color:#1d4ed8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(meta.stepLabel || '')}</div>
        </div>
        <div class="mvnp-row" style="gap:4px;flex-shrink:0;">
          <button type="button" id="mvnp-live-to-batch" class="mvnp-btn mvnp-btn-secondary mvnp-btn-xs">📋 Lô</button>
          <button type="button" id="mvnp-live-stop" class="mvnp-btn mvnp-btn-danger mvnp-btn-xs">🛑 Dừng</button>
        </div>
      </div>
    `;
    const btnBack = elBatchLiveBar.querySelector('#mvnp-live-to-batch');
    if (btnBack) btnBack.addEventListener('click', () => switchPanelTab('batch'));
    const btnStop = elBatchLiveBar.querySelector('#mvnp-live-stop');
    if (btnStop) {
      btnStop.addEventListener('click', () => {
        if (batch && batch.isRunning()) batch.abort();
        addLog('🛑 Dừng lô ngay từ tab 1 ngày — bạn có thể thêm/bớt/khóa phiếu trực tiếp tại đây!');
      });
    }
  }

  function applyBatchLiveSyncToSingleTab(sync) {
    if (!sync) return;
    const switchedDay = Boolean(sync.dateKey && sync.dateKey !== state.activeDateKey);
    if (switchedDay && !sync.solveRes) {
      // Clear stale result from previous day before switching to new day's filtering/scanning
      state.result = null;
      state.solutionIndex = 0;
      state.usingSavedPlan = false;
      state.doneStatus.clear();
      state.selectedRefs.clear();
      state.lockedRefs.clear();
    }

    state.batchLiveMeta = {
      dateKey: sync.dateKey,
      dayIndex: sync.dayIndex || 1,
      totalDays: sync.totalDays || 1,
      stepLabel: sync.stepLabel || ''
    };
    state.activeRunningKey = sync.activeInvoiceKey || '';

    if (sync.dateKey) {
      state.activeDateKey = sync.dateKey;
      state.lastAutoPeekDate = sync.dateKey;
    }
    if (Number.isFinite(sync.target)) {
      elTarget.value = solver.formatMoneyVND(sync.target);
    }
    if (Array.isArray(sync.vouchers)) {
      state.vouchers = sync.vouchers;
    }
    if (sync.readMeta) {
      state.readMeta = sync.readMeta;
    }
    if (Array.isArray(sync.lockedEntries)) {
      state.lockedRefs.clear();
      for (const lk of sync.lockedEntries) {
        const entry = normalizeLockedEntry(lk, lk && lk.reason);
        if (entry.key) state.lockedRefs.set(entry.key, entry);
      }
    }
    if (sync.solveRes && sync.solveRes.ok) {
      state.result = sync.solveRes;
      state.solutionIndex = 0;
      state.usingSavedPlan = false;
      syncSelectionFromSolution();
    }
    if (Array.isArray(sync.doneKeys)) {
      state.doneStatus.clear();
      for (const dk of sync.doneKeys) {
        state.doneStatus.set(dk, 'saved');
        state.selectedRefs.delete(dk);
      }
    }

    if (state.activeDateKey && sync.solveRes && sync.solveRes.ok && state.result === sync.solveRes) {
      saveCurrentPlanForDate(state.activeDateKey);
    }

    // Auto-switch to "1 ngày" tab when batch starts editing a day if user kept auto-view checked
    if (sync.phase === 'editing' && elBatchAutoView && elBatchAutoView.checked && batchState.mode !== 'single') {
      switchPanelTab('single');
    }

    renderBatchLiveBar();
    renderResult();

    // Keep currently running invoice card visible inside tab "1 ngày"
    if (state.activeRunningKey && batchState.mode === 'single') {
      const card = elList.querySelector(`[data-item-key="${CSS.escape(state.activeRunningKey)}"]`);
      if (card) card.scrollIntoView({ block: 'nearest' });
    }
  }

  if (elBatchToggleCols) {
    elBatchToggleCols.addEventListener('click', () => {
      const show = elBatchCfg.style.display === 'none';
      elBatchCfg.style.display = show ? 'flex' : 'none';
      elBatchToggleCols.textContent = show ? 'Ẩn chỉnh cột' : 'Chỉnh cột';
    });
  }

  function setBatchRunningUi(isRunning) {
    updateBatchStepper(isRunning);
    elBatchBtnUpload.disabled = isRunning;
    elBatchBtnPasteToggle.disabled = isRunning;
    elBatchBtnRun.disabled = isRunning;
    elBatchBtnStop.disabled = !isRunning;
    elBatchColDate.disabled = isRunning;
    elBatchColTarget.disabled = isRunning;
    elBatchColStatus.disabled = isRunning;
    elBatchDateOrder.disabled = isRunning;
    elBatchTol.disabled = isRunning;
    elBatchCheckOnly.disabled = isRunning;
    elBatchSelPending.disabled = isRunning;
    elBatchSelAll.disabled = isRunning;
    elBatchSelNone.disabled = isRunning;
    // Keep Tab "1 ngày" UNLOCKED so user can watch live operations anytime!
    elTabSingle.disabled = false;
    elBtnSolve.disabled = isRunning;
    elBtnRunAll.disabled = isRunning;
    elBtnStop.disabled = !isRunning;
    if (!isRunning) {
      state.batchLiveMeta = null;
      state.activeRunningKey = '';
      renderBatchLiveBar();
      renderResult();
    }
  }

  elBatchBtnStop.addEventListener('click', () => {
    if (batch && batch.isRunning()) {
      batch.abort();
      addLog('🛑 Đang dừng lô chạy danh sách...');
    }
  });

  elBatchBtnExport.addEventListener('click', async () => {
    if (!xlsx || !batchState.lastReport) return;
    try {
      const fname = await xlsx.downloadReportXlsx(
        batchState.lastReport.summaryRows,
        batchState.lastReport.detailRows
      );
      setBatchStatus('ok', `📊 Đã tải file báo cáo <strong>${esc(fname)}</strong>!`);
    } catch (err) {
      setBatchStatus('err', `❌ Lỗi xuất file Excel: ${esc((err && err.message) || err)}`);
    }
  });

  elBatchBtnRun.addEventListener('click', async () => {
    if (!batch || !xlsx) return;
    const selectedItems = batchState.items.filter((it) => it.selected);
    if (!selectedItems.length) {
      setBatchStatus('warn', 'Chưa chọn ngày nào để chạy.');
      return;
    }

    // Reset statuses for selected items
    for (const it of selectedItems) {
      it.status = 'pending';
      it.progressText = '';
      it.result = null;
    }

    const tol = Math.max(0, Number(elBatchTol.value) || 0);
    const maxChanges = Math.max(1, Math.min(20, Number(elMaxChanges.value) || 10));
    const debtAcc = elDebtAcc.value.trim() || '1388';
    const checkOnly = Boolean(elBatchCheckOnly.checked);

    setBatchRunningUi(true);
    setLogExpanded(true);
    renderBatchList();
    setBatchStatus(
      'info',
      `⏳ Đang chạy tự động <strong>${selectedItems.length} ngày</strong> (Ngưỡng lệch ≤ ${esc(solver.formatMoneyVND(tol))}đ)... Bấm <strong>ESC</strong> bất kỳ lúc nào để dừng.`
    );

    try {
      const res = await batch.runBatchDays(
        selectedItems,
        {
          tolerance: tol,
          maxChanges: maxChanges,
          debtAccount: debtAcc,
          checkOnly: checkOnly,
          getLockedEntriesForDate: (dk) => (state.datePlans[dk] && state.datePlans[dk].lockedRefs) || []
        },
        {
          onLog: addLog,
          onLiveDaySync: applyBatchLiveSyncToSingleTab,
          onProgressReport: (sRows, dRows) => {
            saveLastBatchReport(sRows, dRows);
          },
          onDayUpdate: (itemId, patch) => {
            const target = batchState.items.find((x) => x.id === itemId);
            if (target) {
              Object.assign(target, patch);
              if (patch.status === 'ok_existing' || patch.status === 'ok_fixed') {
                target.selected = false;
              }
              renderBatchList();
              saveBatchQueueState();
              // Scroll active row into view inside batch list
              const rowEl = elBatchList.querySelector(`[data-batch-id="${CSS.escape(itemId)}"]`);
              if (rowEl && patch.status === 'running') {
                rowEl.scrollIntoView({ block: 'nearest' });
              }
            }
          }
        }
      );

      // If user stopped midway while watching tab "1 ngày", KEEP them on tab "1 ngày" so they can tweak/lock/resume immediately!
      // If batch ran to completion cleanly, return to tab "Theo danh sách" so they see the full multi-day summary & export button.
      if (!res.aborted && batchState.mode === 'single') {
        switchPanelTab('batch');
      }

      if (telemetry && typeof telemetry.reportRun === 'function') {
        const st = res.stats || {};
        const runStatus = res.aborted ? 'ABORTED' : st.errDays > 0 || st.warnDays > 0 ? 'WARN' : 'OK';
        telemetry.reportRun('batch_done', runStatus, {
          totalSelected: selectedItems.length,
          completedDays: st.total || 0,
          okDays: st.okDays || 0,
          warnDays: st.warnDays || 0,
          errDays: st.errDays || 0,
          checkOnly: Boolean(checkOnly)
        });
      }

      if (res.summaryRows && res.summaryRows.length > 0) {
        saveLastBatchReport(res.summaryRows, res.detailRows);
        let exportMsg = '';
        try {
          const fname = await xlsx.downloadReportXlsx(res.summaryRows, res.detailRows);
          exportMsg = ` Đã tự tải file báo cáo <strong>${esc(fname)}</strong>.`;
        } catch (expErr) {
          exportMsg = ` (Bấm nút <strong>📊 Xuất báo cáo Excel</strong> bên dưới để tải file).`;
        }

        const st = res.stats;
        setBatchStatus(
          res.aborted ? 'warn' : st.errDays > 0 || st.warnDays > 0 ? 'warn' : 'ok',
          `${res.aborted ? '🛑 Đã dừng sớm' : '🎉 Hoàn tất lô'}: <strong>${st.total}/${selectedItems.length} ngày</strong> — ✅ Khớp: <strong>${st.okDays}</strong> | ⚠️ Bỏ qua/Lệch: <strong>${st.warnDays}</strong> | ❌ Lỗi: <strong>${st.errDays}</strong>.${exportMsg}`
        );
      } else if (res.aborted) {
        setBatchStatus('warn', '🛑 Đã dừng khẩn cấp trước khi hoàn tất ngày nào.');
      }
    } catch (err) {
      setBatchStatus('err', `❌ Lỗi chạy danh sách: ${esc((err && err.message) || err)}`);
      if (telemetry && typeof telemetry.reportError === 'function') {
        telemetry.reportError('batch_fatal_error', 'run_batch', err, {
          recentLogs: state.logs.slice(-10)
        });
      }
    } finally {
      setBatchRunningUi(false);
      renderBatchList();
    }
  });
})();
