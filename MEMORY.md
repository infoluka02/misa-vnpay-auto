# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.2.25` + bản vá P0/P1/P2 + UI batch + `solver` fix + lưu log cục bộ + `doGet?action=recent` (2026-12-22, chưa bump `v2.2.26` / chưa push).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-22 (Auto-debug GAS):** Thêm `doGet?action=recent&limit=20&token=<READ_LOG_TOKEN>` vào `scripts/error-tracker.gs` (tách riêng `READ_LOG_TOKEN` khỏi `TELEMETRY_TOKEN` để không chặn `doPost` từ extension cũ).
- **2026-12-22 (`c4db17f`):** Lưu `250` dòng log cục bộ (`mvnp_log_history_v1`), nút `Xóa log`, cảnh báo khi thiếu URL Tracking, `console.warn` khi gửi thất bại.
- **2026-12-22 (`08ac10b`, `632607e`, `ac5279f`, `2d69a74`):** Fix `solver is not defined`, hiện luôn `#mvnp-batch-run-opts` (`Lệch ≤ 0`, `Chỉ đối chiếu`), vá P0/P1/P2 + `test-telemetry.mjs`.

## Đang dở
- User cần dán lại `scripts/error-tracker.gs` lên Apps Script, thêm Script Property `READ_LOG_TOKEN`, và **Deploy → Manage deployments → Edit → New version**.
- Chưa bump `v2.2.26` / chưa push `main`.

## Quyết định quan trọng
- Đã xác nhận `gh secret list` có đủ `CRX_PRIVATE_KEY` và `ERROR_WEBHOOK_URL` trên GitHub.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Sau khi user redeploy Apps Script + tạo `READ_LOG_TOKEN`, test đọc JSON log trực tiếp rồi bump `v2.2.26` & push GitHub.
