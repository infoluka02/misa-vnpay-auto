# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.2.25` + bản vá P0/P1/P2 (2026-12-22, chưa bump version / chưa push) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-22 (P1/P2):** Hoàn tất tối ưu `solver.js` (`usedHeuristic`, throttle/dedup `searchKeepPaid`), `batch-runner.js` (`tolerance: 0`, cảnh báo `checkOnly`), `auto-editor.js` (guard retry `Cất`, check `waitNoLoading`), `page-hook.js` (cap 15MB `fetch`), `background.js` (check `sender.id`, backoff 800ms), `telemetry.js` (`crypto.randomUUID`, lọc `khach hang` không dấu), `build-release.mjs` (`hash_sha256` trong `updates.xml`/`version.json`), thêm `test-telemetry.mjs` + gắn vào CI.
- **2026-12-22 (plugin):** Sửa `claude-pro-local/mcp/server.mjs` thêm `--permission-mode acceptEdits` khi `read_only: false` (cần reload Antigravity để nạp lại MCP).
- **2026-12-22 (P0, `2d69a74`):** Review gộp Claude + Anti và vá đủ P0 (`misa-reader.js`, `batch-runner.js`, `auto-editor.js`, `telemetry.js`, `scripts/error-tracker.gs`).

## Đang dở
- Chưa bump version lên `v2.2.26`, chưa test thực tế trên `actapp.misa.vn`, chưa push `main` (vì push tự deploy Pages).

## Quyết định quan trọng
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE` (`WAL=False`, `SHM=False`).
- Bảo mật: không đưa số liệu kế toán/hóa đơn thật, `.env`, hoặc webhook URL bí mật vào repo hay model free.

## Bước tiếp theo
- Test thực tế trên `actapp.misa.vn`, bump version nếu ổn rồi push/deploy (hoặc đổi trigger CI sang Git tag `v*`).
