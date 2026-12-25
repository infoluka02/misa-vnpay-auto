# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.3.1` (2026-12-25, đã đẩy `origin/main` + tạo tag & GitHub Release `v2.3.1`) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-25 (`docs`):** Viết lại mục 2, 4, 5 trong `README.md` khớp 100% giao diện Side-Panel UI v3 (`v2.3.1`) và xuất file hướng dẫn kế toán `I:\My Drive\OUTPUT\HuongDan_MISA_VNPay_Auto_v2.3.1_2026-12-25.md`.
- **2026-12-25 (`v2.3.1`):** Triển khai Phương án 2 (P0 + P1 + dọn bản sao `* (1)*`): allowlist dialog Cất/Ghi sổ, so khớp TK chính xác, re-verify sau Cất, tôn trọng chế độ An toàn khi đã đúng sẵn (`auto-editor.js`); chống zip bomb 50MB + escape formula `.xlsx` (`xlsx-lite.js`); hoàn thiện UI v3 (drawer phủ dock + `inert`/`ESC`, tách `Xuất báo cáo`, sửa kéo/clamp, ghim Trái/Phải + Đẩy trang MISA, cảnh báo tab `Một ngày`).
- **2026-12-25 (`v2.3.0`, `9214315`):** Phát hành Side-Panel UI v3 lên `origin/main` + GitHub Release `v2.3.0` (Actions `#51727485014` `success`).

## Đang dở
- Không có việc dở dang.

## Quyết định quan trọng
- `.env` lưu `ERROR_WEBHOOK_URL` + `READ_LOG_TOKEN` phục vụ auto-debug cục bộ, đã chặn trong `.gitignore`.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Reload extension trên Chrome → test nhanh trên MISA → `git push origin main` & tạo Release `v2.3.1`.
