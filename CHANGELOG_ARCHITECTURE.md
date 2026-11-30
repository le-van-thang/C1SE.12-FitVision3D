# Nhật ký Thay đổi Kiến trúc & Chuẩn hóa Hệ thống — FitVision 3D

Tài liệu này tổng hợp toàn bộ các thay đổi lớn về **luồng nghiệp vụ, thanh toán, bảo mật và kiến trúc Microservices Monorepo** của dự án `AI-Tailor` so với các phiên bản ban đầu, giúp các thành viên trong team nắm rõ chuẩn hiện hành khi phát triển và bảo vệ đồ án.

---

## 1. Kiến trúc Tổng thể Mới (Monorepo Microservices)

Hệ thống đã được tách từ backend nguyên khối (`backend/` cũ) sang kiến trúc **Microservices Monorepo** chạy qua **API Gateway duy nhất**:

```mermaid
flowchart LR
    Web["apps/web (:5173)<br/>React 19 + Vite SPA"] -->|"HTTP + Cookie"| GW["services/api-gateway (:5000)<br/>Streaming Reverse Proxy"]
    GW -->|"/api/v1/auth/*"| AUTH["services/auth-service (:5001)<br/>Schema: auth"]
    GW -->|"/api/v1/commerce/*<br/>/api/v1/admin/*"| COM["services/commerce-service (:5002)<br/>Schema: commerce"]
    GW -->|"/api/v1/measurements/*<br/>/api/v1/ai/*"| MEAS["services/measurement-assistant-service (:5003)<br/>Schema: measurement"]
    MEAS -->|"Async Job (202 Polling)<br/>Zero-Retention RAM"| AI["services/ai-worker (:8000)<br/>FastAPI + SMPLer-X"]
    AUTH & COM & MEAS <-->|"Internal REST<br/>x-internal-service-key"| AUTH
    AUTH & COM & MEAS --> DB[("PostgreSQL 16 (fitvision3d)<br/>Schemas: auth | commerce | measurement")]
```

### Danh sách Workspace Packages & Services
| Thư mục | Cổng | Schema DB | Trách nhiệm |
|---|---|---|---|
| `apps/web` | `:5173` | — | Giao diện React 19 + Three.js WebGL Mannequin, gọi API qua Gateway [apiClient.ts](apps/web/src/services/apiClient.ts). |
| `packages/shared-contracts` | — | — | Dùng chung `ErrorCode`, `ApiEnvelope`, `UserRole`, `JwtIdentityPayload`. |
| `packages/service-kit` | — | — | Dùng chung PostgreSQL Pool (`search_path` theo schema), JWT, `requireAuth` / `requireRole`, `requireInternalServiceKey` / `callInternalService`, `errorHandler`. |
| `services/api-gateway` | `:5000` | — | Reverse proxy streaming hỗ trợ JSON, `Set-Cookie`, PayPal webhook raw body và multipart upload + `/health` tổng hợp. |
| `services/auth-service` | `:5001` | `auth` | Đăng ký, đăng nhập, OTP Gmail SMTP, Google OAuth, Refresh Token Cookie `HttpOnly`, Rate Limit/Honeypot, `system_audit_logs`, `/internal/*`. |
| `services/commerce-service` | `:5002` | `commerce` | Catalog sản phẩm, Giỏ hàng, Đơn hàng đa Shop, PayPal Orders v2 & Payouts v1, Membership, Portal Shop & Portal Admin (`/api/v1/admin/*`). |
| `services/measurement-assistant-service` | `:5003` | `measurement` | Lưu & truy xuất 13 số đo ISO 8559-1, 3 AI Copilots (`/api/v1/ai/*`) và hàng đợi bất đồng bộ AI Scan (`/api/v1/measurements/analyze`). |
| `services/ai-worker` | `:8000` | — | FastAPI + PyTorch SMPLer-X + SHAPY 3D mesh slicing (chuyển từ `ai-service/` cũ). |
| `infra/` | `80` (Nginx) | — | Chứa `docker-compose.yml`, `nginx.conf`, `.env.example` cho toàn cụm container. |

---

## 2. Cô lập Cơ sở Dữ liệu & Giao tiếp Liên-Service
- Thực thi migration [20261129_microservice_schemas.sql](database/migrations/20261129_microservice_schemas.sql) chia PostgreSQL `fitvision3d` thành 3 schema độc lập:
  - **`auth`:** `users`, `refresh_tokens`, `system_audit_logs`.
  - **`commerce`:** `shops`, `products`, `orders`, `shop_payouts`, `vouchers`, `user_memberships`, `membership_point_logs`, `product_reviews`, `platform_settings`.
  - **`measurement`:** `biometric_inputs`, `measurements`, `mesh_parameters`, `garment_categories`, `brand_size_charts`, `recommendations`, **`measurement_jobs`**.
