# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.3.1` (đã phát hành) + **Cloudflare Workers + D1 Telemetry** (`cf-telemetry/`, đã deploy & test live, commit cục bộ **chưa push**) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS.
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-26 (Cloudflare Workers + D1):** Tạo D1 `misa-vnpay-logs` (`b677f65a-b9cb-4ddf-b0fb-020ed808fec5`), deploy Worker `https://misa-vnpay-telemetry.infoluka02.workers.dev` (có rate limit IP, `timingSafeEqual` cho `READ_LOG_TOKEN`, `/stats`, cron dọn 90 ngày), test live 5/5 endpoint PASS; cập nhật `manifest.json`, `background.js`, `telemetry.js`, `build-release.mjs`, `test-telemetry.mjs` hỗ trợ cả Apps Script & Workers.
- **2026-12-25 (`v2.3.1`, `d677a95`):** Phát hành Phương án 2 + cập nhật hướng dẫn `README.md` & `I:\My Drive\OUTPUT\HuongDan_MISA_VNPay_Auto_v2.3.1_2026-12-25.md`.

## Đang dở
- Chờ user chốt chuyển GitHub Secret `ERROR_WEBHOOK_URL` sang URL Worker mới + bump `v2.3.2` & push/release.

## Quyết định quan trọng
- `.env` lưu `ERROR_WEBHOOK_URL` (Apps Script), `CF_TELEMETRY_URL` (Worker) và `READ_LOG_TOKEN`, đã chặn trong `.gitignore`.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Nếu user đồng ý: cập nhật Secret `ERROR_WEBHOOK_URL` trên GitHub sang Worker URL, bump `v2.3.2` và push/release.
