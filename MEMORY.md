# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.2.26` (2026-12-22, đã đẩy lên `origin/main` & phát hành GitHub Pages) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-22 (`v2.2.26`):** Hoàn tất toàn bộ gói nâng cấp sau review gộp Claude + Antigravity:
  - P0/P1/P2 an toàn số liệu (`misa-reader.js`, `batch-runner.js`, `auto-editor.js`, `solver.js`, `page-hook.js`, `background.js`, `telemetry.js`, `scripts/build-release.mjs`).
  - Phát hiện sớm kỳ đã khóa sổ / thiếu quyền sửa (8s thay vì 30s) trong `auto-editor.js`; fix `solver is not defined`; tách `#mvnp-batch-run-opts` (`Lệch ≤ 0`, `Chỉ đối chiếu`) luôn hiển thị; lưu 250 dòng log cục bộ (`mvnp_log_history_v1`).
  - Xác nhận trực tiếp Google Sheet `ErrorLogs` (40 dòng) qua `doGet?action=recent` (`READ_LOG_TOKEN` lưu trong `.env` đã `.gitignore`): ẩn danh 100%, không lộ số liệu kế toán.
  - Thêm `test-telemetry.mjs` vào CI, đồng bộ `README.md`, bump `manifest.json` lên `2.2.26` và push `origin/main`.

## Đang dở
- Không có việc dở dang.

## Quyết định quan trọng
- `.env` lưu `ERROR_WEBHOOK_URL` + `READ_LOG_TOKEN` phục vụ auto-debug cục bộ, đã chặn tuyệt đối trong `.gitignore`.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Theo dõi log thực tế từ bản `v2.2.26` qua endpoint `doGet?action=recent` khi người dùng cập nhật; cân nhắc đổi `READ_LOG_TOKEN` sang chuỗi riêng nếu muốn tăng bảo mật.
