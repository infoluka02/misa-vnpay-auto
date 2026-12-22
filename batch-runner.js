/**
 * MISA VNPay Auto - Multi-Day Batch Autopilot Runner
 *
 * Executes a list of { dateKey, target } rows sequentially:
 * 1) Filters MISA SAVoucher list to DD/MM/YYYY (all payment statuses)
 * 2) Scans 100% of vouchers across all pages
 * 3) Pre-checks if already within tolerance -> OK (0 edits)
 * 4) Solves optimal flips (with tolerance + complement search + dynamic locked-voucher retry)
 * 5) Skips cleanly (0 edits) if best solution still exceeds tolerance
 * 6) Executes auto-edits (Bỏ ghi -> Sửa -> Đổi TT/TK 1388 -> Cất -> Ghi sổ -> Đóng ✕)
 * 7) Refreshes MISA list & re-scans to VERIFY post-edit Unpaid total vs target
 * 8) Continues safely to next day on errors; builds full Summary + Detail data for Excel (.xlsx) report
 */
(function (root) {
  'use strict';

  const solver = root.MisaVnpSolver;
  const reader = root.MisaVnpReader;
  const editor = root.MisaVnpEditor;

  let running = false;
  let abortFlag = false;

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function checkAbort() {
    if (abortFlag) {
      throw new Error('BATCH_ABORTED');
    }
  }

  function fmt(n) {
    return solver && typeof solver.formatMoneyVND === 'function' ? solver.formatMoneyVND(n) : String(n);
  }

  function sumUnpaidFromVouchers(vouchers) {
    let total = 0;
    let validCount = 0;
    let skippedCount = 0;
    const skippedLabels = [];
    for (const v of vouchers || []) {
      if (!v || !Number.isFinite(v.amount) || v.amount <= 0) continue;
      if (v.statusType === 'unpaid' || v.statusType === 'paid') {
        validCount++;
        if (v.isUnpaid) total += v.amount;
      } else if (v.statusType === 'partial' || v.statusType === 'unknown') {
        skippedCount++;
        if (skippedLabels.length < 5) {
          const lbl = reader && reader.getVoucherDisplayLabel ? reader.getVoucherDisplayLabel(v) : v.invNo || v.refNo || '?';
          skippedLabels.push(`${lbl} (${v.statusType === 'partial' ? 'TT một phần' : 'Trạng thái lạ'})`);
        }
      }
    }
    return { total: Math.round(total * 100) / 100, validCount, skippedCount, skippedLabels };
  }

  /**
   * Ensure we are back on the SAVoucher list view cleanly before starting the next day.
   */
  async function ensureOnListViewSafe(log) {
    if (!editor.findVoucherDetailContainer) return true;
    const detail = editor.findVoucherDetailContainer();
    if (!detail) return true;

    if (editor.isEditModeActive && editor.isEditModeActive(detail)) {
      // Do NOT discard unsaved edits blindly; stop or report cleanly
      return false;
    }

    if (editor.closeVoucherDetail) {
      try {
        return await editor.closeVoucherDetail(detail, log);
      } catch (_) {
        return false;
      }
    }
    return false;
  }

  async function processSingleDay(dayItem, opts, log, onProgressDetail, onLiveDaySync, dayMeta) {
    const dateKey = dayItem.dateKey;
    const target = Number(dayItem.target) || 0;
    const tolerance = Math.max(0, Number(opts.tolerance) || 0);
    const maxChanges = Math.max(1, Math.min(20, Number(opts.maxChanges) || 10));
    const debtAccount = String(opts.debtAccount || '1388').trim() || '1388';
    const checkOnly = Boolean(opts.checkOnly);

    const dayDetailRows = [];
    const lockedNotes = [];
    const lockedEntries = [];
    const excludedKeys = [];
    const preLocked =
      opts && typeof opts.getLockedEntriesForDate === 'function' ? opts.getLockedEntriesForDate(dateKey) : [];
    if (Array.isArray(preLocked)) {
      for (const lk of preLocked) {
        const k = lk && (lk.key || reader.getVoucherKey(lk));
        if (k && !excludedKeys.includes(k)) {
          excludedKeys.push(k);
          const lbl = (lk && (lk.label || lk.displayLabel)) || k;
          lockedNotes.push(`${lbl} (${(lk && lk.reason) || 'Đã khóa'})`);
          lockedEntries.push({
            key: k,
            invNo: (lk && lk.invNo) || '',
            refNo: (lk && lk.refNo) || '',
            label: lbl,
            reason: (lk && lk.reason) || 'Đã khóa'
          });
        }
      }
    }
    const editedSummaryParts = [];
    const doneKeysSet = new Set();
    let editedCount = 0;

    const emitLive = (patch) => {
      if (!onLiveDaySync) return;
      try {
        onLiveDaySync(
          Object.assign(
            {
              dateKey,
              target,
              dayIndex: (dayMeta && dayMeta.dayIndex) || 1,
              totalDays: (dayMeta && dayMeta.totalDays) || 1,
              doneKeys: Array.from(doneKeysSet),
              lockedEntries: lockedEntries.slice(),
              activeInvoiceKey: ''
            },
            patch || {}
          )
        );
      } catch (_) {}
    };

    emitLive({ phase: 'filtering', stepLabel: `Đang mở Bộ lọc ngày ${dateKey}...` });

    // 0. Make sure no detail popup is still open from earlier
    const backOk = await ensureOnListViewSafe(log);
    if (!backOk) {
      return {
        summary: {
          dateKey,
          target,
          beforeUnpaid: null,
          afterUnpaid: null,
          finalDiff: null,
          status: 'error',
          statusLabel: 'Lỗi - Chứng từ đang mở ở chế độ Sửa',
          editedCount: 0,
          editedInvoices: '',
          note: 'Đang có phiếu mở dở ở chế độ Sửa nên không thể chuyển sang ngày này.'
        },
        details: dayDetailRows
      };
    }

    checkAbort();

    // 1. Apply MISA date filter (DD/MM/YYYY, all payment statuses)
    if (onProgressDetail) onProgressDetail(`Lọc ngày ${dateKey}...`);
    await reader.applyMisaDateFilter(dateKey, { allPaymentStatuses: true }, log);
    checkAbort();

    // 2. Scan 100% of vouchers for this date across all pages
    if (onProgressDetail) onProgressDetail(`Quét chứng từ ${dateKey}...`);
    const readRes = await reader.readAllVouchers();
    checkAbort();

    if (!readRes.ok) {
      throw new Error(readRes.error || 'Không đọc được bảng MISA.');
    }

    const vouchers = readRes.vouchers || [];
    if (readRes.warning) {
      if (!checkOnly) {
        throw new Error(`Dừng sửa ngày ${dateKey} vì đọc bảng MISA chưa đủ dữ liệu: ${readRes.warning}`);
      }
      log(`⚠️ [Chỉ đối chiếu] Ngày ${dateKey}: ${readRes.warning}`);
    }
    const detectedDate = reader.deriveDateKey ? reader.deriveDateKey(vouchers) : null;
    if (vouchers.length > 0 && detectedDate && detectedDate !== dateKey) {
      throw new Error(`Dữ liệu bảng MISA đang hiển thị ngày ${detectedDate}, không khớp ngày cần chạy ${dateKey}.`);
    }

    const { total: beforeUnpaid, validCount, skippedCount, skippedLabels } = sumUnpaidFromVouchers(vouchers);
    const initialDiff = target - beforeUnpaid;
    const skippedNote =
      skippedCount > 0
        ? `Có ${skippedCount} phiếu TT một phần/trạng thái lạ bị loại khỏi tổng (${skippedLabels.join(', ')}). `
        : '';
    if (skippedCount > 0) {
      log(`⚠️ Ngày ${dateKey}: ${skippedNote.trim()}`);
    }

    const attachPartial = (errObj) => {
      if (!errObj) return errObj;
      errObj._partialReport = {
        beforeUnpaid,
        editedCount,
        editedInvoices: editedSummaryParts.join('; '),
        details: dayDetailRows.slice()
      };
      return errObj;
    };

    // Empty day (e.g. 07/07/2026 with 0 vouchers on MISA)
    if (validCount === 0) {
      if (target <= tolerance) {
        return {
          summary: {
            dateKey,
            target,
            beforeUnpaid: 0,
            afterUnpaid: 0,
            finalDiff: target,
            status: 'ok_existing',
            statusLabel: 'OK - Đã khớp sẵn (0 đơn)',
            editedCount: 0,
            editedInvoices: '',
            note: 'Không có hóa đơn, mục tiêu = 0.'
          },
          details: dayDetailRows
        };
      }
      return {
        summary: {
          dateKey,
          target,
          beforeUnpaid: 0,
          afterUnpaid: 0,
          finalDiff: target,
          status: 'skipped_empty',
          statusLabel: 'Bỏ qua - Không có chứng từ',
          editedCount: 0,
          editedInvoices: '',
          note: `Không có chứng từ bán hàng nào trên MISA ngày ${dateKey} (mục tiêu ${fmt(target)}).`
        },
        details: dayDetailRows
      };
    }

    // 3. Pre-check: Already within tolerance before editing!
    if (Math.abs(initialDiff) <= tolerance) {
      if (skippedCount > 0) {
        log(`⚠️ Ngày ${dateKey}: Tổng tạm tính khớp nhưng có ${skippedCount} phiếu TT một phần/lạ → gắn cảnh báo để kiểm tra tay.`);
        return {
          summary: {
            dateKey,
            target,
            beforeUnpaid,
            afterUnpaid: beforeUnpaid,
            finalDiff: initialDiff,
            status: 'warn_after',
            statusLabel: `Cảnh báo - Có ${skippedCount} phiếu TT một phần/lạ`,
            editedCount: 0,
            editedInvoices: '',
            note: `${skippedNote}Không tự kết luận khớp sẵn.`.trim()
          },
          details: dayDetailRows
        };
      }
      log(`✅ Ngày ${dateKey}: Đã khớp sẵn! Chưa TT = ${fmt(beforeUnpaid)}, Mục tiêu = ${fmt(target)} (lệch ${fmt(initialDiff)}).`);
      const exactSolve = solver.solveReconciliation(vouchers, target, {
        maxChanges: 1,
        timeLimitMs: 300,
        maxSolutions: 1,
        tolerance: tolerance
      });
      emitLive({
        phase: 'done_day',
        stepLabel: `Đã khớp sẵn (${fmt(beforeUnpaid)})`,
        vouchers,
        readMeta: readRes,
        solveRes: exactSolve
      });
      return {
        summary: {
          dateKey,
          target,
          beforeUnpaid,
          afterUnpaid: beforeUnpaid,
          finalDiff: initialDiff,
          status: 'ok_existing',
          statusLabel: 'OK - Đã khớp sẵn',
          editedCount: 0,
          editedInvoices: '',
          note: initialDiff === 0 ? 'Khớp tuyệt đối trước sửa.' : `Lệch ${fmt(initialDiff)}đ (trong ngưỡng ≤ ${fmt(tolerance)}đ).`
        },
        details: dayDetailRows
      };
    }

    // 4. Solve & Execute loop (supports dynamic retry if a voucher is locked by <Thu tiền>!)
    let currentVouchers = vouchers;
    let attempt = 0;
    const maxLockedRetries = 6;
    let lastSolve = null;

    while (attempt <= maxLockedRetries) {
      checkAbort();
      attempt++;

      if (onProgressDetail) onProgressDetail(`Tính tổ hợp ${dateKey}...`);
      const combinedExcluded = Array.from(new Set([...excludedKeys, ...Array.from(doneKeysSet)]));
      const solveRes = solver.solveReconciliation(currentVouchers, target, {
        maxChanges: maxChanges,
        timeLimitMs: 4500,
        maxSolutions: 3,
        excludedRefs: combinedExcluded,
        tolerance: tolerance,
        allowComplement: true
      });
      lastSolve = solveRes;

      if (!solveRes.ok || !solveRes.solutions || solveRes.solutions.length === 0) {
        const curUnpaid = editedCount > 0 ? sumUnpaidFromVouchers(currentVouchers).total : beforeUnpaid;
        const curDiff = editedCount > 0 ? target - curUnpaid : initialDiff;
        return {
          summary: {
            dateKey,
            target,
            beforeUnpaid,
            afterUnpaid: curUnpaid,
            finalDiff: curDiff,
            status: editedCount > 0 ? 'warn_after' : 'skipped_tolerance',
            statusLabel: editedCount > 0 ? `Cảnh báo - Đã sửa ${editedCount} HĐ, chưa khớp` : 'Bỏ qua - Không giải được',
            editedCount,
            editedInvoices: editedSummaryParts.join('; '),
            note: (solveRes && solveRes.error) || 'Không có phương án hợp lệ.'
          },
          details: dayDetailRows
        };
      }

      const sol = solveRes.solutions[0];
      const absPlanDiff = Math.abs(sol.diff);

      // Mirror solved day live into Tab "1 ngày" so user sees every invoice card, summary & locked chips!
      emitLive({
        phase: absPlanDiff <= tolerance && !checkOnly && sol.changes.length > 0 ? 'editing' : 'solved',
        stepLabel:
          absPlanDiff > tolerance
            ? `Lệch ${fmt(sol.diff)}đ (> ngưỡng ${fmt(tolerance)}đ)`
            : `Tìm thấy ${sol.changes.length} HĐ cần sửa (lệch ${fmt(sol.diff)}đ)`,
        vouchers: currentVouchers,
        readMeta: readRes,
        solveRes: solveRes
      });

      // Highlight solution live on MISA table so user can watch progress visually!
      if (reader.setHighlightsFromSolution) {
        reader.setHighlightsFromSolution(sol, doneKeysSet, new Set(excludedKeys));
      }

      // Check tolerance gate
      if (absPlanDiff > tolerance) {
        const lockTxt = lockedNotes.length ? ` | Đã loại: ${lockedNotes.join(', ')}` : '';
        log(
          `⚠️ Ngày ${dateKey}: Tổ hợp gần nhất vẫn lệch ${fmt(sol.diff)}đ (> ngưỡng ${fmt(tolerance)}đ) → Bỏ qua không sửa.`
        );
        return {
          summary: {
            dateKey,
            target,
            beforeUnpaid,
            afterUnpaid: editedCount > 0 ? sumUnpaidFromVouchers(currentVouchers).total : beforeUnpaid,
            finalDiff: editedCount > 0 ? target - sumUnpaidFromVouchers(currentVouchers).total : initialDiff,
            status: editedCount > 0 ? 'warn_after' : 'skipped_tolerance',
            statusLabel: editedCount > 0 ? `Cảnh báo - Đã sửa ${editedCount} HĐ, còn lệch` : 'Bỏ qua - Lệch vượt ngưỡng',
            editedCount,
            editedInvoices: editedSummaryParts.join('; '),
            note: `Tổ hợp gần nhất đạt ${fmt(sol.finalSum)} (lệch ${fmt(sol.diff)}đ > ngưỡng ${fmt(tolerance)}đ)${lockTxt}.`
          },
          details: dayDetailRows
        };
      }

      // Check-only dry run mode (no edits!)
      if (checkOnly) {
        const planLabels = sol.changes.map((c) => {
          const lbl = reader.getVoucherDisplayLabel(c.voucher);
          const dir = c.direction === 'UNPAID_TO_PAID' ? 'Chưa→Đã' : `Đã→Chưa|${debtAccount}`;
          return `${lbl} (${dir})`;
        });
        log(
          `🔍 [Chỉ đối chiếu] Ngày ${dateKey}: Chưa TT = ${fmt(beforeUnpaid)}, Mục tiêu = ${fmt(target)}, cần sửa ${sol.changeCount} HĐ → dự kiến lệch ${fmt(sol.diff)}đ.`
        );
        return {
          summary: {
            dateKey,
            target,
            beforeUnpaid,
            afterUnpaid: beforeUnpaid,
            finalDiff: initialDiff,
            status: 'skipped_tolerance',
            statusLabel: `Chưa khớp (cần sửa ${sol.changeCount} HĐ)`,
            editedCount: 0,
            editedInvoices: planLabels.join('; '),
            note: `Chế độ Chỉ đối chiếu (không sửa). Dự kiến sau sửa đạt ${fmt(sol.finalSum)} (lệch ${fmt(sol.diff)}đ).`
          },
          details: dayDetailRows
        };
      }

      // 5. Execute edits for this solution (autoSave + closeAfterSave)
      if (sol.changes.length === 0) break;

      log(
        `⚡ Ngày ${dateKey}: Bắt đầu tự sửa ${sol.changes.length} hóa đơn (mục tiêu ${fmt(target)}, dự kiến lệch ${fmt(sol.diff)}đ)...`
      );
      if (onProgressDetail) onProgressDetail(`Đang sửa ${sol.changes.length} HĐ (${dateKey})...`);

      const changeByKey = new Map();
      for (const ch of sol.changes) {
        changeByKey.set(reader.getVoucherKey(ch.voucher), ch);
      }

      let batchRes;
      try {
        batchRes = await editor.runBatch(
          sol.changes,
          {
            autoSave: true,
            closeAfterSave: true,
            debtAccount: debtAccount,
            fromResume: false
          },
          {
            onLog: log,
            onItemStart: (key, idxNum, totalNum, chItem) => {
              const lbl = reader.getVoucherDisplayLabel(chItem && chItem.voucher);
              const stepMsg = `Đang sửa ${lbl} (${idxNum}/${totalNum})`;
              if (onProgressDetail) onProgressDetail(`${stepMsg} — ${dateKey}`);
              emitLive({
                phase: 'editing',
                stepLabel: stepMsg,
                activeInvoiceKey: key
              });
            },
            onItemDone: (key, status) => {
              if (status === 'saved') {
                doneKeysSet.add(key);
                const ch = changeByKey.get(key);
                if (ch) {
                  editedCount++;
                  const lbl = reader.getVoucherDisplayLabel(ch.voucher);
                  const dirShort = ch.direction === 'UNPAID_TO_PAID' ? 'Chưa→Đã (TM)' : `Đã→Chưa (TK ${debtAccount})`;
                  editedSummaryParts.push(`${lbl} (${dirShort})`);
                  dayDetailRows.push({
                    dateKey,
                    invNo: ch.voucher.invNo || '',
                    refNo: ch.voucher.refNo || '',
                    amount: ch.amount,
                    action: dirShort,
                    result: 'Đã sửa & Ghi sổ'
                  });
                }
                emitLive({
                  phase: 'editing',
                  stepLabel: `Đã xong ${doneKeysSet.size}/${sol.changes.length} HĐ`,
                  activeInvoiceKey: ''
                });
              }
            }
          }
        );
      } catch (e) {
        throw attachPartial(e);
      }

      if (batchRes.aborted) {
        const abortErr = attachPartial(new Error('BATCH_ABORTED'));
        abortErr.leftUnposted = Boolean(batchRes.leftUnposted);
        abortErr.leftUnpostedLabel = batchRes.leftUnpostedLabel || '';
        throw abortErr;
      }

      // Handle locked voucher (<Thu tiền>) dynamically: exclude & re-scan & re-solve!
      if (batchRes.lockedVoucher && (batchRes.lockedVoucher.key || batchRes.lockedVoucher.invNo || batchRes.lockedVoucher.refNo)) {
        const lk = batchRes.lockedVoucher;
        const lkKey = lk.key || reader.getVoucherKey(lk);
        const lkLabel = lk.displayLabel || reader.getVoucherDisplayLabel(lk);
        if (lkKey && !excludedKeys.includes(lkKey)) {
          excludedKeys.push(lkKey);
          lockedNotes.push(`${lkLabel} (${lk.reason || 'Khóa'})`);
          lockedEntries.push({
            key: lkKey,
            invNo: lk.invNo || '',
            refNo: lk.refNo || '',
            label: lkLabel,
            reason: lk.reason || 'Đã có phát sinh <Thu tiền>'
          });
        }
        emitLive({
          phase: 're_solving',
          stepLabel: `🔒 Loại ${lkLabel} → đang tìm phương án thay thế...`,
          activeInvoiceKey: ''
        });
        log(`🔒 Ngày ${dateKey}: ${lkLabel} bị khóa (${lk.reason}) → tự loại và quét lại tìm phương án thay thế...`);
        await ensureOnListViewSafe(log);
        await reader.refreshVoucherList(log);
        const reRead = await reader.readAllVouchers();
        if (!reRead.ok) throw attachPartial(new Error(reRead.error || 'Không đọc lại được bảng sau khi loại phiếu khóa.'));
        currentVouchers = reRead.vouchers || [];
        continue;
      }

      if (!batchRes.ok) {
        const editErr = attachPartial(new Error(batchRes.error || 'Lỗi không xác định khi sửa phiếu.'));
        editErr.leftUnposted = Boolean(batchRes.leftUnposted);
        editErr.leftUnpostedLabel = batchRes.leftUnpostedLabel || '';
        throw editErr;
      }

      // All changes in this attempt completed cleanly!
      break;
    }

    // 6. Post-edit Refresh & Re-scan VERIFICATION against uploaded target!
    checkAbort();
    if (onProgressDetail) onProgressDetail(`Check lại ngày ${dateKey}...`);
    const ensured = await ensureOnListViewSafe(log);
    if (!ensured) {
      throw attachPartial(new Error('Đã sửa xong nhưng không đóng được màn hình chi tiết để check lại bảng.'));
    }

    const refreshed = await reader.refreshVoucherList(log);
    if (!refreshed) {
      // Fallback: re-apply the same date filter to force fresh server query
      await reader.applyMisaDateFilter(dateKey, { allPaymentStatuses: true }, log);
    }

    const verifyRes = await reader.readAllVouchers();
    if (!verifyRes.ok) {
      throw attachPartial(new Error(`Không quét lại được bảng MISA để check sau sửa: ${verifyRes.error}`));
    }
    const verifyVouchers = verifyRes.vouchers || [];
    const verifyDate = reader.deriveDateKey ? reader.deriveDateKey(verifyVouchers) : null;
    if (verifyVouchers.length > 0 && verifyDate && verifyDate !== dateKey) {
      throw attachPartial(new Error(`Check lại sau sửa đọc nhầm ngày ${verifyDate} (cần ${dateKey}).`));
    }
    const verifyWarnTxt = verifyRes.warning ? `Cảnh báo đọc lại bảng: ${verifyRes.warning}. ` : '';
    const { total: afterUnpaid, skippedCount: afterSkippedCount, skippedLabels: afterSkippedLabels } = sumUnpaidFromVouchers(verifyVouchers);
    const afterSkippedTxt =
      afterSkippedCount > 0
        ? `Còn ${afterSkippedCount} phiếu TT một phần/lạ (${afterSkippedLabels.join(', ')}). `
        : '';
    const finalDiff = target - afterUnpaid;
    const isMatched = Math.abs(finalDiff) <= tolerance && !verifyRes.warning && afterSkippedCount === 0;
    const lockTxt = lockedNotes.length ? `Phiếu khóa đã loại: ${lockedNotes.join(', ')}. ` : '';
    const compTxt = lastSolve && lastSolve.usedComplement ? 'Dùng tối ưu đối ngẫu (>10 phiếu). ' : '';

    if (isMatched) {
      log(
        `✅ CHECK LẠI ${dateKey} KHỚP! Trước: ${fmt(beforeUnpaid)} → Sau: ${fmt(afterUnpaid)} | Mục tiêu: ${fmt(target)} (lệch ${fmt(finalDiff)}đ).`
      );
      return {
        summary: {
          dateKey,
          target,
          beforeUnpaid,
          afterUnpaid,
          finalDiff,
          status: 'ok_fixed',
          statusLabel: 'OK - Khớp sau sửa',
          editedCount,
          editedInvoices: editedSummaryParts.join('; '),
          note: `${lockTxt}${compTxt}${finalDiff === 0 ? 'Khớp 100%.' : `Lệch ${fmt(finalDiff)}đ (trong ngưỡng ≤ ${fmt(tolerance)}đ).`}`.trim()
        },
        details: dayDetailRows
      };
    }

    log(
      `⚠️ CHECK LẠI ${dateKey} CẦN KIỂM TRA! Sau sửa: ${fmt(afterUnpaid)} vs Mục tiêu: ${fmt(target)} (lệch ${fmt(finalDiff)}đ). ${verifyWarnTxt}${afterSkippedTxt}`.trim()
    );
    return {
      summary: {
        dateKey,
        target,
        beforeUnpaid,
        afterUnpaid,
        finalDiff,
        status: 'warn_after',
        statusLabel: afterSkippedCount > 0 ? 'Cảnh báo - Có phiếu TT một phần/lạ' : 'Cảnh báo - Lệch sau sửa',
        editedCount,
        editedInvoices: editedSummaryParts.join('; '),
        note: `${lockTxt}${verifyWarnTxt}${afterSkippedTxt}Check lại sau sửa còn lệch ${fmt(finalDiff)}đ (ngưỡng ≤ ${fmt(tolerance)}đ).`.trim()
      },
      details: dayDetailRows
    };
  }

  /**
   * Run a multi-day batch of selected day items sequentially.
   * On per-day errors: records the error in the report and safely continues to the next day!
   */
  async function runBatchDays(dayItems, options, callbacks) {
    if (running || (editor && editor.isRunning && editor.isRunning())) {
      throw new Error('Đang có tiến trình tự động chạy.');
    }
    running = true;
    abortFlag = false;

    const opts = Object.assign(
      {
        tolerance: 0,
        maxChanges: 10,
        debtAccount: '1388',
        checkOnly: false
      },
      options || {}
    );

    const rawLog = (callbacks && callbacks.onLog) || (() => {});
    const logBuffer = [];
    const log = (msg) => {
      logBuffer.push(String(msg || ''));
      if (logBuffer.length > 15) logBuffer.shift();
      rawLog(msg);
    };
    const onDayUpdate = (callbacks && callbacks.onDayUpdate) || (() => {});
    const onLiveDaySync = (callbacks && callbacks.onLiveDaySync) || null;
    const onProgressReport = (callbacks && callbacks.onProgressReport) || null;

    const summaryRows = [];
    const detailRows = [];
    let aborted = false;

    try {
      log(
        `\n=== BẮT ĐẦU LÔ ĐỐI CHIẾU ${dayItems.length} NGÀY (Ngưỡng lệch ≤ ${fmt(opts.tolerance)}đ | ${opts.checkOnly ? 'CHỈ ĐỐI CHIẾU' : 'TỰ SỬA & CHECK LẠI'}) ===`
      );

      for (let i = 0; i < dayItems.length; i++) {
        if (abortFlag) {
          aborted = true;
          break;
        }

        const item = dayItems[i];
        log(`\n▶ [Ngày ${i + 1}/${dayItems.length}] ${item.dateKey} — Mục tiêu: ${fmt(item.target)}`);
        onDayUpdate(item.id, { status: 'running', progressText: 'Đang mở Bộ lọc...' });

        try {
          const res = await processSingleDay(
            item,
            opts,
            log,
            (stepTxt) => {
              onDayUpdate(item.id, { status: 'running', progressText: stepTxt });
            },
            onLiveDaySync,
            { dayIndex: i + 1, totalDays: dayItems.length }
          );

          summaryRows.push(res.summary);
          for (const d of res.details || []) detailRows.push(d);
          if (onProgressReport) onProgressReport(summaryRows.slice(), detailRows.slice());

          onDayUpdate(item.id, {
            status: res.summary.status,
            progressText: res.summary.statusLabel,
            result: res.summary
          });
        } catch (err) {
          const partial = (err && err._partialReport) || null;
          const partialDetails = partial && Array.isArray(partial.details) ? partial.details : [];
          for (const d of partialDetails) detailRows.push(d);
          const unpostedNote =
            err && err.leftUnposted
              ? `⚠️ Phiếu ${err.leftUnpostedLabel || ''} đang ở trạng thái Chưa ghi sổ/dở dang. `
              : '';

          if (err && (err.message === 'BATCH_ABORTED' || err.message === 'USER_ABORTED')) {
            aborted = true;
            const abortSummary = {
              dateKey: item.dateKey,
              target: item.target,
              beforeUnpaid: partial ? partial.beforeUnpaid : null,
              afterUnpaid: null,
              finalDiff: null,
              status: 'warn_after',
              statusLabel: 'Đã dừng giữa chừng',
              editedCount: partial ? partial.editedCount : 0,
              editedInvoices: partial ? partial.editedInvoices : '',
              note: `${unpostedNote}Người dùng bấm Dừng giữa chừng.`.trim()
            };
            summaryRows.push(abortSummary);
            if (onProgressReport) onProgressReport(summaryRows.slice(), detailRows.slice());
            onDayUpdate(item.id, { status: 'pending', progressText: 'Đã dừng', result: abortSummary });
            log(`🛑 Đã dừng khẩn cấp ở ngày ${item.dateKey}.${unpostedNote ? ' ' + unpostedNote : ''}`);
            break;
          }

          const errMsg = (err && err.message) || String(err);
          log(`❌ Lỗi ngày ${item.dateKey}: ${errMsg} → Ghi báo cáo & chuyển sang ngày tiếp theo.`);

          if (root.MisaVnpTelemetry && typeof root.MisaVnpTelemetry.reportError === 'function') {
            root.MisaVnpTelemetry.reportError('batch_day_error', 'run_day', err, {
              dayIndex: i + 1,
              totalDays: dayItems.length,
              checkOnly: Boolean(opts.checkOnly),
              recentLogs: logBuffer.slice(-12)
            });
          }

          if (editor && typeof editor.closeOpenVoucherIfAny === 'function') {
            await editor.closeOpenVoucherIfAny(log);
          }

          const errSummary = {
            dateKey: item.dateKey,
            target: item.target,
            beforeUnpaid: partial ? partial.beforeUnpaid : null,
            afterUnpaid: null,
            finalDiff: null,
            status: 'error',
            statusLabel: 'Lỗi kỹ thuật',
            editedCount: partial ? partial.editedCount : 0,
            editedInvoices: partial ? partial.editedInvoices : '',
            note: `${unpostedNote}${errMsg}`.slice(0, 260)
          };
          summaryRows.push(errSummary);
          if (onProgressReport) onProgressReport(summaryRows.slice(), detailRows.slice());
          onDayUpdate(item.id, {
            status: 'error',
            progressText: 'Lỗi kỹ thuật',
            result: errSummary
          });

          // Try cleanly returning to list view before next day
          await ensureOnListViewSafe(log);
          await sleep(400);
        }
      }

      if (reader.clearHighlights) {
        reader.clearHighlights();
      }

      const okDays = summaryRows.filter((r) => r.status === 'ok_existing' || r.status === 'ok_fixed').length;
      const warnDays = summaryRows.filter((r) => r.status === 'skipped_tolerance' || r.status === 'skipped_empty' || r.status === 'warn_after').length;
      const errDays = summaryRows.filter((r) => r.status === 'error').length;

      log(
        `\n=== ${aborted ? 'ĐÃ DỪNG LÔ' : 'HOÀN TẤT LÔ'}: ${summaryRows.length}/${dayItems.length} ngày (✅ Khớp: ${okDays} | ⚠️ Bỏ qua/Lệch: ${warnDays} | ❌ Lỗi: ${errDays}) ===`
      );

      return {
        ok: !aborted,
        aborted,
        summaryRows,
        detailRows,
        stats: { total: summaryRows.length, okDays, warnDays, errDays }
      };
    } finally {
      running = false;
    }
  }

  function abort() {
    abortFlag = true;
    if (editor && typeof editor.abort === 'function') {
      editor.abort();
    }
  }

  function isRunning() {
    return running;
  }

  root.MisaVnpBatch = {
    runBatchDays,
    abort,
    isRunning
  };
})(window);
