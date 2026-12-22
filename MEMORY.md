# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.2.25` + bản vá P0 (2026-12-22, chưa bump version) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-22:** Review gộp **Claude Pro Local (`sonnet`) + Antigravity**; hoàn tất Đợt 1 (**P0** an toàn số liệu & bảo mật) trên `misa-reader.js`, `batch-runner.js`, `auto-editor.js`, `telemetry.js`, `scripts/error-tracker.gs`. Sửa bug thực tế regex `(?:đ|₫|vnd)\b` không khớp `đ`/`₫` trong `sanitizeText`.
- **2026-12-19:** `v2.2.25` (`61bb47a`) — bắt `leftUnposted`, ưu tiên `UNPAID_TO_PAID`, `warn_after` khi sửa một phần, cache `totalCountEl`.

## Đang dở
- Chưa bump version lên `v2.2.26`, chưa triển khai Đợt 2 (P1) và Đợt 3 (P2: tách selector, thêm test tự động cho `telemetry`/`misa-reader`/`batch-runner`).

## Quyết định quan trọng
- `claude_local_ask` (MCP) chạy read-only tốt cho review, nhưng bị chặn quyền Edit/Write trực tiếp trên file; phần sửa P0 do Antigravity thực thi & kiểm chứng.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE` (`WAL=False`, `SHM=False`).
- Bảo mật: không đưa số liệu kế toán/hóa đơn thật, `.env`, hoặc webhook URL bí mật vào repo hay model free.

## Bước tiếp theo
- Test thực tế bản vá P0 trên `actapp.misa.vn`, bump version nếu ổn, sau đó triển khai Đợt 2 (P1) và thêm unit test cho `telemetry.js` (`khach hang` không dấu) / `misa-reader.js` / `batch-runner.js`.
