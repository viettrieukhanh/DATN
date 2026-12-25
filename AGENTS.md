# AGENTS.md — WebGIS Thái Nguyên (Địa danh 1:25.000 & Lớp phủ Rừng)

## 1. Tổng quan Dự án
- **Mục tiêu:** Hệ thống WebGIS tra cứu thông tin địa lý (địa danh 1:25.000), phân tích địa hình DEM và giám sát biến động lớp phủ rừng tỉnh Thái Nguyên (`ma_tinh = '19'`, 92 xã/phường sau sáp nhập, chuỗi Sentinel-2 `2019–2025`).
- **Tài liệu định hướng:** [KE_HOACH_PHAT_TRIEN_HE_THONG.md](KE_HOACH_PHAT_TRIEN_HE_THONG.md), [README.md](README.md), sơ đồ trong `BaoCao/diagrams/`.
- **CSDL:** PostgreSQL / PostGIS tên mặc định `DATN_TN` (lược đồ nền tại `server/scripts/database/schema_v3.sql`, hệ quy chiếu chuẩn `EPSG:4326`).

## 2. Cấu trúc Thư mục
- `server/` — Backend `Node.js / Express 5` (CommonJS, cổng `3001`):
  - `server.js`: entrypoint, mount static `/admin` và `/tiles`, rate-limiter, central error handler.
  - `config/db.js`: PostgreSQL Pool (đọc `server/.env`, bắt buộc có `DB_PASSWORD` và `ADMIN_SECRET_KEY`).
  - `middlewares/`: `auth.js` (4 vai trò qua `x-user-role`), `security.js` (CORS whitelist + Ngrok same-host, timing-safe admin key, rate limit).
  - `routes/` & `services/`: `communes`, `places`, `terrain`, `forest`, `proposals`, `system`, `geoJsonCache`.
  - `scripts/database/` & `scripts/preprocess/`: script SQL & tiền xử lý GIS/raster.
  - `tests/unit.test.js`: unit test bằng `node:test`.
- `map/` — Frontend `React 18 + TypeScript + Vite 8 + Tailwind CSS + Zustand + MapLibre GL JS` (cổng `5173`):
  - Proxy `/api`, `/admin`, `/tiles` sang `http://localhost:3001` trong `vite.config.ts`.
  - `src/store/useAppStore.ts`: state phân hệ (`places | forest | terrain`), vai trò, lớp bản đồ, danh sách 92 xã.
  - `src/components/map/MainMap.tsx`: bản đồ nền MapLibre (giữ `gl=VN&hl=vi`).
- `admin/index.html` — Phân hệ quản trị tĩnh phục vụ tại `/admin` (kiểm duyệt đề xuất, theo dõi 8 bảng PostGIS).
- `tiles/` — Static tiles (`terrain/`, `slope/`, `elevation_bands/`, `forest/`) phục vụ tại `/tiles/*`.
- `DuLieuTongHop/` — Dữ liệu đầu vào gốc (ranh giới `DPDVHC2Cap.shp`, `DEM15_19_ThaiNguyen.tif`, `DEM30_19_ThaiNguyen.tif`, `PhuRung/2017..2025.tif`, `DATA/XuLyData/XuLyData.gdb`).

## 3. Lệnh Chạy & Kiểm Chứng
- **Khởi chạy / Dừng / Chia sẻ trên Windows:** `CHAY_DU_AN.bat` (FE `5173` + BE `3001`, watch mode), `DUNG_DU_AN.bat`, `CHIA_SE.bat` (Production / Cloudflare / Ngrok).
- **Test Backend:** `npm --prefix server test` (`node --test tests/unit.test.js`).
- **Lint Frontend:** `npm --prefix map run lint` (`oxlint`).
- **Build & Typecheck Frontend:** `npm --prefix map run build` (`tsc -b && vite build`).
- **Chạy thủ công từng phần:** `node server/server.js` và `npm --prefix map run dev`.

## 4. Quy ước Kỹ thuật & Ràng buộc Bắt buộc
1. **Tách biệt dữ liệu gốc và đề xuất:** Tuyệt đối không cho thao tác địa chính ghi đè trực tiếp `dia_danh_diem` / `dia_danh_tuyen`; chỉnh sửa đi qua `de_xuat_hieu_chinh_diem` / `de_xuat_tuyen` chờ `quan_tri` duyệt.
2. **Phân quyền & Bảo mật:**
   - 4 vai trò: `dia_chinh`, `kiem_lam`, `quan_tri`, `giao_vien` (mặc định chỉ xem `giao_vien`).
   - Vai trò `quan_tri` bắt buộc có header `x-admin-key` khớp `ADMIN_SECRET_KEY`. Không hardcode secret hay đọc/commit `.env`.
3. **Chuẩn không gian & Thống kê:**
   - Dùng thống nhất **1 bộ ranh giới 92 xã/phường (`xa.ma_xa`)** cho toàn bộ chuỗi lớp phủ rừng `2019–2025` để tránh nhảy số ảo.
   - Mọi bảng hình học dùng `EPSG:4326` và index `GiST`.
   - API với bảng chưa nạp dữ liệu trả mẫu `buildPendingDataResponse(...)` (`ready: false`) qua `tableExists()`, không quăng lỗi 500.
4. **Cảnh báo Code Cũ (Legacy `thainguyen_ttdn`):**
   - `server/scripts/database/extract_terrain.py` và `update_terrain_db.js` vẫn tham chiếu file DEM/Slope cũ và `apply_formulas.js` đã gỡ bỏ; cần viết lại theo `schema_v3` và `DEM15_19_ThaiNguyen.tif` trước khi chạy. (`CAP_NHAT_DIA_HINH.bat` đã được lưu trữ vào `.backup/bat_20261223/`.)
   - Repo đã gắn GitHub (`origin/main`); vẫn nên sao lưu vào `.backup/` trước thao tác dọn/ghi đè lớn ngoài luồng Git.
5. **Cập nhật `README.md` khi commit:** Trước mỗi lần commit/push lên GitHub, thêm 1 dòng tiếng Việt ngắn gọn (định dạng `- **YYYY-MM-DD** — <tóm tắt>`) lên đầu mục `## Cập nhật mới nhất` trong `README.md` và giữ tối đa **10 mốc mới nhất** (không tạo commit bot riêng).
