# MISA VNPay Auto — Chrome Extension (`v1.7`)

Tự động đối chiếu tổng tiền VNPay cuối ngày trực tiếp trên **MISA AMIS Kế toán** (`https://actapp.misa.vn/app/SA/SAVoucher`) và tự động mở & sửa phiếu chuẩn quy trình (`Bỏ ghi → Sửa → Chưa thu tiền ↔ Thu tiền ngay (Tiền mặt) → sao chép nhanh TK công nợ 1388 → Cất → Ghi sổ → Đóng`).

## Cách cài vào Chrome (30 giây)

1. Mở Chrome, truy cập địa chỉ: `chrome://extensions/`
2. Bật công tắc **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén).
4. Chọn thư mục dự án (`misa-vnpay-auto`).
5. Quay lại tab MISA (`actapp.misa.vn/app/SA/SAVoucher`) và bấm **F5 (Tải lại trang)**.

## Cách sử dụng hàng ngày

1. Trên MISA, lọc đúng **Ngày hạch toán** cần đối chiếu (nên để `Số dòng/trang: 100` cho nhanh — nếu nhiều hơn 1 trang, Extension tự lật qua tất cả các trang để đọc đủ 100% chứng từ).
2. Bấm nút **⚡ VNPay Đối chiếu** *(có thể kéo thả đến vị trí tùy thích)* → nhập **Tổng tiền VNPay cuối ngày** → bấm **Tìm ngay**.
3. Xem kết quả (bảng màu tương phản cao, hỗ trợ người mù màu):
   - **Vàng tươi:** Giữ nguyên `Chưa thanh toán`.
   - **Cam đậm (`💵`, viền liền):** Cần chuyển `Chưa TT → Đã TT (Tiền mặt)`.
   - **Xanh dương đậm (`🔷`, viền đứt):** Cần chuyển `Đã TT → Chưa TT` và đổi `TK công nợ → 1388`.
   - **Xám gạch ngang (`🔒`):** Phiếu khóa không sửa được (VD đã có phát sinh `<Thu tiền>`).
4. **Lưu phương án theo ngày:**
   - Phương án được tự động lưu theo từng Ngày hạch toán (nút **`📅`** trên tiêu đề). Khi sửa tay hoặc F5, tool tự áp dụng lại phương án đó, tự đánh dấu `✔ Đã xong` các đơn đã sửa và chỉ giữ nổi bật các đơn còn lại (trừ khi bấm **`🗑 Xóa & Tìm mới`**).
5. **Tự động sửa phiếu:**
   - **Chế độ An toàn (mặc định):** Không tick `Tự bấm Cất, Ghi sổ & Đóng` → bot điền xong dừng trước nút `Cất` để kiểm tra.
   - **Chạy hàng loạt:** Tick **`Tự bấm Cất, Ghi sổ & Đóng`** → bấm **`⚡ Tự sửa, Cất & Ghi sổ`**. Nhấn **`ESC`** hoặc **`🛑 Dừng`** bất kỳ lúc nào để dừng ngay.
   - **Đang làm tay dở bước:** Mở panel và bấm **`▶ Tiếp tục bước dở`** trong khung xanh `📂 Đang mở: PT...`.
   - **Phiếu không bỏ ghi được (có `<Thu tiền>`):** Bot tự bấm `Không`, đóng phiếu, thêm vào **`🔒 Đã loại`** và tự giải lại phương án thay thế mới (hoặc bấm nút **`🔒`** thủ công trên từng thẻ phiếu).

## Kiểm thử & Debug

- Chạy unit test thuật toán đối chiếu: `node test-solver.mjs`
- Nếu MISA đổi giao diện nút bấm: dùng nút **`🔴 Record`** (ghi thao tác tay ẩn danh) hoặc **`DOM`** ở góc dưới bên phải panel để xuất JSON gửi tinh chỉnh selector.
