# WORKLOG — WebGIS Thái Nguyên

## Trạng thái hiện tại (2026-12-25)
- **CSDL:** PostgreSQL / PostGIS tên **`DATN_TN`** (hệ quy chiếu chuẩn `EPSG:4326`, lược đồ nền + `schema_proposals.sql` + `schema_auth.sql` + `migrate_proposal_user_fk.sql` + `migrate_audit_v4.sql`).
- **Trạng thái bảng live trong `DATN_TN` (`15` bảng):**
  - Hành chính: `tinh` (`1`), `xa` (`92` xã/phường sau sáp nhập).
  - 7 bảng địa danh 1:25.000 (`SRID=4326`, `GiST`): `dan_cu` (`3.510`), `hanh_chinh` (`82`), `kx_diem` (`658`), `sv_diem` (`794`), `tv_diem` (`67`), `kx_tuyen` (`200`), `tv_tuyen` (`758`).
  - Địa hình: `duong_dong_muc` (`47.191`, hỗ trợ hoán đổi nguyên tử qua `load_contours.js`).
  - Vận hành & phân quyền: `nguoi_dung` (`9`), `de_xuat_hieu_chinh_diem` (`1`), `de_xuat_tuyen` (`0`), `lich_su_de_xuat` (`7`, có cột `lng`, `lat` & FK `nguoi_gui_id`), `lo_cap_nhat_geojson` (`1`).
  - Chưa tạo bảng thống kê tổng hợp xã: `dia_hinh`, `lop_phu_rung_nam` (API tự trả `ready: false` an toàn).
- **Backend (`server/` — Express 5, Node.js CommonJS, cổng `3001`):**
  - **Xác thực & Phiên đơn WebSocket:** RBAC 6 vai trò (`dia_chinh`, `bien_tap`, `quan_ly`, `kiem_lam`, `quan_tri`, `giao_vien`), `scrypt` bất đồng bộ (tối đa 128 ký tự), khóa `x-admin-key` chỉ cho loopback, WebSocket `/ws/session` (`sessionWs.js`, `maxPayload: 4096`) thay thế SSE để cảnh báo ngắt phiên tức thì không gây nghẽn 6 kết nối HTTP/1.1.
  - **Quản trị người dùng (`/admin`):** Sửa tên/vai trò/trạng thái (`PATCH /api/admin/users/:id`) kèm đồng bộ `nguoi_gui` theo `nguoi_gui_id`; xóa tài khoản (`DELETE /api/admin/users/:id`) kèm lưu trữ đề xuất sang `lich_su_de_xuat`; luôn giữ tối thiểu 1 `quan_tri` đang hoạt động.
  - **Đề xuất & Duyệt lô GeoJSON 2 cấp:** `POST /api/proposals/*` dùng `pg_try_advisory_xact_lock_shared`; `applyGeoJsonImport` nạp lô 500 dòng/lệnh `INSERT` + 1 bulk `UPDATE maxa` + `ST_Force2D`; `POST /api/admin/import/batches/:id/approve` chạy **1 transaction duy nhất** (`FOR UPDATE`, giữ nguyên `cho_xu_ly` gửi đồng thời, chỉ lưu trữ `da_xu_ly` và `dang_xu_ly` có `ngay_cap_nhat <= batch.ngay_tao` kèm tọa độ `lng/lat`).
  - **Xuất dữ liệu cho ArcGIS / QGIS:** `GET /api/proposals/export` hỗ trợ cả `format=geojson` và **`format=shp`** (`shpExportService.js` thuần Node.js tạo gói `.zip` gồm `.shp`, `.shx`, `.dbf` UTF-8, `.prj` ESRI WKT, `.cpg` cho cả 5 hệ VN-2000 & WGS-84).
  - **Hiệu năng & Bộ nhớ:** Cache `tableExists` bằng `WeakMap` (TTL 60s), LRU cache cho vector/raster tiles, nạp lưới rừng bất đồng bộ zero-copy `Uint16Array`, stream gunzip `/api/forest/zones`, cache `/api/system/data-status` (45s, ẩn thông tin nội bộ với non-admin), sửa winding đa giác RFC 7946 trong `traceComponentRings`.
  - **Dọn gọn Windows:** Đã gỡ phần deploy điện thoại (`DIEN_THOAI.bat`) và bot Telegram (`monitor_bot.js`), giữ nguyên mục **Giám sát Server trực tiếp** trên `/admin`.
