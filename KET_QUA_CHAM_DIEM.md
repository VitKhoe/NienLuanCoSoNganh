# BÁO CÁO KẾT QUẢ CHẤM ĐIỂM ĐỒ ÁN WEB ĐỘNG

- **Đề tài:** Web Quản lý Dự án, Tuyển dụng & Mạng xã hội Việc làm (*Switch* — Nhóm 5)
- **Công nghệ:** Node.js thuần (ES Modules, `node:http`/`node:https`, MVC tự xây) · HTML/CSS/Vanilla JS + Bootstrap 5 · MySQL (`mysql2`, database `csdl2`)
- **Cổng chạy:** `https://localhost:8089` (HTTPS) và `localhost:80` (chuyển hướng HTTP → HTTPS)
- **Ngày chấm:** 26/11/2026
- **Phương pháp:** đọc mã nguồn, lược đồ SQL và lịch sử Git (Bước 2), sau đó chạy 5 kịch bản E2E bằng Playwright (Chromium headless) trên server thật và kiểm tra bản ghi trong MySQL (Bước 3).
  - Kịch bản test: [tests/grading/grading.spec.js](tests/grading/grading.spec.js), [tests/grading/probe.spec.js](tests/grading/probe.spec.js), [tests/grading/check-password.mjs](tests/grading/check-password.mjs)
  - Dữ liệu thô và ảnh chụp mobile: [grading-output/](grading-output/)
  - Bộ test chạy **2 lần**, cho cùng một kết quả. Tài khoản test của lần chạy cuối: `grader_3068907@test.local`.

---

## 1. Bảng tổng hợp điểm theo `rubric.md`

| Phần | Tiêu chí | Đạt | Tối đa | Căn cứ chính |
| :---: | :--- | :---: | :---: | :--- |
| **1** | **Môi trường & Khởi chạy** | **0.85** | **1.00** | |
| 1.1 | README hướng dẫn, `.env.example` | 0.45 | 0.50 | README đầy đủ, nhưng vẫn ghi `http://localhost:8088`, không khớp code hiện tại (HTTPS, cổng 8089). |
| 1.2 | Khởi chạy server localhost không lỗi | 0.40 | 0.50 | Server HTTPS và MySQL chạy ổn suốt 2 lượt test. Chuyển hướng từ cổng 80 bị mất số cổng 8089 (lỗi B5). |
| **2** | **Thiết kế Database** | **1.60** | **2.00** | |
| 2.1 | Khóa chính, khóa ngoại, kiểu dữ liệu | 0.85 | 1.00 | Các bảng InnoDB đều có PK, FK `ON DELETE CASCADE`, ENUM hợp lý. Bảng `log` thiếu FK `idDuAn`; có bảng trùng chức năng. |
| 2.2 | Mã hóa mật khẩu | 0.75 | 1.00 | **Đã kiểm chứng trong DB:** tài khoản mới lưu chuỗi `scrypt$<salt>$<hash>` dài 168 ký tự, không trùng mật khẩu gốc. Trừ điểm vì **39/48 tài khoản** trong DB vẫn chưa băm (nạp từ file seed dạng plain-text, chỉ được băm lại khi người đó đăng nhập). *Nếu áp rubric nghiêm ngặt "có plain-text trong DB là 0đ" thì tiêu chí này 0đ; giảng viên quyết định.* |
| **3** | **Chức năng Web & CRUD** | **2.55** | **4.00** | |
| 3.1 | Đăng ký, đăng nhập, phân quyền | 0.70 | 1.00 | Đăng ký và đăng nhập đạt; khi chưa đăng nhập, mọi trang đều bị chuyển về `/login_signup.html`; user thường bị chặn khỏi trang admin (API trả 403). **Nhưng** `/api/statistics` và `/api/activity-log` trả dữ liệu (HTTP 200) cho người chưa đăng nhập; cookie `sid` thiếu cờ `Secure`. |
| 3.2 | Thêm/Xem/Sửa/Xóa lưu thật xuống DB | 1.25 | 2.00 | API tạo (201), sửa (200), xóa (200) đều lưu thật: dữ liệu còn đúng sau khi tải lại trang. **Nhưng trên giao diện "Dự án của tôi", người dùng không bấm được nút "Lưu dự án" và "Cập nhật dự án"** (lỗi A1). Sau khi lưu, modal không đóng và danh sách không tự cập nhật. |
| 3.3 | Tìm kiếm, lọc, phân trang | 0.60 | 1.00 | Tìm kiếm ở `/duan.html` đúng (lọc ra 1/29 dự án; hiện "Không tìm thấy dự án nào." khi không khớp). Tìm kiếm ở `/pj_detail.html` **lỗi JS `filtered is not defined`**, danh sách không lọc được. Có phân trang kiểu con trỏ cho bài viết (đọc code). |
| **4** | **Giao diện & UI/UX** | **1.35** | **1.50** | |
| 4.1 | Responsive Desktop & Mobile | 0.65 | 0.75 | Ở 375x812, cả 6 trang đều có `scrollWidth = 375`, không tràn ngang; nút menu thu gọn mở được menu. Riêng bảng người dùng ở `/admin.html` rộng 423px, bị cắt khoảng 48px. |
| 4.2 | Validation, không lộ lỗi thô | 0.70 | 0.75 | Kiểm tra cả ở client và server, thông báo tiếng Việt rõ ràng, không lần nào lộ lỗi 500 hay stack trace. Trừ nhẹ vì còn dùng `alert()` và thêm tiền tố "Lỗi Server:" vào thông báo. |
| **5** | **Chất lượng Code, Bảo mật & Git** | **0.55** | **1.50** | |
| 5.1 | Cấu trúc thư mục, `.gitignore` | 0.20 | 0.50 | Cấu trúc MVC rõ ràng, `.env` không bị đẩy lên Git. **Nhưng** `node_modules/` và khóa riêng SSL `certs/privkey.pem` đang nằm trong Git. |
| 5.2 | Chống SQL Injection & XSS | 0.30 | 0.50 | Các truy vấn nhận dữ liệu người dùng đều dùng tham số `?`. Có chỗ chèn dữ liệu vào `innerHTML` mà không escape, có nguy cơ XSS (phát hiện khi đọc code, chưa thử khai thác). |
| 5.3 | Đóng góp Git đều giữa thành viên | 0.05 | 0.50 | 181/181 commit (100%) do một tài khoản duy nhất thực hiện. |
| **TỔNG** | | **6.90** | **10.00** | **Làm tròn: 7.0 / 10** |

