# FITVISION 3D - PROJECT OPERATING DIRECTIVE
**Dự án:** FitVision 3D (`AI-Tailor`) | **Team:** C1SE.12

## 1. KIẾN TRÚC MONOREPO MICROSERVICES
- **Frontend SPA (`apps/web`, `:5173`):** React 19 + TypeScript + Vite 8 + Three.js WebGL Mannequin. Chỉ gọi API qua `services/api-gateway` (`:5000`).
- **Node Microservices (`services/`):**
  - `api-gateway` (`:5000`): Streaming Reverse Proxy + aggregated `/health`.
  - `auth-service` (`:5001`, schema `auth`): Auth/JWT HttpOnly/OTP/OAuth/Audit Logs.
  - `commerce-service` (`:5002`, schema `commerce`): Products, Orders, PayPal Checkout v2 & Payouts v1, Shops, Admin.
  - `measurement-assistant-service` (`:5003`, schema `measurement`): 13 ISO 8559-1 Metrics, AI Copilots, Async AI Queue (`202 { jobId }`).
- **Python AI Worker (`services/ai-worker`, `:8000`):** FastAPI + PyTorch SMPLer-X + SHAPY 3D geometry engine.

## 2. STRICT PRIVACY GUARDRAILS (ZERO-IMAGE RETENTION)
- Toàn bộ xử lý ảnh upload tại `measurement-assistant-service` & `services/ai-worker` chỉ giữ tạm trên RAM trong thời gian suy luận AI.
- Ngay sau khi trả về **13 số đo giải phẫu ISO 8559-1**, buffer ảnh trên RAM bị xóa trắng (`rawBody.fill(0)`). Tuyệt đối không lưu ảnh cơ thể gốc xuống ổ đĩa hoặc PostgreSQL.

## 3. UI/UX DESIGN SYSTEM (TINH GỌN – EDITORIAL HIỆN ĐẠI)
- Tham chiếu chuẩn đầy đủ tại [DESIGN_SYSTEM.md](../../DESIGN_SYSTEM.md):
  - **Light (mặc định):** `paper` (`#F1ECE2`), `paper-2` (`#E8E1D3`), `kraft` (`#D8CBB1`), `ink` (`#17150F`), `indigo` (`#26356B`), `vermilion` (`#D8452A`), `moss` (`#3F6B4E`), `ochre` (`#C98A1B`).
  - **Dark:** `paper` (`#14130F`), `paper-2` (`#1D1B16`), `kraft` (`#3A362D`), `ink` (`#EDE7DA`).
  - **Typography:** Display `Fraunces` (serif), UI `Instrument Sans`, Numerical `JetBrains Mono` (`tabular-nums`).
- Mọi chuỗi hiển thị tuân thủ 100% đối xứng i18n trong `apps/web/src/i18n/vi.json` & `en.json` (`npm run i18n:check`).
