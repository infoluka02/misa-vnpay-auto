/**
 * MISA VNPay Auto — Anonymized Error Tracking Receiver (Google Apps Script, V8)
 *
 * Cách cài đặt (1 phút):
 * 1. Mở Google Sheet "MISA VNPay Auto - Error Tracking"
 * 2. Vào menu: Tiện ích mở rộng (Extensions) -> Apps Script
 * 3. Xóa code mẫu, dán toàn bộ nội dung file này vào -> Lưu (Ctrl+S)
 * 4. Bấm Triển khai (Deploy) -> Triển khai mới (New deployment)
 *    - Loại (Select type): Ứng dụng web (Web app)
 *    - Thực thi với tư cách (Execute as): Tôi (Me)
 *    - Người có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 * 5. Bấm Triển khai -> Cấp quyền -> Copy link Web app (https://script.google.com/macros/s/.../exec)
 * 6. Dán link đó vào mục ⚙ Cài đặt trong Extension (hoặc lưu vào GitHub Secret ERROR_WEBHOOK_URL để tự gắn cho mọi máy).
 */

const SHEET_NAME = 'ErrorLogs';
const HEADERS = [
  'Timestamp',
  'Version',
  'MachineId',
  'Source',
  'Step',
  'ErrorMessage',
  'MisaPath',
  'Viewport',
  'ContextJSON',
  'Status'
];
const MAX_ROWS = 5000;

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/** Prevent spreadsheet formula injection (=, +, -, @, tab, newline prefix). */
function safeCell(val, maxLen) {
  let s = String(val == null ? '' : val).trim();
  if (maxLen && s.length > maxLen) {
    s = s.slice(0, maxLen) + '…';
  }
  if (/^[=+\-@\t\r]/.test(s)) {
    s = "'" + s;
  }
  return s;
}

function getOrInitSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.getRange(1, 1, 1, HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#0F766E')
      .setFontColor('#FFFFFF')
      .setHorizontalAlignment('center');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  if (params.action === 'recent') {
    try {
      // Separate token for reading logs so existing extensions can keep posting logs without breaking.
      const readToken = PropertiesService.getScriptProperties().getProperty('READ_LOG_TOKEN');
      if (!readToken) {
        return jsonResponse({
          ok: false,
          error: 'READ_LOG_TOKEN chưa được cấu hình trong Project Settings -> Script Properties.'
        });
      }
      if (String(params.token || '') !== readToken) {
        return jsonResponse({ ok: false, error: 'Unauthorized' });
      }

      const sheet = getOrInitSheet();
      const lastRow = sheet.getLastRow();
      if (lastRow <= 1) {
        return jsonResponse({ ok: true, totalRows: 0, rows: [] });
      }
      const limit = Math.max(1, Math.min(100, Number(params.limit) || 20));
      const dataRows = lastRow - 1;
      const take = Math.min(limit, dataRows);
      const startRow = lastRow - take + 1;
      const values = sheet.getRange(startRow, 1, take, HEADERS.length).getValues();
      const rows = values.map((r) => {
        const obj = {};
        for (let i = 0; i < HEADERS.length; i++) obj[HEADERS[i]] = r[i];
        return obj;
      });
      return jsonResponse({ ok: true, totalRows: dataRows, rows: rows });
    } catch (err) {
      return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
    }
  }

  return jsonResponse({
    ok: true,
    service: 'misa-vnpay-auto-error-tracker',
    time: new Date().toISOString()
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return jsonResponse({ ok: false, error: 'Server busy, retry later' });
  }

  try {
    const rawBody = (e && e.postData && e.postData.contents) || '';
    if (!rawBody || rawBody.length > 32000) {
      return jsonResponse({ ok: false, error: 'Empty or oversized payload' });
    }

    const payload = JSON.parse(rawBody);

    // Optional shared token check: set Script Property TELEMETRY_TOKEN to enforce.
    const expectedToken = PropertiesService.getScriptProperties().getProperty('TELEMETRY_TOKEN');
    if (expectedToken && String(payload.token || '') !== expectedToken) {
      return jsonResponse({ ok: false, error: 'Unauthorized' });
    }

    // Basic per-machine rate limit: max 30 requests per 5 minutes.
    const machineKey = 'rl_' + safeCell(payload.machineId || 'anon', 30).replace(/[^A-Za-z0-9_-]/g, '');
    const cache = CacheService.getScriptCache();
    const currentCount = Number(cache.get(machineKey) || '0');
    if (currentCount >= 30) {
      return jsonResponse({ ok: false, error: 'Rate limit exceeded' });
    }
    cache.put(machineKey, String(currentCount + 1), 300);

    const sheet = getOrInitSheet();

    // Trim oldest rows if sheet grows past MAX_ROWS
    if (sheet.getLastRow() >= MAX_ROWS) {
      sheet.deleteRows(2, 500);
    }

    const vnTime = Utilities.formatDate(
      new Date(),
      'Asia/Ho_Chi_Minh',
      'dd/MM/yyyy HH:mm:ss'
    );

    const contextStr =
      typeof payload.context === 'string'
        ? payload.context
        : JSON.stringify(payload.context || {});

    const rawStatus = String(payload.status || '').trim().toUpperCase();
    const allowedStatuses = ['OK', 'WARN', 'ABORTED', 'NEW', 'TEST_OK'];
    const statusText = allowedStatuses.includes(rawStatus)
      ? rawStatus
      : payload.source === 'test_ping'
        ? 'TEST_OK'
        : 'NEW';

    const row = [
      vnTime,
      safeCell(payload.version || '', 20),
      safeCell(payload.machineId || '', 30),
      safeCell(payload.source || 'unknown', 40),
      safeCell(payload.step || '', 80),
      safeCell(payload.message || '', 800),
      safeCell(payload.misaPath || '', 120),
      safeCell(payload.viewport || '', 30),
      safeCell(contextStr, 3500),
      statusText
    ];

    const targetRow = sheet.getLastRow() + 1;
    sheet.getRange(targetRow, 1, 1, row.length).setValues([row]);

    return jsonResponse({ ok: true, row: targetRow });
  } catch (err) {
    console.error('doPost error:', err);
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}
