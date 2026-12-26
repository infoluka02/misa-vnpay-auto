# ⚡ MISA VNPay Auto — Chrome / Edge Extension (`v2.3.2`)

Tự động đối chiếu tổng tiền VNPay cuối ngày trực tiếp trên **MISA AMIS Kế toán** (`https://actapp.misa.vn/app/SA/SAVoucher`) và hỗ trợ tự động sửa phiếu đúng quy trình:

> **`Bỏ ghi` (`Có`) → `Sửa` (`Có`) → Đổi `Chưa thu tiền` ↔ `Thu tiền ngay (Tiền mặt)` → Sao chép nhanh `TK công nợ → 1388` → `Cất` (`OK`) → `Ghi sổ` → Tự đóng `✕`**

- **Trang tải & cập nhật nhanh:** https://infoluka02.github.io/misa-vnpay-auto/
- **Extension ID cố định:** `fobeacembihgbgihghndlhnibodbipgn`

---

## 1. Hướng dẫn cài đặt trên máy mới (1 phút)

### Cách A — Cài trên **Google Chrome** *(Khuyên dùng cho máy cá nhân)*
1. Mở trang tải: **https://infoluka02.github.io/misa-vnpay-auto/**
2. Bấm **⬇ Tải bản ZIP** và bấm **🔄 Tải `update-local.bat`**.
3. Tạo một thư mục cố định (không xóa nhầm), ví dụ: `C:\MISA-VNPay-Auto\`.
4. Giải nén toàn bộ file trong `misa-vnpay-auto.zip` vào `C:\MISA-VNPay-Auto\`, sau đó **bỏ luôn file `update-local.bat` vào cùng thư mục đó**.
5. Mở Chrome, gõ lên thanh địa chỉ: `chrome://extensions/`
6. Bật **Developer mode** (Chế độ dành cho nhà phát triển — góc trên bên phải).
7. Bấm **Load unpacked** (Tải tiện ích đã giải nén) → chọn thư mục `C:\MISA-VNPay-Auto\`.
8. Mở MISA (`https://actapp.misa.vn/app/SA/SAVoucher`) và bấm **F5** → thấy nút **⚡ VNPay Đối chiếu** là thành công!

### Cách B — Cài trên **Microsoft Edge** *(Tự cài & tự cập nhật ngầm 100%)*
1. Mở trang tải: **https://infoluka02.github.io/misa-vnpay-auto/** → bấm **🛡 Tải `install-policy.reg`**.
2. Bấm đúp `install-policy.reg` → chọn **Yes → Yes → OK** *(quyền Administrator)*.
3. Tắt hẳn Microsoft Edge rồi mở lại → Edge tự cài Extension và tự cập nhật ngầm mỗi khi có bản mới.
4. *(Muốn gỡ sau này: tải và chạy `uninstall-policy.reg` trên cùng trang đó.)*

> **Lưu ý:** File `install-policy.reg` tự cài ngầm trực tiếp trên **Microsoft Edge** và **Chrome trên máy doanh nghiệp (AD Domain / Chrome Enterprise Core)**. Với Chrome cá nhân không join Domain, dùng **Cách A** là nhanh và ổn định nhất.

---

## 2. Hướng dẫn sử dụng hàng ngày (`v2.3.1`)

1. **Mở & tùy chỉnh bảng điều khiển (Side-Panel):**
   - Trên MISA (`actapp.misa.vn/app/SA/SAVoucher`), bấm **nút tròn màu xanh tím (icon tia sét)** ở góc phải dưới màn hình *(kéo thả di chuyển vị trí được)*.
   - Giao diện mở ra dạng **Side-Panel cố định bên phải** (`400px`); bấm nút **Mở rộng** trên thanh tiêu đề để chuyển sang chế độ 2 cột (`760px`), bấm **`—`** để thu gọn về nút tròn.
   - Trong **Cài đặt › Giao diện**, có thể đổi **Vị trí bảng (Trái / Phải)** hoặc bật **Đẩy trang MISA sang bên** để không che cột trên bảng MISA.
