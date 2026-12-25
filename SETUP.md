# SETUP.md — Cài đặt Dự án & AI Agent trên Máy Mới

Tài liệu hợp nhất từ A–Z để dựng lại toàn bộ **WebGIS Thái Nguyên** (địa danh 1:25.000, đường đồng mức MVT, địa hình DEM 3D, lớp phủ rừng 2017–2025, cổng `/xu-ly`, `/phe-duyet`, `/admin`) **cùng bộ plugin/skill Antigravity** trên máy Windows mới.

---

## 1. Yêu cầu môi trường
- **OS:** Windows 10/11 (PowerShell 5.1+)
- **Git:** `git` mới nhất
- **Node.js:** `>= 20` (khuyến nghị `20`, `22` hoặc `24 LTS`)
- **PostgreSQL + PostGIS:** PostgreSQL `16–18` kèm extension `postgis` (có sẵn `psql`, `pg_dump`, `pg_restore`, `shp2pgsql`)
- **Python (tùy chọn):** `>= 3.10` (`pyogrio`, `pyproj`, `shapely`, `rasterio`, `numpy`, `pillow`) — chỉ cần khi sinh lại raster/tiles

---

## 2. Tải mã nguồn & Chép dữ liệu ngoài Git

### Bước 2.1 — Clone mã nguồn
Khuyến nghị đặt đúng đường dẫn **`D:\DATN`** (một số script như `seed_users.js` đang trỏ đường dẫn này):
```powershell
git clone https://github.com/viettrieukhanh/DATN.git D:\DATN
cd D:\DATN
```

### Bước 2.2 — Chép tay 3 phần không nằm trong Git (Google Drive / OneDrive / USB)
1. **`tiles/`** (`~325 MB`) — bắt buộc để chạy 3D DEM, đai cao, độ dốc và lớp phủ rừng:
   - `tiles/terrain/` (`z7–z14`, `3.651` file PNG)
   - `tiles/terrain_classes_grid.bin` + `tiles/terrain_classes_meta.json`
   - `tiles/forest_grid_2017_2025.bin` + `tiles/forest_grid_meta.json`
   - `tiles/forest_zones/` (`*.geojson.gz` + `summary.json`)
   - `tiles/metadata.json`
2. **`DuLieuTongHop/`** (`~3,88 GB`) — dữ liệu gốc (chỉ cần nếu nạp lại DB hoặc đọc GeoTIFF độ cao):
   - `DEM_ThaiNguyen.tif`, `Slope_ThaiNguyen.tif`, `Aspect_ThaiNguyen.tif` (cho `/api/terrain/elevation`)
   - `DuLieuTongHop/DATA/XuLyData/Raster/CaoDo_ThaiNguyen.shp` (`+ .dbf, .shx, .prj`)
   - `DuLieuTongHop/DATA/CSDL/xuLy_*.geojson` (7 lớp địa danh `EPSG:4326`)
   - `DuLieuTongHop/ThaiNguyen_RanhGioi/ThaiNguyenPhuongXa/DPDVHC2Cap.shp`
3. **Bản sao lưu CSDL `DATN_TN.dump`** (cách nhanh nhất, giữ đủ **15 bảng** hoạt động):
   - Xuất trên máy cũ:
     ```powershell
     & "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" -U postgres -d DATN_TN -Fc -f D:\DATN_TN.dump
     ```
   - Khôi phục trên máy mới:
     ```powershell
     & "C:\Program Files\PostgreSQL\<VER>\bin\createdb.exe" -U postgres DATN_TN
     & "C:\Program Files\PostgreSQL\<VER>\bin\pg_restore.exe" -U postgres -d DATN_TN --no-owner D:\DATN_TN.dump
     ```

---

## 3. Cài đặt Dependencies & Biến môi trường

```powershell
npm --prefix server install
npm --prefix map install
```

