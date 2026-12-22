# WORKLOG — WebGIS Thái Nguyên

## Trạng thái hiện tại (2026-12-22)
- **CSDL:** PostgreSQL / PostGIS tên **`DATN_TN`** (đã đổi từ `thainguyen_webgis_rung`; backup 9 file cấu hình/docs tại `.backup/rename_db_20261221`).
- **Trạng thái bảng live (`9/13` bảng đã sẵn sàng trong `DATN_TN`):**
  - Hành chính: `tinh` (`1` dòng), `xa` (`92` dòng, `SRID=4326`, `GiST`; đã chuẩn hóa mã `Xã Văn Lăng` `'5665' → '05665'`).
  - 7 bảng địa danh 1:25.000 (tách riêng giữ nguyên cột gốc, `SRID=4326`, `GiST`, `idx_<table>_maxa`, `fk_<table>_xa`, `fk_<table>_tinh`, `0` lỗi FK):
    - Điểm: `dan_cu` (`3.480`, `3.479` geom), `hanh_chinh` (`82`), `kx_diem` (`658`, `656` có `maxa`), `sv_diem` (`794`, `793` geom, `788` có `maxa`), `tv_diem` (`67`).
    - Tuyến: `kx_tuyen` (`50`), `tv_tuyen` (`575`).
  - Chưa tạo (`4/13`): `dia_hinh`, `lop_phu_rung_nam` (hoặc bảng lớp phủ theo xã/giai đoạn), `de_xuat_hieu_chinh_diem`, `de_xuat_tuyen`.
- **Tiền xử lý & Tiles đã hoàn tất:**
  - `server/scripts/preprocess/fill_gdb_communes.py`: chuẩn hóa 7 file `DuLieuTongHop/DATA/CSDL/xuLy_*.geojson` (backup `.backup/geojson_20261221`) — điền `matinh='19'` (`5.706/5.706`), `maxa` (`5.698/5.706`), chuyển tọa độ thật `EPSG:3405 → EPSG:4326` (khớp 7 tham số VN-2000 trong `0,7 m`).
  - `tiles/terrain/` (`z7–z14`, `3.651` tiles, `2.698` tile ở `z14`, giữ DEM gốc `DEM_ThaiNguyen.tif`, không làm phẳng sông Gia Sàng).
  - `tiles/forest_grid_2017_2025.bin` + `forest_grid_meta.json`: phục vụ động `z7–z19` qua `/tiles/forest-range/:from/:to/:z/:x/:y.png` và `/api/forest/inspect`.
  - `tiles/terrain_classes_grid.bin` (`9,46 MB`) + `terrain_classes_meta.json` (`build_raster_tiles.py --only terrain_grid`): phục vụ động `z7–z19` cho `elevation_bands` & `slope` qua `/tiles/terrain-layer/:layer/:z/:x/:y.png` (tái sử dụng `encodeIndexedPng` trong `forestTileService.js`).
- **Backend (`server/`) & Frontend (`map/`):**
  - `services/terrainService.js` + `routes/terrain.js`: đọc trực tiếp `DEM_ThaiNguyen.tif`, `Slope_ThaiNguyen.tif`, `Aspect_ThaiNguyen.tif` (khớp Python `rasterio`), phân cấp độ dốc/hướng sườn, tra `xa` qua `ST_Covers` (`getElevationProfile` vẫn `ready: false`).
  - `routes/places.js`: đọc trực tiếp 7 bảng qua whitelist (`GET /api/places/layer/:table.geojson` tối ưu `ST_SimplifyPreserveTopology(geom, 0.00015)` → `tv_tuyen` chỉ `842 KB`; `GET /api/places/points`, `GET /api/places/lines`; `verify` đang trả `503`/`501` chờ bảng kiểm duyệt).
  - `routes/system.js`: theo dõi `13` bảng (`MODULE_TABLES`), đồng bộ tự động lên `TopNavbar` và `/admin`.
  - `MainMap.tsx` + `MapControls.tsx` + `PlacesSidebar.tsx` + `useAppStore.ts`:
    - Mặc định mở bản đồ **2D phẳng** (`isTerrain3D: false`, `pitch: 0, bearing: 0`, khóa `maxPitch=0`/`touchPitch=false`/`visualizePitch=false` ở 2D), nút **`Nền địa hình (3D)`**, độ phóng đại mặc định **`1.0×`**, `terrain` `maxzoom={14}` (`?v=3`), `hillshade-exaggeration: 0.55`.
    - Cố định thứ tự layer raster/hillshade dưới ranh giới & nhãn xã bằng `beforeId="raster-top-anchor"`.
    - Nhãn 92 xã/phường (`minzoom={7.5}`), đổi `BASE_MAP_STYLE.glyphs` sang `https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf` (do `fonts.openmaptiles.org` cũ trả HTML).
    - Chế độ **`Tra cứu điểm`** (mặc định Tắt): ghim WebGL đỏ viền trắng (`inspect-pin` `symbol` + bóng `circle`) bám chặt địa hình 2D/3D, bảng thông tin cố định góc dưới-trái có nút thu gọn/đóng, hiện độ cao, độ dốc + cấp, hướng sườn + 8 hướng, tọa độ DD & DMS có nút Copy nhanh.
    - Hiển thị 7 lớp địa danh (mặc định chỉ bật `hanh_chinh`, lazy-fetch + cache, không bọc Fragment trong `<Source>`), style theo bản đồ mẫu: `dan_cu` điểm xanh ngọc / tên vàng; `kx_tuyen` tuyến + casing / tên trắng dọc tuyến; `tv_diem` điểm & tên xanh dương; `tv_tuyen` tuyến & tên xanh dương dọc tuyến; `sv_diem` nâu nhạt; `hanh_chinh` tím; `kx_diem` trắng.
