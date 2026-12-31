# Hướng dẫn xử lý dữ liệu Địa hình & Phủ rừng trên ArcGIS Pro để đối chiếu

Tài liệu này giúp bạn tự tính lại hai bảng **`dia_hinh`** và **`lop_phu_rung_nam`** trong ArcGIS Pro (từ `XuLyData.gdb` / các file `.tif` của bạn) rồi **đối chiếu số liệu** với kết quả nạp tự động bởi `server/scripts/database/load_stats.js` trong PostgreSQL `DATN_TN`.

---

## 0. Lưu ý quan trọng trước khi tính (tránh lệch diện tích!)

1. **Hệ quy chiếu `EPSG:3857` (Web Mercator) bị giãn diện tích:**
   - Các file `DEM_ThaiNguyen.tif`, `Slope_ThaiNguyen.tif`, `Aspect_ThaiNguyen.tif`, `forest_grid_2017_2025.bin` có cỡ pixel **15 m × 15 m** trên `EPSG:3857`.
   - Tại vĩ độ Thái Nguyên (~`21,6°N`), `15 × 15 = 225 m²` là **diện tích phóng đại**! Diện tích thực trên mặt đất phải nhân hệ số $\cos^2(\varphi)$ ($\approx 0,86\text{–}0,89$, tức **~194–200 m²/pixel**, khớp tổng `8.375,27 km²` của 92 xã).
   - **Trên ArcGIS Pro:** khi chạy **Tabulate Area** hoặc tính `ha`, bạn có **2 cách chuẩn**:
     - *(Đơn giản nhất)* Dùng **Project Raster** (cùng phương pháp **Nearest** cho `Rung*`, **Bilinear** cho `DEM`/`Slope`) sang hệ phẳng mét **VN-2000 / TM-3 106°30'** (hoặc **WGS 84 / UTM Zone 48N**) rồi mới chạy `Tabulate Area`.
     - *(Giữ nguyên `EPSG:3857` để khớp pixel 1–1 với script Node.js)* Nhân số pixel của từng xã với `(225 * cos²(lat_tâm_xã)) / 10000` (đơn vị `ha`).
2. **Dùng đúng 1 bộ ranh giới 92 xã:**
   - Sử dụng `DPDVHC2Cap_ThaiNguyen` có trường **`ma_xa`** khớp đúng bảng `xa` trong PostGIS (không dùng ranh giới cũ trước sáp nhập).
3. **Kiểm tra mã lớp `Rung2017..2025`:**
   - `Value = 1`: **Có rừng** (`Trees`).
   - `Value = 0`: **Không phải rừng**.
   - `NoData` (hoặc `3`): Ngoài vùng dữ liệu.

---

## 1. Tính bảng `dia_hinh` trên ArcGIS Pro (92 xã)

### 1.1. Độ cao min / max / TB và độ dốc TB
1. Mở **Analysis → Tools → Zonal Statistics as Table** *(Spatial Analyst)*.
2. Chạy lần lượt cho `DEM_ThaiNguyen.tif` và `Slope_ThaiNguyen.tif`:
   - **Input Raster or Feature Zone Data:** `DPDVHC2Cap_ThaiNguyen`
   - **Zone Field:** `ma_xa`
   - **Input Value Raster:** `DEM_ThaiNguyen.tif` *(lần 1)* / `Slope_ThaiNguyen.tif` *(lần 2)*
   - **Statistics Type:** `ALL` (hoặc `MIN_MAX_MEAN`)
   - **Ignore NoData in calculations:** **Tick chọn**
3. Lưu 2 bảng kết quả: `Zonal_DEM_Xa` và `Zonal_Slope_Xa`.
   - Đối chiếu các cột: `MIN` ↔ `do_cao_min`, `MAX` ↔ `do_cao_max`, `MEAN` ↔ `do_cao_tb` và `do_doc_tb`.

