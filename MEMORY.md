# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.2.25` + bản vá P0/P1/P2 + sửa UI `Theo danh sách` (2026-12-22, chưa bump version / chưa push) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-22 (UI batch):** **Claude Pro Local (`sonnet`, `acceptEdits`)** chạy thành công, tách `#mvnp-batch-run-opts` (`Lệch ≤`, `Chỉ đối chiếu`, `Tự mở tab 1 ngày`) ra ngoài `#mvnp-batch-cfg` để luôn hiển thị và đổi mặc định `#mvnp-batch-tol` `1000` → `0` (`content.js`). **Antigravity** nghiệm thu phát hiện & sửa thêm `styles.css:104` (`repeat(6, max-content)` → `repeat(7, max-content)`) để không lệch lưới 2 cột chế độ rộng.
- **2026-12-22 (P1/P2, `ac5279f`):** Hoàn tất nâng cấp `solver.js`, `batch-runner.js`, `auto-editor.js`, `page-hook.js`, `background.js`, `telemetry.js`, `build-release.mjs`, `test-telemetry.mjs` + CI.
- **2026-12-22 (P0, `2d69a74`):** Vá đủ P0 an toàn số liệu & bảo mật (`misa-reader.js`, `batch-runner.js`, `auto-editor.js`, `telemetry.js`, `scripts/error-tracker.gs`).

## Đang dở
- Chưa test thực tế trên `actapp.misa.vn`, chưa bump `v2.2.26`, chưa push `main` (vì push tự deploy Pages).

## Quyết định quan trọng
- `claude-pro-local` đã chạy tốt cả read-only lẫn `acceptEdits` sau khi thêm `--permission-mode acceptEdits` vào `server.mjs`.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE` (`WAL=False`, `SHM=False`).

## Bước tiếp theo
- Test thực tế trên `actapp.misa.vn` (kiểm tra rõ ô `Lệch ≤` và `Chỉ đối chiếu` đã hiện), bump `v2.2.26` và push/deploy.
