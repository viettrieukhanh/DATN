# WORKLOG — WebGIS Thái Nguyên

## Trạng thái hiện tại (2026-12-28)
- **CSDL:** PostgreSQL / PostGIS tên **`DATN_TN`** (hệ quy chiếu chuẩn `EPSG:4326`, lược đồ nền + `schema_proposals.sql` + `schema_auth.sql` + `migrate_proposal_user_fk.sql` + `migrate_audit_v4.sql`).
- **Trạng thái bảng live trong `DATN_TN` (`17` bảng):**
  - Hành chính: `tinh` (`1`), `xa` (`92` xã/phường sau sáp nhập, `8.375,27 km²`).
  - 7 bảng địa danh 1:25.000 (`SRID=4326`, `GiST`): `dan_cu` (`3.510`), `hanh_chinh` (`82`), `kx_diem` (`658`), `sv_diem` (`794`), `tv_diem` (`67`), `kx_tuyen` (`200`), `tv_tuyen` (`758`).
  - Địa hình & Lớp phủ rừng (đã nạp qua `server/scripts/database/load_stats.js`, hiệu chỉnh `cos²lat`):
    - `duong_dong_muc` (`47.191`, hỗ trợ hoán đổi nguyên tử qua `load_contours.js`).
    - `dia_hinh` (`92` xã: `do_cao_min/max/tb`, `do_doc_tb`, `pct_doc_15`, `pct_doc_cao` `>25°`, `phan_bo_dai_cao`, `phan_bo_do_doc`, `phan_bo_huong_suon`, `so_pixel`, `dt_tinh_ha`). Tổng lưới 15 m = `8.415,30 km²` (lệch `0,48%`).
    - `lop_phu_rung_nam` (`828` dòng = `92` xã × `9` năm `2017–2025`: `dt_rung_ha`, `ty_le_rung_pct`, `dt_mat_rung_ha`, `dt_tang_rung_ha`, `dt_mat_doc_cao_ha` `>=25°`, `phan_bo_theo_dai_cao`, `phan_bo_theo_do_doc`). Khớp `summary.json` `2024→2025` (`loss=18.541,5 ha`, `gain=17.594,5 vs 17.594,6 ha`).
  - Vận hành & phân quyền: `nguoi_dung` (`9`), `de_xuat_hieu_chinh_diem` (`1`), `de_xuat_tuyen` (`0`), `lich_su_de_xuat` (`7`, có cột `lng`, `lat` & FK `nguoi_gui_id`), `lo_cap_nhat_geojson` (`1`).
- **Backend (`server/` — Express 5, Node.js CommonJS, cổng `3001`):**
  - **Xác thực & Phiên đơn WebSocket:** RBAC 6 vai trò (`dia_chinh`, `bien_tap`, `quan_ly`, `kiem_lam`, `quan_tri`, `giao_vien`), `scrypt` bất đồng bộ (tối đa 128 ký tự), khóa `x-admin-key` chỉ cho loopback, WebSocket `/ws/session` (`sessionWs.js`, `maxPayload: 4096`) thay thế SSE để cảnh báo ngắt phiên tức thì không gây nghẽn 6 kết nối HTTP/1.1.
  - **Quản trị người dùng (`/admin`):** Sửa tên/vai trò/trạng thái (`PATCH /api/admin/users/:id`) kèm đồng bộ `nguoi_gui` theo `nguoi_gui_id`; xóa tài khoản (`DELETE /api/admin/users/:id`) kèm lưu trữ đề xuất sang `lich_su_de_xuat`; luôn giữ tối thiểu 1 `quan_tri` đang hoạt động.
  - **Đề xuất & Duyệt lô GeoJSON 2 cấp:** `POST /api/proposals/*` dùng `pg_try_advisory_xact_lock_shared`; `applyGeoJsonImport` nạp lô 500 dòng/lệnh `INSERT` + 1 bulk `UPDATE maxa` + `ST_Force2D`; `POST /api/admin/import/batches/:id/approve` chạy **1 transaction duy nhất** (`FOR UPDATE`, giữ nguyên `cho_xu_ly` gửi đồng thời, chỉ lưu trữ `da_xu_ly` và `dang_xu_ly` có `ngay_cap_nhat <= batch.ngay_tao` kèm tọa độ `lng/lat`).
  - **Xuất dữ liệu cho ArcGIS / QGIS:** `GET /api/proposals/export` hỗ trợ cả `format=geojson` và **`format=shp`** (`shpExportService.js` thuần Node.js tạo gói `.zip` gồm `.shp`, `.shx`, `.dbf` UTF-8, `.prj` ESRI WKT, `.cpg` cho cả 5 hệ VN-2000 & WGS-84).
  - **Hiệu năng & Bộ nhớ:** Cache `tableExists` bằng `WeakMap` (TTL 60s), LRU cache cho vector/raster tiles, nạp lưới rừng bất đồng bộ zero-copy `Uint16Array`, stream gunzip `/api/forest/zones`, cache `/api/system/data-status` (45s, ẩn thông tin nội bộ với non-admin), sửa winding đa giác RFC 7946 trong `traceComponentRings`.
  - **Dọn gọn Windows:** Đã gỡ phần deploy điện thoại (`DIEN_THOAI.bat`) và bot Telegram (`monitor_bot.js`), giữ nguyên mục **Giám sát Server trực tiếp** trên `/admin`.
  - **Cập nhật 2026-12-28:**
    - `server/server.js`: thêm cache tĩnh riêng `/tiles/terrain` (`maxAge: '7d', immutable: true`).
    - `server/routes/forest.js`, `server/services/forestService.js`: đổi default `fromYear` từ `2019` → `2017`.
    - `server/scripts/database/load_stats.js` & `server/scripts/preprocess/HUONG_DAN_ARCGIS.md`: script nạp tự động + hướng dẫn đối chiếu trên ArcGIS Pro.