### 1.2. Tỷ lệ diện tích độ dốc `> 15°` và `> 25°` (`pct_doc_15`, `pct_doc_cao`)
1. Mở **Reclassify** *(Spatial Analyst)* phân loại `Slope_ThaiNguyen.tif` thành 5 cấp:
   | Khoảng độ dốc (°) | Giá trị mới (`New`) |
   | --- | :---: |
   | `0 – 5` | `1` |
   | `5 – 15` | `2` |
   | `15 – 25` | `3` |
   | `25 – 35` | `4` |
   | `> 35` | `5` |
2. Chạy **Tabulate Area** *(Spatial Analyst)*:
   - **Input Zone Data:** `DPDVHC2Cap_ThaiNguyen` (`ma_xa`)
   - **Input Class Data:** raster độ dốc vừa phân loại (`Value`)
   - **Processing Cell Size:** `15` (hoặc cỡ pixel sau khi Project sang UTM/VN-2000)
3. Trong bảng xuất ra (`VALUE_1` .. `VALUE_5`):
   - `pct_doc_15 = (VALUE_3 + VALUE_4 + VALUE_5) / (VALUE_1 + VALUE_2 + VALUE_3 + VALUE_4 + VALUE_5) * 100`
   - `pct_doc_cao (>25°) = (VALUE_4 + VALUE_5) / tổng * 100`

### 1.3. Cơ cấu đai cao (`phan_bo_dai_cao`) & hướng sườn (`phan_bo_huong_suon`)
- **Đai cao DEM:** dùng **Reclassify** với các ngưỡng `<50 → 1`, `50–150 → 2`, `150–300 → 3`, `300–500 → 4`, `500–800 → 5`, `800–1100 → 6`, `>=1100 → 7`, rồi chạy **Tabulate Area**.
- **Hướng sườn (`Aspect_ThaiNguyen.tif`):** phân loại `Flat (-1) → 0`, `B (337.5–360, 0–22.5) → 1`, `ĐB (22.5–67.5) → 2`, `Đ (67.5–112.5) → 3`, `ĐN (112.5–157.5) → 4`, `N (157.5–202.5) → 5`, `TN (202.5–247.5) → 6`, `T (247.5–292.5) → 7`, `TB (292.5–337.5) → 8`, rồi chạy **Tabulate Area**.

---

## 2. Tính bảng `lop_phu_rung_nam` (`2017–2025`) trên ArcGIS Pro

### 2.1. Diện tích & tỷ lệ che phủ rừng từng năm (`dt_rung_ha`, `ty_le_rung_pct`)
1. Dùng **Zonal Statistics as Table** (hoặc chuột phải công cụ → **Batch** để chạy nhanh 9 năm `Rung2017..Rung2025`):
   - **Input Zone Data:** `DPDVHC2Cap_ThaiNguyen` (`ma_xa`)
   - **Input Value Raster:** `Rung2017` … `Rung2025`
   - **Statistics Type:** `SUM` và `COUNT` (nên chọn **`ALL`**)
2. Vì raster nhị phân `0`/`1`:
   - `SUM` = số pixel có rừng (`Value = 1`)
   - `COUNT` = tổng số pixel hợp lệ của xã
   - **`ty_le_rung_pct = (SUM / COUNT) * 100`** *(không bị ảnh hưởng bởi biến dạng EPSG:3857!)*
   - **`dt_rung_ha = SUM × diện_tích_1_pixel_ha`** *(theo Lưu ý 0.1 ở trên)*.

### 2.2. Diện tích mất rừng & tăng rừng thực tế giữa 2 năm liền kề (`Y-1 → Y`)
> Không lấy `dt_rung(Y) - dt_rung(Y-1)` vì sẽ bị triệt tiêu vùng mất và vùng mới mọc!

Mở **Raster Calculator** *(Spatial Analyst)* cho từng cặp năm (ví dụ `2024 → 2025`):
- **Mất rừng (`1 → 0`):**
  ```text
  Con(("Rung2024" == 1) & ("Rung2025" == 0), 1, 0)
  ```
