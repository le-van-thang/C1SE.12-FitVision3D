# Hướng Dẫn Deploy FitVision 3D Lên Azure for Students (`$100` Miễn Phí / 1 Năm)

Tài liệu dành cho người mới triển khai lần đầu bằng **Azure for Students** (`$100` credit / 365 ngày, **không cần thẻ Visa**). Thiết kế tối ưu cho nhu cầu **bật lên lúc thuyết trình / test, tắt (`Stop / Deallocate`) lúc không dùng** để tiết kiệm quỹ `$100` suốt năm học.

---

## Bước 1 — Tạo Máy Ảo (Virtual Machine) Trên Azure Portal

Vào trang chủ **Azure Portal** (`portal.azure.com`) → gõ tìm **`Virtual machines`** → bấm **Create** → **Azure virtual machine** và điền đúng các mục sau:

| Mục cấu hình | Giá trị nên chọn | Ghi chú tiết kiệm `$100` |
| :--- | :--- | :--- |
| **Subscription** | `Azure for Students` | Tài khoản `$100` của bạn |
| **Resource group** | Bấm *Create new* → `rg-fitvision3d` | Gom hết tài nguyên 1 chỗ để dễ quản lý |
| **Virtual machine name** | `vm-fitvision3d` | — |
| **Region** | `(Asia Pacific) Southeast Asia` (Singapore) | Gần Việt Nam nhất, độ trễ thấp |
| **Image** | `Ubuntu Server 24.04 LTS - x64 Gen2` | Chọn kiến trúc `x64` (tương thích Docker & PyTorch) |
| **Size** | **`Standard_B2ms`** (`2 vCPUs, 8 GiB memory`) | `~$0.083/giờ` khi bật (~1.200h trong `$100`), `0$` khi bấm **Stop** |
| **Authentication type** | `SSH public key` | Bấm **Download private key and create resource** lúc cuối (giữ file `.pem`) |
| **Public inbound ports** | Chọn **`Allow selected ports`** → tick **`HTTP (80)`**, **`HTTPS (443)`**, **`SSH (22)`** | Cần thiết để truy cập web & SSH |

### ⚠️ Mục **Disks** (Rất quan trọng để được miễn phí ổ cứng!)
Chuyển sang tab **Disks**:
- Ở mục **OS disk size**: chọn **`64 GiB (P6) - Premium SSD LRS`** *(gói Azure for Students miễn phí 2 × 64 GB P6 SSD trong 12 tháng = `$0`, tránh chọn nhầm size khác sẽ bị trừ tiền vào `$100`)*.

Bấm **Review + create** → **Create** → tải file **`vm-fitvision3d_key.pem`** về máy.

---

## Bước 2 — Kết Nối SSH & Cài Docker + Swap Trên VM

Trên Windows PowerShell, gõ lệnh kết nối tới IP Public của VM (xem tại mục *Overview* của VM trên Azure Portal):

```powershell
ssh -i "$HOME\Downloads\vm-fitvision3d_key.pem" azureuser@<PUBLIC_IP_CUA_VM>
```

Sau khi vào được terminal Ubuntu trên Azure, copy nguyên cụm lệnh dưới đây chạy 1 lần để cài **Docker Engine**, **Docker Compose**, **Git**, và tạo **4 GB Swap** chống tràn RAM lúc build AI Worker:

```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 git curl
sudo systemctl enable --now docker
sudo usermod -aG docker $USER

# Tạo 4 GB Swap an toàn khi build PyTorch & Vite
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

exit
```

*(Chạy xong `exit` rồi `ssh` lại 1 lần để quyền `docker` có hiệu lực không cần `sudo`.)*

---

## Bước 3 — Clone Code & Cấu Hình `infra/.env`

```bash
git clone -b refactor/microservices-architecture https://github.com/le-van-thang/C1SE.12-FitVision3D.git
cd C1SE.12-FitVision3D
cp infra/.env.example infra/.env
```

Sinh nhanh các chuỗi bí mật ngẫu nhiên rồi mở `infra/.env` để điền PayPal & Gemini API Key:

```bash
openssl rand -hex 32   # Copy dán vào JWT_ACCESS_SECRET
openssl rand -hex 32   # Copy dán vào JWT_REFRESH_SECRET
openssl rand -hex 24   # Copy dán vào INTERNAL_SERVICE_API_KEY
nano infra/.env
```

