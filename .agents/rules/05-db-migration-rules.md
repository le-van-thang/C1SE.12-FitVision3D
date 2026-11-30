# RULE: QUẢN LÝ DATABASE VÀ MIGRATION (DATABASE MIGRATION RULES)
**Áp dụng:** Toàn bộ thành viên phát triển Backend & Database

---

## 1. NGUYÊN TẮC VÀNG: KHÔNG SỬA TRỰC TIẾP TRÊN DATABASE GUI
1. **Tuyệt đối không dùng các công cụ UI** (như DBeaver, Navicat, pgAdmin, phpMyAdmin) để tự ý tạo bảng, thêm/sửa/xóa cột trên Database dùng chung hoặc local mà không tạo file code tương ứng.
2. Mọi thay đổi cấu trúc bảng (Schema changes) **BẮT BUỘC** phải được ghi lại bằng một **File Migration** trong mã nguồn (vd: TypeORM, Prisma, Knex, Sequelize, Flyway, Alembic).

---

## 2. QUY CHUẨN ĐẶT TÊN & NỘI DUNG MIGRATION
1. **Tên file Migration:** Bắt buộc có tiền tố timestamp hoặc số thứ tự tăng dần và mô tả ngắn gọn:
   - Ví dụ: `20261102_150000_create_users_table.ts` hoặc `20261102_160000_add_rbac_and_shop_to_users.ts`.
2. **Tính độc lập & Khả năng Rollback (Hoàn tác):**
   - Mỗi file migration nên có cả 2 hàm: `up()` (áp dụng thay đổi) và `down()` (hủy bỏ thay đổi) khi dùng các framework hỗ trợ.
   - Không được sửa nội dung của một file migration đã được merge vào nhánh chính (`main`/`develop`) và đã chạy trên máy của đồng đội. Nếu cần sửa, phải **tạo một file migration mới** tiếp theo.

---

## 3. CẤU TRÚC SCHEMA & BẢNG CỐT LÕI (3 POSTGRESQL SCHEMAS)
Database `fitvision3d` được phân tách thành 3 schema theo microservice (`database/migrations/20261129_microservice_schemas.sql`):
- **`auth` schema (`auth-service`):** `users`, `refresh_tokens`, `system_audit_logs`.
- **`commerce` schema (`commerce-service`):** `shops` (không còn `tax_code`, `business_license_no`, bảng KYC), `products`, `orders`, `shop_payouts`, `vouchers`, `user_memberships`, `product_reviews`, `platform_settings`.
- **`measurement` schema (`measurement-assistant-service`):** `biometric_inputs`, `measurements`, `mesh_parameters`, `measurement_jobs`.

**Quy tắc:** Không dùng SQL `JOIN` chéo giữa các schema; mọi truy vấn liên-service đi qua endpoint `/internal/*`.

```sql
-- Bảng tài khoản (auth.users)
CREATE TABLE auth.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(254) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,                -- bcrypt cost >= 12
    full_name VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'USER',           -- 'ADMIN' | 'SHOP_OWNER' | 'USER'
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING_VERIFY',
    failed_login_attempts INT DEFAULT 0,
    lockout_until TIMESTAMPTZ NULL,
    last_login_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Bảng hồ sơ gian hàng tinh gọn (commerce.shops)
CREATE TABLE commerce.shops (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL UNIQUE,                      -- Logical ref -> auth.users.id
    shop_name VARCHAR(150) NOT NULL,
    brand_slug VARCHAR(160),
    phone_number VARCHAR(15) NOT NULL,
    shop_address VARCHAR(255) NOT NULL,
    paypal_payout_email VARCHAR(160) NULL,              -- Email PayPal Payouts v1
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    approved_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## 4. DỮ LIỆU KHỞI TẠO BAN ĐẦU (SEEDERS)
1. Tài khoản `ADMIN` đầu tiên của hệ thống **BẮT BUỘC** phải được tạo thông qua script **Seeder** (hoặc CLI command), không tạo qua API:
   - Email: `admin@fitvision3d.com` (hoặc cấu hình qua biến môi trường `INITIAL_ADMIN_EMAIL`).
   - Mật khẩu: Phải hash chuẩn trước khi nạp vào DB.
   - `role: 'ADMIN'`, `status: 'ACTIVE'`.
2. Không commit dữ liệu tài khoản test cá nhân vào file Seeder chung của dự án.

---

## 5. QUY TRÌNH KHI PULL CODE TỪ ĐỒNG NGHIỆP
Mỗi lần pull code mới từ GitHub về có dính tới database:
```bash
# 1. Kéo code mới
git pull origin develop

# 2. Chạy lệnh cập nhật database ngay lập tức
npm run migrate:up   # (hoặc: npx prisma migrate dev / alembic upgrade head)
```
Nếu có lỗi xung đột migration, liên hệ ngay với người vừa commit file migration đó để đối soát, không tự ý xóa bảng hay drop database.

