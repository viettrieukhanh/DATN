# Tiền xử lý Dữ liệu Không gian (Tuần 2)

Nơi đặt các script tiền xử lý dữ liệu từ `DuLieuTongHop/` trước khi nạp vào PostgreSQL/PostGIS (`DATN_TN`) và `tiles/`:

1. Trích xuất File Geodatabase 1:25.000 (`.gdb`) sang `EPSG:4326` và chuẩn hóa `nhom_lop` (`dan_cu`, `son_van`, `thuy_van`, `kt_xh`, `giao_thong`).
2. Sinh chỉ số địa hình cấp xã (`dia_hinh`), lớp phân cấp độ dốc, đai độ cao và bộ tile địa hình từ DEM/Slope mới nhất.
3. Tách lớp `Trees` (`class = 2`) từ chuỗi Esri LULC Sentinel-2 (`2017–2025`), cắt tile theo năm và tính bảng `lop_phu_rung_nam` theo ranh giới 92 xã (kèm hướng dẫn đối chiếu ArcGIS Pro tại `HUONG_DAN_ARCGIS.md`).
