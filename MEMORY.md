# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.2.27` + giao diện **Side-Panel UI v3** (2026-12-25, đã commit cục bộ, **chưa push**) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-25 (UI v3):** Áp dụng thiết kế Side-Panel phẳng màu nhấn indigo (`#4f46e5`), icon SVG inline, segmented control `Một ngày | Nhiều ngày`, wizard 3 bước, action bar cố định đáy, ngăn Nhật ký trượt, và Overlay Drawer `Cài đặt` + `Lịch sử` vào `styles.css` và `content.js` (giữ nguyên toàn bộ 82 ID `#mvnp-*` và 5 class highlight `tr.mvnp-hl-*`).
- **2026-12-22 (`v2.2.27`):** Tự gửi cấu trúc DOM rút gọn đã ẩn danh (`visibleButtons`, `tableHeaders`, `radioLabels`) khi lỗi; `v2.2.26` đã deploy GitHub Actions PASS (`#51029946959`).

## Đang dở
- Chờ người dùng Reload extension và test thực tế giao diện Side-Panel UI v3 trên `actapp.misa.vn` trước khi bump `v2.3.0` và `git push origin main`.

## Quyết định quan trọng
- Giữ nguyên toàn bộ logic lõi (`solver.js`, `misa-reader.js`, `auto-editor.js`, `batch-runner.js`, `telemetry.js`, `xlsx-lite.js`) và bảng màu tô dòng MISA thân thiện mù màu.
- `.env` lưu `ERROR_WEBHOOK_URL` + `READ_LOG_TOKEN` phục vụ auto-debug cục bộ, đã chặn trong `.gitignore`.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Sau khi user test OK trên `actapp.misa.vn`, bump `manifest.json` lên `2.3.0`, cập nhật docs và `git push origin main`.