> Điểm sơ bộ trước khi test thực tế (chỉ đọc code) là 7.45. Điểm giảm còn 6.90 vì test thực tế phát hiện thêm 3 lỗi chức năng: không bấm được nút Lưu (A1), tìm kiếm lỗi JS (A2), và hai API lộ dữ liệu khi chưa đăng nhập (đã xác nhận bằng HTTP 200).

---

## 2. Kết quả 5 bài test E2E (Playwright, đo thực tế)

| Test | Bước | Kết quả | Dữ liệu ghi nhận |
| :---: | :--- | :---: | :--- |
| **1. Validation** | Đăng nhập bỏ trống | ✅ | Hiện "Vui lòng nhập email hợp lệ." và "Vui lòng nhập mật khẩu." |
| | Email sai định dạng | ✅ | Hiện "Vui lòng nhập email hợp lệ." |
| | Sai email/mật khẩu | ✅ | HTTP 401, hiện "Sai email hoặc mật khẩu" |
| | Đăng ký bỏ trống, hoặc tên/email/mật khẩu sai | ✅ | Hiện 3–4 thông báo đúng theo từng trường |
| | Nhập lại mật khẩu không khớp | ✅ | Hiện "Mật khẩu nhập lại không khớp" |
| | Gửi thẳng API, bỏ qua kiểm tra trên form | ✅ | HTTP 400: "Email không hợp lệ", "Mật khẩu phải từ 6 đến 128 ký tự", "Vui lòng nhập email và mật khẩu", "Dữ liệu gửi lên không hợp lệ". Không có lỗi 500. |
| **2. Auth & mã hóa** | Đăng ký tài khoản mới | ✅ | HTTP 201, hiện "Đăng ký thành công, hãy đăng nhập." |
| | Đăng nhập | ✅ | Chuyển về `/`; cookie `sid` có `HttpOnly` và `SameSite=Lax` nhưng **`Secure=false`** |
| | Kiểm tra mật khẩu trong MySQL | ✅ | `scrypt$758c942e1a66c…`, dài 168 ký tự, khác mật khẩu gốc. Toàn DB: 39/48 tài khoản chưa băm. |
| **3. CRUD + tìm kiếm** | Tạo dự án | ⚠️ | API trả 201, dữ liệu vào DB. **Nút "Lưu dự án" không bấm được**; sau khi lưu, modal vẫn mở và danh sách chỉ hiện dự án mới sau khi tải lại trang. |
| | Xem chi tiết | ✅ | Tiêu đề hiển thị đúng |
| | Sửa | ⚠️ | API trả 200, dữ liệu còn đúng sau khi tải lại. **Nút "Cập nhật dự án" không bấm được.** |
| | Tìm kiếm ở `/pj_detail.html` | ❌ | Lỗi JS `ReferenceError: filtered is not defined`; gõ từ khóa không khớp vẫn còn 1/1 kết quả |
| | Tìm kiếm ở `/duan.html` | ✅ | Từ khóa "test" lọc ra 1/29 dự án; từ khóa không khớp hiện "Không tìm thấy dự án nào." |
| | Xóa | ✅ | Hiện hộp xác nhận, API trả 200, dự án biến mất sau khi tải lại |
| **4. Phân quyền** | User thường mở `/admin.html` | ✅ | Hiện "Bạn không có quyền truy cập trang quản trị.", không hiện dữ liệu; `/api/admin/users` trả 403 |
| | Chưa đăng nhập, mở `/admin.html`, `/pj_detail.html`, `/account.html`, `/` | ✅ | Đều bị chuyển về `/login_signup.html` |
| | Chưa đăng nhập, mở `/admin` | — | 404 (dự án không có đường dẫn này) |
| | Chưa đăng nhập, gọi `/api/admin/users`, `/api/me`, `/api/projects` | ✅ | 401 "Bạn chưa đăng nhập" |
| | Chưa đăng nhập, gọi `/api/statistics` | ❌ | **200**, trả số người dùng, dự án, task… |
| | Chưa đăng nhập, gọi `/api/activity-log` | ❌ | **200**, trả nhật ký thao tác kèm tên người dùng |
| **5. Responsive 375x812** | `/login_signup.html`, `/`, `/pj_detail.html`, `/account.html`, `/duan.html` | ✅ | `scrollWidth = innerWidth = 375`, không có phần tử tràn ra ngoài |
| | `/admin.html` | ⚠️ | Không tràn trang, nhưng `table#userTable` rộng tới 423px, bị cắt |
| | Nút menu thu gọn ở trang chủ | ✅ | Hiện và mở được menu `#mainNavbar` |

