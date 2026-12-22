"""
Trích xuất các khoảnh vùng biến động rừng (Mất rừng: 1->0, Bổ sung rừng: 0->1)
có diện tích thực >= 0.5 ha (hiệu chỉnh cos^2(lat) từ EPSG:3857) cho toàn bộ
36 cặp năm (2017 <= from < to <= 2025):
  - tiles/forest_zones/{from}_{to}.geojson.gz
  - tiles/forest_zones/summary.json
"""

import gzip
import json
import math
import os
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import rasterio
import shapely
from rasterio.features import shapes
from shapely.geometry import shape

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
RASTER_DIR = os.path.join(BASE_DIR, 'DuLieuTongHop', 'DATA', 'XuLyData', 'Raster')
ZONES_DIR = os.path.join(BASE_DIR, 'tiles', 'forest_zones')

YEARS = list(range(2017, 2026))
MIN_ZONE_HA = 0.5
SIMPLIFY_TOL_M = 0.2
ORIGIN_SHIFT = 20037508.342789244


def vec_m2ll(pts: np.ndarray) -> np.ndarray:
    lon = np.round((pts[:, 0] / ORIGIN_SHIFT) * 180.0, 6)
    lat = np.round(np.degrees(2.0 * np.arctan(np.exp((pts[:, 1] / ORIGIN_SHIFT) * math.pi)) - math.pi / 2.0), 6)
    return np.column_stack([lon, lat])


def row_cos2(y_arr: np.ndarray) -> np.ndarray:
    lat = 2.0 * np.arctan(np.exp((y_arr / ORIGIN_SHIFT) * math.pi)) - math.pi / 2.0
    return np.cos(lat) ** 2


def process_pair(pair: tuple[int, int]) -> tuple[str, dict]:
    from_y, to_y = pair
    t0 = time.time()

    with rasterio.open(os.path.join(RASTER_DIR, f'Rung{from_y}.tif')) as s1, \
         rasterio.open(os.path.join(RASTER_DIR, f'Rung{to_y}.tif')) as s2:
        a1 = s1.read(1)
        a2 = s2.read(1)
        tf = s1.transform
        h, _w = a1.shape

    ys = tf.f + (np.arange(h) + 0.5) * tf.e
    px_ha_row = (abs(tf.a * tf.e) * row_cos2(ys)) / 10000.0

    diff = np.zeros_like(a1, dtype=np.uint8)
    diff[(a1 == 1) & (a2 == 0)] = 1  # mất rừng
    diff[(a1 == 0) & (a2 == 1)] = 2  # bổ sung rừng
    del a1, a2

    total_loss_ha = float((px_ha_row[:, None] * (diff == 1)).sum())
    total_gain_ha = float((px_ha_row[:, None] * (diff == 2)).sum())

    feature_strings = []
    fid = 1
    zones_loss_count = 0
    zones_gain_count = 0
    zones_loss_ha = 0.0
    zones_gain_ha = 0.0

    for geom, val in shapes(diff, mask=(diff > 0), transform=tf):
        coords = geom['coordinates'][0]
        xs = [p[0] for p in coords]
        ys_p = [p[1] for p in coords]
        area_m2_outer = 0.5 * abs(sum(xs[i] * ys_p[i + 1] - xs[i + 1] * ys_p[i] for i in range(len(xs) - 1)))
        lat_c = 2.0 * math.atan(math.exp((sum(ys_p) / len(ys_p) / ORIGIN_SHIFT) * math.pi)) - math.pi / 2.0
        cos2_c = math.cos(lat_c) ** 2
        if (area_m2_outer * cos2_c) / 10000.0 < MIN_ZONE_HA:
            continue

        poly = shape(geom).simplify(SIMPLIFY_TOL_M, preserve_topology=True)
        if poly.is_empty:
            continue

        area_ha = (poly.area * cos2_c) / 10000.0
        if area_ha < MIN_ZONE_HA:
            continue

        area_ha_round = round(area_ha, 2)
        kind = 'loss' if val == 1 else 'gain'
        if val == 1:
            zones_loss_count += 1
            zones_loss_ha += area_ha
        else:
            zones_gain_count += 1
            zones_gain_ha += area_ha

        poly_ll = shapely.transform(poly, vec_m2ll)
        geom_json = shapely.to_geojson(poly_ll)
        feature_strings.append(
            f'{{"type":"Feature","id":{fid},"properties":{{"kind":"{kind}","area_ha":{area_ha_round}}},"geometry":{geom_json}}}'
        )
        fid += 1

    geojson_str = '{"type":"FeatureCollection","features":[' + ','.join(feature_strings) + ']}'
    out_path = os.path.join(ZONES_DIR, f'{from_y}_{to_y}.geojson.gz')
    os.makedirs(ZONES_DIR, exist_ok=True)
    with gzip.open(out_path, 'wb', compresslevel=6) as gz:
        gz.write(geojson_str.encode('utf-8'))

    key = f'{from_y}_{to_y}'
    stats = {
        'from': from_y,
        'to': to_y,
        'total_loss_ha': round(total_loss_ha, 1),
        'total_gain_ha': round(total_gain_ha, 1),
        'zones_loss_count': zones_loss_count,
        'zones_loss_ha': round(zones_loss_ha, 1),
        'zones_gain_count': zones_gain_count,
        'zones_gain_ha': round(zones_gain_ha, 1),
    }
    print(f'[OK] {key} | loss={stats["total_loss_ha"]}ha ({zones_loss_count} khoanh) | gain={stats["total_gain_ha"]}ha ({zones_gain_count} khoanh) | {time.time() - t0:.1f}s', flush=True)
    return key, stats


def main():
    t_start = time.time()
    os.makedirs(ZONES_DIR, exist_ok=True)
    pairs = [(y1, y2) for i, y1 in enumerate(YEARS) for y2 in YEARS[i + 1:]]
    print(f'Trich xuat khoanh vung bien dong rung (>= {MIN_ZONE_HA} ha) cho {len(pairs)} cap nam...')

    summary = {}
    workers = min(4, os.cpu_count() or 2)
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for key, stats in pool.map(process_pair, pairs):
            summary[key] = stats

    summary_path = os.path.join(ZONES_DIR, 'summary.json')
    with open(summary_path, 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    print(f'Hoan tat {len(pairs)} cap nam trong {time.time() - t_start:.1f}s -> {summary_path}')


if __name__ == '__main__':
    main()