- **Nguyên tắc Strict Boundary:** Không service nào được SQL `JOIN` hoặc đọc trực tiếp bảng thuộc schema của service khác. Mọi trao đổi liên vùng (`auth` ↔ `commerce` ↔ `measurement`) đi qua endpoint `/internal/*` có header `x-internal-service-key`.

---

## 3. Tích hợp AI Đo Cơ Thể Bất Đồng Bộ & Zero-Retention
- Thay thế luồng gọi đồng bộ blocking sang Python cũ bằng **Task Queue & Polling**:
  1. `apps/web` gửi ảnh `POST /api/v1/measurements/analyze` qua Gateway.
  2. `measurement-assistant-service` tạo bản ghi `measurement_jobs` (`PENDING`) và trả ngay **HTTP `202 Accepted`** kèm `{ jobId, pollUrl }`.
  3. Worker nền đẩy buffer ảnh trên RAM sang `services/ai-worker:8000/api/v1/measure`, ghi kết quả vào `measurement_jobs` (`SUCCEEDED` / `FAILED`), và **xóa trắng buffer trên RAM ngay trong khối `finally` (`rawBody.fill(0)`)**.
  4. Frontend poll `GET /api/v1/measurements/jobs/:jobId` tới khi hoàn tất, sau đó lưu 13 số đo số học vào schema `measurement`.

---

## 4. Chuẩn hóa Nghiệp vụ Thương mại & Thanh toán (PayPal-Only)
- **Gỡ bỏ hoàn toàn luồng cũ:** Xóa bỏ tính năng may đo **Bespoke / `TailorStudio` (`/tailor`)**, **COD**, **VietQR SePay**, và các bảng/cột KYC phức tạp (`shop_kyc_documents`, `shop_bank_accounts`, `entity_type`, `tax_code`, `national_id_*`).
- **Giữ nguyên & nâng cấp hệ sinh thái Ready-to-Wear 3D:** Đo cơ thể AI 13 thông số ISO 8559-1, Mannequin 3D WebGL, Bảng size đa hệ (VN/Asia, US, EU, UK), phân tích độ vừa vặn theo từng sản phẩm.
- **PayPal Marketplace Escrow & Giải ngân (Orders v2 + Payouts v1):**
  - Khách mua nhiều Shop trong 1 giỏ hàng chỉ thanh toán **1 lần bằng PayPal**; Backend tự tách Sub-Order theo `shop_id`.
  - Áp dụng **Two-Phase DB Lock (`FOR UPDATE` → `PROCESSING`)**, **4 điều kiện Escrow**, trừ phí PayPal Capture + 5% hoa hồng Sàn, yêu cầu mật khẩu xác nhận + audit log khi Shop đổi `paypal_payout_email`, và tự động hoàn tiền (`refundCapture`) khi hủy đơn đã thanh toán.

---

## 5. Vì sao mỗi Service có `.env` riêng?
1. **Least Privilege (Cô lập bí mật):** `auth-service` chỉ giữ `JWT_REFRESH_SECRET` và SMTP; `commerce-service` giữ khóa PayPal; `measurement-assistant-service` giữ `GEMINI_API_KEY`; `api-gateway` không giữ DB password hay bí mật nào.
2. **Tách `PORT` và Deploy độc lập:** 4 tiến trình Node chạy song song tại local (`5000`, `5001`, `5002`, `5003`) cần cổng riêng và dễ đóng gói từng Docker image.
3. **Chạy Docker thống nhất:** Khi chạy qua Docker Compose, toàn bộ biến môi trường được tập trung tại **1 file duy nhất `infra/.env`** (xem mẫu tại [infra/.env.example](infra/.env.example)).

---

## 6. Dọn dẹp Repository & Hợp nhất Workspace
- Loại bỏ `backend/` monolith cũ, `Dockerfile.backend`, `supabase.ts`, `features/cv/`, `features/kit/`, `QuickAdminModal.tsx`, và 180+ file ML trùng lặp ở root.
- Chuyển toàn bộ rules (`GEMINI.md`, `.agents/`), scripts và tài liệu vận hành ([docs/](docs/)) vào đúng bên trong repo Git `AI-Tailor/`, đồng bộ `.gitignore` (bảo vệ `docs/TEST_ACCOUNTS_INTERNAL.md` và toàn bộ file `.env`).
- Sửa 5 lỗi `oxlint` Hooks trong `AiGarmentCard.tsx` và tách `commerce.repository.ts` thành 7 module theo domain.

