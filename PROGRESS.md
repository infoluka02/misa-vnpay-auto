# PROGRESS - misa-vnpay-auto

## 2026-12-17
- Hoàn tất di chuyển dự án từ `C:\Users\thanhnd\.gemini\antigravity\scratch\misa-vnpay-auto` sang `I:\My Drive\CODE\misa-vnpay-auto`.
- Chuẩn hóa bộ file Template A (`AGENTS.md`, `MEMORY.md`, `WORKSPACE_MAP.md`, `PROGRESS.md`, `WORKFLOW.md`, `scripts/db-index.mjs`, `workspace_index.db` ở chế độ `DELETE`).
- Đã đăng ký vào `I:\My Drive\AGENT\inventory\projects_registry.json`.
- Chạy `node test-solver.mjs`: PASS (`ALL SOLVER TESTS PASSED!`).
- **v2.2.17 (2026-12-17):** Sửa lỗi `Uncaught ReferenceError: dateKey is not defined` trong `persistDatePlans()` (`content.js` dòng 561) gây crash trước khi `renderResult()` chạy; đồng thời sửa `syncBatchItemFromDatePlan()` đọc đúng `plan.changes`, `plan.diff`, `plan.doneRefs`. Đã kiểm tra `node --check content.js` và `node test-solver.mjs` PASS.
- **v2.2.18 (2026-12-17):** Tăng timeout chờ nút `Bỏ ghi / Sửa / Cất` khi mở chi tiết chứng từ MISA từ `15s` lên `30s` (`auto-editor.js`); nhúng link webhook vào `telemetry.js` (`LOCAL_WEBHOOK_URL`) và ẩn ô nhập link trong UI `⚙ TK 1388` (`content.js`). Đã kiểm tra `node --check` & `node test-solver.mjs` PASS.
- **v2.2.19 (2026-12-18):** Hoàn thành gói vá an toàn P0:
  - `misa-reader.js`: Xác minh chip ngày & đóng drawer trong `applyMisaDateFilter` (tránh đọc nhầm ngày cũ).
  - `batch-runner.js`: Chặn sửa khi đọc thiếu dữ liệu (`readRes.warning`) hoặc lệch ngày `deriveDateKey`; giữ đầy đủ số phiếu đã sửa & chi tiết báo cáo khi lỗi/dừng; cập nhật `afterUnpaid` khi `skipped_tolerance` sau sửa một phần.
  - `auto-editor.js`: Xác minh đúng `Số hóa đơn`/`Số chứng từ` sau khi mở phiếu (tránh cuộn ảo mở nhầm); thu hẹp danh sách thông báo Cất/Ghi sổ được tự bấm `Có`; cảnh báo `leftUnposted` nếu phiếu đã `Bỏ ghi` mà chưa kịp `Ghi sổ` lại.
  - `content.js`: Xóa `state.result` cũ khi batch chuyển sang ngày mới và chỉ lưu plan khi có `solveRes.ok` mới.
- **v2.2.20 (2026-12-18):** Hoàn thành gói vá **P1**:
  - `misa-reader.js`: Không ghi đè mất phiếu khi 2 chứng từ khác `refNo` vô tình trùng `Số hóa đơn` (dùng key `INV:<số>#<refNo>` cho dòng trùng).
  - `xlsx-lite.js`: Ô `"-"` / `"—"` trong Excel trả về `NaN` thay vì `0` (tránh hiểu nhầm mục tiêu = 0).
  - `batch-runner.js` & `content.js`: Loại các phiếu đã sửa (`doneKeysSet` / `doneStatus`) khỏi `excludedRefs` khi giải lại sau phiếu khóa; dùng chung `lockedRefs` đã lưu giữa 2 tab; sửa đọc đúng schema `plan.changes`/`plan.diff`/`plan.doneRefs`; chặn Enter ở ô mục tiêu khi batch đang chạy.
- **v2.2.21 (2026-12-18):** Hoàn thành gói **P2 + Tính năng giá trị cao**:
  - `content.js` & `auto-editor.js`: Dừng quét `setInterval` 750ms khi panel đang thu gọn; tối ưu `findVoucherDetailContainer` kiểm tra text trước khi gọi `isVisible` (`getComputedStyle`).
  - `content.js` & `batch-runner.js`: Lưu báo cáo batch sau mỗi ngày xong (`onProgressReport`) để F5 giữa chừng không mất kết quả; thêm nút **`❓ Vì sao lệch`** chẩn đoán nhanh nguyên nhân lệch.
  - `telemetry.js` & `xlsx-lite.js`: Lọc thêm ngày (`<date>`) & nhãn khách hàng (`<customer>`) trong `sanitizeText`; sửa trùng ngày trong Excel giữ dòng mới nhất (`itemsByDate`).