Ảnh chụp mobile: [mobile_login_signup.png](grading-output/mobile_login_signup.png), [mobile_home.png](grading-output/mobile_home.png), [mobile_pj_detail.png](grading-output/mobile_pj_detail.png), [mobile_account.png](grading-output/mobile_account.png), [mobile_duan.png](grading-output/mobile_duan.png), [mobile_admin.png](grading-output/mobile_admin.png).

---

## 3. Danh sách lỗi cụ thể

### A. Lỗi chức năng (phát hiện khi test thực tế)
1. **Không bấm được nút "Lưu dự án" và "Cập nhật dự án" ở trang "Dự án của tôi"**
   - Vị trí: `views/pj_detail.html` dòng 86 và 143 (`<div class="modal-dialog modal-lg">`, thiếu lớp `modal-content`); `public/js/pj_detail.js` dòng 73–76.
   - Nguyên nhân: Bootstrap đặt `pointer-events: none` cho `.modal-dialog`; lớp `.modal-content` vốn bật lại thao tác chuột nhưng ở đây bị thiếu. Vì vậy cú bấm rơi xuống lớp nền `div#createProjectModal.modal` (đã đo bằng `elementFromPoint` ở cả 1366px và 375px). Lớp nền này lại có code `window.addEventListener('click', …)` đóng modal khi bị bấm.
   - Cách tái hiện: đăng nhập → "My Projects" → "+ Tạo dự án mới" → nhập tên → bấm "Lưu dự án" → modal đóng lại, không có gì được lưu. Trang `/duan.html` không bị lỗi này vì modal có `modal-content` (dòng 76).
   - Sửa: thêm `modal-content` vào hai thẻ `modal-dialog` trên, giống các modal khác cùng file (dòng 205, 344, 389).
2. **Tìm kiếm ở `/pj_detail.html` gây lỗi JavaScript**
   - Vị trí: `public/js/pj_detail.js` dòng 164–175. Đoạn code lọc đã bị comment, nhưng dòng 174 vẫn gọi `renderProjectList(filtered)` với biến chưa khai báo.
   - Cách tái hiện: gõ bất kỳ ký tự nào vào ô "Tìm kiếm dự án..." → console báo `ReferenceError: filtered is not defined`, danh sách không đổi.
3. **Sau khi tạo dự án, modal không đóng và danh sách không tự cập nhật**
   - Vị trí: `public/js/pj_detail.js` dòng 692–700 kết hợp `public/js/api.js` dòng 321–327. `createProjectNon_TT()` trả về JSON chứ không phải đối tượng `Response`, nên `res.ok` luôn là `undefined` và nhánh đóng modal/tải lại danh sách không bao giờ chạy.

