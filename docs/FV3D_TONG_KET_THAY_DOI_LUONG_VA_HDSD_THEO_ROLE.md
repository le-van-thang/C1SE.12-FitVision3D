# TỔNG KẾT LUỒNG HOẠT ĐỘNG, TƯƠNG TÁC CHÉO & HƯỚNG DẪN TEST WEB THEO TỪNG ROLE

**Dự án:** FitVision 3D (`AI-Tailor`)  
**Cổng giao tiếp chuẩn:**
- **Frontend Web SPA:** `http://localhost:5173` *(Landing giới thiệu: `/landing` hoặc `/welcome`)*
- **Cổng Admin độc lập:** `http://localhost:5173/admin`
- **API Gateway thống nhất:** `http://localhost:5000` *(Điều phối sang `auth-service :5001`, `commerce-service :5002`, `measurement-assistant-service :5003`)*
- **AI Worker Engine (SMPLer-X):** `http://localhost:8000` *(Gọi nội bộ bất đồng bộ qua `measurement-assistant-service`)*

---

## PHẦN 1: BỘ TÀI KHOẢN TEST CHÍNH THỨC CHO TỪNG ROLE

*(Mật khẩu chi tiết của môi trường Sandbox & test accounts được lưu riêng trong [TEST_ACCOUNTS_INTERNAL.md](TEST_ACCOUNTS_INTERNAL.md) — đã cấu hình `.gitignore` không đẩy lên Git.)*

| Role | Email mẫu chính thức | Trạng thái (`auth.users` / `commerce.shops`) | Cổng đăng nhập | Mục đích test chính |
|---|---|---|---|---|
| **Guest / Visitor** | *(Chưa đăng nhập)* | Vãng lai | `http://localhost:5173` | Lướt catalog, xem chi tiết, hỏi Chatbot Customer; **bị yêu cầu đăng nhập** khi Thêm giỏ, Mua ngay, Thử 3D hoặc Quét AI |
| **USER** *(Khách mua & đo 3D)* | `buyer.e2e@fitvision3d.com` *(hoặc tự đăng ký OTP)* | `ACTIVE` | Bấm **Đăng nhập** trên `/` hoặc `/dashboard` | Quét AI 3D bất đồng bộ, chọn size gợi ý `★`, mua đa Shop bằng PayPal, theo dõi/hủy đơn, viết review |
| **SHOP_OWNER** *(Đã duyệt)* | `shop1.milan@fitvision3d.com`, `shop2.nordic@fitvision3d.com`, `shop@fitvision3d.com` | `ACTIVE` / `APPROVED` | Bấm **Đăng nhập** trên `/` $\rightarrow$ vào `/shop` | Quản lý sản phẩm, tồn kho màu/size, xử lý đơn đã trả tiền, gắn ví PayPal & xem đối soát, dùng Shop AI Copilot |
| **SHOP_OWNER** *(Chờ duyệt)* | *(Đăng ký mới tại `/shop` hoặc `MerchantOnboardingModal`)* | `PENDING_APPROVAL` / `PENDING` | Chờ Admin phê duyệt | Test luồng chặn `403 AUTH_SHOP_PENDING_APPROVAL` trước khi được Admin duyệt |
| **ADMIN** *(Quản trị viên)* | `admin.e2e@fitvision3d.com` *(hoặc Super Admin)* | `ACTIVE` | Truy cập trực tiếp `http://localhost:5173/admin` | Duyệt/từ chối/tạm đình chỉ Shop, giải ngân PayPal Payouts v1, quản lý User/Voucher/CMS/Audit Log, Admin AI Copilot |

---

## PHẦN 2: LUỒNG HOẠT ĐỘNG CHUẨN CHO TỪNG ROLE

### 2.1. Role `Guest / Visitor`
1. Xem sản phẩm công khai trên `/` (`FashionStoreHome`), tìm kiếm/lọc theo danh mục và hỏi **Customer AI Bot** ở chế độ khách.
2. Khi bấm **+ Giỏ**, **Mua ngay**, **Thử đồ 3D**, **Quét AI 3D (`/dashboard`)**, hoặc **Xem giỏ hàng**, `requireAuthenticatedAction` mở hộp thoại `AuthModal` để đăng nhập/đăng ký.

### 2.2. Role `USER` (Khách hàng Cá nhân)
1. **Đo cơ thể AI 3D Bất đồng bộ (`/dashboard`):**
   - Tải ảnh chụp toàn thân + nhập chiều cao/cân nặng $\rightarrow$ `apps/web` gửi `POST /api/v1/measurements/analyze` nhận `202 { jobId }` $\rightarrow$ polling `/jobs/:jobId` tới khi hoàn tất (**Zero-Retention**: buffer ảnh xóa khỏi RAM ngay lập tức).
   - Hệ thống lưu **13 thông số ISO 8559-1** vào schema `measurement` và dựng **Mannequin 3D xoay 360°** (khóa zoom toàn thân, soi chi tiết từng vùng Ngực / Eo / Hông / Vai & Tay / Đùi & Chân).