2. **Đối chiếu `Một ngày`:**
   - Lọc đúng **Ngày hạch toán** trên MISA *(nên để `Số dòng/trang: 100`; nếu nhiều trang, tool tự lật qua tất cả các trang)*.
   - Nhập **Tổng VNPay cuối ngày** (VD `2.833.025` hoặc `2833025`) → bấm **Tìm phương án**.
   - Xem tóm tắt kết quả, màu tô trực tiếp trên bảng MISA *(thân thiện người mù màu)*:
     - **Vàng tươi:** Giữ nguyên `Chưa thanh toán`.
     - **Cam đậm (viền liền):** Chuyển `Chưa TT → Đã TT (Tiền mặt)`.
     - **Xanh dương đậm (viền đứt):** Chuyển `Đã TT → Chưa TT` và tự đổi `TK công nợ → 1388` trên mọi dòng.
     - **Xám gạch ngang:** Phiếu khóa không sửa được (VD đã có phát sinh `<Thu tiền>`).
   - Nếu còn chênh lệch, bấm **`Vì sao lệch`** để chẩn đoán nhanh; bấm **icon Khóa** trên thẻ phiếu để loại phiếu và tự tìm phương án thay thế; nếu quét thiếu dữ liệu hoặc có phiếu thanh toán một phần, tool sẽ hỏi xác nhận trước khi sửa.
   - **Thanh hành động cố định đáy:**
     - **Chế độ An toàn (mặc định — tắt `Tự Cất & Ghi sổ`):** Bấm **`Điền thử phiếu đầu (An toàn)`** → tool mở phiếu, `Bỏ ghi`, `Sửa`, điền trạng thái & `TK 1388` rồi **dừng trước nút `Cất`** để bạn kiểm tra.
     - **Chạy tự động:** Bật công tắc **`Tự Cất & Ghi sổ`** → bấm **`Sửa & Ghi sổ (N phiếu)`**. Tool tự chạy lần lượt từng phiếu, xác nhận hộp thoại hợp lệ, `Cất`, `Ghi sổ` lại, kiểm tra lại trạng thái/TK rồi tự đóng phiếu.
     - **Dừng khẩn cấp:** Bấm nút **`Dừng`** hoặc phím **`ESC`** bất kỳ lúc nào. Nếu đang làm tay dở trên 1 phiếu, bấm **`Tiếp tục bước dở`** ở banner **`Đang mở: HĐ ...`**.
3. **Chạy tự động `Nhiều ngày` (Wizard 3 bước):**
   - **Bước `1. Nạp dữ liệu`:** Bấm **`Tải Excel / CSV`** hoặc **`Dán từ Excel`** (copy trực tiếp từ Excel). Sau khi nạp, có thể bấm **`Chỉnh cột`** để đổi cột Ngày, cột Mục tiêu, cột ghi chú `"ok"` hoặc định dạng ngày (`D/M/YYYY` / `M/D/YYYY`).
   - **Bước `2. Chọn ngày`:** Chọn nhanh theo **`Tháng...`**, nhập khoảng **`Từ DD/MM → Đến DD/MM`** + **`Chọn`**, tick **`Trừ "ok"`**, dùng **`Chưa OK / Tất cả / Bỏ chọn`**, hoặc giữ **`Shift + Click`** để chọn liền một đoạn; bấm icon **Thùng rác** để xóa danh sách đã lưu.
   - **Bước `3. Tùy chọn chạy` (luôn hiển thị):** Đặt **`Lệch cho phép ≤ 0 đ`**, bật **`Chỉ đối chiếu (không sửa phiếu)`** nếu chỉ muốn rà soát, hoặc bật **`Tự mở tab Một ngày để theo dõi`**.
   - **Thanh đáy:** Bấm **`Chạy N ngày`** (hoặc **`Đối chiếu (N ngày)`**), **`Dừng`**, và **`Xuất báo cáo`** (xuất file `.xlsx` 2 sheet `BaoCao_TongHop` + `ChiTiet_HoaDon` — nút xuất vẫn giữ được kể cả sau khi xóa danh sách ngày).
