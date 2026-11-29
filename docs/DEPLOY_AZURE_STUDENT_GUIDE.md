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

## Bước 6 — Cách Tắt / Bật Web Khi Không Dùng (Cầm Tay Chỉ Việc Để Giữ `$100` Suốt 1 Năm)

### 1. Tìm đúng màn hình Máy ảo (tránh nhầm sang trang IP!)
> [!WARNING]
> Trong `rg-fitvision3d` có 2 tài nguyên tên gần giống nhau:
> - **`vm-fitvision3d-ip`** (Type: *Public IP address*) → **KHÔNG có nút Stop**.
> - **`vm-fitvision3d`** (Type: *Virtual machine*) → **MỚI CÓ nút Start / Restart / Stop**.

Cách mở đúng máy ảo:
1. Vào **Azure Portal** (`https://portal.azure.com`).
2. Ở ô tìm kiếm trên cùng, gõ **`vm-fitvision3d`** → bấm vào dòng có chữ nhỏ bên dưới là **`Virtual machine`** (biểu tượng màn hình máy tính). Hoặc bấm vào **Resource groups** → **`rg-fitvision3d`** → chọn **`vm-fitvision3d`** (Type = *Virtual machine*).
3. Ở menu bên trái, đảm bảo đang đứng tại mục **`Overview`**. Thanh công cụ ngang trên cùng sẽ có: **Connect | Start | Restart | Stop** *(nếu màn hình nhỏ bị ẩn bớt, bấm dấu **`...`** ở cuối thanh công cụ để thấy nút **Stop**)*.

### 2. Khi KHÔNG DÙNG NỮA (Tắt hẳn về `$0/giờ`)
1. Ở cửa sổ terminal đang chạy `./cloudflared tunnel ...`: nhấn **`Ctrl + C`** để đóng tunnel.
2. Trên Azure Portal tại màn hình **`Overview`** của **`vm-fitvision3d`**: bấm **Stop** → **Yes / OK**.
3. Đợi ~1 phút rồi bấm **Refresh** trên trang Overview, nhìn mục **Status** hiện rõ **`Stopped (deallocated)`** là xong.
4. ⚠️ *Tuyệt đối không tắt bằng lệnh `sudo shutdown` trong Ubuntu vì máy chỉ tắt OS chứ Azure vẫn tính tiền giữ RAM!*
5. *(Dữ liệu PostgreSQL và 800 MB model AI nằm trên ổ cứng `64 GiB`, nên tắt đi hoàn toàn không bị mất.)*

### 3. Khi MUỐN BẬT LẠI WEB (Trước khi test / thuyết trình ~5 phút)
1. Vào lại **`vm-fitvision3d`** → bấm **Start** → đợi ~1–2 phút cho *Status* thành **`Running`**.
2. Kiểm tra mục **Public IP address** trên màn hình *Overview* xem có đổi IP mới không (Azure thường đổi IP sau khi `deallocated`).
3. Mở **Windows Terminal / PowerShell**, SSH vào VM bằng IP hiện tại:
   ```powershell
   ssh -i "$HOME\Downloads\vm-fitvision3d_key.pem" azureuser@<IP_PUBLIC_HIEN_TAI>
   ```
4. Vì `docker-compose.yml` đã đặt `restart: unless-stopped`, toàn bộ 7 container tự bật lại theo VM. Bạn kiểm tra nhanh:
   ```bash
   cd ~/C1SE.12-FitVision3D
   docker compose -f infra/docker-compose.yml ps
   ```
5. Bật lại HTTPS Tunnel miễn phí:
   ```bash
   ./cloudflared tunnel --url http://localhost:80
   ```
   - Cloudflare in ra link mới dạng `https://xxxx.trycloudflare.com`.
   - Nếu cần đăng nhập/cookie & checkout ổn định với link mới, mở `infra/.env` sửa dòng `CLIENT_ORIGIN=https://xxxx.trycloudflare.com`, rồi chạy:
     ```bash
     docker compose -f infra/docker-compose.yml --env-file infra/.env up -d api-gateway auth-service commerce-service measurement-assistant-service
     ```
   - Nếu có dùng **Google Login**, cần thêm link mới vào *Authorized JavaScript origins* trên Google Cloud Console *(hoặc dùng tên miền `.me` miễn phí từ GitHub Student Pack + Cloudflare Zero Trust Tunnel để link không bao giờ đổi)*.

---

## Bước 7 — Chia Sẻ Cho Nhóm Tự Cập Nhật Code & Bật/Tắt VM (Không Cần Bạn Sửa Tay)

Không cần đưa mật khẩu tài khoản Azure/Microsoft cá nhân cho người khác. Có 3 cách phối hợp an toàn cho nhóm:

### Cách 1: Tự động Deploy bằng GitHub Actions (Khuyên dùng — Bạn cùng nhóm chỉ cần `git push`)
Repo đã có sẵn workflow [`.github/workflows/deploy-azure-vm.yml`](../.github/workflows/deploy-azure-vm.yml) và script [`scripts/vm-update.sh`](../scripts/vm-update.sh).
1. Bạn vào GitHub repo `le-van-thang/C1SE.12-FitVision3D` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, tạo 3 secrets:
   - `AZURE_VM_HOST`: IP Public hiện tại của `vm-fitvision3d` *(cần cập nhật lại secret này nếu IP VM đổi sau khi Stop/Start; hoặc dùng static IP / DNS)*.
   - `AZURE_VM_USER`: `azureuser`
   - `AZURE_VM_SSH_KEY`: toàn bộ nội dung file `.pem` (`vm-fitvision3d_key.pem`).
2. Từ đó, mỗi khi bất kỳ thành viên nào push code lên nhánh `refactor/microservices-architecture` (hoặc bấm nút **Run workflow** trong tab **Actions** trên GitHub), GitHub sẽ tự SSH vào VM chạy `bash scripts/vm-update.sh` để pull code và rebuild tự động.

### Cách 2: Thêm SSH Key cho bạn cùng nhóm chạy 1 lệnh trên VM
1. Bảo bạn cùng nhóm gửi file public key trên máy họ (nội dung `cat ~/.ssh/id_ed25519.pub` hoặc tạo mới bằng `ssh-keygen`).
2. Bạn SSH vào VM và nối key đó vào danh sách được phép truy cập:
   ```bash
   echo "ssh-ed25519 AAAA...ten-key-cua-ban..." >> ~/.ssh/authorized_keys
   ```
3. Khi code xong và push lên GitHub, bạn của bạn tự SSH vào VM và chỉ cần gõ đúng **1 lệnh**:
   ```bash
   cd ~/C1SE.12-FitVision3D && bash scripts/vm-update.sh
   ```
   *(Hoặc rebuild riêng 1–2 service cho nhanh, ví dụ: `bash scripts/vm-update.sh web commerce-service`.)*

### Cách 3: Cho đồng đội tự bấm Start/Stop VM mà không thấy tài khoản `$100`
1. Vào **Azure Portal** → **Resource groups** → **`rg-fitvision3d`** → menu trái chọn **Access control (IAM)**.
2. Bấm **+ Add** → **Add role assignment** → chọn role **`Virtual Machine Contributor`** → **Next** → **+ Select members** → nhập email Microsoft của đồng đội → **Review + assign**.
3. Đồng đội chỉ bật/tắt được đúng VM trong `rg-fitvision3d`, hoàn toàn không xem được ví `$100` hay tài khoản cá nhân của bạn.

---

## Bước 8 — Bản Đồ Model AI SMPLer-X vs Các File Công Thức Trong Dự Án

Để tránh nhầm lẫn khi nhóm hỏi *"đang chạy Model AI thật hay công thức tính tay?"*:

| Thành phần | Đang chạy lúc quét 3D? | Vị trí file | Vai trò thực tế |
| :--- | :--- | :--- | :--- |
| **Detector người (Faster R-CNN)** | ✅ **Đang chạy** | `services/ai-worker/run_measurement.py` | Phát hiện khung người toàn thân trong ảnh |
| **Model AI SMPLer-X S32 (ViTPose)** | ✅ **Đang chạy** | `services/ai-worker/app.py`, `run_measurement.py`, `main/SMPLer_X.py` | Suy luận vector hình thể 3D `betas` từ ảnh thật |
| **Đo cắt lát lưới 3D SMPL-X (10.475 đỉnh)** | ✅ **Đang chạy** | `run_measurement.py` (`compute_measurements`), `data/SHAPY/.../body_measurements.py` | Tối ưu `Adam 70 bước` + cắt mặt phẳng lưới 3D lấy 13 số đo ISO 8559 |
| **Công thức gợi ý Size Áo/Quần** | ✅ **Đang chạy** | `services/ai-worker/garment_sizing.py`, `apps/web/src/utils/garmentSizeCalculator.ts` | Quy đổi 13 số đo cm thành size S/M/L/XL (Á/US/EU/UK) |
| **Công thức 2D cũ (Ramanujan / Volume Penalty)** | ❌ **Không còn dùng** | `apps/web/src/features/anthropometry/calculator.ts`, `apps/web/src/core/biometrics/ramanujanEllipse.ts` | Code 2D cũ trước khi nâng cấp lên SMPLer-X; không còn được import trong luồng quét |


