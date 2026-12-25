# ⚡ MISA VNPay Auto — Chrome / Edge Extension (`v2.3.1`)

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

## 2. Hướng dẫn sử dụng hàng ngày

1. Trên MISA (`actapp.misa.vn/app/SA/SAVoucher`), lọc đúng **Ngày hạch toán** cần đối chiếu *(nên để `Số dòng/trang: 100` cho nhanh; nếu nhiều hơn 1 trang, Extension tự lật qua tất cả các trang để quét đủ 100%)*.
2. Bấm nút **⚡ VNPay Đối chiếu** *(có thể kéo thả nút đến vị trí bất kỳ trên màn hình — không che nút `Bỏ ghi`/`Ghi sổ`/`Cất` của MISA)*.
   - Bấm nút **`⬌`** trên thanh tiêu đề để **mở rộng giao diện 2 cột (`790px`)**: cột trái giữ phần điều khiển tổng quát & Nhật ký, cột phải hiển thị danh sách hóa đơn / danh sách ngày rộng rãi; bấm **`—`** bất kỳ lúc nào để thu gọn thành bong bóng nổi.
3. Nhập **Tổng tiền VNPay cuối ngày** (VD `2.833.025` hoặc `2833025`) → bấm **Tìm ngay**.
4. Xem kết quả tô màu trực tiếp trên bảng MISA *(bảng màu tương phản cao, thân thiện người mù màu)*:
   - **Vàng tươi:** Giữ nguyên `Chưa thanh toán`.
   - **Cam đậm (`💵`, viền liền):** Chuyển `Chưa TT → Đã TT (Tiền mặt)`.
   - **Xanh dương đậm (`🔷`, viền đứt):** Chuyển `Đã TT → Chưa TT` và tự đổi `TK công nợ → 1388` trên tất cả các dòng *(dùng tính năng sao chép nhanh dòng dưới của MISA + kiểm tra lại 100% dòng)*.
   - **Xám gạch ngang (`🔒`):** Phiếu khóa không sửa được (VD đã có phát sinh `<Thu tiền>`).
5. **Theo dõi theo `Số hóa đơn` & lưu lịch sử theo ngày:**
   - Từ `v1.9`, Extension nhận diện, tô màu, tìm mở phiếu và khóa phiếu theo **`Số hóa đơn`** *(dự phòng `Số chứng từ` nếu phiếu chưa xuất hóa đơn)* — nên dù MISA tự đổi lại `Số chứng từ` (`PT...`) sau khi chuyển `Chưa TT ↔ Đã TT`, tool vẫn khớp chính xác 100%.
   - Phương án tìm được tự động lưu theo **Ngày hạch toán** (xem lại ở nút **`📅`** trên thanh tiêu đề).
   - Khi bạn sửa tay, bấm F5, hoặc lọc quay lại ngày đó: tool **giữ nguyên đúng phương án đã lưu**, tự đánh dấu **`✔ Đã xong`** cho các phiếu đã đổi trạng thái và chỉ giữ nổi bật các phiếu còn lại chưa sửa.
   - Chỉ khi bấm **`🗑 Xóa & Tìm mới`** *(hoặc nhập con số tổng VNPay khác)* thì tool mới tính lại tổ hợp mới từ đầu.
6. **Tự động sửa phiếu:**
   - **Chế độ An toàn (mặc định — chưa tick `Tự bấm Cất, Ghi sổ & Đóng`):** Bấm **Tự sửa** → bot mở phiếu, `Bỏ ghi`, `Sửa`, điền trạng thái & `TK 1388` rồi **dừng trước nút `Cất`** để bạn kiểm tra mắt thường.
   - **Chạy tự động hàng loạt:** Tick **`Tự bấm Cất, Ghi sổ & Đóng`** → bấm **`⚡ Tự sửa, Cất & Ghi sổ`**. Bot tự chạy lần lượt từng phiếu, chờ tối đa 30 giây khi MISA tải chậm, tự thử lại an toàn nếu nút `Bỏ ghi`/`Sửa`/`Cất`/`Ghi sổ` chưa ăn, xác nhận hộp thoại MISA, `Cất`, `Ghi sổ` lại và tự bấm **`✕`** đóng phiếu chuyển sang đơn tiếp theo.
   - **Dừng khẩn cấp bất kỳ lúc nào:** Bấm phím **`ESC`** trên bàn phím hoặc nút **`🛑 Dừng (ESC)`**.
   - **Nối tiếp bước đang làm tay dở:** Nếu bạn đang tự mở phiếu và bấm tay dở bước (`Bỏ ghi`, `Sửa`, `Cất`...), mở panel và bấm **`▶ Tiếp tục bước dở`** trong khung xanh `📂 Đang mở: HĐ ...` để bot làm nốt phần còn lại.
   - **Phiếu không bỏ ghi được (đã có phát sinh `<Thu tiền>`):** Bot tự bấm `Không`, đóng phiếu, thêm vào **`🔒 Đã loại (không sửa)`** và **tự tìm phương án thay thế** bằng các đơn khác *(hoặc bạn tự bấm nút **`🔒`** ngay trên từng thẻ phiếu)*.
