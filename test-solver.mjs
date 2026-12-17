import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const solver = require('./solver.js');

// 1. Money parsing tests (MISA Vietnamese format + US + plain)
assert.equal(solver.parseMoneyVND('2.833.025'), 2833025);
assert.equal(solver.parseMoneyVND('22.000'), 22000);
assert.equal(solver.parseMoneyVND('38.281'), 38281);
assert.equal(solver.parseMoneyVND('434.003'), 434003);
assert.equal(solver.parseMoneyVND('2,833,025'), 2833025);
assert.equal(solver.parseMoneyVND('2833025'), 2833025);
assert.equal(solver.parseMoneyVND('2.833.025,50'), 2833025.5);
assert.equal(solver.parseMoneyVND('140.001 đ'), 140001);

// 2. Status classification tests
assert.equal(solver.classifyPaymentStatus('Chưa thanh toán'), 'unpaid');
assert.equal(solver.classifyPaymentStatus('CHƯA THANH TOÁN'), 'unpaid');
assert.equal(solver.classifyPaymentStatus('Đã thanh toán'), 'paid');
assert.equal(solver.classifyPaymentStatus('ĐÃ THANH TOÁN'), 'paid');
assert.equal(solver.classifyPaymentStatus('Thanh toán một phần'), 'partial');

// 3. Test scenario matching Image 2 (dropping 2 unpaid rows: 38.281 and 43.280)
{
  const vouchers = [
    { refNo: 'PT15750', amount: '206.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT15749', amount: '78.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT15747', amount: '38.281', statusText: 'Chưa thanh toán' },
    { refNo: 'PT15746', amount: '43.280', statusText: 'Chưa thanh toán' },
    { refNo: 'PT15745', amount: '95.599', statusText: 'Chưa thanh toán' },
    { refNo: 'PT15744', amount: '121.800', statusText: 'Chưa thanh toán' },
    { refNo: 'PT15743', amount: '140.001', statusText: 'Chưa thanh toán' },
    { refNo: 'PT05843', amount: '434.003', statusText: 'Đã thanh toán' },
    { refNo: 'PT05842', amount: '60.000', statusText: 'Đã thanh toán' }
  ];
  // Sum of unpaid except 38281 & 43280 = 206000 + 78000 + 95599 + 121800 + 140001 = 641400
  const res = solver.solveReconciliation(vouchers, '641.400');
  assert.equal(res.ok, true);
  assert.equal(res.foundExact, true);
  assert.equal(res.solutions[0].changeCount, 2);
  assert.equal(res.solutions[0].diff, 0);
  const refs = res.solutions[0].changes.map((c) => c.voucher.refNo);
  assert.deepEqual(refs, ['PT15747', 'PT15746']);
  assert.equal(res.solutions[0].changes[0].direction, 'UNPAID_TO_PAID');
  assert.equal(res.solutions[0].hasPaidToUnpaid, false);
}

// 4. Paid -> Unpaid test (needs TK 1388)
{
  const vouchers = [
    { refNo: 'PT01', amount: '100.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT02', amount: '45.900', statusText: 'Đã thanh toán' },
    { refNo: 'PT03', amount: '25.900', statusText: 'Đã thanh toán' }
  ];
  const res = solver.solveReconciliation(vouchers, '145.900');
  assert.equal(res.ok, true);
  assert.equal(res.foundExact, true);
  assert.equal(res.solutions[0].changeCount, 1);
  assert.equal(res.solutions[0].changes[0].voucher.refNo, 'PT02');
  assert.equal(res.solutions[0].changes[0].direction, 'PAID_TO_UNPAID');
  assert.equal(res.solutions[0].changes[0].needsAccount1388, true);
  assert.equal(res.solutions[0].hasPaidToUnpaid, true);
}

// 5. Mixed flip test (1 Unpaid->Paid AND 1 Paid->Unpaid)
{
  const vouchers = [
    { refNo: 'PT01', amount: '100.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT02', amount: '30.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT03', amount: '55.000', statusText: 'Đã thanh toán' }
  ];
  // Currently unpaid = 130.000. Target = 155.000 => need +25.000 = +55.000 - 30.000
  const res = solver.solveReconciliation(vouchers, 155000);
  assert.equal(res.foundExact, true);
  assert.equal(res.solutions[0].changeCount, 2);
  assert.equal(res.solutions[0].finalSum, 155000);
  assert.equal(res.solutions[0].hasPaidToUnpaid, true);
}

// 6. Multiple optimal solutions & duplicate peer detection
{
  const vouchers = [
    { refNo: 'PT01', amount: '100.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT02', amount: '50.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT03', amount: '50.000', statusText: 'Chưa thanh toán' }, // duplicate peer of PT02
    { refNo: 'PT04', amount: '30.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT05', amount: '20.000', statusText: 'Chưa thanh toán' }
  ];
  // Unpaid = 250.000. Target = 200.000 => need -50.000 (k=1 picks PT02 and notes peer PT03)
  const res = solver.solveReconciliation(vouchers, 200000);
  assert.equal(res.foundExact, true);
  assert.equal(res.solutions[0].changeCount, 1);
  assert.equal(res.solutions[0].changes[0].duplicatePeers.length, 1);
  assert.equal(res.solutions[0].changes[0].duplicatePeers[0].refNo, 'PT03');
}

