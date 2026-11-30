# HƯỚNG DẪN KIỂM TRA DATABASE POSTGRESQL (`fitvision3d`)

**Database:** `fitvision3d` (`postgres:16-alpine` hoặc PostgreSQL local)  
**Thông số kết nối:** `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` được lưu trong từng file `services/*/.env` (hoặc [infra/.env](../infra/.env) khi chạy Docker).

---

## 1. BẢN ĐỒ 3 SCHEMA MICROSERVICES

Sau migration [20261129_microservice_schemas.sql](../database/migrations/20261129_microservice_schemas.sql), database `fitvision3d` được chia thành **3 PostgreSQL Schemas độc lập**:

| Schema | Service sở hữu | Các bảng chính | Ghi chú quan trọng |
|---|---|---|---|
| **`auth`** | `auth-service` (`:5001`) | `users`, `refresh_tokens`, `system_audit_logs` | Mật khẩu `bcrypt` cost 12; `system_audit_logs` ghi sự kiện Zero-Retention & đổi ví PayPal. |
| **`commerce`** | `commerce-service` (`:5002`) | `shops`, `products`, `orders`, `shop_payouts`, `vouchers`, `user_memberships`, `membership_point_logs`, `product_reviews`, `platform_settings` | Thanh toán **PayPal-Only**; `orders` lưu `payment_group_id`, `paypal_order_id`, `paypal_capture_id`, `payout_status`. Không còn bảng KYC/Bank cũ hay cột `tax_code`. |
| **`measurement`** | `measurement-assistant-service` (`:5003`) | `biometric_inputs`, `measurements`, `mesh_parameters`, **`measurement_jobs`**, `garment_categories`, `brand_size_charts`, `recommendations` | Chỉ lưu **13 thông số số học ISO 8559-1** & trạng thái hàng đợi AI (`PENDING`/`PROCESSING`/`SUCCEEDED`/`FAILED`). Không bao giờ lưu ảnh gốc. |

---

## 2. CÁCH MỞ & XEM DATABASE

### Cách A: Xem bằng giao diện (DBeaver / pgAdmin 4 / VS Code PostgreSQL)
1. Kết nối tới `DB_HOST` / `DB_PORT` theo `.env` của máy bạn (database `fitvision3d`, user `postgres`).
2. Mở nhánh `fitvision3d` $\rightarrow$ `Schemas` $\rightarrow$ kiểm tra 3 nhánh **`auth`**, **`commerce`**, **`measurement`**.

### Cách B: Kiểm tra nhanh qua Terminal (`psql` / Docker)
```powershell
# Mở shell psql trực tiếp (nếu chạy Docker):
docker exec -it fitvision3d-postgres psql -U postgres -d fitvision3d
```
*(Trong `psql`: `\dn` để xem các schema, `\dt auth.*` / `\dt commerce.*` / `\dt measurement.*` để liệt kê bảng theo từng schema, `\q` để thoát.)*

---

## 3. BỘ CÂU LỆNH SQL KIỂM TRA NHANH

```sql
-- 1. Liệt kê số bảng theo từng schema microservice:
SELECT table_schema, COUNT(*) AS table_count
FROM information_schema.tables
WHERE table_schema IN ('auth', 'commerce', 'measurement')
GROUP BY table_schema
ORDER BY table_schema;

-- 2. Kiểm tra Tài khoản & Gian hàng (truy vấn riêng từng schema):
SELECT id, email, full_name, role, status FROM auth.users ORDER BY role, created_at DESC;
SELECT id, owner_id, shop_name, status, is_mall, paypal_payout_email FROM commerce.shops ORDER BY created_at DESC;

-- 3. Kiểm tra 13 số đo 3D & Hàng đợi Async AI Jobs:
SELECT m.user_id, b.stature_cm, b.weight_kg, m.chest_circ_cm, m.waist_circ_cm, m.hip_circ_cm, m.created_at
FROM measurement.measurements m
JOIN measurement.biometric_inputs b ON b.id = m.input_id
ORDER BY m.created_at DESC
LIMIT 20;

SELECT id, user_id, status, execution_time_ms, error_message, created_at
FROM measurement.measurement_jobs
ORDER BY created_at DESC
LIMIT 20;

-- 4. Kiểm tra Đơn hàng PayPal & Lịch sử Giải ngân Shop:
SELECT id, shop_id, status, payment_status, payout_status, total_amount, paid_amount_usd, paypal_order_id, paypal_capture_id
FROM commerce.orders
ORDER BY created_at DESC
LIMIT 20;

SELECT batch_id, shop_id, gross_vnd, paypal_fee_vnd, platform_fee_vnd, net_payout_vnd, net_payout_usd, status, created_at
FROM commerce.shop_payouts
ORDER BY created_at DESC
LIMIT 20;
```
