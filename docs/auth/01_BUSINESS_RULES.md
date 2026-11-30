# ĐẶC TẢ QUY TẮC NGHIỆP VỤ XÁC THỰC & HỒ SƠ (BUSINESS RULES)
**Dự án:** FitVision 3D (`AI-Tailor`)  
**Phạm vi:** `services/auth-service` (`auth` schema), `services/commerce-service` (Shop Onboarding), `apps/web` (`validationRules.ts`)

---

## 1. QUY TẮC ĐỊNH DANH & XÁC THỰC NGƯỜI DÙNG (`auth.users`)

| Trường dữ liệu | Ràng buộc bắt buộc | Mã lỗi chuẩn khi vi phạm |
|---|---|---|
| `email` | Định dạng RFC hợp lệ, tối đa `254` ký tự, tự động chuẩn hóa lowercase; cấm tên miền email rác (Disposable Email Blacklist). Chính sách Gmail canonical hóa dấu chấm & `+tag`. | `VALIDATION_FAILED`, `AUTH_DISPOSABLE_EMAIL`, `AUTH_EMAIL_ALREADY_EXISTS` |
| `fullName` | Độ dài `2..100` ký tự sau `trim()`. | `VALIDATION_FAILED` |
| `password` | Độ dài `6..32` ký tự, bắt buộc chứa **ít nhất 1 ký tự đặc biệt** (`!@#$%^&*()_+-=[]{}|;:,.<>?`). Băm bằng `bcrypt` (cost factor $\ge 12$). | `VALIDATION_FAILED` |
| `confirmPassword` | Phải khớp chính xác với `password`. | `VALIDATION_FAILED` |
| `termsAgreed` | Bắt buộc là `true` khi đăng ký tài khoản mới. | `VALIDATION_FAILED` |
| `extraNotes` *(Honeypot)* | Bắt buộc rỗng `""`; nếu có giá trị $\rightarrow$ chặn bot ngay lập tức. | `VALIDATION_FAILED` |

### Vòng đời Trạng thái Tài khoản (`user.status`) & Phân quyền (`user.role`)
- **`USER` (Khách hàng cá nhân):** Đăng ký public qua `/api/v1/auth/register` nhận `role = 'USER'`, `status = 'PENDING_VERIFY'`. Sau khi xác thực OTP 6 số gửi qua email hợp lệ, chuyển sang `ACTIVE`.
- **`SHOP_OWNER` (Chủ cửa hàng):** Đăng ký qua `/api/v1/auth/register-shop` nhận `role = 'SHOP_OWNER'`, `status = 'PENDING_APPROVAL'` và tạo hồ sơ Shop (`status = 'PENDING'`). Chỉ đăng nhập/bán hàng đầy đủ sau khi `ADMIN` phê duyệt (`user.status = 'ACTIVE'`, `shop.status = 'APPROVED'`).
- **`ADMIN` (Quản trị viên):** Tuyệt đối không có endpoint public đăng ký `ADMIN`; chỉ tạo qua Database Seeder.
- **Khóa Brute-force:** Sau nhiều lần nhập sai mật khẩu liên tiếp, ghi nhận `failed_login_attempts` và khóa tạm thời qua `lockout_until` (`AUTH_ACCOUNT_LOCKED`). Tài khoản bị `ADMIN` đình chỉ mang trạng thái `LOCKED` hoặc `BANNED` (`AUTH_ACCOUNT_BANNED`).

---

## 2. QUY TẮC ĐĂNG KÝ & VẬN HÀNH GIAN HÀNG (`commerce.shops`)

Luồng đăng ký Shop đã được tinh gọn (loại bỏ yêu cầu phân loại hộ kinh doanh, Mã số thuế, CCCD và bảng bank KYC cũ):
1. `shopName`: `3..150` ký tự, không trùng lặp không phân biệt hoa/thường trên toàn sàn.
2. `phoneNumber`: Số điện thoại Việt Nam hợp lệ (`^(84|0)[35789][0-9]{8}$`), không trùng với Shop khác.
3. `shopAddress`: Địa chỉ kinh doanh tối thiểu `10..255` ký tự.
4. `paypalPayoutEmail`: Tùy chọn lúc đăng ký (email hợp lệ tối đa `160` ký tự); bắt buộc hoàn tất trước khi nhận giải ngân PayPal Payouts tại `/shop`. Khi Shop đổi email PayPal nhận tiền trong Portal, hệ thống **bắt buộc xác thực lại mật khẩu hiện tại** (`POST /internal/verify-password`) và ghi log kiểm toán (`SHOP_PAYPAL_EMAIL_UPDATED`).
5. **Trạng thái Shop (`shop.status`):** `PENDING` $\rightarrow$ `APPROVED` / `REJECTED` / `SUSPENDED`.

---

## 3. QUY TẮC SỐ ĐO CƠ THỂ & ZERO-RETENTION (`measurement`)

- **13 Thông số ISO 8559-1:** Lưu dưới dạng số đo thực (`cm` / `kg`) gồm chiều cao (`stature_cm` 100–250), cân nặng (`weight_kg` 25–300), ngực, eo, hông, vai, dài tay, bắp tay, cổ tay, đùi, bắp chân, cổ chân và chiều dài chân trong (`inseam_cm`).
- **Zero-Image Retention:** Ảnh upload quét 3D chỉ giữ tạm trên RAM trong hàng đợi bất đồng bộ `measurement.measurement_jobs` để gửi sang `services/ai-worker`, sau đó hủy trắng buffer trên RAM ngay lập tức (`rawBody.fill(0)`) và **không lưu ảnh gốc xuống ổ đĩa hay PostgreSQL**.