// 7. Two distinct k=2 solutions (no k=1 solution)
{
  const vouchers = [
    { refNo: 'PT01', amount: '100.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT02', amount: '40.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT03', amount: '10.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT04', amount: '30.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT05', amount: '20.000', statusText: 'Chưa thanh toán' }
  ];
  // Unpaid = 200.000. Target = 150.000 => need -50.000 => (40k+10k) OR (30k+20k)
  const res = solver.solveReconciliation(vouchers, 150000, { maxSolutions: 5 });
  assert.equal(res.foundExact, true);
  assert.equal(res.solutions.length, 2);
  assert.equal(res.solutions[0].changeCount, 2);
  assert.equal(res.solutions[1].changeCount, 2);
}

// 8. Already exact (0 flips)
{
  const vouchers = [
    { refNo: 'PT01', amount: '100.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT02', amount: '50.000', statusText: 'Đã thanh toán' }
  ];
  const res = solver.solveReconciliation(vouchers, 100000);
  assert.equal(res.foundExact, true);
  assert.equal(res.solutions[0].changeCount, 0);
}

// 9. Locked/excluded voucher (e.g. linked <Thu tiền>, cannot unpost) keeps its amount in sumUnpaid and forces alternative solution
{
  const vouchers = [
    { refNo: 'PT10819', amount: '32.500', statusText: 'Chưa thanh toán' }, // locked!
    { refNo: 'PT01', amount: '100.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT02', amount: '70.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT03', amount: '37.500', statusText: 'Đã thanh toán' }
  ];
  // sumUnpaid = 202.500. Target = 170.000 => need -32.500.
  // Without exclusion, solver picks PT10819 (k=1).
  const resNormal = solver.solveReconciliation(vouchers, 170000);
  assert.equal(resNormal.solutions[0].changeCount, 1);
  assert.equal(resNormal.solutions[0].changes[0].voucher.refNo, 'PT10819');

  // With PT10819 excluded, PT10819 MUST remain unpaid in finalSum, and solver must find -70.000 + 37.500 = -32.500 (k=2)!
  const resLocked = solver.solveReconciliation(vouchers, 170000, { excludedRefs: ['PT10819'] });
  assert.equal(resLocked.ok, true);
  assert.equal(resLocked.foundExact, true);
  assert.equal(resLocked.sumUnpaid, 202500);
  assert.equal(resLocked.lockedCount, 1);
  assert.equal(resLocked.solutions[0].changeCount, 2);
  assert.equal(resLocked.solutions[0].finalSum, 170000);
  const refs = resLocked.solutions[0].changes.map((c) => c.voucher.refNo).sort();
  assert.deepEqual(refs, ['PT02', 'PT03']);
  assert.ok(resLocked.solutions[0].keptUnpaid.some((v) => v.refNo === 'PT10819'));
}

// 10. Locked duplicate-amount voucher is excluded from duplicatePeers
{
  const vouchers = [
    { refNo: 'PT01', amount: '100.000', statusText: 'Chưa thanh toán' },
    { refNo: 'PT02', amount: '50.000', statusText: 'Chưa thanh toán' }, // locked!
    { refNo: 'PT03', amount: '50.000', statusText: 'Chưa thanh toán' }
  ];
  const res = solver.solveReconciliation(vouchers, 150000, { excludedRefs: ['pt02'] });
  assert.equal(res.foundExact, true);
  assert.equal(res.solutions[0].changeCount, 1);
  assert.equal(res.solutions[0].changes[0].voucher.refNo, 'PT03');
  assert.equal(res.solutions[0].changes[0].duplicatePeers.length, 0);
}

// 11. Locking by Số hóa đơn (INV:00005200 / 00005200) works even if Số chứng từ changes
{
  const vouchers = [
    { key: 'INV:00005200', invNo: '00005200', refNo: 'PT10819', amount: '32.500', statusText: 'Chưa thanh toán' },
    { key: 'INV:00005201', invNo: '00005201', refNo: 'PT10820', amount: '100.000', statusText: 'Chưa thanh toán' },
    { key: 'INV:00005202', invNo: '00005202', refNo: 'PT10821', amount: '70.000', statusText: 'Chưa thanh toán' },
    { key: 'INV:00005203', invNo: '00005203', refNo: 'PT10822', amount: '37.500', statusText: 'Đã thanh toán' }
  ];
  const res = solver.solveReconciliation(vouchers, 170000, { excludedRefs: ['INV:00005200'] });
  assert.equal(res.foundExact, true);
  assert.equal(res.lockedCount, 1);
  const invs = res.solutions[0].changes.map((c) => c.voucher.invNo).sort();
  assert.deepEqual(invs, ['00005202', '00005203']);
}

