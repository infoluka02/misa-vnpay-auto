# MEMORY - misa-vnpay-auto

- **Trạng thái:** `v2.2.27` (2026-12-22, đã đẩy lên `origin/main` & phát hành GitHub Pages) — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** `d:\code\misa-vnpay-auto` (Git: `https://github.com/infoluka02/misa-vnpay-auto`, Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).

## Đã làm (gần nhất)
- **2026-12-22 (`v2.2.27`):** Bổ sung cấu trúc DOM rút gọn đã ẩn danh (`visibleButtons`, `tableHeaders`, `radioLabels`) và cơ chế co gọn dần dưới `3400` ký tự vào `telemetry.js` + mở rộng unit test `test-telemetry.mjs` để tự chẩn đoán khi MISA đổi nút/cột mà không cần user bấm `DOM`.
- **2026-12-22 (`v2.2.26`, `b3b4ea8`):** Deploy GitHub Actions PASS (`#51029946959`); gồm toàn bộ P0/P1/P2, phát hiện sớm khóa sổ (8s), fix `solver is not defined`, hiện luôn `#mvnp-batch-run-opts` (`Lệch ≤ 0`, `Chỉ đối chiếu`), lưu 250 dòng log cục bộ, và endpoint `doGet?action=recent` (`READ_LOG_TOKEN`).

## Đang dở
- Không có việc dở dang.

## Quyết định quan trọng
- `.env` lưu `ERROR_WEBHOOK_URL` + `READ_LOG_TOKEN` phục vụ auto-debug cục bộ, đã chặn tuyệt đối trong `.gitignore`.
- `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE`.

## Bước tiếp theo
- Theo dõi log thực tế từ bản `v2.2.27` qua endpoint `doGet?action=recent` (nay đã kèm cả `visibleButtons`/`tableHeaders`/`radioLabels` khi lỗi DOM); cân nhắc đổi `READ_LOG_TOKEN` sang chuỗi riêng.
