# HƯỚNG DẪN VẬN HÀNH THANH TOÁN PAYPAL MARKETPLACE, ĐỐI SOÁT ĐA SHOP & GIẢI NGÂN (FITVISION 3D)

Tài liệu này mô tả chi tiết luồng tiền thực tế, cách thiết lập tài khoản **PayPal Sandbox / Live**, công thức tính **hoa hồng sàn (5%)**, tỷ giá quy đổi **VND ↔ USD**, **4 điều kiện giải ngân (Escrow)**, và danh sách **3 Shop mẫu đang hoạt động** để kiểm thử toàn bộ quy trình từ **Người mua (Buyer) → Sàn (Platform) → Các Shop (Sellers)**.

---

## 1. Tổng Quan Kiến Trúc Thanh Toán PayPal-Only (Marketplace Escrow)

Hệ thống FitVision 3D sử dụng mô hình **PayPal Commerce Platform kiểu Escrow Thu Hộ** (giống cơ chế Shopee / Etsy / Gumroad):
- **Gỡ bỏ hoàn toàn** thanh toán tiền mặt (COD), VietQR / SePay, và các thủ tục phân loại hộ kinh doanh (`INDIVIDUAL`/`HOUSEHOLD`/`ENTERPRISE`), Mã số thuế (MST), hay CCCD KYC phức tạp.
- **Một cổng thanh toán duy nhất:** **PayPal Checkout (Orders v2 API)** khi mua hàng, và **PayPal Payouts v1 API** khi Admin giải ngân chia tiền cho các Shop.
- **Mua 1 giỏ hàng từ nhiều Shop khác nhau:** Khách chỉ cần **quẹt PayPal 1 lần duy nhất** cho tổng giỏ hàng. Backend tự động tách giỏ hàng thành nhiều Sub-Orders (`FV3D-...`) gắn riêng cho từng `shop_id` và lưu doanh thu độc lập để đối soát giải ngân đúng Shop, đúng sản phẩm.

```mermaid
flowchart LR
    Buyer["Khách hàng (PayPal Personal)"] -->|"1. Thanh toán 1 lần (Orders v2 Capture - USD)"| Platform["Ví Sàn FitVision 3D (PayPal Business)"]
    Platform -->|"2. Tách Sub-Order + Giữ hộ Escrow"| Escrow["Kho Tiền Giữ Hộ (Chờ giao xong + Hold Days)"]
    Escrow -->|"3. Trừ Phí PayPal + Hoa Hồng Sàn 5%"| Admin["Admin /admin -> Giải Ngân PayPal (Payouts v1)"]
    Admin -->|"4a. Payout USD về Ví Shop 1"| Shop1["Shop 1: Sartoria Milan"]
    Admin -->|"4b. Payout USD về Ví Shop 2"| Shop2["Shop 2: Nordic Thread"]
    Admin -->|"4c. Payout USD về Ví Shop 3"| Shop3["Shop 3: FitVision Studio"]
```

---

## 2. Cấu Hình Tài Khoản PayPal Để Test Thanh Toán Thật (Sandbox & Live)