4. **Lịch sử, Cài đặt & Nhật ký:**
   - **Lịch sử (icon lịch trên header, kèm số ngày đã lưu):** Mở ngăn trượt xem, nạp lại hoặc xóa phương án đã lưu theo từng ngày.
   - **Cài đặt (icon bánh răng trên header):** Mở ngăn trượt gồm `Đối chiếu` (`Tối đa ô chuyển`, `TK công nợ`), `Gửi lỗi ẩn danh` (công tắc bật/tắt), `Công cụ hỗ trợ` (`Xóa màu bảng`, `Copy kết quả`, `Record thao tác`, `Copy DOM`), `Giao diện` (`Vị trí bảng Trái/Phải`, `Đẩy trang MISA`), và `Phiên bản` (`Kiểm tra cập nhật`). Bấm **`ESC`** khi không chạy để đóng ngăn trượt.
   - **Nhật ký (thanh đáy):** Tự lưu `250` dòng log gần nhất qua F5/Reload, kèm nút **`Copy`** và **`Xóa`**.

---

## 3. Cải tiến an toàn & tính năng nâng cao (`v2.2.19` – `v2.3.2`)

### 3.1. Kiểm tra an toàn P0 (`v2.2.19`) — chống sửa nhầm, chống mất dữ liệu
- **Xác minh bộ lọc ngày & quét đủ dữ liệu trước khi sửa:** Khi tự mở `Bộ lọc`, tool kiểm tra đúng chip ngày hạch toán và đóng drawer trước khi đọc *(tránh đọc nhầm dữ liệu ngày cũ)*. Nếu dữ liệu đọc về thiếu/cảnh báo hoặc lệch ngày `deriveDateKey`, batch **chặn sửa ngay** thay vì sửa trên dữ liệu sai.
- **Không ghi đè phương án cũ sang ngày mới:** Khi batch chuyển sang ngày kế tiếp, kết quả cũ của ngày trước bị xóa khỏi `state.result` và chỉ lưu phương án mới khi lần giải mới thực sự thành công (`solveRes.ok`) — tránh lưu nhầm phương án ngày cũ đè lên ngày mới.
- **Xác minh đúng phiếu vừa mở:** Sau khi mở chứng từ, tool đối chiếu lại `Số hóa đơn` / `Số chứng từ` để chắc chắn đúng phiếu cần sửa *(tránh bảng cuộn ảo mở nhầm sang dòng khác)*.
- **Thu hẹp hộp thoại được tự bấm `Có`:** Chỉ tự động xác nhận các thông báo thuộc đúng luồng `Cất` / `Ghi sổ`; các cảnh báo khác sẽ dừng lại để người dùng quyết định.
- **Giữ đủ số phiếu đã sửa & cảnh báo phiếu chưa ghi sổ:** Nếu xảy ra lỗi/dừng giữa chừng, báo cáo vẫn giữ nguyên các phiếu đã sửa và liệt kê các phiếu đã `Bỏ ghi` nhưng chưa kịp `Ghi sổ` lại (`leftUnposted`) để bạn xử lý ngay; kết quả `afterUnpaid` cũng được cập nhật đúng khi chỉ sửa một phần theo ngưỡng lệch.

