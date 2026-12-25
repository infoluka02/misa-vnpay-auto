# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.3.0` (2026-12-25, đã đẩy `origin/main`, tạo tag & GitHub Release `v2.3.0`, deploy GitHub Pages) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-25 (`v2.3.0`):** Phát hành giao diện **Side-Panel UI v3** phẳng màu nhấn indigo (`#4f46e5`), icon SVG inline, segmented control `Một ngày | Nhiều ngày`, wizard 3 bước, action bar + Nhật ký cố định đáy, Overlay Drawers `Cài đặt` & `Lịch sử` (giữ nguyên toàn bộ 82 ID `#mvnp-*` và 5 class `tr.mvnp-hl-*`).
- **2026-12-22 (`v2.2.27`):** Tự gửi cấu trúc DOM rút gọn đã ẩn danh (`visibleButtons`, `tableHeaders`, `radioLabels`) khi lỗi; `v2.2.26` đã deploy GitHub Actions PASS (`#51029946959`).

## Đang dở
- Không có việc dở dang.

## Quyết định quan trọng
- Giữ nguyên toàn bộ logic lõi (`solver.js`, `misa-reader.js`, `auto-editor.js`, `batch-runner.js`, `telemetry.js`, `xlsx-lite.js`) và bảng màu tô dòng MISA thân thiện mù màu.
- `.env` lưu `ERROR_WEBHOOK_URL` + `READ_LOG_TOKEN` phục vụ auto-debug cục bộ, đã chặn trong `.gitignore`.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Theo dõi log thực tế từ bản `v2.3.0` qua endpoint `doGet?action=recent` và hỗ trợ dọn các file bản sao Google Drive (`* (1).*`) trong thư mục nếu người dùng cần.
