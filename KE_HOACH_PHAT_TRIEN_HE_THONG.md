# KẾ HOẠCH TRIỂN KHAI HỆ THỐNG WEBGIS TRA CỨU THÔNG TIN ĐỊA LÝ VÀ GIÁM SÁT LỚP PHỦ RỪNG TỈNH THÁI NGUYÊN

> Tài liệu kế hoạch kỹ thuật đồng bộ với đề cương mới ([De_cuong_DATN_TrieuKhanhViet_2221050703_WebGIS_Rung.docx](file:///d:/TEST/BaoCao/De_cuong_DATN_TrieuKhanhViet_2221050703_WebGIS_Rung.docx)), tổng hợp kiến trúc CSDL, nguồn dữ liệu 1:25.000 (`.gdb`) – DEM – Sentinel-2 (2019–2025), kiến trúc WebGIS và lộ trình thực hiện trong **10 tuần** (1 người thực hiện).

---

## 1. Mục tiêu, Đối tượng & Chuyển dịch Trọng tâm

- **Tên đề tài:** *"Xây dựng hệ thống WebGIS tra cứu thông tin địa lý và giám sát lớp phủ rừng tỉnh Thái Nguyên"*.
- **Phạm vi không gian & dữ liệu chuẩn:**
  - Tỉnh **Thái Nguyên** (`ma_tinh = '19'`, `92` xã, phường theo ranh giới và bộ **DEM mới nhất sau sáp nhập**).
  - Bộ dữ liệu địa danh tỷ lệ **1:25.000** từ File Geodatabase (`.gdb`): gồm các lớp **điểm và tuyến** (Dân cư, Sơn văn, Thủy văn, Kinh tế - Xã hội).
  - Chuỗi dữ liệu lớp phủ đất **Esri – Impact Observatory Sentinel-2 (10 m)** giai đoạn **2019–2025** (khai thác lớp `Trees` / lớp phủ cây-rừng phục vụ tham khảo, khoanh vùng nghi vấn; không thay thế số liệu kiểm kê rừng chính thức theo Luật Lâm nghiệp).

### Phân định 4 Nhóm Đối tượng sử dụng & Kịch bản áp dụng

| Nhóm người dùng | Cần gì | Trong trường hợp nào | Công cụ & dữ liệu sử dụng |
| :--- | :--- | :--- | :--- |
| **1. Cán bộ địa chính cấp xã, phường**<br>*(chuyên môn địa chính – bản đồ tại địa phương)* | • Kiểm tra, xác nhận các điểm địa danh 1:25.000 đã xử lý đưa lên web là đúng hay sai lệch.<br>• Chỉnh sửa lại vị trí điểm/tuyến theo đối chiếu thực tế tại địa phương. | • Khi rà soát, chuẩn hóa bộ địa danh dân cư, thủy văn, sơn văn, kinh tế - xã hội thuộc phạm vi xã, phường mình phụ trách. | • Bản đồ nền trực quan: tra cứu địa danh thuộc xã, bấm **Xác nhận vị trí đúng**, hoặc kéo thả chỉnh sửa lại điểm, chấm đầu–cuối/phác thảo tuyến kèm ghi chú đối chiếu. |
| **2. Kiểm lâm địa bàn, cán bộ lâm nghiệp** | • Biết vùng biến động lớp phủ rừng giữa các năm nằm ở đâu, thuộc xã/thôn nào, gần suối, đường nào.<br>• Biết vùng đó ở độ cao, độ dốc nào từ DEM. | • Khi rà soát diễn biến rừng định kỳ hằng năm.<br>• Khi chuẩn bị phương án và tuyến đường kiểm tra hiện trường. | • So sánh lớp phủ rừng giữa hai năm, tra cứu địa danh làm mốc định vị.<br>• Phân tích DEM: xem lớp độ dốc, đai độ cao và mặt cắt địa hình tuyến tiếp cận. |
| **3. Cán bộ quản trị và xử lý dữ liệu bản đồ**<br>*(đơn vị kỹ thuật chuyên môn)* | • Tiếp nhận kết quả xác nhận và các chỉnh sửa do cán bộ địa chính gửi lên.<br>• Kiểm duyệt, chuẩn hóa dữ liệu gốc và cập nhật dữ liệu lớp phủ rừng năm mới. | • Khi cán bộ địa chính các xã hoàn tất xác nhận/gửi chỉnh sửa.<br>• Khi định kỳ cập nhật dữ liệu mới. | • Phân hệ quản trị (`/admin/`): lọc theo trạng thái xác nhận/chỉnh sửa, đối chiếu vị trí cũ – mới chồng lên nhau, duyệt/từ chối và xuất GeoJSON đưa về QGIS/ArcGIS chuẩn hóa. |
| **4. Giáo viên**<br>*(chế độ chỉ xem)* | • Quan sát trực quan hình thái ngọn núi/dãy núi, độ cao đỉnh và hiện trạng, biến động lớp phủ rừng theo địa hình địa phương thay cho mặt phẳng của bản đồ thông thường. | • Khi soạn bài và giảng dạy các nội dung liên quan đến địa lý địa phương hoặc hướng nghiệp lâm nghiệp, trồng rừng cho học sinh. | • Điểm địa danh sơn văn 1:25.000 đã gắn sẵn độ cao (từ DEM) và tỷ lệ phủ rừng quanh đỉnh/sườn núi, kết hợp mô hình địa hình nổi và lớp phủ rừng theo năm để minh họa hình dáng núi và phân bố rừng. |

### Chuyển dịch so với Codebase hiện tại

| Thành phần hiện có | Quyết định xử lý | Ghi chú kỹ thuật |
| :--- | :--- | :--- |
| Hạ tầng `Node.js/Express` ([server.js](file:///d:/TEST/server/server.js)), `PostgreSQL/PostGIS`, `React + TypeScript + MapLibre GL JS` ([MainMap.tsx](file:///d:/TEST/map/src/components/map/MainMap.tsx), [MapControls.tsx](file:///d:/TEST/map/src/components/map/MapControls.tsx)), `/admin/` | **Giữ lại & tái cấu trúc** | Tận dụng bộ khung map, PostgreSQL/PostGIS và giao diện quản trị đã có. |
| Bảng `tinh`, `xa`, `dia_hinh`, dữ liệu `DPDVHC2Cap.shp`, `merged_dem.tif`, `merged_slope.tif` | **Giữ lại làm nền** | Bổ sung trích xuất phân tầng cao độ/độ dốc và chuẩn hóa theo DEM mới nhất sau sáp nhập. |
| Dữ liệu/bảng cũ: `thoi_tiet`, `du_bao`, `ha_tang` (sơ tán), `chi_so_rui_ro`, `v_thoi_tiet_lien_mach`, [riskModel.js](file:///d:/TEST/server/config/riskModel.js), cảnh báo thiên tai/Open-Meteo | **Loại bỏ / Thay thế** | Chuyển hẳn sang bài toán tra cứu – xác nhận – chỉnh sửa địa danh 1:25.000, phân tích địa hình DEM và giám sát biến động lớp phủ rừng 2019–2025. |

---

## 2. Kiến trúc Cơ sở dữ liệu PostgreSQL / PostGIS

Dữ liệu được thiết kế theo nguyên tắc **tách biệt hoàn toàn dữ liệu gốc 1:25.000 (chỉ đọc)** với **trạng thái xác nhận và đề xuất chỉnh sửa từ cán bộ địa chính (chờ cán bộ quản trị dữ liệu bản đồ duyệt)**, lấy **`xa(ma_xa)`** làm trục liên kết cấp xã.

### Sơ đồ Thực thể – Liên kết (ERD)

![Sơ đồ Thực thể – Liên kết (ERD) CSDL WebGIS Thái Nguyên](BaoCao/diagrams/erd-csdl-postgis.svg)

> Xem bản đầy đủ trên trình duyệt: [erd-csdl-postgis.html](BaoCao/diagrams/erd-csdl-postgis.html) · Nguồn vector: [erd-csdl-postgis.svg](BaoCao/diagrams/erd-csdl-postgis.svg)

### Luồng Xử lý & Kiểm duyệt Dữ liệu

![Luồng Xử lý & Kiểm duyệt Dữ liệu WebGIS Thái Nguyên](BaoCao/diagrams/luong-xu-ly-du-lieu.svg)

> Xem bản đầy đủ trên trình duyệt: [luong-xu-ly-du-lieu.html](BaoCao/diagrams/luong-xu-ly-du-lieu.html) · Nguồn vector: [luong-xu-ly-du-lieu.svg](BaoCao/diagrams/luong-xu-ly-du-lieu.svg)

### Danh mục Bảng CSDL dự kiến (cập nhật thay thế [schema_v2.sql](file:///d:/TEST/server/scripts/database/schema_v2.sql))

| STT | Tên bảng | Vai trò & Các trường chính | Ràng buộc & Index |
| :-: | :--- | :--- | :--- |
| 1 | `tinh` | Thông tin tổng hợp toàn tỉnh (`ma_tinh = '19'`, `ten_tinh`, `so_xa`, `dien_tich_km2`). | `PK (ma_tinh)` |
| 2 | `xa` | 92 xã, phường mới (`ma_xa`, `ten_xa`, `dien_tich_km2`, `geom MultiPolygon(4326)`, `ma_tinh`). | `PK (ma_xa)`, `GiST idx_xa_geom` |
| 3 | `dia_hinh` | Chỉ số địa hình cấp xã trích từ DEM mới nhất (`do_cao_tb`, `do_cao_max`, `do_doc_tb`, `pct_doc_cao` ví dụ $>15^\circ / >25^\circ$). | `PK (ma_xa)`, `FK -> xa` |
| 4 | `lop_phu_rung_nam` | Chuỗi diện tích lớp phủ cây/rừng từng năm **2019–2025** theo từng xã (`nam`, `dt_rung_ha`, `ty_le_rung_pct`, `dt_mat_rung_ha`, `dt_tang_rung_ha`, `phan_bo_theo_dai_cao JSONB`). | `PK (id)`, `UNIQUE (ma_xa, nam)`, `FK -> xa` |
| 5 | `dia_danh_diem` | Lớp điểm gốc 1:25.000 (`nhom_lop`: `dan_cu`, `son_van`, `thuy_van`, `kt_xh`, `ten_dia_danh`, `cao_do_m`, `ty_le_rung_quanh_diem`, `trang_thai_xac_nhan` ['chua_xac_nhan','da_xac_nhan','can_chinh_sua'], `nguoi_xac_nhan`, `ngay_xac_nhan`, `thuoc_tinh_goc JSONB`, `geom Point(4326)`). | `PK (id)`, `GiST idx_dia_danh_diem_geom`, `Index (nhom_lop, ma_xa, trang_thai_xac_nhan)` |
| 6 | `dia_danh_tuyen` | Lớp tuyến gốc 1:25.000 (`nhom_lop`: `thuy_van`, `giao_thong`, `son_van`, `kt_xh`, `ten_tuyen`, `chieu_dai_m`, `trang_thai_xac_nhan`, `geom Geometry(LineString/MultiLineString, 4326)`). | `PK (id)`, `GiST idx_dia_danh_tuyen_geom`, `Index (nhom_lop)` |
| 7 | `de_xuat_hieu_chinh_diem` | Lưu đề xuất chỉnh sửa/bổ sung điểm của cán bộ địa chính (`dia_danh_diem_id` nullable, `loai_thao_tac` ['chinh_sua','bo_sung'], `geom_cu`, `geom_moi`, `cao_do_moi_m`, `ghi_chu`, `nguoi_gui`, `trang_thai`, `ngay_tao`, `ngay_duyet`). | `PK (id)`, `GiST idx_dx_diem_geom`, `CHECK (trang_thai IN ('cho_duyet','da_duyet','tu_choi'))` |
| 8 | `de_xuat_tuyen` | Lưu điểm đầu–cuối hoặc nét phác thảo tuyến (`dia_danh_tuyen_id` nullable, `nhom_lop`, `ten_tuyen`, `loai_hinh` ['dau_cuoi','phac_thao'], `geom_phac_thao Geometry(4326)`, `ghi_chu`, `nguoi_gui`, `trang_thai`, `ngay_tao`). | `PK (id)`, `GiST idx_dx_tuyen_geom` |

---

## 3. Nguồn Dữ liệu & Quy trình Tiền xử lý

| Lớp dữ liệu | Nguồn gốc thực tế | Hiện trạng & Việc cần xử lý |
| :--- | :--- | :--- |
| Ranh giới hành chính 92 xã, phường | [DPDVHC2Cap.shp](file:///d:/TEST/DuLieuTongHop/ThaiNguyen_RanhGioi/ThaiNguyenPhuongXa/DPDVHC2Cap.shp) | **Đã có**, dùng làm ranh giới chuẩn duy nhất để cắt và thống kê lại toàn bộ chuỗi lớp phủ 2019–2025. |
| Địa hình (DEM & Slope mới nhất) | [merged_dem.tif](file:///d:/TEST/DuLieuTongHop/Merged/merged_dem.tif) & [merged_slope.tif](file:///d:/TEST/DuLieuTongHop/Merged/merged_slope.tif) | **Đã có**, cần sinh lớp phân tầng độ cao, lớp phân cấp độ dốc (`Slope`), bộ tile địa hình và giữ GeoTIFF gốc trên server để truy vấn cao độ/mặt cắt. |
| Lớp phủ đất Sentinel-2 (`2019–2025`) | Đã có năm 2025: [48Q_20250101-20251231.tif](file:///d:/TEST/DuLieuTongHop/ChayRung/48Q_20250101-20251231.tif) (Esri/IO LULC 10 m, mã lớp `2 = Trees`) | **Cần gom đủ các năm 2019–2024** vào `DuLieuTongHop/LopPhuRung/`, tách riêng lớp cây/rừng (`class = 2`), kiểm tra độ phủ khớp DEM mới nhất, cắt raster tiles từng năm + lớp biến động giữa 2 mốc năm, và tính bảng `lop_phu_rung_nam`. |
| Địa danh 1:25.000 (`.gdb`) | File Geodatabase 1:25.000 (các lớp Điểm/Tuyến: dân cư, sơn văn, thủy văn, kinh tế - xã hội) | **Cần đưa vào `DuLieuTongHop/`**, dùng QGIS/`ogr2ogr` chuyển về `EPSG:4326`, chuẩn hóa mã nhóm lớp và nạp vào `dia_danh_diem`, `dia_danh_tuyen` với trạng thái mặc định `chua_xac_nhan`. |

### Lưu ý kỹ thuật bắt buộc ở khâu dữ liệu
1. **Chống nhảy số ảo trên biểu đồ 2019–2025:** Tuyệt đối dùng **cùng 1 bộ ranh giới 92 xã, phường sau sáp nhập** để tính lại diện tích và biến động cho toàn bộ 7 năm (`2019 → 2025`), không ghép số liệu ranh giới cũ với ranh giới mới.
2. **Kiểm tra độ phủ không gian (Extent):** So khớp phạm vi các lớp raster `2019–2024` với ranh giới DEM mới nhất ngay ở Tuần 1 để phát hiện sớm vùng khuyết ảnh (nếu có).
3. **Tối ưu hiển thị dữ liệu 1:25.000:** Không đẩy toàn bộ hàng nghìn điểm/nhãn `.gdb` lên trình duyệt cùng lúc ở mức zoom toàn tỉnh; áp dụng **phân cấp hiển thị theo mức zoom (`minzoom`/`maxzoom`)**, **gom cụm (`clustering`)** hoặc xuất **PMTiles/Vector Tiles** để bản đồ luôn mượt.

---

## 4. Kiến trúc Chức năng WebGIS & API

### 4.1. Khai thác ứng dụng thực tế của DEM + Lớp phủ rừng (Kiểm lâm & Giáo viên)
* **Bản đồ làm việc chính (mặc định bản đồ nền phẳng):** Tra cứu tên địa danh 1:25.000, so sánh lớp phủ rừng giữa hai năm bất kỳ (`2019–2025`) để phát hiện vùng mất/tăng lớp phủ thực vật.
* **Phân tích biến động rừng theo địa hình (DEM):**
  * Hiển thị lớp phân cấp độ dốc (`Slope`), đai độ cao và **điểm nóng biến động trên sườn dốc cao** (giao giữa vùng mất cây xanh với vùng độ dốc $>15^\circ / >25^\circ$) giúp kiểm lâm địa bàn ưu tiên kiểm tra hiện trường.
  * Biểu đồ thống kê diện tích tăng/giảm theo từng xã, phường và phân bố biến động theo đai cao/độ dốc.
* **Mặt cắt địa hình & Mô hình địa hình nổi gắn điểm sơn văn:** Vẽ đoạn tuyến tiếp cận từ đường giao thông/điểm dân cư vào vùng biến động rừng để xem biểu đồ cao độ dọc tuyến; kết hợp gán sẵn độ cao (từ DEM) và tỷ lệ phủ rừng cho từng điểm địa danh sơn văn trên mô hình địa hình nổi giúp kiểm lâm và giáo viên nhận dạng trực tiếp hình thái ngọn núi và phân bố lớp phủ rừng trên sườn núi.

### 4.2. Xác nhận & Chỉnh sửa địa danh theo đối chiếu địa phương (Cán bộ địa chính $\rightarrow$ Quản trị dữ liệu bản đồ)
* **Xác nhận đúng (Cán bộ địa chính):** Lọc danh sách các điểm địa danh trong xã/phường mình phụ trách $\rightarrow$ đối chiếu trên bản đồ nền/ảnh vệ tinh $\rightarrow$ nếu vị trí đã khớp thực tế, bấm **Xác nhận đúng** (`trang_thai_xac_nhan = 'da_xac_nhan'`).
* **Chỉnh sửa lại (Cán bộ địa chính):** Nếu điểm bị lệch so với thực tế địa phương, chọn điểm và kéo thả về vị trí đúng (hoặc thêm điểm mới) $\rightarrow$ server tự trích xuất cao độ `Z` từ DEM $\rightarrow$ lưu vào `de_xuat_hieu_chinh_diem` kèm ghi chú đối chiếu (**không ghi đè trực tiếp dữ liệu gốc**). Với tuyến, hỗ trợ chấm 2 điểm đầu–cuối hoặc vẽ phác thảo polyline lưu vào `de_xuat_tuyen`.
* **Kiểm duyệt & chuẩn hóa (Cán bộ quản trị và xử lý dữ liệu bản đồ):** Trên phân hệ quản trị (`/admin/`), lọc tiến độ xác nhận theo xã, đối chiếu chồng lớp vị trí gốc với vị trí chỉnh sửa do địa chính gửi lên, nhấn duyệt/từ chối và xuất file `.geojson` đưa về QGIS/ArcGIS cập nhật lại `.gdb`.

### 4.3. Nhóm API Backend cốt lõi (`Node.js / Express`)
* `GET /api/communes` & `GET /api/communes/:ma_xa` — Ranh giới và thông số địa hình tổng hợp cấp xã, phường.
* `GET /api/places/points` & `GET /api/places/lines` — Tìm kiếm, lọc theo `nhom_lop`, `ma_xa`, `trang_thai_xac_nhan`, hoặc `bbox` (giới hạn số lượng theo mức zoom).
* `POST /api/places/points/:id/verify` & `POST /api/places/lines/:id/verify` — Cán bộ địa chính xác nhận vị trí điểm/tuyến đã đúng theo đối chiếu địa phương.
* `GET /api/terrain/elevation?lng=...&lat=...` — Trích xuất cao độ (`m`) và độ dốc (`độ`) tại tọa độ từ file GeoTIFF DEM/Slope.
* `POST /api/terrain/profile` — Nhận mảng tọa độ tuyến, lấy mẫu đều các điểm và trả về dữ liệu mặt cắt địa hình `(khoảng cách, cao độ, độ dốc)`.
* `GET /api/forest/stats?ma_xa=...&from=2019&to=2025` — Trả chuỗi thống kê diện tích lớp phủ cây/rừng, biến động tăng/giảm và phân bố theo đai cao/độ dốc.
* `GET / POST / PATCH /api/proposals/points` & `/api/proposals/lines` — Gửi đề xuất chỉnh sửa điểm (kéo thả), phác thảo tuyến; duyệt/từ chối và xuất file `.geojson` (kèm phân quyền theo nhóm người dùng).

---

## 5. Lộ trình Triển khai 10 Tuần (Đồng bộ Đề cương ĐATN)

| Tuần | Nội dung công việc chính | Sản phẩm đầu ra |
| :-: | :--- | :--- |
| **Tuần 1** | Tìm hiểu bản đồ nền 1:25.000, ứng dụng DEM, ảnh Sentinel-2, dữ liệu lớp phủ đất và nghiệp vụ địa chính – diễn biến rừng; kiểm tra độ phủ giữa DEM mới nhất, `.gdb` và chuỗi dữ liệu 2019–2025. | Báo cáo tổng hợp lý thuyết & đánh giá hiện trạng dữ liệu đầu vào. |
| **Tuần 2** | Tiền xử lý bằng QGIS/GDAL (cập nhật [extract_terrain.py](file:///d:/TEST/server/scripts/database/extract_terrain.py)): trích xuất `.gdb` sang `EPSG:4326`; tách lớp `Trees` từng năm; sinh lớp độ dốc, đai cao, tiles; tính bảng `lop_phu_rung_nam` theo 92 xã mới. | Bộ dữ liệu không gian chuẩn hóa, thư mục tiles và số liệu thống kê 2019–2025. |
| **Tuần 3** | Phân tích yêu cầu theo 4 nhóm người dùng; thiết kế UML (Use Case, Sequence) và lược đồ CSDL PostGIS tách bảng dữ liệu gốc, dữ liệu rừng theo năm và trạng thái xác nhận/chỉnh sửa của địa chính. | Hồ sơ thiết kế UML, ERD và đặc tả các nhóm API. |
| **Tuần 4** | Cập nhật [schema_v2.sql](file:///d:/TEST/server/scripts/database/schema_v2.sql), nạp dữ liệu `dia_danh_diem`, `dia_danh_tuyen`, `dia_hinh`, `lop_phu_rung_nam` vào PostgreSQL/PostGIS kèm chỉ mục `GiST`. | CSDL PostGIS mới vận hành ổn định với đầy đủ dữ liệu chuẩn hóa. |
| **Tuần 5** | Dọn dẹp các route thiên tai cũ không dùng trên `server/`; xây dựng API tìm kiếm địa danh 1:25.000, API truy vấn cao độ/độ dốc/mặt cắt DEM và API thống kê biến động rừng 2019–2025. | Nhóm API tra cứu và phân tích hoạt động ổn định. |
| **Tuần 6** | Xây dựng API phân quyền người dùng; API xác nhận đúng và gửi chỉnh sửa điểm (tự lấy `cao_do_moi_m` từ DEM) / phác thảo tuyến cho cán bộ địa chính; API kiểm duyệt, xuất GeoJSON cho cán bộ quản trị dữ liệu bản đồ. | Nhóm API xác nhận, chỉnh sửa và duyệt dữ liệu có kiểm soát. |
| **Tuần 7** | Nâng cấp giao diện WebGIS ([MainMap.tsx](file:///d:/TEST/map/src/components/map/MainMap.tsx), [MapControls.tsx](file:///d:/TEST/map/src/components/map/MapControls.tsx)): bản đồ nền tra cứu địa danh 1:25.000, so sánh lớp phủ rừng giữa hai năm và biểu đồ biến động. | Giao diện WebGIS tra cứu và giám sát lớp phủ rừng theo năm. |
| **Tuần 8** | Bổ sung chức năng xác nhận đúng/kéo thả chỉnh sửa điểm và chấm đầu–cuối/phác thảo tuyến cho cán bộ địa chính; tích hợp lớp độ dốc, đai độ cao, mặt cắt địa hình và mô hình địa hình nổi gắn điểm sơn văn – độ phủ rừng. | Công cụ xác nhận/sửa địa danh và phân tích địa hình DEM. |
| **Tuần 9** | Hoàn thiện phân hệ quản trị kiểm duyệt (`/admin/`) cho cán bộ quản trị dữ liệu bản đồ; tối ưu hiển thị dữ liệu `.gdb` theo mức zoom; kiểm thử tự động & thủ công toàn bộ luồng nghiệp vụ, phân quyền và số liệu. | Phân hệ quản trị hoàn chỉnh & biên bản kiểm thử chức năng, hiệu năng. |
| **Tuần 10** | Tinh chỉnh chi tiết kỹ thuật theo góp ý của giảng viên hướng dẫn; hoàn thiện quyển thuyết minh ĐATN (kèm khai báo sử dụng AI), slide và video demo bảo vệ. | Sản phẩm WebGIS hoàn chỉnh, Quyển ĐATN và Slide bảo vệ. |