2. **Chọn Size Ready-to-Wear & Mua sắm (`/`):**
   - Mỗi thẻ sản phẩm tự động đánh dấu **`★`** cho size vừa nhất dựa trên 13 số đo đã lưu, khách vẫn tự do đổi sang bất kỳ size nào còn tồn kho.
   - Hai hành động rõ ràng: **`+ Giỏ`** (thêm vào giỏ hàng tách theo `userId`) hoặc **`Mua ngay`** (thanh toán nhanh 1 sản phẩm mà không làm mất giỏ hàng).
3. **Thanh toán PayPal-Only (`CheckoutModal`):**
   - Chọn **PayPal Smart Button** (`Orders v2 Create & Capture`); nếu mua sản phẩm từ nhiều Shop, Backend tự tách Sub-Order theo từng Shop (`FV3D-...`).
   - Có thể **Hủy đơn** trước khi giao: nếu đơn đã `paid`, hệ thống tự gọi hoàn tiền `refundCapture` qua PayPal, hoàn tồn kho và đánh dấu `payout_status = 'EXCLUDED'`.

### 2.3. Role `SHOP_OWNER` (Chủ Cửa hàng / Đối tác)
1. **Đăng ký tinh gọn (`MerchantOnboardingModal` / `/shop`):** Nhập thông tin cửa hàng (`shopName`, `phoneNumber`, `shopAddress`, tùy chọn `paypalPayoutEmail`) — **không còn yêu cầu MST, CCCD hay tài khoản ngân hàng**.
2. **Vận hành tại Kênh Người Bán (`/shop` — `ShopPortal.tsx`):**
   - **Tổng quan & Sản phẩm:** Tạo/sửa sản phẩm Ready-to-Wear, quản lý biến thể size/màu/tồn kho & bảng size chuẩn.
   - **Đơn hàng:** Cập nhật trạng thái đơn (`pending` $\rightarrow$ `confirmed` $\rightarrow$ `shipping` $\rightarrow$ `completed`); hệ thống chặn chuyển sang `confirmed`/`shipping`/`completed` nếu đơn chưa `payment_status = 'paid'`.
   - **Ví & Đối soát PayPal:** Gắn/đổi `paypal_payout_email` (yêu cầu nhập mật khẩu đăng nhập xác nhận qua `auth-service` + ghi audit log), xem sao kê từng đơn (`Gross`, phí PayPal Capture, hoa hồng sàn 5%, `Net Payout`, trạng thái `PAID_OUT` / `PROCESSING` / `FAILED`).
   - **Đánh giá & Shop AI Copilot:** Trả lời review (chống IDOR) và sử dụng trợ lý kinh doanh riêng của Shop.

### 2.4. Role `ADMIN` (Quản trị viên Hệ thống)
1. **Cổng đăng nhập cô lập tại `/admin`:** Điều hướng bảo vệ không lẫn vào storefront khách hàng.
2. **Quản trị toàn sàn:**
   - **Cửa hàng:** Duyệt (`APPROVED`), Từ chối (`REJECTED`), Đình chỉ (`SUSPENDED`), cấp huy hiệu **FitVision Mall**, hoặc cấp nhanh tài khoản Shop từ User có sẵn.
   - **Giải ngân PayPal (`/admin` $\rightarrow$ Giải Ngân PayPal):** Xem quỹ Escrow Hold, kích hoạt giải ngân hàng loạt/từng Shop (`Payouts v1`), đồng bộ trạng thái từng item con (`SUCCESS`, `FAILED`, `BLOCKED`) với khóa 2 pha `FOR UPDATE → PROCESSING` chống chuyển tiền trùng.
   - **Người dùng, Đơn hàng, Catalog, Voucher, CMS, Nhật ký Kiểm toán & Admin AI Copilot.**

---

## PHẦN 3: SƠ ĐỒ TƯƠNG TÁC CHÉO GIỮA CÁC ROLE

```mermaid
flowchart TB
    G["Guest / Visitor<br/>(/)"] -->|"Đăng ký USER (OTP Email)"| U["USER<br/>(/ , /dashboard)"]
    G -->|"Đăng ký Shop tinh gọn"| PS["SHOP_OWNER (PENDING)"]
    PS -->|"Duyệt / Từ chối"| A["ADMIN<br/>(/admin)"]
    A -->|"APPROVED -> Mở /shop"| S["SHOP_OWNER (ACTIVE)<br/>(/shop)"]
    U -->|"Async AI Scan (202 Job)"| MEAS[("PostgreSQL<br/>measurement.*")]
    S -->|"Quản lý SP, Tồn kho, Ví PayPal"| COM[("PostgreSQL<br/>commerce.*")]
    U -->|"Checkout PayPal Orders v2"| COM
    COM -->|"Tách Sub-Order + Escrow"| A
    A -->|"Giải ngân Payouts v1"| S
```