### 3.2. Sửa lỗi P1 (`v2.2.20`) — giải lại an toàn, dữ liệu Excel chính xác
- **Không đảo lại phiếu đã sửa khi giải lại:** Sau khi loại phiếu khóa (`🔒`), các phiếu **đã sửa xong** *(theo `doneKeysSet` / `doneStatus`)* được đưa vào danh sách `excludedRefs` khi giải lại — tool chỉ tìm phương án thay thế trên phần còn lại, không chọn lại phiếu đã chuyển trạng thái.
- **Xử lý trùng `Số hóa đơn` an toàn:** Nếu 2 chứng từ khác `Số chứng từ` (`refNo`) vô tình trùng `Số hóa đơn`, tool dùng khóa riêng `INV:<số>#<refNo>` cho dòng trùng để không ghi đè mất phiếu.
- **Ô `"-"` / `"—"` trong Excel được coi là rỗng:** Trả về `NaN` thay vì `0` — tránh hiểu nhầm ô trống thành mục tiêu `0đ`.
- **Dùng chung danh sách phiếu khóa giữa 2 tab:** Tab `⚡ 1 ngày` và tab `📋 Theo danh sách` dùng chung `lockedRefs` đã lưu, khóa phiếu ở tab này có hiệu lực ngay ở tab kia.
- **Đồng bộ đúng cấu trúc dữ liệu tiến độ:** Đọc đúng schema `plan.changes` / `plan.diff` / `plan.doneRefs` khi đồng bộ kết quả giữa 2 tab, và chặn phím `Enter` ở ô mục tiêu khi batch đang chạy để không vô tình kích hoạt lại.

### 3.3. Tối ưu P2 & tính năng mới (`v2.2.21`)
- **Nút `❓ Vì sao lệch`:** Chẩn đoán nhanh nguyên nhân lệch giữa tổng VNPay và tổng `Chưa thanh toán` *(phiếu khóa, độ lệch trong ngưỡng, chênh lệch thực tế...)* để bạn biết nên sửa hay chấp nhận.
- **Tự lưu báo cáo batch sau mỗi ngày:** Kết quả từng ngày được ghi dần (`onProgressReport`) ngay khi ngày đó xong — lỡ `F5` hay tải lại giữa chừng cũng **không mất tiến độ/báo cáo** đã chạy.
- **Tối ưu CPU khi thu gọn panel:** Dừng vòng quét `setInterval` 750ms khi panel đang thu gọn, và tối ưu `findVoucherDetailContainer` kiểm tra text trước khi gọi `isVisible` (`getComputedStyle`) — giảm tải CPU khi treo panel thu gọn suốt ngày.
- **Lọc dữ liệu riêng tư kỹ hơn:** `sanitizeText` lọc thêm ngày (`<date>`) và nhãn khách hàng (`<customer>`) trước khi gửi log ẩn danh; khi đọc Excel trùng ngày thì giữ dòng mới nhất (`itemsByDate`) thay vì nhân đôi.

### 3.4. Gói nâng cấp an toàn, log cục bộ & auto-debug (`v2.2.26` – `v2.2.27`)
- **Đối chiếu chéo API/DOM & bảo vệ số tiền:** `misa-reader.js` chọn đúng thứ tự ưu tiên field tiền API và yêu cầu khớp ≥90% cả `refNo` lẫn `amount` với DOM; `auto-editor.js` đối chiếu lại tổng tiền khi mở chứng từ và phát hiện sớm phiếu thuộc kỳ đã khóa sổ / không có quyền sửa (~8s thay vì chờ 30s).
- **Cảnh báo phiếu thanh toán một phần & bảo toàn báo cáo batch:** `batch-runner.js` đổi mặc định ngưỡng lệch về `0đ`, không tự kết luận khớp sẵn nếu có phiếu `Thanh toán một phần` / trạng thái lạ, bảo toàn báo cáo khi lỗi ở bước check lại hoặc khi dừng giữa chừng (`BATCH_ABORTED`).
- **Luôn hiển thị `Lệch ≤ 0` & `Chỉ đối chiếu` trên tab `Theo danh sách`:** Tách cụm tùy chọn chạy ra ngoài khung cấu hình cột Excel (`#mvnp-batch-run-opts`) và cập nhật lưới 2 cột tương ứng.
- **Lưu log cục bộ & tự gửi gợi ý DOM khi lỗi (`v2.2.27`):** Tự lưu 250 dòng log gần nhất qua F5/Reload (`mvnp_log_history_v1`, kèm nút `Xóa log`); khi có lỗi, `telemetry.js` tự đính kèm thêm cấu trúc UI rút gọn đã ẩn danh (`visibleButtons`, `tableHeaders`, `radioLabels`, tự co gọn dưới 3400 ký tự) để tự chẩn đoán khi MISA đổi nút/tên cột mà không cần user bấm `DOM`; bổ sung lọc MST (`<taxcode>`), ngày `-`/`.`, `khach hang` không dấu, sửa regex tiền `đ`/`₫`, bỏ gửi text tự do dialog MISA; thêm `hash_sha256` trong `updates.xml`, `test-telemetry.mjs` trong CI và endpoint `doGet?action=recent` có `READ_LOG_TOKEN` trong `scripts/error-tracker.gs`.

