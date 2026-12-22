/**
 * MISA VNPay Reconciliation Solver
 * Exact JS port of TimGiaoDichGanNhat_FSEL / fsel_TimDelta (Branch & Bound + Iterative Deepening)
 * Upgraded with:
 * - Exact scaled-integer arithmetic (zero float drift)
 * - Multiple optimal solutions at minimum flip count k
 * - Duplicate-amount peer detection (lets user swap identical-amount vouchers)
 */
(function (root) {
  'use strict';

  const SCALE = 100; // Supports up to 2 decimal digits safely up to 90 trillion VND

  function toScaled(value) {
    return Math.round(Number(value) * SCALE);
  }

  function fromScaled(scaled) {
    return scaled / SCALE;
  }

  /**
   * Parse Vietnamese/US formatted money string into a JS Number.
   * Examples: "2.833.025" -> 2833025, "38.281" -> 38281, "2,833,025" -> 2833025,
   *           "2.833.025,50" -> 2833025.5, "2833025" -> 2833025
   */
  function parseMoneyVND(raw) {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? raw : NaN;
    }
    if (raw === null || raw === undefined) return NaN;
    let s = String(raw)
      .normalize('NFC')
      .replace(/[₫đ\s]/gi, '')
      .replace(/vnd/gi, '')
      .trim();

    if (!s) return NaN;

    let sign = 1;
    if (s.startsWith('-')) {
      sign = -1;
      s = s.slice(1);
    } else if (s.startsWith('+')) {
      s = s.slice(1);
    }

    // Remove stray non-numeric characters except . and ,
    if (/[^0-9.,]/.test(s)) return NaN;

    let normalized;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
      // Vietnamese format: 2.833.025 or 2.833.025,50
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
      // US format: 2,833,025 or 2,833,025.50
      normalized = s.replace(/,/g, '');
    } else if (/^\d+\.\d{3}$/.test(s)) {
      // Single dot followed by 3 digits in MISA VND (e.g. 22.000, 38.281)
      normalized = s.replace(/\./g, '');
    } else if (/^\d+,\d{3}$/.test(s)) {
      normalized = s.replace(/,/g, '');
    } else if (s.includes(',') && !s.includes('.')) {
      // Decimal comma like 123,5
      normalized = s.replace(',', '.');
    } else {
      normalized = s;
    }

    const num = Number(normalized);
    return Number.isFinite(num) ? sign * num : NaN;
  }

  function formatMoneyVND(amount) {
    if (!Number.isFinite(amount)) return '0';
    const hasDecimal = Math.abs(amount - Math.round(amount)) > 1e-6;
    return amount.toLocaleString('vi-VN', {
      minimumFractionDigits: hasDecimal ? 2 : 0,
      maximumFractionDigits: hasDecimal ? 2 : 0
    });
  }

  /**
   * Classify MISA payment status column ("TT thanh toán").
   * Returns: 'unpaid' | 'paid' | 'partial' | 'unknown'
   */
  function classifyPaymentStatus(raw) {
    if (raw === null || raw === undefined) return 'unknown';
    const s = String(raw).normalize('NFC').toLowerCase().trim();
    if (!s) return 'unknown';

    if (s.includes('một phần') || s.includes('mot phan')) {
      return 'partial';
    }
    if (s.includes('chưa') || s.includes('chua')) {
      return 'unpaid';
    }
    if (
      s.includes('đã') ||
      s.includes('da thanh toan') ||
      s.includes('thu tiền ngay') ||
      s.includes('thu tien ngay')
    ) {
      return 'paid';
    }
    return 'unknown';
  }

  /**
   * Solve reconciliation problem:
   * Given vouchers with { refNo, invNo, date, amount, isUnpaid, ... } and targetAmount,
   * find minimal status flips so sum(unpaid after flips) === targetAmount (or closest).
   */
  function solveReconciliation(vouchers, targetAmount, options) {
    const opts = Object.assign(
      {
        maxChanges: 10,
        timeLimitMs: 5000,
        maxSolutions: 5,
        excludedRefs: [],
        tolerance: 0,
        allowComplement: true
      },
      options || {}
    );

    const excludedSet = new Set();
    if (opts.excludedRefs) {
      for (const r of opts.excludedRefs) {
        const key = String(r || '').normalize('NFC').trim().toUpperCase();
        if (key) excludedSet.add(key);
      }
    }

    const target = parseMoneyVND(targetAmount);
    if (!Number.isFinite(target) || target < 0) {
      return {
        ok: false,
        error: 'Số tiền mục tiêu VNPay không hợp lệ.'
      };
    }

    const allValid = [];
    const mutable = [];
    const lockedItems = [];
    const skipped = [];

    for (let i = 0; i < vouchers.length; i++) {
      const v = vouchers[i];
      const amount = parseMoneyVND(v.amount);
      let statusType;
      if (typeof v.isUnpaid === 'boolean') {
        statusType = v.isUnpaid ? 'unpaid' : 'paid';
      } else {
        statusType = classifyPaymentStatus(v.statusText);
      }

      if (!Number.isFinite(amount) || amount <= 0 || (statusType !== 'unpaid' && statusType !== 'paid')) {
        skipped.push({ voucher: v, reason: statusType === 'partial' ? 'Thanh toán một phần' : 'Không hợp lệ / = 0' });
        continue;
      }

      const isUnpaid = statusType === 'unpaid';
      const scaledAmount = toScaled(amount);
      const refKey = String((v && v.refNo) || '').normalize('NFC').trim().toUpperCase();
      const invKey = String((v && v.invNo) || '').normalize('NFC').trim().toUpperCase();
      const canonKey = String((v && v.key) || '').normalize('NFC').trim().toUpperCase();
      const isLocked = Boolean(
        (canonKey && excludedSet.has(canonKey)) ||
          (invKey && (excludedSet.has(invKey) || excludedSet.has('INV:' + invKey))) ||
          (refKey && (excludedSet.has(refKey) || excludedSet.has('REF:' + refKey)))
      );

      const item = {
        originalIndex: i,
        voucher: v,
        amount: amount,
        scaledAmount: scaledAmount,
        isUnpaid: isUnpaid,
        locked: isLocked,
        // Unpaid -> Paid removes from unpaid total (-amount)
        // Paid -> Unpaid adds to unpaid total (+amount)
        delta: isUnpaid ? -scaledAmount : scaledAmount
      };

      allValid.push(item);
      if (isLocked) {
        lockedItems.push(item);
      } else {
        mutable.push(item);
      }
    }

    if (allValid.length === 0) {
      return {
        ok: false,
        error: 'Không có chứng từ hợp lệ nào (số tiền > 0 và trạng thái Chưa/Đã thanh toán).',
        skipped: skipped
      };
    }

    // Locked vouchers KEEP their current payment status, so locked Unpaid vouchers STILL count in sumUnpaid!
    let sumUnpaidScaled = 0;
    for (let i = 0; i < allValid.length; i++) {
      if (allValid[i].isUnpaid) sumUnpaidScaled += allValid[i].scaledAmount;
    }

    const targetScaled = toScaled(target);
    const needScaled = targetScaled - sumUnpaidScaled;

    // Group identical-delta MUTABLE items only (never offer a locked voucher as a duplicate swap peer)
    const deltaGroups = new Map();
    for (let i = 0; i < mutable.length; i++) {
      const d = mutable[i].delta;
      if (!deltaGroups.has(d)) deltaGroups.set(d, []);
      deltaGroups.get(d).push(mutable[i]);
    }

    // Already exact or no mutable vouchers remaining
    if (needScaled === 0 || mutable.length === 0) {
      const earlyTol = Math.max(0, toScaled(Number(opts.tolerance) || 0));
      return {
        ok: true,
        target: target,
        sumUnpaid: fromScaled(sumUnpaidScaled),
        initialNeed: fromScaled(needScaled),
        foundExact: needScaled === 0,
        withinTolerance: Math.abs(needScaled) <= earlyTol,
        usedComplement: false,
        timedOut: false,
        validCount: allValid.length,
        lockedCount: lockedItems.length,
        skipped: skipped,
        solutions: [
          buildSolutionObject(mutable, new Array(mutable.length).fill(false), lockedItems, targetScaled, deltaGroups)
        ]
      };
    }

    // Sort mutable items descending by |delta| (same branch-and-bound heuristic as VBA)
    mutable.sort((a, b) => {
      const diff = Math.abs(b.delta) - Math.abs(a.delta);
      if (diff !== 0) return diff;
      return a.originalIndex - b.originalIndex;
    });

    const n = mutable.length;
    const deltas = new Array(n);
    for (let i = 0; i < n; i++) deltas[i] = mutable[i].delta;

    // Suffix bounds for branch-and-bound pruning
    const maxPos = new Array(n + 1).fill(0);
    const minNeg = new Array(n + 1).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      maxPos[i] = maxPos[i + 1] + (deltas[i] > 0 ? deltas[i] : 0);
      minNeg[i] = minNeg[i + 1] + (deltas[i] < 0 ? deltas[i] : 0);
    }

    const currPick = new Array(n).fill(false);
    let bestPick = new Array(n).fill(false);
    let bestDiff = Math.abs(needScaled);
    let foundExact = false;
    const exactPicks = [];
    const exactSignatures = new Set();

    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const timeLimitMs = Math.max(100, Number(opts.timeLimitMs) || 5000);
    const maxChanges = Math.min(n, Math.max(1, Number(opts.maxChanges) || 10));
    const maxSolutions = Math.max(1, Number(opts.maxSolutions) || 5);
    const tolScaled = Math.max(0, toScaled(Number(opts.tolerance) || 0));
    let calls = 0;
    let timedOut = false;

    function nowMs() {
      return typeof performance !== 'undefined' ? performance.now() : Date.now();
    }

    function timDelta(index, currentDelta, remK) {
      if (timedOut) return;
      if (foundExact && exactPicks.length >= maxSolutions) return;

      calls++;
      if ((calls & 4095) === 0) {
        if (nowMs() - startTime > timeLimitMs) {
          timedOut = true;
          return;
        }
      }

      if (remK === 0) {
        const diff = Math.abs(needScaled - currentDelta);
        if (diff === 0) {
          const pickedDeltas = [];
          for (let i = 0; i < n; i++) {
            if (currPick[i]) pickedDeltas.push(deltas[i]);
          }
          const sig = pickedDeltas.join(',');
          if (!exactSignatures.has(sig)) {
            exactSignatures.add(sig);
            exactPicks.push(currPick.slice());
            if (!foundExact) {
              bestDiff = 0;
              bestPick = currPick.slice();
              foundExact = true;
            }
          }
        } else if (!foundExact && diff < bestDiff) {
          bestDiff = diff;
          bestPick = currPick.slice();
        }
        return;
      }

      if (index > n - remK) return;

      // Pruning using current tolerance (0 if already found exact and looking for more exacts)
      const tol = foundExact ? 0 : bestDiff;
      if (currentDelta + maxPos[index] < needScaled - tol) return;
      if (currentDelta + minNeg[index] > needScaled + tol) return;

      // Branch 1: pick index
      currPick[index] = true;
      timDelta(index + 1, currentDelta + deltas[index], remK - 1);
      currPick[index] = false;

      if (timedOut) return;
      if (foundExact && exactPicks.length >= maxSolutions) return;

      // Branch 2: skip index and skip consecutive identical deltas
      let nextIdx = index + 1;
      while (nextIdx < n && deltas[nextIdx] === deltas[index]) {
        nextIdx++;
      }
      timDelta(nextIdx, currentDelta, remK);
    }

    for (let k = 1; k <= maxChanges; k++) {
      timDelta(0, 0, k);
      if (foundExact || timedOut) break;
      if (tolScaled > 0 && bestDiff <= tolScaled && nowMs() - startTime > Math.min(800, timeLimitMs * 0.4)) {
        break;
      }
    }

    // Complement (duality) search: when a day starts mostly/all Unpaid and >maxChanges vouchers
    // must flip Unpaid -> Paid, search for a smaller subset of kKeep unpaid vouchers to KEEP!
    let usedComplement = false;
    if (!foundExact && bestDiff > tolScaled && opts.allowComplement !== false && needScaled < 0) {
      const unpaidIndices = [];
      let totalMutableUnpaid = 0;
      for (let i = 0; i < n; i++) {
        if (mutable[i].isUnpaid) {
          unpaidIndices.push(i);
          totalMutableUnpaid += mutable[i].scaledAmount;
        }
      }

      let lockedUnpaidScaled = 0;
      for (let i = 0; i < lockedItems.length; i++) {
        if (lockedItems[i].isUnpaid) lockedUnpaidScaled += lockedItems[i].scaledAmount;
      }

      const keepTargetScaled = targetScaled - lockedUnpaidScaled;
      const m = unpaidIndices.length;

      if (m > maxChanges && keepTargetScaled >= 0 && keepTargetScaled <= totalMutableUnpaid) {
        const makeFlipFromKeep = (keepMask) => {
          const flips = new Array(n).fill(false);
          for (let j = 0; j < m; j++) {
            if (!keepMask[j]) flips[unpaidIndices[j]] = true;
          }
          return flips;
        };

        // Check kKeep = 0 (flip all mutable unpaid to Paid)
        if (Math.abs(keepTargetScaled) < bestDiff) {
          bestDiff = Math.abs(keepTargetScaled);
          bestPick = makeFlipFromKeep(new Array(m).fill(false));
          usedComplement = true;
          if (bestDiff === 0) {
            foundExact = true;
            exactPicks.push(bestPick.slice());
          }
        }

        if (!foundExact) {
          const uAmts = unpaidIndices.map((idx) => mutable[idx].scaledAmount);
          const suffixSum = new Array(m + 1).fill(0);
          for (let j = m - 1; j >= 0; j--) {
            suffixSum[j] = suffixSum[j + 1] + uAmts[j];
          }

          const compStart = nowMs();
          const compLimitMs = Math.min(2500, timeLimitMs);
          let compCalls = 0;
          let compTimedOut = false;
          const keepCurr = new Array(m).fill(false);
          const maxKeep = Math.min(maxChanges, m - 1);

          function searchKeep(idx, curSum, remK) {
            if (compTimedOut) return;
            if (foundExact && exactPicks.length >= maxSolutions) return;

            compCalls++;
            if ((compCalls & 4095) === 0 && nowMs() - compStart > compLimitMs) {
              compTimedOut = true;
              return;
            }

            if (remK === 0) {
              const diff = Math.abs(keepTargetScaled - curSum);
              if (diff === 0) {
                const flips = makeFlipFromKeep(keepCurr);
                const sig = 'C:' + keepCurr.map((b, j) => (b ? uAmts[j] : '')).filter(Boolean).join(',');
                if (!exactSignatures.has(sig)) {
                  exactSignatures.add(sig);
                  exactPicks.push(flips);
                  if (!foundExact) {
                    bestDiff = 0;
                    bestPick = flips.slice();
                    foundExact = true;
                    usedComplement = true;
                  }
                }
              } else if (!foundExact && diff < bestDiff) {
                bestDiff = diff;
                bestPick = makeFlipFromKeep(keepCurr);
                usedComplement = true;
              }
              return;
            }

            if (idx > m - remK) return;
            const tol = foundExact ? 0 : bestDiff;
            if (curSum + suffixSum[idx] < keepTargetScaled - tol) return;
            if (curSum + remK * uAmts[idx] < keepTargetScaled - tol) return;
            if (curSum + remK * uAmts[m - 1] > keepTargetScaled + tol) return;
            if (curSum > keepTargetScaled + tol) return;

            keepCurr[idx] = true;
            searchKeep(idx + 1, curSum + uAmts[idx], remK - 1);
            keepCurr[idx] = false;

            if (compTimedOut || (foundExact && exactPicks.length >= maxSolutions)) return;

            let nextIdx = idx + 1;
            while (nextIdx < m && uAmts[nextIdx] === uAmts[idx]) {
              nextIdx++;
            }
            searchKeep(nextIdx, curSum, remK);
          }

          for (let kKeep = 1; kKeep <= maxKeep; kKeep++) {
            searchKeep(0, 0, kKeep);
            if (foundExact || compTimedOut) break;
            if (tolScaled > 0 && bestDiff <= tolScaled && nowMs() - compStart > 600) break;
          }
          if (compTimedOut && !foundExact) timedOut = true;
        }
      }
    }

    // Complement (duality) search for needScaled > 0: when a day must end up almost ALL Unpaid,
    // search for a small subset of kKeep Paid vouchers to KEEP Paid (flipping all other Paid -> Unpaid).
    if (!foundExact && bestDiff > tolScaled && opts.allowComplement !== false && needScaled > 0) {
      const paidIndices = [];
      let totalMutablePaid = 0;
      let totalMutableAll = 0;
      for (let i = 0; i < n; i++) {
        totalMutableAll += mutable[i].scaledAmount;
        if (!mutable[i].isUnpaid) {
          paidIndices.push(i);
          totalMutablePaid += mutable[i].scaledAmount;
        }
      }

      let lockedUnpaidScaled = 0;
      for (let i = 0; i < lockedItems.length; i++) {
        if (lockedItems[i].isUnpaid) lockedUnpaidScaled += lockedItems[i].scaledAmount;
      }

      // If all mutable vouchers become Unpaid, total Unpaid = lockedUnpaidScaled + totalMutableAll.
      // Keeping a subset S of Paid vouchers Paid reduces Unpaid by sum(S).
      const keepPaidTargetScaled = lockedUnpaidScaled + totalMutableAll - targetScaled;
      const mp = paidIndices.length;

      if (keepPaidTargetScaled > 0 && keepPaidTargetScaled < totalMutablePaid && mp > maxChanges) {
        paidIndices.sort((a, b) => mutable[b].scaledAmount - mutable[a].scaledAmount);
        const pAmts = paidIndices.map((idx) => mutable[idx].scaledAmount);
        const suffixSum = new Array(mp + 1).fill(0);
        for (let i = mp - 1; i >= 0; i--) {
          suffixSum[i] = suffixSum[i + 1] + pAmts[i];
        }

        const makeFlipFromKeepPaid = (keepArr) => {
          const picks = new Array(n).fill(false);
          for (let i = 0; i < mp; i++) {
            if (!keepArr[i]) picks[paidIndices[i]] = true;
          }
          return picks;
        };

        const pMaxKeep = Math.min(mp - 1, maxChanges);
        const compStart = nowMs();
        const compLimit = Math.min(1800, timeLimitMs);
        let compCalls = 0;
        let compTimedOut = false;
        const keepCurr = new Array(mp).fill(false);

        const searchKeepPaid = (idx, curSum, remK) => {
          if (compTimedOut) return;
          if (foundExact && exactPicks.length >= maxSolutions) return;
          compCalls++;
          if ((compCalls & 4095) === 0 && nowMs() - compStart > compLimit) {
            compTimedOut = true;
            return;
          }

          if (remK === 0) {
            const diff = Math.abs(keepPaidTargetScaled - curSum);
            if (diff === 0) {
              const flips = makeFlipFromKeepPaid(keepCurr);
              const sig = 'CP:' + keepCurr.map((b, j) => (b ? pAmts[j] : '')).filter(Boolean).join(',');
              if (!exactSignatures.has(sig)) {
                exactSignatures.add(sig);
                if (!foundExact) {
                  foundExact = true;
                  bestDiff = 0;
                  exactPicks.length = 0;
                }
                if (exactPicks.length < maxSolutions) {
                  exactPicks.push(flips);
                }
                bestPick = exactPicks[0];
                usedComplement = true;
              }
            } else if (!foundExact && diff < bestDiff) {
              bestDiff = diff;
              bestPick = makeFlipFromKeepPaid(keepCurr);
              usedComplement = true;
            }
            return;
          }

          if (idx > mp - remK) return;
          const tol = foundExact ? 0 : bestDiff;
          if (curSum + suffixSum[idx] < keepPaidTargetScaled - tol) return;
          if (curSum + remK * pAmts[idx] < keepPaidTargetScaled - tol) return;
          if (curSum + remK * pAmts[mp - 1] > keepPaidTargetScaled + tol) return;
          if (curSum > keepPaidTargetScaled + tol) return;

          keepCurr[idx] = true;
          searchKeepPaid(idx + 1, curSum + pAmts[idx], remK - 1);
          keepCurr[idx] = false;

          if (compTimedOut || (foundExact && exactPicks.length >= maxSolutions)) return;

          let nextIdx = idx + 1;
          while (nextIdx < mp && pAmts[nextIdx] === pAmts[idx]) {
            nextIdx++;
          }
          searchKeepPaid(nextIdx, curSum, remK);
        };

        for (let kKeep = 1; kKeep <= pMaxKeep; kKeep++) {
          searchKeepPaid(0, 0, kKeep);
          if (foundExact || compTimedOut) break;
          if (tolScaled > 0 && bestDiff <= tolScaled && nowMs() - compStart > 600) break;
        }
        if (compTimedOut && !foundExact) timedOut = true;
      }
    }

    // Phase 3: Heuristic Greedy + 1-opt / 2-opt Local Search when >maxChanges flips are needed
    // (e.g., high-volume days with 200+ vouchers where 12..50 flips are required to hit target).
    let usedHeuristic = false;
    if (!foundExact && bestDiff > tolScaled && n > maxChanges) {
      const heurStart = nowMs();
      const heurTimeLimit = 260;

      const evalPick = (pickArr) => {
        let s = 0;
        for (let i = 0; i < n; i++) {
          if (pickArr[i]) s += deltas[i];
        }
        return s;
      };

      const refineLocal = (pickArr) => {
        let curSum = evalPick(pickArr);
        let curDiff = Math.abs(needScaled - curSum);
        let improved = true;
        let rounds = 0;

        while (improved && curDiff > 0 && rounds < 40 && nowMs() - heurStart < heurTimeLimit) {
          improved = false;
          rounds++;

          // 1-opt: add or remove one voucher
          let bestI = -1;
          let bestNewDiff = curDiff;
          for (let i = 0; i < n; i++) {
            const nextSum = pickArr[i] ? curSum - deltas[i] : curSum + deltas[i];
            const d = Math.abs(needScaled - nextSum);
            if (d < bestNewDiff) {
              bestNewDiff = d;
              bestI = i;
            }
          }
          if (bestI !== -1) {
            curSum = pickArr[bestI] ? curSum - deltas[bestI] : curSum + deltas[bestI];
            pickArr[bestI] = !pickArr[bestI];
            curDiff = bestNewDiff;
            improved = true;
            continue;
          }

          // 2-opt: swap one picked voucher with one unpicked voucher
          const pickedIdx = [];
          const unpickedIdx = [];
          for (let i = 0; i < n; i++) {
            if (pickArr[i]) pickedIdx.push(i);
            else unpickedIdx.push(i);
          }

          let swapA = -1;
          let swapB = -1;
          for (let a = 0; a < pickedIdx.length; a++) {
            if (nowMs() - heurStart >= heurTimeLimit) break;
            const ia = pickedIdx[a];
            const baseSum = curSum - deltas[ia];
            for (let b = 0; b < unpickedIdx.length; b++) {
              const ib = unpickedIdx[b];
              const d = Math.abs(needScaled - (baseSum + deltas[ib]));
              if (d < bestNewDiff) {
                bestNewDiff = d;
                swapA = ia;
                swapB = ib;
                if (d === 0) break;
              }
            }
            if (bestNewDiff === 0) break;
          }
          if (swapA !== -1) {
            curSum = curSum - deltas[swapA] + deltas[swapB];
            pickArr[swapA] = false;
            pickArr[swapB] = true;
            curDiff = bestNewDiff;
            improved = true;
          }
        }
        return { pickArr: pickArr, diff: curDiff };
      };

      const candidates = [];

      // Strategy A: continue greedily from bestPick found in Phase 1/2
      if (bestPick) {
        candidates.push(bestPick.slice());
      }

      // Strategy B: empty start -> largest-first greedy (deltas is already sorted by |delta| desc)
      {
        const p = new Array(n).fill(false);
        let cur = 0;
        let curDiff = Math.abs(needScaled);
        for (let i = 0; i < n; i++) {
          const next = cur + deltas[i];
          const d = Math.abs(needScaled - next);
          if (d < curDiff) {
            p[i] = true;
            cur = next;
            curDiff = d;
          }
        }
        candidates.push(p);
      }

      // Strategy C: empty start -> best-fit greedy step by step
      {
        const p = new Array(n).fill(false);
        let cur = 0;
        let curDiff = Math.abs(needScaled);
        const maxSteps = n;
        for (let step = 0; step < maxSteps && curDiff > 0; step++) {
          if (nowMs() - heurStart >= heurTimeLimit) break;
          let bestIdx = -1;
          let bestD = curDiff;
          for (let i = 0; i < n; i++) {
            if (p[i]) continue;
            const d = Math.abs(needScaled - (cur + deltas[i]));
            if (d < bestD) {
              bestD = d;
              bestIdx = i;
            }
          }
          if (bestIdx === -1) break;
          p[bestIdx] = true;
          cur += deltas[bestIdx];
          curDiff = bestD;
        }
        candidates.push(p);
      }

      for (let c = 0; c < candidates.length; c++) {
        if (nowMs() - heurStart >= heurTimeLimit) break;
        const res = refineLocal(candidates[c]);
        if (res.diff < bestDiff) {
          bestDiff = res.diff;
          bestPick = res.pickArr;
          usedHeuristic = true;
          if (bestDiff === 0) {
            foundExact = true;
            exactPicks.push(bestPick.slice());
            break;
          }
        }
      }
    }

    const pickSets = foundExact ? exactPicks : [bestPick];
    const solutions = pickSets.map((picks) =>
      buildSolutionObject(mutable, picks, lockedItems, targetScaled, deltaGroups)
    );

    return {
      ok: true,
      target: target,
      sumUnpaid: fromScaled(sumUnpaidScaled),
      initialNeed: fromScaled(needScaled),
      foundExact: foundExact,
      withinTolerance: bestDiff <= tolScaled,
      usedComplement: usedComplement,
      usedHeuristic: usedHeuristic,
      timedOut: timedOut,
      validCount: allValid.length,
      lockedCount: lockedItems.length,
      skipped: skipped,
      elapsedMs: Math.round(nowMs() - startTime),
      solutions: solutions
    };
  }

  function buildSolutionObject(mutable, picks, lockedItems, targetScaled, deltaGroups) {
    let finalSumScaled = 0;
    const changes = [];
    const keptUnpaid = [];
    const unchangedPaid = [];
    let hasPaidToUnpaid = false;

    // Locked items always stay in their current status
    for (let i = 0; i < (lockedItems || []).length; i++) {
      const item = lockedItems[i];
      if (item.isUnpaid) {
        finalSumScaled += item.scaledAmount;
        keptUnpaid.push(item.voucher);
      } else {
        unchangedPaid.push(item.voucher);
      }
    }

    for (let i = 0; i < mutable.length; i++) {
      const item = mutable[i];
      const picked = Boolean(picks[i]);
      const peers = (deltaGroups.get(item.delta) || []).filter(
        (p) => p.originalIndex !== item.originalIndex
      );

      if (item.isUnpaid) {
        if (picked) {
          // Chưa TT -> Đã TT (Tiền mặt)
          changes.push({
            direction: 'UNPAID_TO_PAID',
            label: 'Chưa TT → Đã TT (Tiền mặt)',
            shortLabel: 'BO (Chưa TT → Đã TT)',
            needsAccount1388: false,
            voucher: item.voucher,
            amount: item.amount,
            originalIndex: item.originalIndex,
            duplicatePeers: peers.map((p) => p.voucher)
          });
        } else {
          finalSumScaled += item.scaledAmount;
          keptUnpaid.push(item.voucher);
        }
      } else {
        if (picked) {
          // Đã TT -> Chưa TT (Sửa TK công nợ 1388)
          hasPaidToUnpaid = true;
          finalSumScaled += item.scaledAmount;
          changes.push({
            direction: 'PAID_TO_UNPAID',
            label: 'Đã TT → Chưa TT [Sửa TK công nợ → 1388]',
            shortLabel: 'Đã TT → Chưa TT (TK 1388)',
            needsAccount1388: true,
            voucher: item.voucher,
            amount: item.amount,
            originalIndex: item.originalIndex,
            duplicatePeers: peers.map((p) => p.voucher)
          });
        } else {
          unchangedPaid.push(item.voucher);
        }
      }
    }

    // Sort changes back into original table order for comfortable reading
    changes.sort((a, b) => a.originalIndex - b.originalIndex);

    return {
      changes: changes,
      keptUnpaid: keptUnpaid,
      unchangedPaid: unchangedPaid,
      changeCount: changes.length,
      finalSum: fromScaled(finalSumScaled),
      diff: fromScaled(targetScaled - finalSumScaled),
      hasPaidToUnpaid: hasPaidToUnpaid
    };
  }

  const api = {
    parseMoneyVND: parseMoneyVND,
    formatMoneyVND: formatMoneyVND,
    classifyPaymentStatus: classifyPaymentStatus,
    solveReconciliation: solveReconciliation
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.MisaVnpSolver = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