Các biến bắt buộc cần sửa trong `infra/.env`:
- `DB_PASSWORD`: đặt mật khẩu mạnh tùy ý
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `INTERNAL_SERVICE_API_KEY`: dán 3 chuỗi vừa sinh
- `CLIENT_ORIGIN`: địa chỉ HTTPS ở Bước 5 (ví dụ `https://xxxx.trycloudflare.com` hoặc `https://fitvision3d.me`)
- `VITE_PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_MODE=sandbox`
- `GEMINI_API_KEY`: API Key của Google Gemini
- `AI_WORKER_DOCKERFILE=Dockerfile.cpu`
- `AI_WORKER_TIMEOUT_MS=180000`

*(Nhấn `Ctrl+O` → `Enter` → `Ctrl+X` để lưu `nano`.)*

---

## Bước 4 — Khởi Chạy Toàn Bộ Hệ Thống Bằng Docker Compose

```bash
docker compose -f infra/docker-compose.yml --env-file infra/.env up -d --build
```

Lần build đầu mất khoảng **6–12 phút** (để tải PyTorch CPU, build Vite + 4 Node services). Sau đó kiểm tra các container:

```bash
docker compose -f infra/docker-compose.yml ps
```

Riêng `ai-worker` ở lần khởi chạy đầu tiên sẽ tự động chạy `python download_models.py --download` tải ~`0.76 GB` weights về thư mục `services/ai-worker/pretrained_models` (mất thêm ~1–3 phút). Theo dõi log bằng:

```bash
docker logs -f fitvision3d-ai-worker
```

Khi thấy dòng `Application startup complete.` và `curl http://localhost/api/v1/health` trả `200 OK` là hệ thống đã chạy hoàn chỉnh!

---

## Bước 5 — Bật HTTPS Miễn Phí (Bắt Buộc Cho Đăng Nhập, PayPal & Camera 3D)

Vì `NODE_ENV=production` bật cookie `Secure: true` và PayPal / Camera 3D yêu cầu HTTPS, trên cùng SSH terminal của Azure VM hãy cài `cloudflared` (miễn phí 100%):

```bash
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o cloudflared
chmod +x cloudflared
./cloudflared tunnel --url http://localhost:80
```

Cloudflare sẽ in ra một đường link HTTPS dạng:
`https://random-words-here.trycloudflare.com`

1. Copy link HTTPS đó cập nhật vào `CLIENT_ORIGIN=...` trong `infra/.env`.
2. Khởi động lại gateway & các service đọc env mới:
   ```bash
   docker compose -f infra/docker-compose.yml --env-file infra/.env up -d api-gateway auth-service commerce-service measurement-assistant-service
   ```
3. Mở link `https://random-words-here.trycloudflare.com` trên trình duyệt của bạn hoặc gửi cho giảng viên/bạn bè để test & thuyết trình!

*(Mẹo: Nếu muốn link cố định không đổi mỗi lần bật lại, dùng tên miền `.me` miễn phí từ **GitHub Student Pack** trỏ DNS qua Cloudflare Zero Trust Tunnel miễn phí.)*

---

## Bước 6 — Cách Tắt/Bật Khi Không Dùng Để Giữ `$100` Suốt 1 Năm

- **Khi test / thuyết trình xong:**
  1. Vào **Azure Portal** → chọn VM `vm-fitvision3d` → bấm nút **Stop**.
  2. Chờ tới khi mục *Status* hiện rõ **`Stopped (deallocated)`** → lúc này Azure **ngừng tính tiền giờ VM (`$0/giờ`)**.
  3. ⚠️ *Tuyệt đối không dùng lệnh `sudo shutdown` trong Ubuntu vì máy chỉ tắt OS chứ Azure vẫn tính tiền giờ giữ RAM!*
- **Trước buổi thuyết trình ~5 phút:**
  1. Vào **Azure Portal** → bấm **Start**.
  2. Đợi ~1–2 phút cho VM khởi động xong toàn bộ Docker containers (`restart: unless-stopped`), rồi SSH chạy lại `./cloudflared tunnel --url http://localhost:80` (nếu dùng Quick Tunnel). Dữ liệu database PostgreSQL và weights AI vẫn còn nguyên vẹn 100%!

