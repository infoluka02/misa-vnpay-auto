import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('./telemetry.js', import.meta.url), 'utf8');
const store = {};
let sentPayloads = [];
const sandbox = {
  console,
  window: undefined,
  location: { pathname: '/app/SA/SAVoucher' },
  MisaVnpEditor: {
    captureFormStructure: () => ({
      detailDetected: true,
      detectedActions: { boGhi: false, sua: false, cat: true, closeDebug: { big: 'x'.repeat(200) } },
      buttons: [
        { text: 'Cất', cls: 'ms-btn primary extra1 extra2', disabled: false },
        { text: 'Bỏ ghi', cls: 'ms-btn secondary', disabled: true }
      ],
      tables: [
        { headers: ['Mã hàng', 'TK công nợ', 'Thành tiền', ''] }
      ],
      radios: [
        { label: 'Chưa thu tiền', checked: true, disabled: false },
        { label: 'Thu tiền ngay', checked: false, disabled: false }
      ],
      dialogs: [
        { cls: 'ms-popup-warn', text: 'Khách hàng Nguyễn Văn A 1.500.000đ' }
      ]
    })
  },
  chrome: {
    runtime: {
      getManifest: () => ({ version: '2.2.27' }),
      sendMessage: (msg, cb) => {
        sentPayloads.push(msg.payload);
        cb({ ok: true, row: 1 });
      }
    },
    storage: {
      local: {
        get: (keys, cb) => {
          const out = {};
          for (const k of keys) if (k in store) out[k] = store[k];
          cb(out);
        },
        set: (obj) => Object.assign(store, obj)
      }
    }
  },
  Date,
  Math,
  Map,
  Set,
  Array,
  Object,
  String,
  Number,
  Boolean,
  RegExp,
  JSON,
  Promise
};

vm.runInNewContext(src, sandbox);
const tel = sandbox.MisaVnpTelemetry;
const s = tel.sanitizeText;

// 1. Tax codes
assert.ok(s('MST 0101234567-001').includes('<taxcode>'));
assert.ok(s('0101234567').includes('<taxcode>'));

// 2. Date formats
const dateOut = s('Ngay 22/12/2026 | 22-12-2026 | 22.12.2026 | 2026/12/22 | 2026-12-22');
assert.equal((dateOut.match(/<date>/g) || []).length, 5, dateOut);

// 3. Money amounts including small <= 4 digits with đ/₫/VND
const amtOut = s('Phi 50đ, 5000đ, 1.922.000₫, 100 VND');
assert.equal((amtOut.match(/<amt>đ/g) || []).length, 4, amtOut);

// 4. Invoice / voucher refs & email
assert.ok(s('HD 123456').includes('HĐ <num>'));
assert.ok(s('PT001234').includes('<ref>'));
assert.ok(s('NVK00012').includes('<ref>'));
assert.ok(s('abc@example.com').includes('<email>'));

// 5. Accented and unaccented customer / company names
assert.ok(!s('Khách hàng: Nguyễn Văn A').includes('Nguyễn'));
assert.ok(!s('Khach hang: Nguyen Van A').includes('Nguyen'));
assert.ok(!s('CÔNG TY TNHH ABC').includes('ABC'));

// 6. DOM selector diagnostics (visibleButtons, tableHeaders, radioLabels) + dialog text redaction + 3400 cap
tel.saveConfig({
  enabled: true,
  customUrl: 'https://script.google.com/macros/s/TEST_DEPLOYMENT_ID_123/exec'
});
const domErrRes = await tel.reportError('single_edit_error', 'edit', 'Không tìm thấy cột TK công nợ', {
  recentLogs: Array.from({ length: 15 }, (_, i) => `[17:00:${String(i).padStart(2, '0')}] Log ${i} ` + 'a'.repeat(140))
});
assert.equal(domErrRes.ok, true);
assert.equal(sentPayloads.length, 1);
const sentCtx = sentPayloads[0].context;
const serialized = JSON.stringify(sentCtx);
assert.ok(serialized.length <= 3400, 'ContextJSON must stay <= 3400 chars, got ' + serialized.length);
assert.ok(Array.isArray(sentCtx.visibleButtons) && sentCtx.visibleButtons.length === 2);
assert.deepEqual(sentCtx.tableHeaders, [['Mã hàng', 'TK công nợ', 'Thành tiền']]);
assert.ok(Array.isArray(sentCtx.radioLabels) && sentCtx.radioLabels.length === 2);
assert.ok(!serialized.includes('Nguyễn Văn A'), 'Dialog text must never leak');
assert.equal(sentCtx.dialogs[0].hasText, true);

// 7. Telemetry URL validation (Apps Script + Cloudflare Workers)
assert.equal(tel.isValidAppsScriptUrl('https://script.google.com/macros/s/ABC_123/exec'), true);
assert.equal(tel.isValidAppsScriptUrl('https://misa-vnpay-telemetry.example.workers.dev'), true);
assert.equal(tel.isValidAppsScriptUrl('https://misa-vnpay-telemetry.example.workers.dev/ingest'), true);
assert.equal(tel.isValidAppsScriptUrl('http://misa-vnpay-telemetry.example.workers.dev'), false);
assert.equal(tel.isValidAppsScriptUrl('https://evil.com/steal'), false);

// 8. Opt-out toggle
tel.saveConfig({ enabled: false });
assert.equal(tel.getConfig().enabled, false);
assert.equal(tel.getConfig().ready, false);
const errRes = await tel.reportError('test', 'step', 'boom');
assert.equal(errRes.skipped, 'disabled');
const runRes = await tel.reportRun('test', 'OK', {});
assert.equal(runRes.skipped, 'disabled');

console.log('ALL TELEMETRY TESTS PASSED!');
