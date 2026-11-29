# RULE: TÍCH HỢP DỊCH VỤ AI ĐO ĐẠC 3D (AI WORKER INTEGRATION RULES)
**Áp dụng:** Tầng tích hợp giữa `services/measurement-assistant-service` (`:5003`) và `services/ai-worker` (`:8000`, Python PyTorch/SMPLer-X)

---

## 1. TÍNH CHẤT XỬ LÝ: BẮT BUỘC BẤT ĐỒNG BỘ (ASYNC / NON-BLOCKING)
1. **Thời gian chạy mô hình:** Suy luận SMPLer-X + SHAPY tốn từ **3 đến 15 giây** trên GPU (hoặc lâu hơn trên CPU).
2. **Quy tắc tuyệt đối:**
   - Gateway / Web API **KHÔNG ĐƯỢC** giữ kết nối HTTP đồng bộ (Blocking request) chờ Python AI Worker xử lý xong mới trả về cho Client.
3. **Mô hình Task Queue / Polling hiện hành (`measurements.jobService.ts`):**
   - **Bước 1 (Client $\rightarrow$ Gateway $\rightarrow$ Measurement Service):** Upload ảnh multipart (`POST /api/v1/measurements/analyze`, tối đa 25 MB trên RAM). Server tạo bản ghi `measurement.measurement_jobs` (`PENDING`) và trả ngay **HTTP `202 Accepted`** kèm `{ jobId, pollUrl }`.
   - **Bước 2 (Worker nền $\rightarrow$ `services/ai-worker`):** Chuyển job sang `PROCESSING`, gọi `POST ${AI_WORKER_URL}/api/v1/measure`, và cập nhật kết quả vào `measurement_jobs` (`SUCCEEDED` hoặc `FAILED`).
   - **Bước 3 (Zero-Image Retention):** Ngay trong khối `finally`, giải phóng và ghi đè `0` vào buffer ảnh (`rawBody.fill(0)`) — **tuyệt đối không lưu ảnh chụp gốc hay file `.obj` xuống đĩa/DB**.
   - **Bước 4 (Client Polling):** Frontend (`apps/web/src/services/aiService.ts`) poll `GET /api/v1/measurements/jobs/:jobId` cho đến khi `SUCCEEDED`/`FAILED`.

---

## 2. BẢO MẬT GIAO TIẾP NỘI BỘ (INTERNAL SERVICE AUTH)
- `services/ai-worker` chạy nội bộ tại cổng `8000` (không mở public trực tiếp ra Nginx production).
- Mọi giao tiếp giữa `auth-service`, `commerce-service`, và `measurement-assistant-service` qua `/internal/*` bắt buộc đính kèm Header `x-internal-service-key` khớp với `INTERNAL_SERVICE_API_KEY`.

---

## 3. QUẢN LÝ DỮ LIỆU ĐẦU RA & XỬ LÝ LỖI
- **13 Thông số ISO 8559-1:** Lưu dưới đơn vị **cm / kg**, làm tròn chuẩn (`round(val, 1)`), kèm thông số biến dạng lưới số `scale_chest`, `scale_waist`, `scale_hips` trong `measurement.mesh_parameters`.
- **Lỗi AI Worker / Timeout (60s):** Phải bắt exception an toàn, chuyển trạng thái job sang `FAILED` kèm `errorMessage` rõ ràng (không làm sập process).
