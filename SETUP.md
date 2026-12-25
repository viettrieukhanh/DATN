# SETUP.md — Hướng dẫn Cài đặt & Bàn giao sang Máy khác

Tài liệu này viết ngắn gọn để **người dùng hoặc AI Agent** có thể dựng lại toàn bộ hệ thống **WebGIS Thái Nguyên (Địa danh 1:25.000, Đường đồng mức MVT, Địa hình DEM & Lớp phủ Rừng)** trên máy Windows mới.

---

## 1. Yêu cầu môi trường
- **OS:** Windows 10/11 (PowerShell 5.1+)
- **Node.js:** `>= 20` (khuyến nghị `20` hoặc `22/24 LTS`)
- **PostgreSQL + PostGIS:** PostgreSQL `16–18` kèm extension `postgis` (bật sẵn `shp2pgsql` và `psql` trong `bin/`)
- **Python (tùy chọn, chỉ cần nếu chạy tiền xử lý GIS/tiles lại):** Python `>= 3.10` với `pyogrio`, `pyproj`, `shapely`, `rasterio`, `numpy`, `pillow`

---

## 2. Thành phần phải chép riêng (không nằm trong Git)
Vì vượt giới hạn `100 MB` của GitHub, các thư mục dưới đây đã được loại trong `.gitignore`. Khi chuyển sang máy mới, **chép tay / qua Google Drive / OneDrive** vào đúng vị trí:

1. **`tiles/`** (`~325 MB`) — bắt buộc để chạy 3D DEM, đai cao, độ dốc và lớp phủ rừng:
   - `tiles/terrain/` (`z7–z14`, `3.651` file PNG)
   - `tiles/terrain_classes_grid.bin` + `tiles/terrain_classes_meta.json`
   - `tiles/forest_grid_2017_2025.bin` + `tiles/forest_grid_meta.json`
   - `tiles/forest_zones/` (`*.geojson.gz` + `summary.json`)
   - `tiles/metadata.json`
2. **`DuLieuTongHop/`** (`~3,88 GB`) — dữ liệu gốc (chỉ cần nếu muốn nạp lại DB hoặc sinh lại tiles):
   - `DuLieuTongHop/DATA/XuLyData/Raster/CaoDo_ThaiNguyen.shp` (`+ .dbf, .shx, .prj`)
   - `DuLieuTongHop/DATA/CSDL/xuLy_*.geojson` (7 lớp địa danh đã chuẩn hóa `EPSG:4326`)
   - `DuLieuTongHop/ThaiNguyen_RanhGioi/ThaiNguyenPhuongXa/DPDVHC2Cap.shp`
   - `DEM_ThaiNguyen.tif`, `Slope_ThaiNguyen.tif`, `Aspect_ThaiNguyen.tif` (cho API `/api/terrain/elevation`)
3. **Bản sao lưu CSDL PostgreSQL (`DATN_TN.dump` hoặc `.sql`)** — **cách nhanh nhất** để giữ nguyên cả `16` bảng (`tinh`, `xa`, 7 bảng địa danh, `duong_dong_muc`, `de_xuat_*`, `nguoi_dung`, `lo_cap_nhat_geojson`).
   - Xuất từ máy cũ:
     ```powershell
     & "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" -U postgres -d DATN_TN -Fc -f D:\DATN_TN.dump
     ```
   - Khôi phục trên máy mới:
     ```powershell
     & "C:\Program Files\PostgreSQL\<VER>\bin\createdb.exe" -U postgres DATN_TN
     & "C:\Program Files\PostgreSQL\<VER>\bin\pg_restore.exe" -U postgres -d DATN_TN --no-owner D:\DATN_TN.dump
     ```

---

## 3. Các bước cài đặt cho Agent trên máy mới

### Bước 1 — Cài đặt dependencies
```powershell
npm --prefix server install
npm --prefix map install
```

### Bước 2 — Tạo file môi trường (không commit `.env`)
1. Sao chép `server/.env.example` → **`server/.env`**, điền đúng:
   - `DB_USER`, `DB_PASSWORD`, `DB_HOST=localhost`, `DB_PORT=5432`, `DB_NAME=DATN_TN`
   - `PORT=3001`
   - `ADMIN_SECRET_KEY=<chuỗi bí mật ngẫu nhiên mạnh>`
   - `ALLOWED_ORIGINS=http://localhost:5173,http://localhost:3001`
