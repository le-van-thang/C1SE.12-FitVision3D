# FitVision 3D (`AI-Tailor`)

**Nền tảng Thương mại Điện tử Thời trang 3D & Trích xuất Số đo Cơ thể Chuẩn ISO 8559-1 (Zero-Retention AI + PayPal Marketplace).**

![React](https://img.shields.io/badge/React-19-61dafb?style=flat&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x%2F6.x-3178c6?style=flat&logo=typescript)
![Vite](https://img.shields.io/badge/Vite-8-646cff?style=flat&logo=vite)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?style=flat&logo=nodedotjs)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169e1?style=flat&logo=postgresql)
![FastAPI](https://img.shields.io/badge/FastAPI-AI_Worker-009688?style=flat&logo=fastapi)

---

## 1. Cấu trúc Monorepo Microservices

```text
AI-Tailor/
├── apps/
│   └── web/                              # (:5173) React 19 + Vite + Three.js WebGL SPA
├── packages/
│   ├── shared-contracts/                 # ErrorCode enum, ApiEnvelope, UserRole
│   └── service-kit/                      # Shared PostgreSQL schema pool, JWT, RBAC, Internal HTTP client
├── services/
│   ├── api-gateway/                      # (:5000) Streaming HTTP Reverse Proxy + aggregated /health
│   ├── auth-service/                     # (:5001, schema: auth) Auth, OTP, Google OAuth, Audit Logs
│   ├── commerce-service/                 # (:5002, schema: commerce) Catalog, Orders, PayPal Escrow/Payouts, Admin
│   ├── measurement-assistant-service/    # (:5003, schema: measurement) 13 ISO Metrics, AI Copilots, Async AI Queue
│   └── ai-worker/                        # (:8000) Python FastAPI + SMPLer-X + SHAPY 3D Engine
├── database/
│   ├── migrations/                       # SQL migrations (bao gồm 20261129_microservice_schemas.sql)
│   └── seeders/                          # Admin seed script
├── infra/                                # docker-compose.yml, nginx.conf, .env.example
├── shared/                               # Multi-system Size Charts & ISO specs
├── tests/                                # Unit & Integration contract tests (node --test)
├── docs/                                 # Đặc tả Auth/RBAC, Database, PayPal Escrow & HDSD theo Role
├── CHANGELOG_ARCHITECTURE.md             # Chi tiết toàn bộ thay đổi kiến trúc & luồng hệ thống
└── GEMINI.md                             # Quy chuẩn kỹ thuật cho AI Assistant & Team
```

---

## 2. Tính năng Cốt lõi Hiện hành

1. **Đo Nhân Trắc Học 3D Bất Đồng Bộ & Zero-Image Retention:**
   - Upload ảnh qua `POST /api/v1/measurements/analyze` $\rightarrow$ nhận ngay `202 Accepted { jobId }` $\rightarrow$ polling `/jobs/:jobId`.
   - `services/ai-worker` (`SMPLer-X` + PyTorch) xử lý hoàn toàn trên RAM, không lưu ảnh gốc lên đĩa/DB (`rawBody.fill(0)` sau suy luận), trả về **13 thông số ISO 8559-1** & dựng **Mannequin 3D xoay 360°** (khóa zoom toàn thân, soi chi tiết từng vùng).
2. **Thương mại Đa Shop & PayPal Marketplace (PayPal-Only):**
   - Tách Sub-Order tự động khi mua nhiều Shop trong 1 giỏ hàng (`Orders v2 Create & Capture`).
   - Cơ chế **Escrow Hold + 5% Hoa hồng Sàn + Payouts v1** kèm khóa 2 pha `FOR UPDATE → PROCESSING` chống chi trùng.
   - Đổi `paypal_payout_email` tại `/shop` yêu cầu xác nhận lại mật khẩu + ghi audit log.
3. **Bảo mật & Trợ lý AI Phân Quyền:**
   - `HttpOnly` Refresh Token Rotation, Honeypot (`extraNotes`), Disposable Email Blacklist, Rate Limiting.
   - 3 AI Chatbot độc lập (`customer`, `shop`, `admin`) với phân quyền RBAC trên server và bộ lọc chống Prompt Injection.

---

## 3. Hướng dẫn Chạy Nhanh trên Local

### Yêu cầu môi trường
- **Node.js `>= 22.x`** và `npm`
- **PostgreSQL 16** (hoặc Docker Desktop chạy container `postgres:16-alpine`)
- **Python 3.10 + PyTorch** (nếu chạy thêm `services/ai-worker` trên `:8000`; xem hướng dẫn chi tiết tại [services/ai-worker/README.md](services/ai-worker/README.md))

### Bước 1: Cài đặt dependencies & cấu hình `.env`
```powershell
cd AI-Tailor
npm install
```
Sao chép các file mẫu `.env.example` thành `.env` tại:
- `apps/web/.env` *(từ `apps/web/.env.example`)*
- `services/api-gateway/.env`, `services/auth-service/.env`, `services/commerce-service/.env`, `services/measurement-assistant-service/.env`

*(Hoặc nếu chạy qua Docker Compose, chỉ cần 1 file `infra/.env` từ `infra/.env.example`.)*

### Bước 2: Khởi tạo / Migration Database PostgreSQL
Chạy theo thứ tự các file trong `database/migrations/` và cuối cùng là:
```powershell
psql -U postgres -d fitvision3d -f database/migrations/20261129_microservice_schemas.sql
```
*(Chi tiết từng file và lệnh kiểm tra xem tại [database/README.md](database/README.md) và [docs/HUONG_DAN_KIEM_TRA_DATABASE.md](docs/HUONG_DAN_KIEM_TRA_DATABASE.md).)*

### Bước 3: Khởi động Hệ thống
- **Chạy Web + 4 Node Microservices (`:5173`, `:5000`–`:5003`):**
  ```powershell
  npm run dev:all
  ```
- **Chạy đầy đủ cả AI Worker Python (`:8000`):**
  ```powershell
  npm run dev:full
  ```
- **Hoặc chạy toàn bộ qua Docker Compose:**
  ```powershell
  docker compose -f infra/docker-compose.yml --env-file infra/.env up --build
  ```

---

## 4. Kiểm thử & Chất lượng Mã nguồn

```powershell
npm run build            # Build shared-contracts, service-kit & @fitvision3d/web
npm run build:services   # Compile TypeScript cả 4 Node microservices
npm run lint             # Chạy oxlint trên toàn bộ frontend, packages & services
npm run i18n:check       # Kiểm tra đối xứng 100% VI/EN & allowlist từ khóa
npm test                 # Chạy toàn bộ Unit & Integration Contract Tests
```

---

## 5. Bản đồ Tài liệu cho Team

| Tài liệu | Nội dung |
|---|---|
| [CHANGELOG_ARCHITECTURE.md](CHANGELOG_ARCHITECTURE.md) | Tổng hợp chi tiết mọi thay đổi luồng nghiệp vụ & tái cấu trúc Microservices |
| [GEMINI.md](GEMINI.md) | Quy tắc bắt buộc cho AI Agent & thành viên khi code |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Quy chuẩn giao diện Atelier Editorial (màu sắc, font, component) |
| [docs/auth/](docs/auth/02_API_CONTRACT.md) | Đặc tả Business Rules, Auth API Contract, RBAC Matrix, Security Anti-Spam |
| [docs/DATABASE_ARCHITECTURE.md](docs/DATABASE_ARCHITECTURE.md) | DBML & sơ đồ quan hệ theo 3 PostgreSQL Schemas (`auth`, `commerce`, `measurement`) |
| [docs/FV3D_PAYPAL_MARKETPLACE_AND_SHOP_GUIDE.md](docs/FV3D_PAYPAL_MARKETPLACE_AND_SHOP_GUIDE.md) | Quy trình PayPal Checkout, Escrow, công thức tính phí & Giải ngân đa Shop |
| [docs/FV3D_TONG_KET_THAY_DOI_LUONG_VA_HDSD_THEO_ROLE.md](docs/FV3D_TONG_KET_THAY_DOI_LUONG_VA_HDSD_THEO_ROLE.md) | Luồng thao tác chuẩn của 4 Role (`Visitor`, `USER`, `SHOP_OWNER`, `ADMIN`) |
| [CAPTURE_GUIDE.md](CAPTURE_GUIDE.md) | Hướng dẫn chụp ảnh chuẩn A-Pose để đo AI chính xác |