- **Kiểm chứng gần nhất — Đạt:**
  - `npm --prefix server test`: `9/9` pass (`0` fail, `0` skipped).
  - Live probe `places.js` + `system.js` trên `DATN_TN`: `9/13` bảng ready, cả 7 endpoint `.geojson` HTTP `200`, chặn whitelist `xa.geojson` HTTP `400`.
  - `npm --prefix map run lint`: `0 warnings, 0 errors` (19 file).
  - `npm --prefix map run build`: pass (`1.47s`).

## Decisions & Lưu ý kỹ thuật
- [2026-12-18] Giữ nguyên cao độ `DEM_ThaiNguyen.tif` gốc (không hydro-flattening đoạn sông Gia Sàng) và đặt độ phóng đại mặc định `1.0×` để dễ giải trình số liệu thực tế; nâng tile `terrain` lên `z14` (~9,55 m/px) khớp lưới 15 m gốc.
- [2026-12-21] Giữ tách **7 bảng địa danh** riêng biệt thay vì gộp 2 bảng để thuận tiện đối chiếu/xuất ngược 1–1 về QGIS/ArcGIS Pro; `8` đối tượng biên/thiếu tọa độ giữ `maxa = NULL` (`kx_diem`: `3236, 3275`; `sv_diem`: `960, 1177, 1563, 1610, 1618, 1775`).
- [2026-12-21] Lưu ý xung đột `PROJ_LIB` trên Windows (`PostgreSQL\18\share\contrib\postgis-3.6\proj` có `proj.db` cũ): khi mở QGIS 4.0.2 cần dùng file `.bat` set tạm `PROJ_LIB`/`PROJ_DATA` về `C:\Program Files\QGIS 4.0.2\share\proj` (không xóa biến hệ thống của PostgreSQL).
- [2026-12-21] Trong `react-map-gl`, không bọc nhiều `<Layer>` bằng Fragment `<>...</>` bên trong `<Source>` vì `cloneElement` sẽ không truyền được prop `source`.

## Next
1. Tạo & nạp **bảng thống kê lớp phủ rừng theo xã/giai đoạn** (liên kết `FK -> xa(ma_xa)`) và bảng `dia_hinh` cấp xã (nếu cần bảng tổng hợp trên API/UI).
2. Thiết kế bảng & hoàn thiện API kiểm duyệt đề xuất (`de_xuat_hieu_chinh_diem`, `de_xuat_tuyen`), cập nhật `POST /api/places/*/verify` hỗ trợ đúng 7 bảng (theo cặp `source_table` + `id`) và hoàn thiện UI duyệt trên `/admin`.
3. Bổ sung `getElevationProfile` (mặt cắt địa hình dọc tuyến) và UI tìm kiếm/click xem chi tiết thuộc tính của 7 lớp địa danh.
4. Dọn/viết lại nhóm script legacy (`extract_terrain.py`, `update_terrain_db.js`, `CAP_NHAT_DIA_HINH.bat`).
5. Nhớ đảm bảo `server/.env` đặt `DB_NAME=DATN_TN` và khởi động lại backend khi mở phiên mới nếu chưa chạy lại.
