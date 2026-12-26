# WORKSPACE MAP - misa-vnpay-auto

- `manifest.json` — Cấu hình Chrome MV3 Extension (`v2.3.2`, `https://actapp.misa.vn/*`).
- `content.js` & `styles.css` — UI nổi 3 vùng, lưu lịch sử theo ngày (`chrome.storage.local`), hỗ trợ người mù màu.
- `solver.js` — Thuật toán đối chiếu nhánh cận + đối ngẫu + `excludedRefs` + đa nghiệm.
- `misa-reader.js` & `page-hook.js` — Đọc đa trang, bảng cuộn ảo MISA & hook `fetch`/`XHR` ở `MAIN` world.
- `auto-editor.js` — Tự động `Bỏ ghi` / `Sửa` / đổi `Chưa thu tiền` ↔ `Thu tiền ngay` / `1388` / `Cất` / `Ghi sổ`.
- `batch-runner.js` & `xlsx-lite.js` — Chạy tự động nhiều ngày từ file Excel/CSV & xuất báo cáo `.xlsx`.
- `background.js`, `telemetry.js`, `recorder.js` — Service worker gửi log lỗi ẩn danh & ghi thao tác debug.
- `scripts/error-tracker.gs` — Google Apps Script nhận log lỗi ẩn danh về Google Sheet.
- `cf-telemetry/` — Backend Cloudflare Workers + D1 (`misa-vnpay-logs`) nhận log, thống kê `/stats`, truy vấn `?action=recent` và cron dọn 90 ngày.
- `scripts/db-index.mjs` — Công cụ index toàn bộ workspace vào `workspace_index.db` (`DELETE` mode).
- `test-solver.mjs` — 13 unit tests cho `solver.js`.
- `test-telemetry.mjs` — Unit tests cho `telemetry.js` (`sanitizeText`, opt-out).
- `PROJECT_CONTEXT.md`, `README.md`, `AGENTS.md`, `MEMORY.md`, `PROGRESS.md`, `WORKFLOW.md`, `update.bat` — Tài liệu vận hành & cập nhật.