### A. Bạn chỉ cần 1 Tài khoản Developer / Business trên PayPal là tạo được vô hạn tài khoản test!
Nhiều người nhầm rằng phải dùng 3 email thật ngoài đời mới test được 3 Shop. Trên **PayPal Sandbox** ([developer.paypal.com](https://developer.paypal.com)), bạn chỉ cần đăng nhập bằng **1 tài khoản PayPal Developer/Business chính của bạn**, sau đó vào mục **Testing Tools → Sandbox Accounts → Create account** để tạo nhanh:

1. **1 Tài khoản Sàn (Platform Business Account):**
   - Dùng chính tài khoản Business bạn đã tạo sẵn App API (`Client ID` & `Client Secret`).
   - Toàn bộ tiền khách thanh toán ở Checkout sẽ chạy vào ví Business này.
2. **1 Tài khoản Người Mua (Buyer Personal Account):**
   - Dùng để đăng nhập popup PayPal khi test bấm nút PayPal ở màn hình Giỏ hàng / Checkout.
3. **3 Tài khoản Shop Test (Personal hoặc Business Sandbox Accounts):**
   - Ví dụ bạn tạo thêm 3 Sandbox Personal Accounts trên `developer.paypal.com`:
     - `sb-shop1-milan@personal.example.com` (hoặc email PayPal Sandbox bạn tự tạo)
     - `sb-shop2-nordic@personal.example.com`
     - `sb-shop3-atelier@personal.example.com`
   - Các giao dịch chuyển tiền qua **PayPal Payouts API** giữa Sàn (Business Sandbox) và 3 ví Shop Sandbox hoạt động **y hệt chuyển tiền thật** (trừ số dư bên Business, cộng số dư bên Shop, trả về mã `batch_id` & `payout_item_id` thật từ server PayPal Sandbox).

> [!TIP]
> Khi chạy **Live (Tiền thật)** sau này: Chỉ cần đổi `PAYPAL_MODE=live`, thay `Client ID` / `Secret` của App Live vào `.env`, và mỗi Shop ngoài đời chỉ việc nhập **Email PayPal thật của họ** trong trang `/shop`. Code xử lý không thay đổi một dòng nào!

---

## 3. Biến Môi Trường `.env` Cần Có

### File `AI-Tailor/services/commerce-service/.env` (hoặc `AI-Tailor/infra/.env` nếu chạy Docker)
```env
# Chế độ: sandbox (test miễn phí bằng Sandbox Accounts) hoặc live (tiền thật)
PAYPAL_MODE=sandbox
PAYPAL_CLIENT_ID=<Client_ID_App_Business_Cua_Ban>
PAYPAL_CLIENT_SECRET=<Client_Secret_App_Business_Cua_Ban>
PAYPAL_WEBHOOK_ID=<Webhook_ID_Neu_Ban_Bat_Webhook_Ngrok>

# Quy chuẩn tỷ giá, hoa hồng sàn & thời hạn giữ tiền đối soát (Escrow Hold)
PAYPAL_VND_RATE=25400
PAYPAL_PLATFORM_FEE_RATE=0.05
# Đặt 0 để test giải ngân NGAY sau khi đơn chuyển completed;
# Khi lên Production thực tế, đặt 3 (tương đương 72 giờ bảo hành / khiếu nại)
PAYPAL_HOLD_DAYS=0
```

### File `AI-Tailor/apps/web/.env` (Frontend)
```env
VITE_API_GATEWAY_URL=http://localhost:5000
VITE_PAYPAL_CLIENT_ID=<Client_ID_App_Business_Giong_Backend>
```

> [!IMPORTANT]
> Ở **Sandbox**, tài khoản PayPal Business App của bạn nhớ tick bật tính năng **Payouts** trong PayPal Developer Dashboard (**Apps & Credentials → chọn App → Features → Payouts ✓**) thì nút **Giải Ngân PayPal** mới được PayPal cấp quyền gửi tiền cho Shop!

---

## 4. Danh Sách 3 Shop Mẫu Đang Hoạt Động & Sản Phẩm Gắn Sẵn

Khi backend khởi động (`commerce.bootstrap.ts`), hệ thống tự động seed sẵn **3 gian hàng trạng thái `APPROVED`** (đều hoạt động bình thường trên trang chủ) cùng tài khoản đăng nhập `/shop`:

| STT | Tên Gian Hàng | Email Đăng Nhập (`/shop`) | Mật Khẩu | Link Gian Hàng Công Khai | Email PayPal Nhận Giải Ngân Mặc Định | Sản Phẩm Thuộc Shop |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Sartoria Milan** *(Mall)* | `shop1.milan@fitvision3d.com` | `ShopFitVision@2026` | `/stores/sartoria-milan` | `sb-shop1-milan@personal.example.com` | • `prod-01`: Áo Sơ Mi Dáng Ôm Vải Cotton Giza Ý<br>• `prod-03`: Quần Tây Tapered Fit Xếp Ly Đôi Ý |
| 2 | **Nordic Thread** | `shop2.nordic@fitvision3d.com` | `ShopFitVision@2026` | `/stores/nordic-thread` | `sb-shop2-nordic@personal.example.com` | • `prod-02`: Áo Polo Dệt Kim Piqué Silk Blend<br>• `prod-06`: Quần Chino Slim Tapered Vải Cotton Co Giãn |
| 3 | **FitVision Studio** *(Mall)* | `shop@fitvision3d.com` | `ShopFitVision@2026` | `/stores/fitvision-studio` | `sb-shop3-atelier@personal.example.com` | • `prod-04`: Đầm Lụa Satin Cổ Đổ Silk Bias Cut<br>• `prod-05`: Áo Blazer Cấu Trúc Nhẹ Deconstructed Linen |

### Cách Shop tự đổi Email PayPal Sandbox thật của bạn để nhận tiền:
1. Đăng nhập vào `/shop` bằng một trong 3 tài khoản trên.
2. Chọn tab bên trái: **Ví & Đối Soát PayPal**.
3. Nhập **Email PayPal Sandbox** mà bạn vừa tạo ở mục 2 (ví dụ email sandbox cá nhân của bạn) vào ô **Email PayPal Nhận Giải Ngân Của Shop** → bấm **Lưu Email PayPal**.
4. Hệ thống gọi `PUT /api/v1/commerce/shop/paypal-account` lưu trực tiếp vào cột `shops.paypal_payout_email` trong PostgreSQL.

---

## 5. Chính Sách Tỷ Giá, Hoa Hồng Sàn & Công Thức Đối Soát Minh Bạch

### A. Chế độ tỷ giá VND ↔ USD
- Toàn bộ sản phẩm trên giao diện niêm yết bằng **VNĐ (₫)**.
- Tại thời điểm khách mở PayPal Checkout (`POST /api/v1/commerce/paypal/create-order`), **Backend khóa cứng tỷ giá** `PAYPAL_VND_RATE` (mặc định `1 USD = 25.400 ₫`) vào từng Sub-Order (`exchange_rate_vnd`), và quy đổi tổng đơn sang USD làm tròn 2 chữ số thập phân (`Math.round((amountVnd / rate) * 100) / 100`, tối thiểu `$0.01`).
- **Lý do:** Dù tỷ giá thị trường hôm sau có dao động, tiền đối soát của đơn hàng đó luôn khớp **100% với tỷ giá lúc khách quẹt PayPal**.

### B. Hoa hồng sàn (5%), Phí Ship đa Shop & Chi phí cổng PayPal

1. **Quy tắc Phí Vận Chuyển (tính riêng trên từng Sub-Order Shop):**
   - Mỗi Shop trong giỏ hàng tạo thành **1 Sub-Order độc lập** (`FV3D-...`) với `subtotal` riêng.
   - Phí vận chuyển tiêu chuẩn: **`30.000 ₫ / Shop`** (`STANDARD_SHIPPING_FEE_VND = 30_000`).
   - **Miễn phí vận chuyển (`0 ₫`)** cho Sub-Order khi thỏa **1 trong 3 điều kiện**:
     - `subtotal >= 1.000.000 ₫` (`FREESHIP_THRESHOLD_VND`)
     - Khách hàng thuộc hạng Hội Viên **`Gold`** hoặc **`VIP`**
     - Áp mã **`FREESHIP3D`**

2. **Công thức đối soát & giải ngân trong `computeOrderPayoutBreakdown` (`services/commerce-service/src/modules/commerce/payout.helpers.ts` & `repositories/commerce.shared.ts`):**
   - **Lúc Capture (`capture-order`):** Lưu `paid_amount_usd` và `paypal_fee_usd` thực tế từ PayPal API (nếu đơn Checkout gộp nhiều Shop, phí PayPal được chia theo tỷ lệ `total_amount` của từng Sub-Order).
   - **Công thức quy đổi & khấu trừ từng đơn:**
     - `Phí PayPal (VND) = Math.round(paypal_fee_usd × exchange_rate_vnd)`
     - `Hoa hồng Sàn (VND) = Math.round(gross_vnd × 0.05)` *(5% trên `total_amount`)*
     - `Thực nhận Shop (VND) = Math.max(0, gross_vnd − paypal_fee_vnd − platform_fee_vnd)`
     - `Thực nhận Shop (USD) = Math.max(0.01, Math.round((Thực nhận Shop VND / exchange_rate_vnd) × 100) / 100)`
   - **Cơ chế gộp đơn khi giải ngân:** Nếu 1 Shop có nhiều đơn đều đang `READY_FOR_PAYOUT` (ví dụ có đơn mới + đơn cũ từng thất bại được hoàn lại), khi Admin bấm Giải Ngân hệ thống **tự động gộp toàn bộ vào 1 PayPal Payout Item duy nhất** cho Shop đó (giúp giảm phí Payout và dễ đối soát theo batch).

**Ví dụ minh họa thực tế (đơn `Áo Polo 520.000 ₫` + `30.000 ₫` ship):**
1. **Tổng đơn hàng (Gross):** `520.000 + 30.000 = 550.000 ₫` (tỷ giá `25.400 ₫/USD` → khách trả **`$21.65 USD`**).
2. **Phí cổng PayPal Capture** *(PayPal thu khi khách quẹt thẻ/ví)*: PayPal báo về **`$1.31 USD`** ≈ `33.274 ₫`.
3. **Hoa hồng nền tảng FitVision 3D (`5%` trên Gross):** `550.000 × 5% = 27.500 ₫`.
4. **Tiền thực nhận chuyển về ví PayPal của Shop (Shop Net):**
   `550.000 - 33.274 - 27.500 = 489.226 ₫` → Quy đổi chuyển Payout: **`$19.26 USD`**.

> [!NOTE]
> **Về Vấn Đề Thuế (VAT / Thuế Thu Nhập) & Pháp Lý:**
> - Sàn FitVision 3D **chỉ thu hộ tiền hàng qua PayPal và khấu trừ 5% hoa hồng dịch vụ sàn + phí giao dịch cổng PayPal**.
> - Hệ thống **không khấu trừ thêm thuế VAT hay TNCN** tại nguồn từ tiền bán hàng của Shop; mỗi Shop tự chịu trách nhiệm kê khai & nộp thuế theo quy định pháp luật hiện hành đối với phần doanh thu nhận về. Thông tin này được hiển thị minh bạch ngay trong tab **Ví & Đối Soát PayPal** của từng Shop.

### C. Làm sao Shop biết đúng số tiền từng sản phẩm đã bán?
Trong trang `/shop` → tab **Ví & Đối Soát PayPal**, Shop xem được bảng **Sao Kê Chi Tiết Từng Đơn Hàng**:
- Liệt kê **từng sản phẩm + số lượng đã bán** trong đơn đó.
- Cột tách bạch rõ: **Doanh Thu Đơn (VND & USD)** | **Phí Sàn (5%)** | **Phí PayPal thực tế** | **Shop Thực Nhận** | **Trạng thái 4 điều kiện giải ngân**.
- Phần **Lịch Sử Nhận Giải Ngân** hiển thị `batch_id`, `PayPal Payout Batch ID`, email nhận và số USD đã chuyển thành công.

---

## 6. Thời Hạn Giải Ngân & 4 Điều Kiện Bắt Buộc Để Giải Ngân

Để bảo vệ người mua khỏi rủi ro Shop nhận tiền nhưng không giao hàng (hoặc giao sai số đo), Backend cài hàm `evaluateOrderPayoutEligibility` kiểm tra đủ **4 điều kiện bắt buộc** trước khi Admin có thể bấm **Giải Ngân**:

1. **Điều kiện 1 — Đã thanh toán thành công (`payment_status = 'paid'`):** Tiền đã được PayPal Capture thành công vào ví Sàn (chặn đơn chưa trả tiền hoặc đơn hủy).
2. **Điều kiện 2 — Đơn hàng đã giao hoàn tất (`status = 'completed'`):** Shop đã xử lý đơn qua các bước Xác nhận → May đo / Chuẩn bị → Giao vận → Hoàn tất giao. *(Lưu ý: Hệ thống cũng khóa cứng không cho Shop bấm Xác nhận / Hoàn tất nếu đơn PayPal chưa có `payment_status = 'paid'`).*
3. **Điều kiện 3 — Qua thời hạn giữ tiền bảo hành (Escrow Hold Period):**
   - Thời điểm đủ điều kiện = `completed_at + PAYPAL_HOLD_DAYS`.
   - **Môi trường Dev/Test:** Đang đặt `PAYPAL_HOLD_DAYS=0` để bạn có thể **test bấm giải ngân ngay lập tức** sau khi đơn chuyển `completed`.
   - **Môi trường Thực tế (Production):** Khuyên đặt `PAYPAL_HOLD_DAYS=3` (giữ **3 ngày / 72 giờ** kể từ lúc hoàn tất để tránh khách mở tranh chấp/khiếu nại PayPal Chargeback).
4. **Điều kiện 4 — Shop đang hoạt động (`APPROVED`) & Đã gắn Email PayPal hợp lệ (`shops.paypal_payout_email`):** Phải có địa chỉ email PayPal để hệ thống truyền vào API `POST /v1/payments/payouts`.

---

## 7. Kịch Bản Test End-to-End Đa Shop (5 Bước Thực Hành)

1. **Chuẩn bị ví PayPal nhận tiền cho 3 Shop:**
   - Mở `/shop`, đăng nhập lần lượt bằng `shop1.milan@fitvision3d.com`, `shop2.nordic@fitvision3d.com`, `shop@fitvision3d.com` (Pass: `ShopFitVision@2026`).
   - Vào **Ví & Đối Soát PayPal**, gắn 3 Email PayPal Sandbox khác nhau của bạn (hoặc dùng tạm email mặc định nếu test).
2. **Mua gộp nhiều Shop bằng tài khoản Khách hàng (`USER`):**
   - Đăng nhập bằng tài khoản User trên trang chủ, thêm vào giỏ **1 sản phẩm của Sartoria Milan** (`prod-01`) + **1 sản phẩm của Nordic Thread** (`prod-02`).
   - Vào Giỏ hàng → **Tiến Hành Thanh Toán**, điền địa chỉ nhận hàng → bấm **Nút PayPal** → đăng nhập **PayPal Buyer Sandbox Personal** để trả tiền USD.
3. **Kiểm tra tách đơn & tiền đã về ví Sàn:**
   - Ngay khi Popup PayPal đóng, Checkout báo **Thanh Toán PayPal Thành Công**, hiện **PayPal Capture ID** và **2 mã Sub-Order riêng** cho 2 Shop.
   - Tài khoản PayPal Business của bạn lúc này đã nhận đủ tổng tiền USD.
4. **Shop xử lý & hoàn thành đơn hàng:**
   - Vào `/shop` của từng Shop → tab **Đơn Hàng & Đánh Giá** → bấm chuyển trạng thái đơn từ `pending` → `confirmed` → `shipping` → `completed`.
   - Vào tab **Ví & Đối Soát PayPal** của từng Shop → kiểm tra đơn hàng vừa hoàn thành đã chuyển sang huy hiệu **`✓ Đủ điều kiện giải ngân`** kèm số tiền Net sau trừ 5% sàn & phí PayPal.
5. **Admin bấm Giải Ngân Hàng Loạt qua PayPal Payouts:**
   - Đăng nhập Admin vào `/admin` → tab **Giải Ngân PayPal**.
   - Kiểm tra **Tổng Sẵn Sàng Giải Ngân**, **Hoa Hồng Sàn 5%**, và số tiền từng Shop.
   - Bấm **Giải Ngân Shop** (hoặc **Giải Ngân Tất Cả Shop Đủ Điều Kiện**).
   - Hệ thống gọi `PayPal Payouts v1 API`, trả về `paypal_payout_batch_id`. Vào **Lịch Sử Giao Dịch PayPal Payouts** bấm **Đồng bộ PayPal** để xem PayPal xác nhận `SUCCESS`, đồng thời kiểm tra số dư trên từng tài khoản **PayPal Shop Sandbox** đã tăng đúng số USD!

---

## 8. Cơ Chế Chống Giải Ngân Trùng, Xử Lý Lỗi Item & Lưu Ý Vận Hành

### A. Cơ chế an toàn Two-Phase DB Lock & Webhook Sync
1. **Khóa DB trước khi chuyển tiền (`disburseShopPayouts`):**
   - Trước khi gọi `PayPal Payouts v1 API`, Backend mở transaction PostgreSQL (`SELECT ... FOR UPDATE`), kiểm tra toàn bộ đơn đạt đủ 4 điều kiện (`READY_FOR_PAYOUT`), khóa ngay trạng thái đơn sang **`PROCESSING`** và tạo trước dòng lịch sử `shop_payouts` (`PROCESSING`).
   - Ngăn chặn hoàn toàn tình trạng bấm đúp nút giải ngân (`HTTP 409`) hoặc lỗi DB sau khi gọi PayPal khiến tiền bị chuyển nhiều lần.
2. **Phân giải đúng lỗi ở cấp từng Shop (`resolvePayPalPayoutItemOutcome`):**
   - Trong 1 batch có nhiều Shop, nếu 1 Shop thành công (`SUCCESS`) và 1 Shop bị PayPal từ chối (`FAILED` / `DENIED` / `BLOCKED` / `RETURNED` / `REFUNDED` / `CANCELED`), PayPal vẫn đặt `batch_status = 'SUCCESS'`.
   - Backend **chỉ tin trạng thái từng item con**: item thất bại được lưu thành `shop_payouts.status = 'FAILED'` kèm nguyên nhân lỗi vào `note`, đồng thời **tự động hoàn các đơn của Shop đó về `READY_FOR_PAYOUT`** để Shop đổi Email PayPal hợp lệ và Admin giải ngân lại (cả khi bấm nút **Đồng bộ PayPal** lẫn qua PayPal Webhook `PAYMENT.PAYOUTS-ITEM.*`).

### B. Những lưu ý quan trọng khi test & chạy Production
- **Quốc gia tài khoản PayPal Sandbox:** Khi tạo tài khoản test trên `developer.paypal.com`, **không để mặc định `AL` (Albania)** vì PayPal Payouts chặn tuân thủ với lỗi **`REGULATORY_BLOCKED`**. Hãy chọn các quốc gia hợp lệ như **`US`**, **`VN`**, **`SG`**... và đảm bảo App Business của Sàn đã bật **Features → Payouts**.
- **Luồng xuyên biên giới trên Production:** Tài khoản PayPal Việt Nam phục vụ tốt giao dịch xuyên biên giới (Khách quốc tế ↔ Sàn/Shop VN hoặc Sàn quốc tế → Shop VN); khi triển khai Live nên dùng tài khoản Business Sàn ở quốc gia hỗ trợ đầy đủ Payouts đa tệ và bật `PAYPAL_HOLD_DAYS=3` + `PAYPAL_WEBHOOK_ID` thật.
- **Tránh dính phiên Popup Checkout trên trình duyệt test:** Không chọn *"Keep me logged in"* khi đăng nhập tài khoản Business trên popup PayPal; luôn dùng tài khoản **Buyer Personal** riêng để thanh toán Checkout.
- **Tham chiếu nội bộ mật khẩu & tài khoản test:** Xem tại `e:\Fashion3D_AI\docs\TEST_ACCOUNTS_INTERNAL.md` *(tài liệu nội bộ máy cá nhân, không đẩy lên Git)*.