- **Frontend (`map/` — React 18 + TS + Vite 8 + `react-map-gl 8.2.0` + `maplibre-gl 5.24.2`) & Portal (`admin/`):**
  - Tách JS khỏi `admin/index.html` sang `admin/admin.js`, build CSS offline sang `admin/admin.css` (bỏ Tailwind Play CDN), nâng cấp toàn bộ popup xác nhận sang `#app-dialog-modal`, STT tuần tự, nút **Xuất dữ liệu** (`Tải SHP (.zip)` / `Tải GeoJSON`).
  - `MainMap.tsx`: nâng `react-map-gl@^8.2.0` + `maplibre-gl@^5.24.2` (+ `@types/geojson`, `"types": ["vite/client", "geojson"]` trong `tsconfig.app.json`) để xử lý tận gốc lệch `elevation`/`recalculateZoom` khi zoom 3D; cập nhật badge `Z` qua DOM ref (chỉ gọi `setMapZoom` ở `onZoomEnd`); chỉ gọi `syncMapBounds` khi `proposalMode === 'reshape_line'`; tách riêng 2 source `terrain-dem` (3D) và `terrain-hillshade-src` (Đổ bóng); `maxPitch: 68`; đổi `commune-labels-layer` lên `beforeId="place-labels-top-anchor"`.
  - `PlacesSidebar.tsx`: thêm `[&>*]:shrink-0` trên `<aside>` để không ép lùn/cắt thẻ xã khi zoom `< 8.5` hoặc mở lớp đề xuất.
  - `ForestSidebar.tsx`, `KE_HOACH_PHAT_TRIEN_HE_THONG.md`, `AGENTS.md`, `server/scripts/preprocess/README.md`: đồng bộ mốc `2017–2025`.
- **Kiểm chứng gần nhất — Đạt:**
  - `npm.cmd --prefix server test`: **`29/29`** pass (`0` fail, `1172.86 ms`).
  - `node server/scripts/database/load_stats.js`: nạp `92` dòng `dia_hinh` + `828` dòng `lop_phu_rung_nam` (`7.1s`).
  - `npm.cmd --prefix map run lint`: `0 warnings, 0 errors`.
  - `npm.cmd --prefix map run build`: pass (`3.25s`, đã build `map/dist`).
  - *(Chưa commit các thay đổi phiên 2026-12-25/28 trong working tree; lưu ý kiểm tra live trình duyệt sau `CAP_NHAT_SERVER.bat`.)*

## Decisions & Lưu ý kỹ thuật
- [2026-12-18] Giữ nguyên cao độ `DEM_ThaiNguyen.tif` gốc và độ phóng đại mặc định `1.0×`; tile `terrain` mức `z7–z14`.
- [2026-12-21] Giữ tách **7 bảng địa danh** riêng biệt để đối chiếu/xuất ngược 1–1 về QGIS/ArcGIS Pro.
- [2026-12-21] Xung đột `PROJ_LIB` trên Windows: giữ biến hệ thống của PostgreSQL, set tạm `PROJ_LIB`/`PROJ_DATA` trong `.bat` khi mở QGIS.
- [2026-12-25] Quy tắc lưu trữ khi duyệt lô GeoJSON: chỉ lưu trữ đề xuất đã tiếp thu trước thời điểm nộp lô (`dang_xu_ly` với `ngay_cap_nhat <= batch.ngay_tao` và `da_xu_ly`), giữ nguyên `cho_xu_ly` gửi đồng thời và lưu tọa độ `lng`/`lat` vào `lich_su_de_xuat` để Địa chính mở lại vị trí trên bản đồ.
- [2026-12-25] Chạy thuần Windows (đã bỏ `DIEN_THOAI.bat` & `monitor_bot.js`, sao lưu trong `.backup/cleanup_mobile_bot_20261225/`).

## Next
1. Thay 2 khung *"Đang chờ..."* trong `ForestSidebar.tsx` và `TerrainSidebar.tsx` bằng biểu đồ SVG + bảng thống kê thật từ `lop_phu_rung_nam` (`GET /api/forest/stats`) và `dia_hinh` (thêm API chi tiết `dia_hinh` theo `ma_xa` nếu cần `phan_bo_*` JSONB).
2. Cài đặt `getElevationProfile` trong `server/services/terrainService.js` (`POST /api/terrain/profile`) + UI vẽ mặt cắt địa hình dọc tuyến trên `TerrainSidebar.tsx` / `MainMap.tsx`.
3. Kiểm thử thực tế trên trình duyệt live (`CAP_NHAT_SERVER.bat` → `Ctrl+Shift+R`): zoom 3D liên tục trên `maplibre-gl 5.24.2`, thẻ xã `PlacesSidebar`, nhãn xã ven viền tỉnh, xuất **SHP (.zip)** trong ArcGIS Pro.
4. *(Tùy chọn)* Đối chiếu `dia_hinh` & `lop_phu_rung_nam` với ArcGIS Pro theo `server/scripts/preprocess/HUONG_DAN_ARCGIS.md`, rồi commit/push (nhớ cập nhật `README.md` mục **Cập nhật mới nhất**).
