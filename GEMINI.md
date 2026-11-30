# HƯỚNG DẪN DỰ ÁN CHO TRỢ LÝ AI (WORKSPACE RULES)
**Dự án:** FitVision 3D / Fashion3D (`AI-Tailor`)  
**Nguyên tắc tối thượng:** Tuân thủ nghiêm ngặt các quy chuẩn kỹ thuật và tài liệu đặc tả trong thư mục `docs/auth/`.

---

## 1. NGUỒN CHUẨN DUY NHẤT (SINGLE SOURCE OF TRUTH)
Khi lập trình, sinh mã (code generation) hoặc tái cấu trúc (refactoring) các tính năng Xác thực (Authentication) & Phân quyền (RBAC), AI **BẮT BUỘC** phải đối chiếu với các tài liệu sau:
- [01_BUSINESS_RULES.md](docs/auth/01_BUSINESS_RULES.md): Ràng buộc dữ liệu, regex mật khẩu, trạng thái tài khoản.
- [02_API_CONTRACT.md](docs/auth/02_API_CONTRACT.md): Endpoint URLs, Request/Response payload, danh sách `ErrorCode Enum`.
- [03_RBAC_PERMISSION_MATRIX.md](docs/auth/03_RBAC_PERMISSION_MATRIX.md): Ma trận 3 quyền (`ADMIN`, `SHOP_OWNER`, `USER`).
- [04_SECURITY_AND_ANTI_SPAM.md](docs/auth/04_SECURITY_AND_ANTI_SPAM.md): 5 lớp chống spam và tiêu chuẩn bảo mật OWASP.
- [05_FE_BE_SYNC_GUIDE.md](docs/auth/05_FE_BE_SYNC_GUIDE.md): Quy chuẩn đồng bộ Backend & Frontend.

---

## 2. NGUYÊN TẮC BẮT BUỘC (NON-NEGOTIABLE RULES)

1. **Chuẩn hóa Envelope Response:**
   - Mọi response từ API xác thực PHẢI được bọc trong envelope chuẩn:
     ```json
     { "success": true, "data": ..., "error": null, "timestamp": "..." }
     ```
   - Khi có lỗi, `error.code` PHẢI là một trong các mã được định nghĩa trong `docs/auth/02_API_CONTRACT.md` và `packages/shared-contracts`. Không tự ý nghĩ ra mã lỗi mới.

2. **Quy chuẩn đặt tên (Naming Convention):**
   - Mọi trường dữ liệu JSON Request và Response đều dùng `camelCase` (ví dụ: `fullName`, `confirmPassword`, `shopName`, `turnstileToken`).

3. **Bảo mật Mật khẩu & Token:**
   - Mật khẩu lưu trữ BẮT BUỘC phải dùng `Argon2id` hoặc `bcrypt` (salt factor $\ge 12$). Tuyệt đối không lưu plaintext hoặc MD5/SHA-256.
   - `refreshToken` BẮT BUỘC phải đặt trong Cookie với đủ các cờ `HttpOnly; Secure; SameSite=Lax`. Tuyệt đối không trả Refresh Token trong JSON body để Frontend lưu vào `localStorage`.

4. **Chống Spam Tài Khoản:**
   - Mọi form đăng ký (`/register`, `/register-shop`) BẮT BUỘC phải có kiểm tra:
     - Trường Honeypot (`extraNotes`).
     - Tên miền email rác (Disposable Email Blacklist).
     - Giới hạn tần suất gọi (Rate Limiting).

5. **Phân quyền 3 Role (`ADMIN`, `SHOP_OWNER`, `USER`):**
   - Tuyệt đối KHÔNG tạo endpoint public để đăng ký tài khoản `ADMIN`.
   - Đăng ký thông thường luôn nhận `role = 'USER'`, `status = 'PENDING_VERIFY'`.
   - Đăng ký shop luôn nhận `role = 'SHOP_OWNER'`, `status = 'PENDING_APPROVAL'` (cần Admin duyệt).

6. **Đồng bộ & Cô lập Cơ Sở Dữ Liệu (Database Migration & Schemas):**
   - Tuyệt đối không can thiệp schema trực tiếp bằng tool GUI (DBeaver, pgAdmin) mà không có file Migration tương ứng trong `database/migrations/` ([05-db-migration-rules.md](.agents/rules/05-db-migration-rules.md)).
   - Các microservices sử dụng PostgreSQL schema cô lập (`auth`, `commerce`, `measurement`) — **tuyệt đối không SQL JOIN chéo giữa các schema**, giao tiếp liên service đi qua `/internal/*` kèm `x-internal-service-key`.

7. **Bảo mật Biến Môi Trường (Secrets & Env):**
   - Không bao giờ commit file `.env` hay `docs/TEST_ACCOUNTS_INTERNAL.md` lên Git. Luôn cập nhật `.env.example` tương ứng mỗi khi thêm biến mới ([06-env-secret-rules.md](.agents/rules/06-env-secret-rules.md)).

8. **Tích hợp Bất Đồng Bộ với AI Worker (`services/ai-worker`):**
   - Xử lý đo đạc 3D cơ thể qua mô hình SMPLer-X là tác vụ nặng. `services/measurement-assistant-service` không được giữ blocking HTTP request mà phải dùng mô hình hàng đợi (`POST /api/v1/measurements/analyze` $\rightarrow$ `202 { jobId }` + Polling `/jobs/:jobId`) kèm xóa buffer ảnh trên RAM ([07-ai-service-integration-rules.md](.agents/rules/07-ai-service-integration-rules.md)).
