# Cổng Quản Lý Công & Tăng Ca — Khối Công Nhân (Đại Dũng Vũng Tàu)

Hệ thống đã được xây dựng lại từ đầu theo đúng layout gốc (HTML / CSS / JS thuần + Google Apps Script `doPost`), kết nối trực tiếp với **2 Google Sheets mới** cho **Giai đoạn 1: Khối Công nhân**.

---

## 1. Nguồn dữ liệu Google Sheets

1. **Sheet Đăng nhập & Phân quyền (Users)**:
   - ID: `1GYvJQu8Y4yeRFcPSrsO3g0q3dklBTdioLnlxfjfoaxY` (Tab `Trang tính1`, `gid=0`)
   - Cột: `MÃ NHÂN VIÊN` (A) | `TÊN NHÂN VIÊN` (B) | `Role` (C)
   - Quy ước `Role` (5 cấp):
     - `admin`: **Quản trị viên (Toàn năng)** — vào `admin.html` (Thêm/Sửa/Xóa & cấp quyền User, Thêm/Gỡ công nhân `BC CONG NHAN`, Sửa/Xóa từng ngày công & tăng ca, Xóa Cache Server) + truy cập được cả `pc.html` và `mobile.html`.
     - `quanly` *(nhận cả `quản lý`, `manager`, `ql`)*: **Quản lý** — vào Dashboard PC (`pc.html`: Tổng quan, Hồ sơ, Công & tăng ca, Ma trận 1–31 ngày, 4 biểu mẫu in, Chấm công & ĐK tăng ca hàng loạt) và `mobile.html`.
     - `leader`: **Tổ trưởng** — vào `mobile.html`, chấm công & đăng ký tăng ca hộ công nhân, in đủ 4 biểu mẫu.
     - `1`: **Công nhân** — vào `mobile.html`, chấm công / đăng ký tăng ca / xem lịch sử + vân tay / xuất phiếu cá nhân & XNC.
     - `0`: **Nhân viên Văn phòng** — vào `mobile.html` (chế độ Văn phòng: báo Nghỉ phép/KL vào `NGHI PHEP-KL`, đăng ký tăng ca vào `TANG CA`, xem lịch sử và xuất phiếu).

2. **Sheet Công nhân** (`1npqWvxziAVYe08SSJ_W6sfAW3aXbjYYQ6l0vFtgPwXY`):
   - `DU LIEU NHAN SU`, `NHAP CONG` (nhập giờ công 4 ca + tăng ca + nghỉ phép), `BC CONG NHAN` (tự tổng hợp `SUMIFS`), `VAN TAY`.

3. **Sheet Nhân viên Văn phòng** (`17xyy-zizqOSrUPRibAESimbZM5RlhLVql6mmbKic3mk`):
   - `TANG CA` (`gid=638945693`): Bảng ma trận giờ tăng ca ngày 1–31 (tự tính cột `AP/AQ/AR` ngày thường & CN/Lễ).
   - `NGHI PHEP-KL` (`gid=802947051`): Bảng ma trận giờ nghỉ phép / không lương ngày 1–31 (`8h` cả ngày, `4h` nửa ngày).

4. **Sheet Tăng ca & Lý do (Nhật ký chung cả 2 khối)** (`1_VlDTuHgBzQhaIWAQJp5OodqHwpPUpSIUtZu4K41hzA`):
   - Tab **`NHAP LIỆU`** (`gid=514599121`): Lưu chi tiết `SP đề nghị` (tự sinh mã theo ngày), Ngày tháng, Msnv, Họ tên, Dự án (`MÃ CT`), Cost Center (`TÊN CT`), Giờ đề nghị & thực tế (`From/To`), **Nội dung / Lý do tăng ca** và Số giờ thực tế — dùng chung để đồng bộ Lịch sử, Ma trận và 4 biểu mẫu in cho cả Công nhân lẫn Nhân viên VP.

---

## 2. Cấu trúc thư mục

```text
quan-ly-nhan-su-html/
├── index.html               # Trang Đăng nhập
├── admin.html               # Trang Quản Trị Toàn Năng (chỉ dành cho Role = admin)
├── pc.html                  # Dashboard Quản lý Khối Công nhân (Role = quanly & admin)
├── mobile.html              # Cổng Công nhân / Tổ trưởng (Mobile & Tablet)
├── css/
│   ├── login.css            # Giao diện Đăng nhập
│   ├── mobile.css           # Giao diện Mobile + CSS in 4 biểu mẫu
│   └── pc.css               # Giao diện Dashboard Quản lý & Super Admin + CSS in 4 biểu mẫu
├── js/
│   ├── config.js            # Cấu hình link Web App GAS_API_URL & DEMO_MODE
│   ├── api-bridge.js        # Cầu nối fetch API + Cache SWR + Phiên đăng nhập + Demo tương tác
│   ├── login.js             # Xác thực & phân luồng 5 quyền / thiết bị
│   ├── admin.js             # Logic Super Admin (CRUD User, BC Công nhân, Sửa/Xóa Công & TC)
│   ├── pc.js                # Logic Dashboard Quản lý (tổng quan, hồ sơ, báo cáo, ma trận, 4 mẫu in)
│   └── mobile.js            # Logic Mobile (chấm công 4 ca, tăng ca, lịch sử + vân tay, 4 mẫu in)
├── apps-script/
│   └── Mã.gs                # Backend Apps Script v2.2-admin (kết nối 2 Google Sheets + CacheService)
└── README.md
```

---

## 3. Hướng dẫn triển khai Backend Google Apps Script

1. Mở **Sheet Công nhân** → chọn **Tiện ích mở rộng (Extensions)** → **Apps Script**.
2. Dán toàn bộ nội dung tệp **`apps-script/Mã.gs`** vào trình soạn thảo rồi nhấn **Lưu (Ctrl + S)**.
3. Nhấn **Triển khai (Deploy)** → **Triển khai mới (New deployment)** → chọn loại **Ứng dụng web (Web App)**:
   - **Thực thi với tư cách (Execute as)**: `Tôi (Me)` *(tài khoản có quyền xem Sheet User và chỉnh sửa Sheet Công nhân)*.
   - **Người có quyền truy cập (Who has access)**: `Bất kỳ ai (Anyone)`.
4. Nhấn **Triển khai**, cấp quyền truy cập cho Google Sheets khi được hỏi, sau đó **sao chép URL Web App (`/exec`)**.
5. Mở tệp **`js/config.js`**, dán link `/exec` vào trường `GAS_API_URL` và đảm bảo `DEMO_MODE: false`.
6. Kiểm tra nhanh API bằng cách mở `<GAS_API_URL>?action=ping` trên trình duyệt — trả về `{"ok":true,"service":"Dai Dung Worker Portal API","version":"worker-v2.0",...}` là thành công.

---

## 4. Chạy thử giao diện offline (Chế độ Demo)

Mở `index.html?demo=1` (hoặc đặt `DEMO_MODE: true` trong `js/config.js`), nhập thử các mã sau:
- `601679` → **Admin (Toàn năng)** (máy tính vào `admin.html` để cấp/xóa User & quản trị dữ liệu)
- `103476` (hoặc `601644`) → **Quản lý (`quanly`)** (máy tính vào `pc.html`)
- `600022` → **Tổ trưởng (`leader`)** (vào `mobile.html`)
- `600007` (hoặc `600024`, `600025`, `600588`) → **Công nhân (`1`)** (vào `mobile.html`)
- `600860` (hoặc `600060`, `600243`, `600646`) → **Nhân viên Văn phòng (`0`)** (vào `mobile.html` ở chế độ Khối Nhân viên)