// 12. Complement search solves all-unpaid days needing > maxChanges flips (like 14/07..26/07!)
{
  const vouchers = [];
  // 17 unpaid vouchers: total = 965.000, target = 160.000 => need -805.000.
  // Max possible sum of any 8 vouchers is 512.000 < 805.000, so forward k<=8 CANNOT reach target!
  // Complement search keeps 3 vouchers (45k + 55k + 60k = 160k) and flips the other 14 in milliseconds!
  const keepAmounts = [45000, 55000, 60000]; // sum = 160.000
  const flipAmounts = [51000, 52000, 53000, 54000, 56000, 57000, 58000, 59000, 61000, 62000, 63000, 64000, 52500, 62500];
  let idx = 1;
  for (const a of keepAmounts.concat(flipAmounts)) {
    vouchers.push({
      key: `INV:0000${6000 + idx}`,
      invNo: `0000${6000 + idx}`,
      refNo: `PT${6000 + idx}`,
      amount: a,
      statusText: 'Chưa thanh toán'
    });
    idx++;
  }
  const res = solver.solveReconciliation(vouchers, 160000, { maxChanges: 8, tolerance: 1000 });
  assert.equal(res.ok, true);
  assert.equal(res.foundExact, true);
  assert.equal(res.withinTolerance, true);
  assert.equal(res.usedComplement, true);
  assert.equal(res.solutions[0].finalSum, 160000);
  assert.equal(res.solutions[0].changeCount, 14);
  assert.equal(res.solutions[0].keptUnpaid.length, 3);
}

// 13. Tolerance check (4 VND rounding diff within 1000 VND tolerance vs 15000 VND exceeding tolerance)
{
  const vouchers = [
    { invNo: '00007001', refNo: 'PT1', amount: 1000004, statusText: 'Chưa thanh toán' },
    { invNo: '00007002', refNo: 'PT2', amount: 842000, statusText: 'Chưa thanh toán' },
    { invNo: '00007003', refNo: 'PT3', amount: 500000, statusText: 'Chưa thanh toán' }
  ];
  const resOk = solver.solveReconciliation(vouchers, 1842000, { tolerance: 1000 });
  assert.equal(resOk.withinTolerance, true);
  assert.equal(resOk.solutions[0].finalSum, 1842004);
  assert.equal(resOk.solutions[0].diff, -4);

  const resOver = solver.solveReconciliation(vouchers, 1800000, { tolerance: 1000 });
  assert.equal(resOver.withinTolerance, false);
}

// Test 14: High-volume day (252 vouchers) requiring > maxChanges (18 flips) via Phase 3 heuristic
{
  const vouchers = [];
  let sumAll = 0;
  let flipSum = 0;
  for (let i = 0; i < 252; i++) {
    const amt = 35000 + ((i * 7919) % 450000);
    sumAll += amt;
    if (i < 18) flipSum += amt;
    vouchers.push({
      invNo: String(6400 + i).padStart(8, '0'),
      refNo: 'PT' + (9500 + i),
      amount: amt,
      statusText: 'Chưa thanh toán'
    });
  }
  const target = sumAll - flipSum;
  const res = solver.solveReconciliation(vouchers, target, { maxChanges: 10, tolerance: 5000 });
  assert.equal(res.ok, true);
  assert.equal(res.withinTolerance, true);
  assert.ok(Math.abs(res.solutions[0].diff) <= 5000);
}

// Test 15: High-volume day (252 vouchers) requiring >200 Paid -> Unpaid flips (keep 4 Paid) via searchKeepPaid
{
  const vouchers = [];
  let sumAll = 0;
  for (let i = 0; i < 42; i++) {
    const amt = 30999 + i * 500;
    sumAll += amt;
    vouchers.push({ invNo: String(6160 + i).padStart(8, '0'), refNo: 'PT' + (9300 + i), amount: amt, statusText: 'Chưa thanh toán' });
  }
  const keepPaid = [105274, 146000, 110999, 85046]; // sum = 447,319
  let keepSum = 0;
  for (let i = 0; i < 210; i++) {
    const amt = i < 4 ? keepPaid[i] : 27000 + ((i * 3571) % 250000);
    sumAll += amt;
    if (i < 4) keepSum += amt;
    vouchers.push({ invNo: String(6210 + i).padStart(8, '0'), refNo: 'PT' + (6160 + i), amount: amt, statusText: 'Đã thanh toán' });
  }
  const target = sumAll - keepSum;
  const res = solver.solveReconciliation(vouchers, target, { maxChanges: 10, tolerance: 5000 });
  assert.equal(res.ok, true);
  assert.equal(res.foundExact, true);
  assert.equal(res.usedComplement, true);
  assert.equal(res.solutions[0].diff, 0);
}

console.log('ALL SOLVER TESTS PASSED!');