- **Tăng/bổ sung rừng (`0 → 1`):**
  ```text
  Con(("Rung2024" == 0) & ("Rung2025" == 1), 1, 0)
  ```
- **Mất rừng trên sườn dốc cao (`>= 25°`):**
  ```text
  Con(("Rung2024" == 1) & ("Rung2025" == 0) & ("Slope_ThaiNguyen.tif" >= 25), 1, 0)
  ```
Sau đó chạy **Zonal Statistics as Table (`SUM`)** theo `ma_xa` và nhân diện tích 1 pixel thực (`ha`).

### 2.3. Xuất CSV / Excel để lưu báo cáo & đối chiếu
1. Mở bảng kết quả trong ArcGIS Pro → biểu tượng **Menu (≡) → Export → Table to Excel** (hoặc **Table to Table** sang `.csv`).
2. Ghép các bảng theo khóa **`ma_xa`** (dùng `Add Join` hoặc Excel `XLOOKUP`).

---

## 3. Câu lệnh SQL đối chiếu nhanh với `DATN_TN`

Chạy trong **pgAdmin** / **psql** trên CSDL `DATN_TN` sau khi chạy `node server/scripts/database/load_stats.js`:

```sql
-- 1. Kiểm tra đủ 92 xã trong dia_hinh & 828 dòng (92 × 9) trong lop_phu_rung_nam
SELECT COUNT(*) AS so_xa_dia_hinh FROM dia_hinh;
SELECT COUNT(*) AS so_dong_rung, COUNT(DISTINCT ma_xa) AS so_xa, MIN(nam) AS tu_nam, MAX(nam) AS den_nam
FROM lop_phu_rung_nam;

-- 2. Tổng diện tích rừng, mất rừng và tăng rừng toàn tỉnh theo từng năm
SELECT nam,
       ROUND(SUM(dt_rung_ha), 1) AS tong_rung_ha,
       ROUND(SUM(dt_mat_rung_ha), 1) AS tong_mat_ha,
       ROUND(SUM(dt_mat_doc_cao_ha), 1) AS mat_doc_tren_25_ha,
       ROUND(SUM(dt_tang_rung_ha), 1) AS tong_tang_ha
FROM lop_phu_rung_nam
GROUP BY nam
ORDER BY nam;

-- 3. Top 10 xã mất rừng nhiều nhất năm 2025 (so với 2024)
SELECT x.ma_xa, x.ten_xa, l.dt_rung_ha, l.ty_le_rung_pct, l.dt_mat_rung_ha, l.dt_mat_doc_cao_ha
FROM lop_phu_rung_nam l
JOIN xa x ON x.ma_xa = l.ma_xa
WHERE l.nam = 2025
ORDER BY l.dt_mat_rung_ha DESC
LIMIT 10;

-- 4. Kiểm tra sai lệch diện tích tính từ raster 15 m vs diện tích hành chính bảng xa
SELECT x.ma_xa, x.ten_xa,
       x.dien_tich_km2,
       ROUND(d.dt_tinh_ha / 100.0, 2) AS dt_raster_km2,
       ROUND((d.dt_tinh_ha / 100.0 - x.dien_tich_km2), 2) AS lech_km2
FROM dia_hinh d
JOIN xa x ON x.ma_xa = d.ma_xa
ORDER BY ABS(d.dt_tinh_ha / 100.0 - x.dien_tich_km2) DESC
LIMIT 10;
```

> **Mức sai lệch chấp nhận được khi đối chiếu với ArcGIS Pro:** ± `0,5–2%` là bình thường do khác nhau nhỏ ở cách lấy mẫu biên polygon (`pixel center` vs `polygon clipping`) và cách làm tròn hệ số $\cos^2(\varphi)$ theo hàng vs theo tâm xã.
