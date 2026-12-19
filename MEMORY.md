# MEMORY - misa-vnpay-auto

- **Trạng thái:** Đang vận hành `v2.2.25` — Chrome MV3 Extension tự động đối chiếu VNPay cuối ngày trên MISA AMIS (`https://actapp.misa.vn/app/SA/SAVoucher`).
- **Vị trí chuẩn:** Đã chuyển từ `scratch/misa-vnpay-auto` sang `I:\My Drive\CODE\misa-vnpay-auto` (2026-12-17) để đồng bộ Google Drive & đúng chuẩn Template A.
- **Git & Update server:** `https://github.com/infoluka02/misa-vnpay-auto` (GitHub Pages: `https://infoluka02.github.io/misa-vnpay-auto/`).
- **Lệnh test nhanh:** `node test-solver.mjs` (13 unit tests cho `solver.js`).
- **Cơ chế DB:** `workspace_index.db` dùng SQLite `PRAGMA journal_mode = DELETE` (`WAL=False`, `SHM=False`).
- **Bảo mật:** Không đưa số liệu kế toán/hóa đơn thật hoặc webhook URL bí mật vào repo hay model free.
