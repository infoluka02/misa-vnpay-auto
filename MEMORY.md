# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.2.25` + bản vá P0/P1/P2 + UI batch + `solver` fix + lưu log cục bộ (2026-12-22, chưa bump `v2.2.26` / chưa push) — Chrome MV3 Extension tự động đối chiếu VNPay trên MISA AMIS.
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-22 (Logs & telemetry):** Lưu `250` dòng log gần nhất vào `chrome.storage.local` (`mvnp_log_history_v1`), tự khôi phục khi F5, thêm nút `Xóa log`, cảnh báo nếu thiếu URL Tracking (bản local unpacked), `console.warn` khi gửi telemetry thất bại.
- **2026-12-22 (`08ac10b`):** Fix `ReferenceError: solver is not defined` trong `auto-editor.js` (`const solver = root.MisaVnpSolver;`).
- **2026-12-22 (`632607e`):** Claude tách `#mvnp-batch-run-opts` (`Lệch ≤ 0`, `Chỉ đối chiếu`, `Tự mở tab 1 ngày`) luôn hiển thị; Anti sửa `styles.css:104` (`repeat(7, max-content)`).
- **2026-12-22 (`ac5279f`, `2d69a74`):** Hoàn tất P0/P1/P2 + `test-telemetry.mjs`.

## Đang dở
- Test sửa thật ngày ít phiếu trên `actapp.misa.vn` sau bản vá `08ac10b`; chưa bump `v2.2.26` / chưa push `main`.

## Quyết định quan trọng
- **KHÔNG** commit webhook URL thật vào Git source — bản phát hành trên GitHub Pages tự inject qua Secret `ERROR_WEBHOOK_URL`; test local unpacked cần set `mvnp_telemetry_url` cục bộ 1 lần qua Console.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Reload extension → test sửa thật trên MISA → bump `v2.2.26` và push/deploy.