- **v2.2.22 (2026-12-18):** Tối ưu giao diện 2 cột & sửa lỗi tràn nút:
  - `styles.css` & `content.js`: Cho phép `#mvnp-btn-run-all` / `#mvnp-batch-btn-run` co/xuống dòng, giữ `#mvnp-btn-stop` / `#mvnp-batch-btn-stop` không tràn sang cột phải; rút gọn nhãn nút thành `⚡ Điền thử phiếu đầu (An toàn)` / `⚡ Sửa & Ghi sổ (N phiếu)`.
  - `styles.css` & `content.js`: Sửa `.mvnp-log-box` → `.mvnp-log`, sửa lưới 2 cột tab `Theo danh sách` (`grid-template-rows: repeat(6, max-content) 1fr`), giảm lặp thông tin giữa thanh 📌 và hộp trạng thái, bỏ cắt dòng `max-width:210px` trên danh sách ngày, thu gọn `.mvnp-batch-date-input` (`70px`), chỉnh `calc(100vh - 190px)` cho `#mvnp-mid-section`.
- **v2.2.23 (2026-12-18):** Nâng cấp hệ thống tự động gửi log & ẩn UI cấu hình telemetry:
  - `content.js` & `styles.css`: Ẩn hoàn toàn `mvnp-tel-box` khỏi `⚙ TK 1388`; tự động gửi `reportRun` (`single_done`, `batch_done`) sau mỗi lần chạy xong/dừng/khớp sẵn, và `reportError` khi đọc bảng hoặc giải thất bại.
  - `telemetry.js`: Luôn bật telemetry (bỏ `enabled`), ưu tiên `getBuiltinUrl() || customUrl`; lọc thêm `HĐ <số>`, `CÔNG TY...`, `Khách hàng...`; xếp `recentLogs` trước DOM và tự cắt `< 3500` ký tự; thêm `reportRun()` (60/giờ, không dedup 60s).
  - `background.js` & `scripts/error-tracker.gs`: Thêm timeout 15s + retry 1 lần, kiểm tra `parsed.ok === true`; `doPost` nhận trạng thái `OK` / `WARN` / `ABORTED` / `NEW` / `TEST_OK`.
- **v2.2.24 (2026-12-18):** Vá 2 điểm từ re-check của Claude:
  - `telemetry.js`: `sanitizeText` lọc thêm `Số hóa đơn <num>`, `NVK...`, số điện thoại VN (`<phone>`), số tiền có hậu tố `đ`/`₫`/`VND` dưới 5 chữ số (`5000đ` → `<amt>đ`).
  - `background.js`: Bọc `try/catch` trong `postOnce()` để retry thực sự hoạt động cả khi `fetch` timeout hoặc mất mạng.
- **v2.2.25 (2026-12-19):** Áp dụng 3 tối ưu an toàn & tốc độ từ Claude:
  - `auto-editor.js` & `content.js`: Bắt `leftUnposted` ngay từ bước `ensureEditMode` (`Bỏ ghi` → `Sửa`) và hiển thị cảnh báo trực tiếp trên banner tab `1 ngày` khi lỗi/ESC.
  - `auto-editor.js` & `batch-runner.js`: Ưu tiên xử lý phiếu `UNPAID_TO_PAID` trước để phát hiện sớm phiếu khóa `<Thu tiền>`; đổi trạng thái báo cáo thành `warn_after` nếu đã sửa một phần rồi mới lệch/không giải tiếp được.
  - `misa-reader.js`: Cache phần tử `Tổng số` (`totalCountEl`) và lọc nhanh bằng `textContent` trước khi gọi `innerText` trong `readExpectedTotalCount()`.

## 2026-12-22
- Review gộp bằng **Claude Pro Local (`sonnet`, read-only)** + **Antigravity**, lập danh sách cải tiến P0/P1/P2.
- Hoàn tất **Đợt 1 (P0)** (Antigravity thực thi vì Claude CLI qua MCP không có quyền Edit/Write tương tác):
  - `misa-reader.js`: `getField()` duyệt theo đúng thứ tự ưu tiên `candidates`; `tryUseApiCapture()` đối chiếu chéo cả `refNo` và `amount` (≥90%, lệch ≤1đ) với DOM trước khi nhận dữ liệu API.
  - `batch-runner.js`: `sumUnpaidFromVouchers()` đếm phiếu `partial`/`unknown` và chặn báo sai `ok_existing`/`ok_fixed`; chuyển `attachPartial()` ra ngoài vòng `while` và bọc lỗi bước verify sau sửa; kiểm tra lại `detectedDate`/`verifyRes.warning` sau sửa; gọi `onProgressReport()` cả khi `BATCH_ABORTED`/`USER_ABORTED`.
  - `auto-editor.js`: Kiểm tra chéo tổng tiền (`Tổng tiền thanh toán` / `Tổng thanh toán`) sau khi mở phiếu trong `openVoucherByRefNo()`, lệch >1đ thì đóng an toàn.
  - `telemetry.js`: Thêm opt-out `enabled` (`mvnp_telemetry_enabled`); bổ sung regex lọc MST (`<taxcode>`), ngày `-`/`.`/`YYYY/MM/DD`; sửa bug regex `(?:đ|₫|vnd)\b` → `(?:đ|₫|vnd)(?![A-Za-z0-9_])` (trước đó không khớp `đ`/`₫`); bỏ gửi `d.text` tự do của dialog MISA.
  - `scripts/error-tracker.gs`: Bổ sung xác thực `TELEMETRY_TOKEN` tùy chọn qua Script Properties và rate limit 30 req / 5 phút / `machineId` qua `CacheService`.
- Kiểm chứng: `node --check` 5 file JS PASS, `node test-solver.mjs` PASS, inline Node test `telemetry.sanitizeText` PASS.