### B. Lỗi bảo mật
4. **Hai API lộ dữ liệu khi chưa đăng nhập** (đã xác nhận HTTP 200): `getStatistics` và `getActivityLog` trong `src/controllers/handlers.js` (dòng 18–67) không gọi `requireUser()` hay `assertAdmin()`.
5. **Chuyển hướng HTTP → HTTPS sai cổng:** `src/server.js` dòng 16–17 cắt bỏ số cổng rồi chuyển về `https://localhost/` (cổng 443), trong khi server HTTPS chạy ở cổng 8089.
6. **Cookie phiên thiếu cờ `Secure`** dù chạy HTTPS: `src/utils/session.js` dòng 62–65 (đã xác nhận `secure: false` khi test).
7. **Có nguy cơ XSS do chèn dữ liệu vào `innerHTML` mà không escape** (phát hiện khi đọc code, chưa thử khai thác):
   - `public/js/project.js` dòng 168, 177, 190, 198, 203: `tenDuAn`, `tenNguoiTao`, `moTa`, `tenThanhVien`, `avatarUrl` được chèn thẳng, dù file đã có hàm `escapeHtml()` ở dòng 131.
   - `public/js/main.js` dòng 20–23 và 79: `avatar` được nối thẳng vào `<img src="…">`.
8. **`node_modules/` và `certs/privkey.pem` nằm trong Git** (kiểm tra bằng `git ls-files`), dù `.gitignore` đã có `node_modules/`.
9. **Mật khẩu dạng plain-text trong file seed:** `database/seed.sql` dòng 9–12 và `database/seed-more.sql` dòng 10–15. Hiện có 39/48 tài khoản trong DB chưa băm.
10. **Mật khẩu MySQL mặc định `'1234'` viết cứng** trong `scripts/generate-demo-data.mjs`, `scripts/finish-demo-data.mjs` và `scripts/add-diverse-data.mjs`.

### C. Lỗi Database và giao diện
11. Bảng `log` thiếu khóa ngoại `idDuAn` (`database/schema.sql` dòng 307–315). Có hai cặp bảng trùng chức năng: `chuyenmon`/`nhan_su_ky_nang` và `file`/`van_kien`.
12. Bảng người dùng ở `/admin.html` tràn khung trên mobile (rộng 423px so với màn hình 375px), không có `.table-responsive`. Ngoài ra `views/admin.html` dòng 41 khai báo 7 cột tiêu đề, nhưng `public/js/admin.js` dòng 50–59 chỉ tạo 6 ô dữ liệu, nên các cột bị lệch.
13. `README.md` ghi sai địa chỉ chạy (`http://localhost:8088`) so với code hiện tại (`https://localhost:8089`).

---

## 4. Thống kê đóng góp Git (`git shortlog -sn --all`)

| Tác giả | Email | Số commit | Tỷ lệ |
| :--- | :--- | :---: | :---: |
| VitKhoe | `iamgoodmanandmorethan@gmail.com` (và `113165193+VitKhoe@users.noreply.github.com`) | 181 | 100% |
| **Tổng** | **1 tác giả** | **181** | **100%** |

Toàn bộ commit, từ `Initial commit` (22/10/2026) đến `ver 0.8` (26/11/2026), đều do một tài khoản thực hiện. Nhiều commit có thông điệp chung chung như `update`, `big update`, `ver 0.x`. Lịch sử Git không thể hiện được việc làm nhóm.

---

## 5. Tổng điểm và nhận xét

### 🎯 TỔNG ĐIỂM: **6.90 / 10** (làm tròn **7.0**)

**Điểm mạnh**
- Tự xây được router HTTP/HTTPS, bộ xử lý upload file, quản lý phiên bằng cookie `HttpOnly` và băm mật khẩu bằng `scrypt` (kèm so sánh an toàn `timingSafeEqual`) mà không dùng framework. Đây là điểm cộng lớn về kỹ thuật.
- Validation làm tốt nhất trong các hạng mục: kiểm tra cả ở client và server, thông báo tiếng Việt rõ ràng, không lần nào lộ lỗi thô.
- Phân quyền cấp trang hoạt động đúng; các truy vấn SQL dùng tham số `?` nhất quán; giao diện không bị tràn ngang ở các trang chính trên mobile.

**Cần sửa trước buổi bảo vệ**
1. Thêm `modal-content` vào 2 modal trong `views/pj_detail.html` (lỗi A1). Nếu không sửa, chức năng tạo/sửa dự án trên trang này không dùng được khi demo.
2. Sửa ô tìm kiếm ở `public/js/pj_detail.js` dòng 174 (lỗi A2) và phần kiểm tra `res.ok` sau khi tạo dự án (lỗi A3).
3. Thêm kiểm tra đăng nhập/quyền admin cho `/api/statistics` và `/api/activity-log`; thêm cờ `Secure` cho cookie; sửa chuyển hướng để giữ cổng 8089.
4. Escape dữ liệu trong `project.js` và `main.js`; chạy `git rm -r --cached node_modules certs/privkey.pem`; băm sẵn mật khẩu trong các file seed.
5. Mỗi thành viên nên commit bằng tài khoản Git của chính mình.

> **Dữ liệu test còn lại trong DB:** các tài khoản `grader_2748639`, `grader_2892464`, `grader_3068907` (đuôi `@test.local`). Các dự án test đều đã được xóa ngay trong kịch bản.
