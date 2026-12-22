# Project Context — MISA VNPay Auto Reconcile (Chrome Extension)

> **Origin conversation:** [Tự Động Hóa Đối Chiếu Misa](conversation://e0edfa95-5edd-445b-9ca5-9b605e9bed81)
> **Current version:** `v2.2.26`
> **Repository:** https://github.com/infoluka02/misa-vnpay-auto
> **Update Server (GitHub Pages):** https://infoluka02.github.io/misa-vnpay-auto/

## Mục tiêu nghiệp vụ
Tự động hóa quy trình đối chiếu tiền VNPay cuối ngày trên **MISA AMIS Kế toán** (`https://actapp.misa.vn/app/SA/SAVoucher`), thay thế quy trình copy ra Excel + chạy macro VBA `TimGiaoDichGanNhat_FSEL`:

1. **Đầu vào:** 1 con số tổng tiền VNPay trả về cuối ngày (ô `O2`).
2. **Logic đối chiếu (`solver.js`):**
   - Đọc 100% chứng từ bán hàng trong ngày đã lọc trên MISA (hỗ trợ **đa trang** `|< < 1 > >|` và **bảng cuộn ảo**).
   - So tổng các phiếu `Chưa thanh toán` với mục tiêu VNPay (tối đa 10 ô chuyển, tối đa 5 phương án tối ưu, hỗ trợ đổi phiếu trùng số tiền).
   - Hỗ trợ **loại trừ phiếu khóa (`excludedRefs`)**: các phiếu không thể bỏ ghi (VD đã có phát sinh `<Thu tiền>` / chứng từ liên quan) vẫn giữ nguyên số tiền trong tổng ban đầu nhưng bị khóa không được chọn sửa, tự động tìm phương án thay thế từ các đơn khác.
3. **Theo dõi theo `Số hóa đơn` (`invNo`) & lưu lịch sử theo Ngày hạch toán (`content.js` + `misa-reader.js`):**
   - Toàn bộ định danh phiếu (tô màu bảng, tìm mở dòng, nhận diện phiếu đang mở, loại trừ phiếu khóa, lưu lịch sử theo ngày, đồng bộ sửa tay) đều khóa theo **`Số hóa đơn` (`INV:<invNo>`)** (dự phòng `REF:<refNo>` nếu phiếu chưa lập hóa đơn), hoàn toàn miễn nhiễm việc MISA tự nhảy lại `Số chứng từ` (`PT...`) khi đổi `Chưa thu tiền` ↔ `Thu tiền ngay`.
   - Tự động lưu phương án đang chọn (kèm danh sách phiếu đã xong & phiếu bị khóa) theo từng ngày (`chrome.storage.local`, giữ 30 ngày gần nhất).
   - Tự áp dụng lại khi F5 / lọc lại ngày đó / bấm `Tìm ngay`, tự gạch `✔ Đã xong` cho các phiếu đã sửa (bằng tay hoặc bằng tool) cho tới khi bấm `🗑 Xóa & Tìm mới`.
4. **Tự động sửa phiếu chuẩn quy trình MISA (`auto-editor.js`):**
   - Kiểm tra trạng thái phiếu (`Đã ghi sổ` → bấm `Bỏ ghi` → xác nhận `Có` cảnh báo bảng kê GTGT → bấm `Sửa` → xác nhận `Có` cảnh báo HĐ điện tử).
   - Đổi `Chưa thu tiền` ↔ `Thu tiền ngay (Tiền mặt)`.
   - Khi chuyển sang `Chưa thu tiền`: bật `Hiển thị tài khoản` nếu ẩn → điền `TK công nợ → 1388` dòng 1 → dùng menu **`Sao chép dữ liệu cho các dòng dưới`** → xác minh 100% mọi dòng (tự dự phòng điền từng dòng nếu sót).
   - Tự bấm `Cất` → xác nhận `OK`/`Đồng ý`/`Có` → kiểm tra và bấm **`Ghi sổ`** lại → xác minh `Bỏ ghi` hiện lại → tự bấm nút **`✕`** góc trên phải (có dự phòng neo theo `Hướng dẫn sử dụng` và `history.back()`) quay về danh sách.
   - Tự phát hiện phiếu khóa (`Bỏ ghi sổ không thành công` / `<Thu tiền>`): tự bấm `Không`/`Đóng`, đóng phiếu, loại khỏi danh sách sửa và tự tìm phương án thay thế.
   - Hỗ trợ **Chế độ An toàn** (dừng trước `Cất`), **`▶ Tiếp tục bước dở`** (nối tiếp từ bất kỳ bước làm tay nào), dừng khẩn cấp `ESC`, bảng màu **tương phản cao cho người mù màu** (Cam đậm / Xanh dương đậm / Vàng tươi), nút kéo thả không che nút MISA, và **`🔴 Record`** ghi thao tác ẩn danh để tinh chỉnh tool.

## Cấu trúc mã nguồn
- `manifest.json` — Manifest V3 Chrome Extension (`https://actapp.misa.vn/*`, v2.2.0).
- `background.js` — MV3 Service Worker trung chuyển POST báo lỗi ẩn danh lên Google Apps Script (tránh CSP/CORS MISA).
- `telemetry.js` — Module tracking lỗi ẩn danh (tự lọc UUID/số HĐ/số tiền/chứng từ, chống gửi trùng, hỗ trợ nút bật/tắt + `ERROR_WEBHOOK_URL` build-time injection).
- `scripts/error-tracker.gs` — Google Apps Script (V8) nhận báo lỗi và ghi vào Google Sheet `MISA VNPay Auto - Error Tracking` (`ErrorLogs`).
- `solver.js` — Thuật toán nhánh cận + đối ngẫu (complement search cho ngày >10 phiếu) + ngưỡng lệch `tolerance` + đa nghiệm + phiếu trùng số tiền + `excludedRefs` (phiếu khóa theo `Số hóa đơn` / `Số chứng từ`).
- `xlsx-lite.js` — Đọc trực tiếp file `.xlsx`/`.csv`/paste Excel không phụ thuộc thư viện ngoài (tự nhận diện cột & định dạng ngày Mỹ/Việt + Excel serial dates) và xuất file báo cáo Excel `.xlsx` 2 sheet có định dạng & tô màu.
- `batch-runner.js` — Bộ chạy tự động nhiều ngày theo danh sách: tự mở `Bộ lọc` MISA, quét, giải theo ngưỡng lệch, tự sửa/loại phiếu khóa `<Thu tiền>`, bấm `Làm mới` check lại sau sửa, tiếp tục ngày kế khi lỗi và xuất báo cáo `.xlsx`.
- `test-solver.mjs` — 13 unit test cho `solver.js` (`node test-solver.mjs` — pass 100%).
- `page-hook.js` — Hook thụ động `fetch`/`XHR` ở `MAIN` world để bắt JSON phân trang MISA.
- `misa-reader.js` — Quét đa trang + cuộn bảng ảo + nhận diện ngày hạch toán + tô màu tương phản cao tự gắn lại sau khi đóng phiếu.
- `auto-editor.js` — Tự động mở, kiểm tra `Bỏ ghi`/`Sửa`/`Cất`/`Ghi sổ`, xác nhận hộp thoại MISA, sao chép nhanh `1388`, tự loại phiếu `<Thu tiền>`, đóng nút `✕`.
- `recorder.js` — Ghi lại thao tác tay ẩn danh (`🔴 Record`) phục vụ debug & cập nhật selector.
- `content.js` & `styles.css` — Giao diện nổi 3 vùng gọn gàng, lịch sử theo ngày, tiếp tục bước dở, bảng màu hỗ trợ mù màu.