### 3.5. Tái cơ cấu giao diện Side-Panel UI v3 (`v2.3.0`)
- **Side-Panel cố định bên phải (`400px` / mở rộng `760px`):** Thiết kế phẳng, sáng, 1 màu nhấn indigo (`#4f46e5`), toàn bộ icon dùng SVG inline thay emoji; thu gọn thành launcher tròn `44px` góc phải dưới.
- **Segmented control `Một ngày | Nhiều ngày` & Wizard 3 bước:** Tab `Nhiều ngày` chia rõ `1. Nạp dữ liệu` (có nút `Chỉnh cột`) → `2. Chọn ngày` → `3. Tùy chọn` (luôn hiển thị `Lệch ≤ 0` & `Chỉ đối chiếu`).
- **Action bar & Nhật ký cố định đáy:** Nút chạy chính, công tắc `Tự Cất & Ghi sổ`, nút `Dừng (ESC)` và thanh `Nhật ký` trượt luôn nằm cố định dưới đáy panel.
- **Overlay Drawers (`Cài đặt` & `Lịch sử`):** `Cài đặt` chứa `Tối đa ô`, `TK công nợ`, công tắc opt-out gửi lỗi ẩn danh, nhóm công cụ hỗ trợ (`Xóa màu / Copy kết quả / Record thao tác / Copy DOM`) và nút `Kiểm tra cập nhật`; `Lịch sử` có badge đếm số ngày đã lưu. Giữ nguyên 100% lõi đối chiếu & bảng màu tô dòng MISA thân thiện mù màu.

### 3.6. Vá an toàn kế toán & hoàn thiện UI v3 (`v2.3.1`)
- **An toàn `auto-editor.js`:** Thu hẹp danh sách hộp thoại tự bấm `Có/OK` khi `Cất/Ghi sổ` về allowlist chính xác; so khớp mã TK công nợ chính xác (`===`) thay vì `includes()`; xác minh lại trạng thái thanh toán & TK sau khi `Cất & Ghi sổ`; đường tắt "đã đúng sẵn" tôn trọng chế độ An toàn.
- **Hoàn thiện Side-Panel UI v3:** Overlay Drawer phủ kín cả Action bar + hỗ trợ `inert` & `ESC` đóng drawer; tách nút `Xuất báo cáo` độc lập; sửa kéo header không khóa cứng chiều cao & tự clamp vị trí khi Expand/Resize; thêm tùy chọn ghim **Trái / Phải** và **Đẩy trang MISA sang bên**; cảnh báo xác nhận ở tab `Một ngày` khi thiếu dữ liệu hoặc có phiếu thanh toán một phần.
- **An toàn `.xlsx` (`xlsx-lite.js`):** Giới hạn dung lượng giải nén tối đa 50MB và escape các ô bắt đầu bằng `=`, `+`, `-`, `@` khi xuất báo cáo.