2. Sao chép `map/.env.example` → **`map/.env`**, điền:
   - `VITE_MAP4D_API_KEY=<key Map4D riêng nếu muốn dùng nền Map4D>` *(bỏ trống thì nút Map4D tự mờ, không lỗi)*

### Bước 3 — Khởi tạo CSDL (chỉ làm nếu KHÔNG restore từ `DATN_TN.dump`)
1. Tạo database `DATN_TN` và chạy các lược đồ theo thứ tự:
   - `server/scripts/database/schema_v3.sql` (`tinh`, `xa`)
   - `server/scripts/database/schema_proposals.sql` (`de_xuat_hieu_chinh_diem`, `de_xuat_tuyen`)
   - `server/scripts/database/schema_auth.sql` (`nguoi_dung`, `lo_cap_nhat_geojson`)
2. Nạp `tinh`, `xa` (`92` xã `EPSG:4326`) và 7 bảng địa danh (`dan_cu`, `hanh_chinh`, `kx_diem`, `sv_diem`, `tv_diem`, `kx_tuyen`, `tv_tuyen`, `SRID=4326`, `GiST`, `FK -> xa(ma_xa)`).
3. Nạp đường đồng mức (`47.191` dòng, `EPSG:3857 → EPSG:4326`):
   - Kiểm tra đường dẫn `SHP2PGSQL` và `PSQL` trong `server/scripts/database/load_contours.js` khớp phiên bản PostgreSQL trên máy mới.
   - Chạy: `node server/scripts/database/load_contours.js`
4. Khởi tạo 4 tài khoản nội bộ (`admin`, `bientap`, `diachinh`, `kiemlam`):
   ```powershell
   node server/scripts/database/seed_users.js
   ```
   *(Lưu lại mật khẩu tạm in ra màn hình, đổi lại ngay trong `/admin` sau khi đăng nhập.)*

### Bước 4 — Kiểm chứng trước khi bàn giao
```powershell
npm --prefix server test
npm --prefix map run lint
npm --prefix map run build
```
Kỳ vọng: Backend test `11/11` pass, Frontend lint `0 warnings, 0 errors`, build pass.

### Bước 5 — Khởi chạy hệ thống
- Chạy `CHAY_DU_AN.bat` (mở Backend `:3001` và Frontend `:5173`), dừng bằng `DUNG_DU_AN.bat`.
- Kiểm tra nhanh:
  - `GET http://localhost:3001/health` → `{"status":"ok","database":"connected"}`
  - `GET http://localhost:3001/api/system/data-status` → đủ `16` bảng (`14`+ bảng `ready: true`)
  - Bản đồ WebGIS: `http://localhost:5173`
  - Cổng Xử lý GIS & Quản trị: `http://localhost:5173/admin` (hoặc `:3001/admin`)

---

## 4. Lưu ý kỹ thuật quan trọng (tránh vấp)
- **Không** chạy các script legacy `extract_terrain.py`, `update_terrain_db.js` (đã cũ, xem `AGENTS.md`). File `CAP_NHAT_DIA_HINH.bat` cũ đã được dọn sang `.backup/bat_20261223/`.
- **Xung đột `PROJ_LIB` trên Windows:** không xóa biến `PROJ_LIB` hệ thống của PostgreSQL; nếu mở QGIS cần set tạm trong file `.bat`.
- **Bảo mật & Vector Tiles:** bản đồ công khai dùng **MVT `.pbf`** (`/tiles/communes/*`, `/tiles/places/:table/*`, `/tiles/contours/*`); các endpoint `.geojson` thô và `/api/places/feature/:table/:id` đã khóa sau đăng nhập.
- **MapLibre `v3.6.2`:** luôn giữ URL tuyệt đối (`absApiUrl`) cho các `<Source>` tile khi chạy qua LAN/Ngrok; không bọc `<Layer>` bằng Fragment `<>...</>` bên trong `<Source>`.
- **Chỉ có quyền `dia_chinh` sửa dữ liệu qua đề xuất**, không ghi thẳng 7 bảng gốc; chỉ `quan_tri` phê duyệt lô `.geojson` (hoặc cập nhật trực tiếp) trong `/admin`.
- **Chuyển bộ plugin & skill AI Agent sang máy mới:** xem [SKILLS.md](SKILLS.md) để chép plugin `critical-thinking-partner` + 3 skill cục bộ trong `skills/` và cài lại các plugin GitHub/Marketplace đang dùng.
