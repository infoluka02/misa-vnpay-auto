# Hướng dẫn cho AI Agent trong workspace `misa-vnpay-auto`

1. **Luôn đọc khi bắt đầu phiên mới**: Đọc `MEMORY.md`, `WORKSPACE_MAP.md`, `PROGRESS.md` và `PROJECT_CONTEXT.md` đầu tiên để nắm ngay ngữ cảnh mà không cần quét lại toàn bộ dự án.
2. **Tra cứu nhanh qua SQLite (`workspace_index.db`)**: Dùng `node --no-warnings scripts/db-index.mjs <stats|search|file>` và chạy `node --no-warnings scripts/db-index.mjs sync` sau khi thay đổi file.
3. **Bắt buộc ghi & báo xác nhận cuối mỗi phiên hoàn thành**: Cập nhật `MEMORY.md` (< 60 dòng), `PROGRESS.md`, `WORKSPACE_MAP.md` (nếu đổi cấu trúc), đồng bộ `workspace_index.db` (`WAL=False`) và **ghi rõ 1 dòng xác nhận đã cập nhật những file nào** trong câu trả lời cuối.
4. **Kiểm soát ngữ cảnh & Auto-Compact**: Khi phiên trò chuyện kéo dài / sắp tới hạn ngữ cảnh (~60–70%), luôn cập nhật sẵn `MEMORY.md` & `PROGRESS.md` và chủ động nhắc người dùng chạy `/compact` (hoặc mở tab mới) để tiết kiệm quota.
5. **Tự động phân loại & sắp xếp file đặt sai chỗ**: Khi có file dữ liệu/script mới đặt nhầm chỗ, di chuyển vào đúng thư mục (không ghi đè file trùng tên), cập nhật `WORKSPACE_MAP.md`, sync DB và báo ngắn `cũ -> mới`.
6. **Quy trình Test Sản phẩm & `README.md` chi tiết**: Tuân thủ 3 tầng test trong `WORKFLOW.md` (`node test-solver.mjs` + kiểm tra MV3 trên `actapp.misa.vn`) và luôn cập nhật `README.md` chi tiết trước khi đẩy lên Git.
7. **Bảo mật nghiêm ngặt**: Tuyệt đối không gửi dữ liệu chứng từ MISA, số hóa đơn, số tiền nội bộ, `.env`, hoặc webhook URL thật sang OpenCode free; không commit tệp dữ liệu nội bộ hay `.env` vào Git.