### 3.7. Telemetry Cloudflare Workers + D1 (`v2.3.2`)
- **Backend log mới (`cf-telemetry/`):** Chuyển hệ thống nhận log ẩn danh (`ERROR_WEBHOOK_URL`) sang Cloudflare Workers + D1 (`misa-vnpay-logs`), hỗ trợ rate limit theo IP, `GET ?action=recent`, `GET /stats` và tự động dọn log quá 90 ngày.
- **Tương thích ngược (`background.js`, `telemetry.js`):** Hỗ trợ đồng thời cả Apps Script cũ lẫn `*.workers.dev`, không làm gián đoạn người dùng bản cũ.

---

## 4. Cập nhật khi có bản mới

- Khi có phiên bản mới trên GitHub Pages, Extension sẽ tự báo **`Có bản mới v...`** ở đầu panel (và hiện **chấm đỏ** trên nút tròn góc phải dưới; có thể bấm **`Kiểm tra cập nhật`** trong **`Cài đặt › Phiên bản`**).
- **Máy cài Cách A (Chrome Load unpacked):**
  1. Vào thư mục `C:\MISA-VNPay-Auto\` → bấm đúp **`update-local.bat`** *(nếu Windows hiện bảng xanh SmartScreen, bấm **More info → Run anyway**)*.
  2. Vào `chrome://extensions/` → bấm **↻ Reload** trên thẻ **MISA VNPay Auto**.
  3. Quay lại tab MISA bấm **F5**.
- **Máy cài Cách B (Edge / Policy):** Tự động cập nhật ngầm, không cần thao tác gì.

---

## 5. Dành cho người phát triển (Phát hành bản mới & Debug)

### Phát hành phiên bản mới lên GitHub Pages (30 giây)
1. Sửa code và tăng số `"version"` trong `manifest.json` (VD `1.9.0` → `1.10.0`).
2. Chạy test cục bộ: `node test-solver.mjs` và `node test-telemetry.mjs`
3. Đẩy lên nhánh `main`:
   ```bash
   git add .
   git commit -m "feat: mô tả thay đổi"
   git push origin main
   ```
4. GitHub Actions (`.github/workflows/deploy-pages.yml`) tự động chạy test, ký gói `misa-vnpay-auto.crx` (bằng Secret `CRX_PRIVATE_KEY`), đóng gói `misa-vnpay-auto.zip`, cập nhật `updates.xml` & `version.json` và deploy lên GitHub Pages trong ~30 giây.

### Công cụ debug & Tracking lỗi tự động (Google Sheets)
- **`Gửi lỗi ẩn danh`** *(trong **Cài đặt › Gửi lỗi ẩn danh**, có công tắc bật/tắt)*: Tự động lọc sạch tên KH, số tiền, số hóa đơn, MST, ngày, UUID rồi ghi lỗi kỹ thuật + cấu trúc UI rút gọn (`visibleButtons`, `tableHeaders`, `radioLabels`) vào Google Sheet riêng qua Apps Script ([scripts/error-tracker.gs](scripts/error-tracker.gs)).
  - Khi build qua GitHub Actions, Secret **`ERROR_WEBHOOK_URL`** được tự gắn vào bản ZIP/CRX; hỗ trợ đọc log nhanh qua `doGet?action=recent` với `READ_LOG_TOKEN`.
- **`Record thao tác`** & **`Copy DOM`** *(trong **Cài đặt › Công cụ hỗ trợ**)*: Ghi lại chuỗi thao tác tay ẩn danh hoặc copy cấu trúc nút/bảng MISA để tinh chỉnh selector khi MISA cập nhật giao diện.
- **Thanh `Nhật ký` (đáy panel):** Tự lưu `250` dòng log gần nhất qua F5/Reload, có nút **`Copy`** và **`Xóa`**.
