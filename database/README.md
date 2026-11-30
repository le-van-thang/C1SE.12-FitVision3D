# HƯỚNG DẪN THỰC THI DATABASE MIGRATIONS & SEEDER
**Dự án:** FitVision 3D (`AI-Tailor`)  
**Hệ quản trị CSDL:** PostgreSQL 16 (3 Schema cô lập: `auth`, `commerce`, `measurement`)  
**Tuân thủ:** [`05-db-migration-rules.md`](../.agents/rules/05-db-migration-rules.md)

---

## 1. DANH SÁCH FILE MIGRATION & SEEDER

```text
database/
├── migrations/
│   ├── 20261102_000001_create_auth_and_shops_tables.sql   # Bảng users & shops nền tảng
│   ├── 20261102_000002_create_refresh_tokens_table.sql    # Bảng refresh_tokens (JWT Rotation)
│   ├── 20261105_complete_schema.sql                       # Schema Auth, Measurements, Mesh, Audit Logs
│   ├── 20261117_commerce_and_membership.sql               # Products, Orders, Vouchers, Membership, Reviews
│   ├── 20261120_measurements_13_metrics.sql               # Mở rộng 13 số đo ISO 8559-1
│   ├── 20261120_orders_security_inventory.sql             # Ràng buộc tồn kho & bảo mật đơn hàng
│   ├── 20261124_shop_kyc_tax_bank_storefront.sql          # (Lịch sử cũ — đã được dọn ở 20261126)
│   ├── 20261126_paypal_and_clean_shop.sql                 # Gỡ KYC/MST/CCCD, bổ sung PayPal Escrow & shop_payouts
│   └── 20261129_microservice_schemas.sql                  # Tách 3 Schema auth/commerce/measurement + measurement_jobs
└── seeders/
    └── 20261102_000003_seed_admin_user.sql                # Tạo tài khoản Super Admin khởi tạo
```

---

## 2. THỰC THI TỰ ĐỘNG KHI CHẠY DOCKER COMPOSE

Khi khởi tạo container PostgreSQL mới qua `infra/docker-compose.yml`:
```powershell
docker compose -f infra/docker-compose.yml --env-file infra/.env up --build
```
Container `fitvision3d-postgres` tự động mount và chạy tuần tự các migration tới `20261129_microservice_schemas.sql` và seeder Admin.

---

## 3. THỰC THI THỦ CÔNG QUA `psql` (KHI NÂNG CẤP DB LOCAL CÓ SẴN)

Nếu máy bạn đang chạy PostgreSQL local từ bản Monolith cũ (`public` schema), chỉ cần chạy bổ sung migration tách schema microservice (idempotent, tự động di chuyển bảng hiện có sang đúng schema mà không mất dữ liệu):

```powershell
psql -U postgres -d fitvision3d -f database/migrations/20261129_microservice_schemas.sql
```

Hoặc với container Docker đang chạy:
```powershell
Get-Content database/migrations/20261129_microservice_schemas.sql | docker exec -i fitvision3d-postgres psql -U postgres -d fitvision3d
```

*(Chi tiết lệnh tra cứu nhanh bảng theo từng schema xem tại [docs/HUONG_DAN_KIEM_TRA_DATABASE.md](../docs/HUONG_DAN_KIEM_TRA_DATABASE.md).)*
