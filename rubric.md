# Rubric Chấm Điểm Đồ Án Web Động (Thang điểm 10.0)

Tài liệu quy định khung tiêu chí và thang điểm đánh giá đồ án học phần Web động chạy trên môi trường `localhost`.

---

## Tổng quan phân bổ điểm

| Phần | Hạng mục đánh giá | Điểm tối đa |
| :---: | :--- | :---: |
| **1** | Môi trường & Khởi chạy | **1.00 đ** |
| **2** | Thiết kế Database & Bảo mật mật khẩu | **2.00 đ** |
| **3** | Chức năng Web & CRUD | **4.00 đ** |
| **4** | Giao diện & UI/UX | **1.50 đ** |
| **5** | Chất lượng Code, Bảo mật & Git | **1.50 đ** |
| **Tổng** | **Toàn bộ đồ án** | **10.00 đ** |

---

## Chi tiết từng tiêu chí chấm điểm

### Phần 1: Môi trường & Khởi chạy (1.00 điểm)
- **1.1. Tài liệu hướng dẫn (`README.md`) & Cấu hình mẫu (0.50 đ):**
  - Có file `README.md` trình bày rõ yêu cầu môi trường, cách cấu hình `.env`, cách nạp CSDL và lệnh chạy dự án.
- **1.2. Khởi chạy Server Localhost ổn định (0.50 đ):**
  - Khởi chạy Web Server và kết nối Database trên `localhost` thành công, không phát sinh lỗi crash hoặc lỗi cú pháp khi chạy.

### Phần 2: Thiết kế Database (2.00 điểm)
- **2.1. Ràng buộc toàn vẹn dữ liệu — PK & FK (1.00 đ):**
  - Các bảng trong CSDL được thiết kế chuẩn hóa, đầy đủ Khóa chính (`PRIMARY KEY`), Khóa ngoại (`FOREIGN KEY`), kiểu dữ liệu phù hợp và xử lý ràng buộc xóa/cập nhật hợp lý.
- **2.2. Mã hóa mật khẩu người dùng (1.00 đ):**
  - **Quy tắc bắt buộc:** Mật khẩu người dùng lưu trong Database phải được băm/mã hóa một chiều an toàn (`bcrypt`, `argon2`, `scrypt`, `PBKDF2`,...).
  - **Điểm liệt tiêu chí:** Nếu phát hiện cơ chế đăng ký/lưu trữ mật khẩu người dùng ở dạng văn bản thô (`plain-text`), tiêu chí này nhận **0.00 đ**.

### Phần 3: Chức năng Web & CRUD (4.00 điểm)
- **3.1. Xác thực & Phân quyền truy cập (1.00 đ):**
  - Đăng ký, Đăng nhập, Đăng xuất hoạt động chính xác; phiên đăng nhập an toàn (`HttpOnly` cookie / token).
  - Chặn truy cập trái phép vào các trang yêu cầu đăng nhập hoặc trang/API quản trị (`/admin.html`, `/api/admin/*`) đối với người dùng chưa đăng nhập hoặc không đủ quyền.
- **3.2. Thao tác CRUD lưu dữ liệu thật xuống Database (2.00 đ):**
  - Thực hiện đầy đủ 4 thao tác **Thêm (Create) — Xem (Read) — Sửa (Update) — Xóa (Delete)** trên giao diện web và phản ánh chính xác, bền vững dưới MySQL/CSDL thật.
- **3.3. Tìm kiếm, Lọc & Phân trang (1.00 đ):**
  - Chức năng tìm kiếm từ khóa, lọc theo trạng thái/tiêu chí và phân trang (`limit` / `cursor` / tải thêm) hoạt động mượt mà, không gây lỗi truy vấn hay lỗi giao diện.

### Phần 4: Giao diện & UI/UX (1.50 điểm)
- **4.1. Giao diện Responsive trên Desktop & Mobile (0.75 đ):**
  - Bố cục hiển thị tốt trên cả màn hình Desktop chuẩn và khung nhìn Mobile (`375x812`), có menu thu gọn, không bị vỡ khung hay tràn ngang nghiêm trọng.
- **4.2. Kiểm tra dữ liệu đầu vào (Validation) & Thông báo lỗi (0.75 đ):**
  - Kiểm tra dữ liệu hợp lệ ở cả Client và Server (bỏ trống trường bắt buộc, sai định dạng email, mật khẩu ngắn/không khớp,...).
  - Hiển thị thông báo lỗi tiếng Việt rõ ràng, thân thiện; tuyệt đối không quăng raw stack trace / lỗi 500 thô ra màn hình người dùng.

### Phần 5: Chất lượng Code, Bảo mật & Git (1.50 điểm)
- **5.1. Tổ chức thư mục & Quản lý kho mã nguồn `.gitignore` (0.50 đ):**
  - Cấu trúc thư mục rõ ràng (MVC / phân tách `routes`, `controllers`, `models`, `views`, `public`).
  - Không đẩy các tệp nhạy cảm hoặc thư mục phụ thuộc nặng (`.env`, `node_modules/`, `vendor/`, private key) lên Git.
- **5.2. Phòng chống SQL Injection & XSS (0.50 đ):**
  - Truy vấn CSDL sử dụng Parameterized Queries / Prepared Statements (`?` placeholder), không nối chuỗi SQL trực tiếp từ input người dùng.
  - Dữ liệu hiển thị ra DOM được escape HTML đầy đủ để chống lỗ hổng Cross-Site Scripting (XSS).
- **5.3. Lịch sử làm việc nhóm trên Git (0.50 đ):**
  - Lịch sử commit rõ ràng, thể hiện quá trình phát triển thực tế và sự đóng góp đồng đều giữa các thành viên trong nhóm.
