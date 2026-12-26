# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.3.2` (đã phát hành) + **Cloudflare Workers + D1 Telemetry** (`cf-telemetry/`) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS.
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-26 (`v2.3.2`):** Chuyển GitHub Secret `ERROR_WEBHOOK_URL` sang Cloudflare Worker (`https://misa-vnpay-telemetry.infoluka02.workers.dev`), bump `v2.3.2`, test PASS, sync `workspace_index.db`, push `origin/main` & phát hành GitHub Release `v2.3.2`.
- **2026-12-26 (Cloudflare Workers + D1, `619db21`):** Tạo D1 `misa-vnpay-logs` (`b677f65a-b9cb-4ddf-b0fb-020ed808fec5`), deploy Worker `https://misa-vnpay-telemetry.infoluka02.workers.dev`, test live 5/5 endpoint PASS; cập nhật extension hỗ trợ cả Apps Script & Workers.
- **2026-12-25 (`v2.3.1`, `d677a95`):** Phát hành Phương án 2 + cập nhật hướng dẫn `README.md` & `I:\My Drive\OUTPUT\HuongDan_MISA_VNPay_Auto_v2.3.1_2026-12-25.md`.

## Đang dở
- Không có việc dở dang.

## Quyết định quan trọng
- `.env` lưu `ERROR_WEBHOOK_URL` (Apps Script), `CF_TELEMETRY_URL` (Worker) và `READ_LOG_TOKEN`, đã chặn trong `.gitignore`.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Theo dõi GitHub Actions deploy `v2.3.2` và log thực tế trên Cloudflare D1 (`misa-vnpay-logs`).