- **Frontend (`map/` — React 18 + TS + Vite 8 + MapLibre GL JS) & Portal (`admin/`):**
  - Tách JS khỏi `admin/index.html` sang `admin/admin.js`, build CSS offline sang `admin/admin.css` (bỏ Tailwind Play CDN), nâng cấp toàn bộ popup xác nhận sang `#app-dialog-modal`, STT tuần tự, nút **Xuất dữ liệu** (`Tải SHP (.zip)` / `Tải GeoJSON`).
  - `MainMap.tsx`: dùng chung 1 nguồn `terrain-dem` cho 3D Terrain và Hillshade (`hillshade-top-anchor` dưới raster phủ), `rAF` throttle `handleMouseMove`, tách `ReshapeMarkers.tsx` (`React.memo` + `rAF`), nhảy tới tọa độ lịch sử từ `PlacesSidebar`, gỡ `recharts` & `ChartCard.tsx`.
- **Kiểm chứng gần nhất — Đạt:**
  - `npm --prefix server test`: **`30/30`** pass (`0` fail, `1107.81 ms`).
  - `node --check admin/admin.js`: exit `0`; `admin/admin.css` (`18.768` bytes, build offline sạch).
  - `npm --prefix map run lint`: `0 warnings, 0 errors`.
  - `npm --prefix map run build`: pass (`1.59s`).

## Decisions & Lưu ý kỹ thuật
- [2026-12-18] Giữ nguyên cao độ `DEM_ThaiNguyen.tif` gốc và độ phóng đại mặc định `1.0×`; tile `terrain` mức `z7–z14`.
- [2026-12-21] Giữ tách **7 bảng địa danh** riêng biệt để đối chiếu/xuất ngược 1–1 về QGIS/ArcGIS Pro.
- [2026-12-21] Xung đột `PROJ_LIB` trên Windows: giữ biến hệ thống của PostgreSQL, set tạm `PROJ_LIB`/`PROJ_DATA` trong `.bat` khi mở QGIS.
- [2026-12-25] Quy tắc lưu trữ khi duyệt lô GeoJSON: chỉ lưu trữ đề xuất đã tiếp thu trước thời điểm nộp lô (`dang_xu_ly` với `ngay_cap_nhat <= batch.ngay_tao` và `da_xu_ly`), giữ nguyên `cho_xu_ly` gửi đồng thời và lưu tọa độ `lng`/`lat` vào `lich_su_de_xuat` để Địa chính mở lại vị trí trên bản đồ.
- [2026-12-25] Chạy thuần Windows (đã bỏ `DIEN_THOAI.bat` & `monitor_bot.js`, sao lưu trong `.backup/cleanup_mobile_bot_20261225/`).

## Next
1. Kiểm thử thực tế trên trình duyệt live: luồng xuất **SHP (.zip)** mở trực tiếp trong ArcGIS Pro / ArcMap, duyệt lô GeoJSON đồng thời gửi đề xuất mới, và bật/tắt 3D + Đổ bóng.
2. Nạp bảng thống kê `lop_phu_rung_nam` và `dia_hinh` cấp xã nếu cần biểu đồ/tổng hợp số liệu trực tiếp trên API/UI.
3. Bổ sung `getElevationProfile` (mặt cắt địa hình dọc tuyến) từ DEM nếu cần cho báo cáo đồ án.
