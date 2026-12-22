"""
Trích xuất độ cao trung bình (DEM) và độ dốc trung bình (Slope) cho các xã/phường
từ 2 ảnh Raster GeoTIFF gốc trong DuLieuTongHop/:
- DEM: DuLieuTongHop/ThaiNguyen_34Tinh_DEM_SRTM_30m.tif
- Slope: DuLieuTongHop/SlopeThaiNguyen.tif

Script nhận đường dẫn GeoJSON tạm (xuất trực tiếp từ PostgreSQL bởi update_terrain_db.js)
và ghi kết quả JSON tạm để nạp lại vào bảng dia_hinh, không lưu file tĩnh trong dự án.
"""

import os
import sys
import json
import geopandas as gpd
from rasterstats import zonal_stats

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DEM_PATH = os.path.join(BASE_DIR, 'DuLieuTongHop', 'ThaiNguyen_34Tinh_DEM_SRTM_30m.tif')
SLOPE_PATH = os.path.join(BASE_DIR, 'DuLieuTongHop', 'SlopeThaiNguyen.tif')


def classify_terrain(slope, elevation):
    """
    Phân loại địa hình cho mô hình thiên tai Thái Nguyên:
    - dong_bang: độ dốc < 5 độ và độ cao < 100m
    - trung_du: độ dốc <= 15 độ và độ cao < 300m
    - nui_cao: độ dốc >= 20 độ hoặc độ cao >= 600m
    - mien_nui: các khu vực đồi núi trung bình còn lại
    """
    if slope < 5.0 and elevation < 100.0:
        return 'dong_bang'
    elif slope <= 15.0 and elevation < 300.0:
        return 'trung_du'
    elif slope >= 20.0 or elevation >= 600.0:
        return 'nui_cao'
    else:
        return 'mien_nui'


def extract_to_file(geojson_path, output_json_path):
    print("=" * 70)
    print("  TIẾN TRÌNH TRÍCH XUẤT ĐỊA HÌNH (DEM & SLOPE) TỪ DỮ LIỆU RASTER")
    print("=" * 70)
    print(f"[1/3] Đọc ranh giới xã từ PostgreSQL snapshot tạm: {geojson_path}")
    gdf = gpd.read_file(geojson_path)
    print(f"      -> Tìm thấy {len(gdf)} xã/phường hợp lệ.")

    print(f"[2/3] Đang quét thống kê vùng (Zonal Stats) từ DEM: {DEM_PATH}")
    dem_stats = zonal_stats(gdf, DEM_PATH, stats=['mean', 'min', 'max'], nodata=32767)

    print(f"[3/3] Đang quét thống kê vùng (Zonal Stats) từ Slope: {SLOPE_PATH}")
    slope_stats = zonal_stats(gdf, SLOPE_PATH, stats=['mean', 'min', 'max'], nodata=-999)

    results = []
    category_counts = {'dong_bang': 0, 'trung_du': 0, 'mien_nui': 0, 'nui_cao': 0}

    for idx, row in gdf.iterrows():
        ma_xa = str(row['ma_xa']).strip()
        ten_xa = str(row.get('ten_xa', '')).strip()
        raw_elev = dem_stats[idx].get('mean')
        raw_slope = slope_stats[idx].get('mean')

        if raw_elev is None or raw_slope is None:
            print(f"      [CẢNH BÁO] Thiếu dữ liệu raster tại xã {ma_xa} ({ten_xa}), gán 0.0")

        elev = round(float(raw_elev if raw_elev is not None else 0.0), 1)
        slope = round(float(raw_slope if raw_slope is not None else 0.0), 1)
        terrain_type = classify_terrain(slope, elev)
        category_counts[terrain_type] += 1

        results.append({
            'ma_xa': ma_xa,
            'ten_xa': ten_xa,
            'do_cao': elev,
            'do_doc': slope,
            'loai_dia_hinh': terrain_type
        })

    os.makedirs(os.path.dirname(output_json_path), exist_ok=True)
    with open(output_json_path, 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=2)

    print("\n" + "=" * 70)
    print(f"  PHÂN BỐ ĐỊA HÌNH ({len(results)} XÃ/PHƯỜNG):")
    print(f"  - Đồng bằng: {category_counts['dong_bang']:2d} | Trung du: {category_counts['trung_du']:2d} | Miền núi: {category_counts['mien_nui']:2d} | Núi cao: {category_counts['nui_cao']:2d}")
    print("=" * 70)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Cách dùng: python extract_terrain.py <input_geojson_path> <output_json_path>")
        print("Khuyên dùng: chạy qua 'node server/scripts/database/update_terrain_db.js' để đọc/ghi trực tiếp PostgreSQL.")
        sys.exit(1)
    extract_to_file(sys.argv[1], sys.argv[2])
