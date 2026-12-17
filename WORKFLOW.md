# WORKFLOW - misa-vnpay-auto

## Quy trình Test Sản phẩm (3 Tầng)
1. **Tầng 1 (Unit & Logic):** Chạy `node test-solver.mjs` sau mọi thay đổi ở `solver.js` hoặc `xlsx-lite.js` (`ALL SOLVER TESTS PASSED!`).
2. **Tầng 2 (Extension Syntax & Manifest):** Kiểm tra `manifest.json` hợp lệ, không rò rỉ dữ liệu nội bộ/webhook URL bí mật trước khi commit.
3. **Tầng 3 (Kiểm thử thực tế trên MISA AMIS):** Reload extension trên Chrome (`chrome://extensions`), bật **Chế độ An toàn** trên `https://actapp.misa.vn/app/SA/SAVoucher` để test luồng đọc bảng, tìm phương án và bước sửa trước khi bấm `Cất` thật.

## Quy trình cuối phiên
- Chạy `node --no-warnings scripts/db-index.mjs sync` để cập nhật `workspace_index.db`.
- Cập nhật `MEMORY.md` (< 60 dòng) & `PROGRESS.md`.
- Nếu có thay đổi quan trọng, cập nhật `README.md` và `PROJECT_CONTEXT.md` trước khi push Git.
