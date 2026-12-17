# PROGRESS - misa-vnpay-auto

## 2026-12-17
- Hoàn tất di chuyển dự án từ `C:\Users\thanhnd\.gemini\antigravity\scratch\misa-vnpay-auto` sang `I:\My Drive\CODE\misa-vnpay-auto`.
- Chuẩn hóa bộ file Template A (`AGENTS.md`, `MEMORY.md`, `WORKSPACE_MAP.md`, `PROGRESS.md`, `WORKFLOW.md`, `scripts/db-index.mjs`, `workspace_index.db` ở chế độ `DELETE`).
- Đã đăng ký vào `I:\My Drive\AGENT\inventory\projects_registry.json`.
- Chạy `node test-solver.mjs`: PASS (`ALL SOLVER TESTS PASSED!`).
- **v2.2.17 (2026-12-17):** Sửa lỗi `Uncaught ReferenceError: dateKey is not defined` trong `persistDatePlans()` (`content.js` dòng 561) gây crash trước khi `renderResult()` chạy; đồng thời sửa `syncBatchItemFromDatePlan()` đọc đúng `plan.changes`, `plan.diff`, `plan.doneRefs`. Đã kiểm tra `node --check content.js` và `node test-solver.mjs` PASS.
- **v2.2.18 (2026-12-17):** Tăng timeout chờ nút `Bỏ ghi / Sửa / Cất` khi mở chi tiết chứng từ MISA từ `15s` lên `30s` (`auto-editor.js`); nhúng link webhook vào `telemetry.js` (`LOCAL_WEBHOOK_URL`) và ẩn ô nhập link trong UI `⚙ TK 1388` (`content.js`). Đã kiểm tra `node --check` & `node test-solver.mjs` PASS.
