import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('./telemetry.js', import.meta.url), 'utf8');
const store = {};
const sandbox = {
  console,
  window: undefined,
  location: { pathname: '/app/SA/SAVoucher' },
  chrome: {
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

// 6. Opt-out toggle
tel.saveConfig({ enabled: false });
assert.equal(tel.getConfig().enabled, false);
assert.equal(tel.getConfig().ready, false);
const errRes = await tel.reportError('test', 'step', 'boom');
assert.equal(errRes.skipped, 'disabled');
const runRes = await tel.reportRun('test', 'OK', {});
assert.equal(runRes.skipped, 'disabled');

console.log('ALL TELEMETRY TESTS PASSED!');