7. **Chạy tự động theo danh sách nhiều ngày (Tab `📋 Theo danh sách` — mới ở `v2.0`–`v2.2`):**
   - Chuyển sang tab **`📋 Theo danh sách`**, bấm **`📂 Tải Excel (.xlsx / .csv)`** *(hoặc **`📋 Dán bảng`** trực tiếp từ Excel)*: hỗ trợ cả file Excel gốc đầy đủ cột (tự nhận cột `Ngày`, cột `Tổng VNP và các sàn trả về`, tự bỏ chọn các dòng đã ghi `ok`) lẫn file gọn 2 cột (`Ngày`, `Mục tiêu`).
   - **Chọn ngày hàng loạt cực nhanh:** Dùng dropdown **`Tháng...`** (chọn nhanh cả tháng), nhập khoảng **`Từ DD/MM → Đến DD/MM`** rồi bấm **`✓ Chọn`** (có ô tick **`Trừ "ok"`**), hoặc giữ **`Shift + Click`** trên checkbox để chọn liền một đoạn.
   - Cấu hình **ngưỡng lệch chấp nhận** (mặc định `0đ`, luôn hiển thị ở tab `Theo danh sách` kể cả khi khôi phục danh sách đã lưu) và chọn chế độ **Tự động sửa & Check lại** *(hoặc **Chỉ đối chiếu không sửa**)* → bấm **`⚡ Chạy tự động & check lại`**.
   - Với mỗi ngày đã chọn, bot tự mở **`Bộ lọc`** MISA (`Trạng thái thanh toán = Tất cả`, `Từ ngày = Đến ngày`), quét toàn bộ hóa đơn, **tự bật công tắc `Hiển thị tài khoản`** khi cần sửa `1388`, **đồng bộ trực tiếp toàn bộ thẻ hóa đơn & tiến độ sang tab `⚡ 1 ngày`** *(có nút bật/tắt `👁 Tự mở tab 1 ngày` và nút `👁` trên từng dòng ngày để bạn vừa xem trực tiếp thao tác, vừa bấm **`🛑 Dừng`** can thiệp thêm/bớt/khóa phiếu ngay trên ngày đó nếu cần)*, tự sửa & ghi sổ, tự bấm **Làm mới (`↻`)** check lại tổng `Chưa TT` thực tế rồi chuyển sang ngày kế tiếp.
   - **Tự lưu tiến độ & tự bỏ tick ngày đã xong (`v2.2.15`–`v2.2.18`):** Toàn bộ danh sách Excel đã nạp, lựa chọn tick/bỏ tick, trạng thái chạy và báo cáo đều **tự động lưu lại** (F5 web hay Reload extension không bị mất). Những ngày đã chạy **Khớp** *(kể cả làm xong ở tab `⚡ 1 ngày`)* sẽ tự động cập nhật sang và **bỏ tick** để lần sau không chạy lại; chỉ xóa dữ liệu danh sách khi bạn bấm nút **`🗑 Xóa`** (có xác nhận). Các bản `v2.2.17`–`v2.2.18` sửa lỗi `dateKey is not defined` khi lưu/vẽ kết quả, tăng timeout tải chứng từ MISA lên 30s và ẩn ô nhập link tracking khi đã gắn sẵn webhook mặc định.
   - Cuối phiên tự động tải về file **Báo cáo Excel (`.xlsx`)** gồm 2 sheet: `BaoCao_TongHop` *(Ngày, Mục tiêu, Chưa TT trước/sau sửa, Lệch cuối, Kết quả tô màu, Số HĐ & DS Số hóa đơn đã sửa, Ghi chú lỗi)* và `ChiTiet_HoaDon`.

---

## 3. Cải tiến an toàn & tính năng nâng cao (`v2.2.19` – `v2.3.1`)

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

---

## 4. Cập nhật khi có bản mới

- Khi có phiên bản mới trên GitHub Pages, Extension sẽ tự báo **`🔔 Có bản mới v...`** ở đầu panel (và hiện chuông `🔔` trên nút nổi).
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
- **`📡 Tự gửi lỗi ẩn danh (Google Sheets)`** *(trong nút **`⚙`** trên thanh tiêu đề — mới ở `v2.1`)*: Tự động lọc sạch tên KH, số tiền, số hóa đơn, UUID rồi ghi lỗi kỹ thuật + cấu trúc nút MISA vào Google Sheet riêng qua Apps Script ([scripts/error-tracker.gs](scripts/error-tracker.gs)). Có nút bật/tắt, nút **`🧪 Test`** kiểm tra kết nối, và nút **`🐛 Gửi log ngay`**.
  - Nếu muốn tất cả máy tải bản ZIP/CRX tự động gắn sẵn link tracking mà không lộ link lên GitHub công khai: lưu URL Web App `/exec` vào GitHub Secret **`ERROR_WEBHOOK_URL`** rồi chạy lại Workflow deploy.
- **`🔴 Record`** (góc dưới bên phải panel): Ghi lại chuỗi thao tác tay trên MISA *(tự ẩn tên khách hàng, số tiền, UUID)* để copy JSON tinh chỉnh selector khi MISA cập nhật giao diện.
- **`DOM`** & **`Copy Log`**: Copy cấu trúc nút bấm/cột bảng hoặc nhật ký hiện tại trên màn hình MISA.
