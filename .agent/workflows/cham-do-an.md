---
description: Quy trình tự động chấm điểm phản biện đồ án web động trên localhost (Kiểm tra tĩnh Code/DB/Git + 5 bài test E2E trên trình duyệt + Xuất báo cáo KET_QUA_CHAM_DIEM.md)
---

# Quy Trình Chấm Điểm Đồ Án Web Động (`/cham-do-an`)

Khi workflow này được kích hoạt, hãy đóng vai **Giảng viên phản biện** và tự động thực thi tuần tự toàn bộ 4 bước dưới đây (không cần dừng lại hỏi xác nhận từng bước):

## BƯỚC 1: Kiểm tra / Khởi tạo cấu hình chấm điểm
1. Đảm bảo file `rubric.md` tồn tại ở thư mục gốc của dự án với thang điểm **10.0** gồm 5 phần:
   - **Môi trường & Khởi chạy (1.0đ):** Có `README.md` hướng dẫn, khởi chạy server localhost không lỗi.
   - **Thiết kế Database (2.0đ):** Có khóa chính, khóa ngoại ràng buộc dữ liệu (1.0đ); Mật khẩu bắt buộc phải được mã hóa bằng `bcrypt`/`argon2`/`scrypt`/hash, lưu `plain-text` bị `0đ` phần này (1.0đ).
   - **Chức năng Web & CRUD (4.0đ):** Đăng ký/Đăng nhập/Phân quyền chặn truy cập trái phép (1.0đ); Thêm/Xem/Sửa/Xóa lưu dữ liệu thật xuống DB (2.0đ); Tìm kiếm/Lọc/Phân trang không lỗi (1.0đ).
   - **Giao diện & UI/UX (1.5đ):** Responsive trên Desktop & Mobile (0.75đ); Validation dữ liệu đầu vào mượt mà, không quăng raw error ra màn hình (0.75đ).
   - **Chất lượng Code, Bảo mật & Git (1.5đ):** Mô hình thư mục rõ ràng, không đẩy `.env`/`node_modules`/`vendor` lên Git (0.5đ); Chống SQL Injection & XSS (0.5đ); Lịch sử Git đóng góp đều giữa các thành viên (0.5đ).

## BƯỚC 2: Kiểm tra tĩnh (Code, Database & Git)
1. Quét toàn bộ thư mục dự án để xác định công nghệ sử dụng (ngôn ngữ lập trình, framework, hệ quản trị CSDL, cổng chạy localhost).
2. Kiểm tra mã nguồn xem có lỗi bảo mật nghiêm trọng không:
   - Lưu mật khẩu dạng văn bản thô (`plain-text`) trong code hoặc file seed.
   - Nối chuỗi trực tiếp trong câu lệnh SQL gây nguy cơ **SQL Injection** hoặc render `innerHTML` thiếu escape gây **XSS**.
   - Lộ mật khẩu, khóa bí mật (`private key`), `.env`, hoặc đẩy `node_modules`/`vendor` lên Git (`git ls-files`).
3. Kiểm tra file schema/migration của Database xem đã thiết lập khóa chính (`PRIMARY KEY`), khóa ngoại (`FOREIGN KEY`) và kiểu dữ liệu hợp lý chưa.
4. Chạy lệnh `git --no-pager shortlog -sn --all` trong terminal để thống kê số lượng commit và mức độ đóng góp của từng thành viên.

## BƯỚC 3: Khởi chạy Server & Kiểm thử thực tế trên Localhost
1. Kiểm tra xem Web Server và Database trên `localhost` đã chạy chưa. Nếu server chưa chạy, tự động khởi chạy lệnh tương ứng trong terminal và theo dõi log lỗi.
2. Sử dụng trình duyệt tích hợp của Antigravity truy cập vào địa chỉ `localhost` (đúng cổng HTTP/HTTPS của dự án) và trực tiếp thực hiện **5 bài test E2E**:
   - **Test 1 — Validation:** Bỏ trống form hoặc nhập sai định dạng email/dữ liệu khi đăng nhập/đăng ký -> Kiểm tra hệ thống báo lỗi thân thiện hay bị crash/lỗi 500.
   - **Test 2 — Auth & Mã hóa mật khẩu:** Tạo 1 tài khoản test mới, đăng nhập thành công -> Đối chiếu trong Database xem mật khẩu của tài khoản vừa tạo có được băm/mã hóa không.
   - **Test 3 — CRUD & Tìm kiếm:** Tạo mới 1 dữ liệu (bài viết / dự án / kỹ năng) -> Sửa dữ liệu đó -> Tìm kiếm/Lọc -> Xóa dữ liệu. Ghi nhận trạng thái thành công/thất bại ở từng bước.
   - **Test 4 — Phân quyền:** Đăng xuất (hoặc dùng tài khoản thường) và truy cập trực tiếp vào URL trang quản trị (`/admin.html` / `/admin` hoặc trang yêu cầu đăng nhập) -> Kiểm tra xem web có chặn truy cập và chuyển hướng về trang đăng nhập không.
   - **Test 5 — Responsive:** Chuyển khung nhìn trình duyệt sang kích thước Mobile (`375x812`) để kiểm tra lỗi tràn khung ngang (`horizontal overflow`), che khuất nút bấm hoặc vỡ giao diện.

## BƯỚC 4: Xuất báo cáo chấm điểm cuối cùng
Tạo/cập nhật file `KET_QUA_CHAM_DIEM.md` ở thư mục gốc của dự án trình bày rõ ràng:
1. **Bảng tổng hợp điểm từng tiêu chí** theo `rubric.md` (Điểm đạt / Điểm tối đa).
2. **Danh sách các lỗi cụ thể tìm thấy** (ghi rõ đường dẫn file, dòng code hoặc bước tái hiện lỗi trên trình duyệt).
3. **Bảng thống kê đóng góp thành viên** từ lịch sử Git.
4. **Tổng điểm cuối cùng (thang 10)** và nhận xét đánh giá tổng quan + hướng cải thiện dành cho nhóm sinh viên.