1. Sao chép `server/.env.example` → **`server/.env`**, điền giá trị thực tế (không commit `.env`):
   - `DB_USER`, `DB_PASSWORD`, `DB_HOST=localhost`, `DB_PORT=5432`, `DB_NAME=DATN_TN`
   - `PORT=3001`
   - `ADMIN_SECRET_KEY=<chuỗi bí mật mạnh ngẫu nhiên>`
   - `ALLOWED_ORIGINS=http://localhost:5173,http://localhost:3001`
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` *(tùy chọn, dùng cho `server/scripts/monitor_bot.js`)*
2. Sao chép `map/.env.example` → **`map/.env`**, điền:
   - `VITE_MAP4D_API_KEY=<key Map4D riêng>` *(bỏ trống thì nút Map4D tự mờ, không lỗi)*

### Nếu KHÔNG khôi phục từ `DATN_TN.dump` (khởi tạo DB trắng)
1. Tạo database `DATN_TN` và chạy lược đồ theo thứ tự:
   - `server/scripts/database/schema_v3.sql` (`tinh`, `xa`)
   - `server/scripts/database/schema_proposals.sql` (`de_xuat_hieu_chinh_diem`, `de_xuat_tuyen`, `lich_su_de_xuat`)
   - `server/scripts/database/schema_auth.sql` (`nguoi_dung`, `lo_cap_nhat_geojson`)
2. Nạp `tinh`, `xa` (`92` xã `EPSG:4326`) và 7 bảng địa danh (`dan_cu`, `hanh_chinh`, `kx_diem`, `sv_diem`, `tv_diem`, `kx_tuyen`, `tv_tuyen`).
3. Nạp đường đồng mức (`47.191` dòng): kiểm tra đường dẫn `SHP2PGSQL`/`PSQL` trong `server/scripts/database/load_contours.js` khớp phiên bản PostgreSQL rồi chạy:
   ```powershell
   node server/scripts/database/load_contours.js
   ```
4. Tạo **5 tài khoản nội bộ** (`admin`, `quanly`, `bientap`, `diachinh`, `kiemlam`):
   ```powershell
   node server/scripts/database/seed_users.js
   ```
   *(Lưu mật khẩu tạm in ra màn hình, đổi ngay trong `/admin`. Nếu clone khác `D:\DATN`, sửa 2 đường dẫn tuyệt đối trong `seed_users.js` trước khi chạy.)*

---

## 4. Kiểm chứng & Khởi chạy

```powershell
npm --prefix server test
npm --prefix map run lint
npm --prefix map run build
```
Kỳ vọng: Backend **`23/23`** unit test pass, Frontend lint `0 warnings, 0 errors`, build pass.

- Khởi chạy dev (tự reload FE `:5173` + BE `:3001`): `CHAY_DU_AN.bat`
- Dừng hệ thống: `DUNG_DU_AN.bat`
- Chia sẻ Internet (Production / Cloudflare / Ngrok): `CHIA_SE.bat`
- Deploy máy chủ điện thoại RMX2032: `DIEN_THOAI.bat`
- Kiểm tra nhanh:
  - `http://localhost:3001/health` → `{"status":"ok","database":"connected"}`
  - `http://localhost:3001/api/system/data-status` → trạng thái các bảng `DATN_TN`
  - WebGIS chính: `http://localhost:5173`
  - Cổng nội bộ: `/xu-ly` (`bien_tap`), `/phe-duyet` (`quan_ly`), `/admin` (`quan_tri`)

---

## 5. Cài lại bộ Plugin & Skill AI Agent (Antigravity)

Chi tiết đầy đủ xem tại [SKILLS.md](SKILLS.md). Chạy nhanh 2 khối lệnh PowerShell tại `D:\DATN`:

### 5.1 — Chép plugin `critical` và 3 skill cục bộ (có sẵn trong repo)
```powershell
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.gemini\config\plugins", "$env:USERPROFILE\.gemini\config\skills" | Out-Null
Copy-Item -Recurse -Force ".\skills\plugins\critical-thinking-partner" "$env:USERPROFILE\.gemini\config\plugins\"
Copy-Item -Recurse -Force ".\skills\custom\*" "$env:USERPROFILE\.gemini\config\skills\"
```

### 5.2 — Clone 6 plugin GitHub đang hoạt động
```powershell
$p = "$env:USERPROFILE\.gemini\config\plugins"
git clone https://github.com/anthropics/skills.git "$p\anthropic-skills"
git clone https://github.com/tt-a1i/archify.git "$p\archify"
git clone https://github.com/colbymchenry/codegraph.git "$p\codegraph"
git clone https://github.com/cathrynlavery/diagram-design.git "$p\diagram-design"
git clone https://github.com/blader/humanizer.git "$p\humanizer"
git clone https://github.com/dietrichgebert/ponytail.git "$p\ponytail"
```

### 5.3 — Bật 8 plugin từ Antigravity Plugins Manager
`cloudflare`, `context7`, `chrome-devtools-plugin`, `data-agent-kit-plugin`, `figma`, `superpowers`, `tavily`, `demolab` *(đăng nhập lại tài khoản MCP nếu dùng)*.

*(Lưu ý: không chép bản sao `critical-thinking-partner` vào `.agents/` để tránh nạp trùng rule toàn cục.)*

---

## 6. Lưu ý kỹ thuật tránh vấp
- **Không chạy** script legacy `extract_terrain.py`, `update_terrain_db.js` (xem `AGENTS.md`).
- **Xung đột `PROJ_LIB` trên Windows:** không xóa biến hệ thống của PostgreSQL; nếu mở QGIS hãy set tạm `PROJ_LIB`/`PROJ_DATA` trong `.bat`.
- **Phân quyền 6 vai trò & khóa phiên đơn:** không có đăng ký công khai; `quan_tri` và `quan_ly` khóa cứng 1 phiên (30 phút không hoạt động); 4 vai trò còn lại xác nhận đổi thiết bị (10 phút).
- **Quy trình dữ liệu gốc:** `dia_chinh` chỉ gửi đề xuất → `bien_tap` tiếp thu/xuất VN-2000 (`EPSG:3405`) & nộp lô → chỉ `quan_ly` duyệt ghi đè 7 bảng gốc (tự lưu `_backup_<table>`, xóa file staging, chuyển sang `lich_su_de_xuat`).
- **Sơ đồ hệ thống mới nhất:** `BaoCao/diagrams/` (`usecase-he-thong`, `erd-csdl-postgis`, `luong-xu-ly-du-lieu`).
