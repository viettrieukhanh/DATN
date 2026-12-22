"""
Sinh bộ XYZ Web Mercator tiles (z7–z13) từ các file GeoTIFF đã xử lý trong
DuLieuTongHop/DATA/XuLyData/Raster/ phục vụ hiển thị bản đồ 3D trên MapLibre GL JS:
  - tiles/terrain/{z}/{x}/{y}.png          (Mapbox Terrain-RGB từ DEM, đã lấp mượt biên NoData)
  - tiles/elevation_bands/{z}/{x}/{y}.png  (Phân tầng đai cao DEM)
  - tiles/slope/{z}/{x}/{y}.png            (Phân cấp độ dốc Slope)
  - tiles/forest/{2017..2025}/{z}/{x}/{y}.png (Lớp phủ rừng từng năm)
  - tiles/metadata.json                    (Thông số bounds, zoom, các năm sẵn có)
"""

import argparse
import json
import math
import os
import time
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
from PIL import Image, ImageFilter
from rasterio.fill import fillnodata

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
RASTER_DIR = os.path.join(BASE_DIR, 'DuLieuTongHop', 'DATA', 'XuLyData', 'Raster')
TILES_DIR = os.path.join(BASE_DIR, 'tiles')

MIN_ZOOM = 7
MAX_ZOOM = 13
TERRAIN_MAX_ZOOM = 14
FOREST_MASK_MAX_ZOOM = 14
TILE_SIZE = 256
ORIGIN_SHIFT = 20037508.342789244
FOREST_YEARS = list(range(2017, 2026))
MAX_WORKERS = min(8, os.cpu_count() or 4)


def mercator_to_lonlat(x: float, y: float) -> tuple[float, float]:
    lon = (x / ORIGIN_SHIFT) * 180.0
    lat = math.degrees(2.0 * math.atan(math.exp((y / ORIGIN_SHIFT) * math.pi)) - math.pi / 2.0)
    return round(lon, 6), round(lat, 6)


def iter_tiles_for_bounds(bounds: rasterio.coords.BoundingBox, z: int):
    tile_span = (2.0 * ORIGIN_SHIFT) / (1 << z)
    x0 = int(math.floor((bounds.left + ORIGIN_SHIFT) / tile_span))
    x1 = int(math.floor((bounds.right + ORIGIN_SHIFT) / tile_span))
    y0 = int(math.floor((ORIGIN_SHIFT - bounds.top) / tile_span))
    y1 = int(math.floor((ORIGIN_SHIFT - bounds.bottom) / tile_span))
    for x in range(x0, x1 + 1):
        minx = -ORIGIN_SHIFT + x * tile_span
        for y in range(y0, y1 + 1):
            maxy = ORIGIN_SHIFT - y * tile_span
            yield x, y, minx, maxy, tile_span


def sample_coords(minx: float, maxy: float, tile_span: float, bounds, width: int, height: int):
    px_w = (bounds.right - bounds.left) / width
    px_h = (bounds.top - bounds.bottom) / height
    step = tile_span / TILE_SIZE
    mx = minx + (np.arange(TILE_SIZE, dtype=np.float64) + 0.5) * step
    my = maxy - (np.arange(TILE_SIZE, dtype=np.float64) + 0.5) * step
    fx = (mx - bounds.left) / px_w - 0.5
    fy = (bounds.top - my) / px_h - 0.5
    return fx, fy


def sample_nearest(arr: np.ndarray, fx: np.ndarray, fy: np.ndarray, fill_val):
    h, w = arr.shape
    ix = np.rint(fx).astype(np.int32)
    iy = np.rint(fy).astype(np.int32)
    out_x = (ix < 0) | (ix >= w)
    out_y = (iy < 0) | (iy >= h)
    patch = arr[np.clip(iy, 0, h - 1)[:, None], np.clip(ix, 0, w - 1)[None, :]].copy()
    if out_x.any() or out_y.any():
        oob = out_y[:, None] | out_x[None, :]
        patch[oob] = fill_val
    return patch


def sample_bilinear_zero(arr: np.ndarray, fx: np.ndarray, fy: np.ndarray) -> np.ndarray:
    """Lấy mẫu song tuyến tính với giá trị ngoài biên bằng 0.0 (không kẹp mép gây sọc ngang/dọc)."""
    h, w = arr.shape
    x0 = np.floor(fx).astype(np.int32)
    y0 = np.floor(fy).astype(np.int32)
    x1 = x0 + 1
    y1 = y0 + 1
    wx = np.clip(fx - x0, 0.0, 1.0).astype(np.float32)[None, :]
    wy = np.clip(fy - y0, 0.0, 1.0).astype(np.float32)[:, None]

    def fetch(iy: np.ndarray, ix: np.ndarray) -> np.ndarray:
        ok_y = (iy >= 0) & (iy < h)
        ok_x = (ix >= 0) & (ix < w)
        val = arr[np.clip(iy, 0, h - 1)[:, None], np.clip(ix, 0, w - 1)[None, :]]
        return np.where(ok_y[:, None] & ok_x[None, :], val, 0.0)

    top = fetch(y0, x0) * (1.0 - wx) + fetch(y0, x1) * wx
    bot = fetch(y1, x0) * (1.0 - wx) + fetch(y1, x1) * wx
    return top * (1.0 - wy) + bot * wy


def sample_bilinear_masked(arr: np.ndarray, valid: np.ndarray, fx: np.ndarray, fy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Lấy mẫu song tuyến tính cho raster có NoData, tránh lem giá trị NoData ở đường biên."""
    h, w = arr.shape
    ix = np.rint(fx).astype(np.int32)
    iy = np.rint(fy).astype(np.int32)
    in_bounds = ((iy >= 0) & (iy < h))[:, None] & ((ix >= 0) & (ix < w))[None, :]

    cix = np.clip(ix, 0, w - 1)
    ciy = np.clip(iy, 0, h - 1)
    near_val = arr[ciy[:, None], cix[None, :]]
    near_ok = in_bounds & valid[ciy[:, None], cix[None, :]]

    x0 = np.floor(fx).astype(np.int32)
    y0 = np.floor(fy).astype(np.int32)
    x1 = x0 + 1
    y1 = y0 + 1
    can_bi = (
        ((y0 >= 0) & (y1 < h))[:, None]
        & ((x0 >= 0) & (x1 < w))[None, :]
    )

    cx0 = np.clip(x0, 0, w - 1)
    cy0 = np.clip(y0, 0, h - 1)
    cx1 = np.clip(x1, 0, w - 1)
    cy1 = np.clip(y1, 0, h - 1)

    all_ok = (
        can_bi
        & valid[cy0[:, None], cx0[None, :]]
        & valid[cy0[:, None], cx1[None, :]]
        & valid[cy1[:, None], cx0[None, :]]
        & valid[cy1[:, None], cx1[None, :]]
    )

    wx = np.clip(fx - x0, 0.0, 1.0).astype(np.float32)[None, :]
    wy = np.clip(fy - y0, 0.0, 1.0).astype(np.float32)[:, None]
    bi_val = (
        (arr[cy0[:, None], cx0[None, :]] * (1.0 - wx) + arr[cy0[:, None], cx1[None, :]] * wx) * (1.0 - wy)
        + (arr[cy1[:, None], cx0[None, :]] * (1.0 - wx) + arr[cy1[:, None], cx1[None, :]] * wx) * wy
    )

    out_val = np.where(all_ok, bi_val, near_val)
    return out_val, near_ok


def encode_terrain_rgb(elev_m: np.ndarray) -> np.ndarray:
    """Mã hóa cao độ (m) sang Mapbox Terrain-RGB: H = -10000 + 0.1*(R*65536 + G*256 + B)."""
    clamped = np.clip(elev_m, -1000.0, 9000.0)
    encoded = np.rint((clamped + 10000.0) * 10.0).astype(np.uint32)
    rgb = np.empty((*elev_m.shape, 3), dtype=np.uint8)
    rgb[..., 0] = (encoded >> 16) & 255
    rgb[..., 1] = (encoded >> 8) & 255
    rgb[..., 2] = encoded & 255
    return rgb


def build_padded_exterior_surface(dem: np.ndarray, valid_mask: np.ndarray, scale: int = 8, pad: int = 200) -> np.ndarray:
    """
    Tạo bề mặt ngoại suy 2D có đệm biên 4 phía (~24 km) trên lưới giảm mẫu 8x:
    nội suy mượt từ rìa tỉnh rồi hạ dần đều theo bán kính về 0 m, loại bỏ hoàn toàn vệt sọc khi kẹp mép.
    """
    h, w = dem.shape
    ch, cw = h // scale, w // scale

    dem_clean = np.where(valid_mask, dem, 0.0).astype(np.float32)
    cnt = valid_mask[:ch * scale, :cw * scale].reshape(ch, scale, cw, scale).sum(axis=(1, 3))
    val_sum = dem_clean[:ch * scale, :cw * scale].reshape(ch, scale, cw, scale).sum(axis=(1, 3))

    coarse_valid = cnt > 0
    coarse = np.zeros((ch, cw), dtype=np.float32)
    coarse[coarse_valid] = val_sum[coarse_valid] / cnt[coarse_valid]

    ph, pw = ch + 2 * pad, cw + 2 * pad
    padded_coarse = np.zeros((ph, pw), dtype=np.float32)
    padded_valid = np.zeros((ph, pw), dtype=bool)
    padded_coarse[pad:pad + ch, pad:pad + cw] = coarse
    padded_valid[pad:pad + ch, pad:pad + cw] = coarse_valid

    padded_filled = fillnodata(padded_coarse, mask=padded_valid, max_search_distance=800, smoothing_iterations=2)
    padded_filled = np.nan_to_num(padded_filled, nan=0.0)

    mask_img = Image.fromarray(padded_valid.astype(np.uint8) * 255, mode='L')
    blurred = np.asarray(mask_img.filter(ImageFilter.GaussianBlur(radius=30)), dtype=np.float32) / 255.0
    weight = np.where(padded_valid, 1.0, np.clip(blurred * 2.0, 0.0, 1.0))
    return (padded_filled * weight).astype(np.float32)


def sample_terrain_elev(
    dem_raw: np.ndarray,
    dem_valid: np.ndarray,
    padded_surface: np.ndarray,
    fx: np.ndarray,
    fy: np.ndarray,
    scale: int = 8,
    pad: int = 200,
) -> np.ndarray:
    dem_val, valid_here = sample_bilinear_masked(dem_raw, dem_valid, fx, fy)
    ext_val = sample_bilinear_zero(padded_surface, (fx + 0.5) / scale - 0.5 + pad, (fy + 0.5) / scale - 0.5 + pad)
    return np.where(valid_here, dem_val, ext_val)


def colorize_elevation_bands(elev: np.ndarray, valid: np.ndarray) -> np.ndarray:
    rgba = np.zeros((*elev.shape, 4), dtype=np.uint8)
    bands = [
        (elev < 50.0, (59, 157, 111, 200)),
        ((elev >= 50.0) & (elev < 150.0), (120, 198, 121, 200)),
        ((elev >= 150.0) & (elev < 300.0), (217, 240, 163, 205)),
        ((elev >= 300.0) & (elev < 500.0), (254, 224, 139, 210)),
        ((elev >= 500.0) & (elev < 800.0), (253, 174, 97, 215)),
        ((elev >= 800.0) & (elev < 1100.0), (244, 109, 67, 220)),
        (elev >= 1100.0, (165, 0, 38, 225)),
    ]
    for cond, color in bands:
        m = valid & cond
        if m.any():
            rgba[m] = color
    return rgba


def colorize_slope(slope: np.ndarray, valid: np.ndarray) -> np.ndarray:
    rgba = np.zeros((*slope.shape, 4), dtype=np.uint8)
    bands = [
        (slope < 5.0, (34, 197, 94, 190)),
        ((slope >= 5.0) & (slope < 15.0), (234, 179, 8, 200)),
        ((slope >= 15.0) & (slope < 25.0), (249, 115, 22, 215)),
        ((slope >= 25.0) & (slope < 35.0), (239, 68, 68, 225)),
        (slope >= 35.0, (147, 51, 234, 230)),
    ]
    for cond, color in bands:
        m = valid & cond
        if m.any():
            rgba[m] = color
    return rgba


def colorize_forest(forest_state: np.ndarray) -> np.ndarray:
    """Tô màu lớp phủ rừng: 1 = rừng hiện hữu (xanh), 2 = mất rừng so với năm trước (đỏ)."""
    rgba = np.zeros((*forest_state.shape, 4), dtype=np.uint8)
    m_forest = forest_state == 1
    if m_forest.any():
        rgba[m_forest] = (21, 128, 61, 215)
    m_loss = forest_state == 2
    if m_loss.any():
        rgba[m_loss] = (239, 68, 68, 235)
    return rgba


def save_png(arr: np.ndarray, out_path: str, mode: str) -> None:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    Image.fromarray(arr, mode=mode).save(out_path, format='PNG', optimize=False, compress_level=6)


def save_bin(arr: np.ndarray, out_path: str) -> None:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'wb') as f:
        f.write(zlib.compress(arr.astype(np.uint8).tobytes(), level=6))


def generate_tile_set(name: str, out_subdir: str, bounds, width: int, height: int, render_fn, mode: str = 'RGBA', ext: str = 'png', max_zoom: int = MAX_ZOOM) -> int:
    t0 = time.time()
    tasks = []
    for z in range(MIN_ZOOM, max_zoom + 1):
        for x, y, minx, maxy, span in iter_tiles_for_bounds(bounds, z):
            out_path = os.path.join(TILES_DIR, out_subdir, str(z), str(x), f'{y}.{ext}')
            tasks.append((z, x, y, minx, maxy, span, out_path))

    def process_one(item):
        _z, _x, _y, minx, maxy, span, out_path = item
        fx, fy = sample_coords(minx, maxy, span, bounds, width, height)
        out_arr = render_fn(fx, fy)
        if ext == 'bin':
            save_bin(out_arr, out_path)
        else:
            save_png(out_arr, out_path, mode)

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        list(pool.map(process_one, tasks))

    print(f'[OK] {name:<22} -> {len(tasks)} tiles ({time.time() - t0:.1f}s)')
    return len(tasks)


def main():
    parser = argparse.ArgumentParser(description='Sinh XYZ tiles 3D cho WebGIS Thai Nguyen.')
    parser.add_argument(
        '--only',
        nargs='*',
        choices=['terrain', 'elevation_bands', 'slope', 'forest', 'forest_mask', 'forest_grid', 'terrain_grid'],
        help='Chi chay lai cac nhom lop duoc chi dinh (mac dinh chay tat ca).',
    )
    args = parser.parse_args()
    targets = set(args.only) if args.only else {'terrain', 'elevation_bands', 'slope', 'forest', 'forest_grid', 'terrain_grid'}

    t_start = time.time()
    print('=' * 70)
    print('  TIEN XU LY RASTER -> XYZ TILES 3D (z7 - z13) | THAI NGUYEN')
    print('=' * 70)

    # 1. DEM: Terrain-RGB + Elevation Bands
    dem_path = os.path.join(RASTER_DIR, 'DEM_ThaiNguyen.tif')
    with rasterio.open(dem_path) as src:
        bounds = src.bounds
        h, w = src.height, src.width
        need_dem = 'terrain' in targets or 'elevation_bands' in targets
        if need_dem:
            dem_raw = src.read(1)
            dem_nd = src.nodata
            dem_valid = np.isfinite(dem_raw) & (dem_raw > -1000.0)
            if dem_nd is not None:
                dem_valid &= (dem_raw != dem_nd)

    if need_dem:
        if 'terrain' in targets:
            t_fill = time.time()
            padded_surface = build_padded_exterior_surface(dem_raw, dem_valid)
            print(f'[1/5] Da tao be mat dem 2D muot quanh bien trong {time.time() - t_fill:.2f}s')

            generate_tile_set(
                'DEM Terrain-RGB',
                'terrain',
                bounds, w, h,
                lambda fx, fy: encode_terrain_rgb(
                    sample_terrain_elev(dem_raw, dem_valid, padded_surface, fx, fy)
                ),
                mode='RGB',
                max_zoom=TERRAIN_MAX_ZOOM,
            )
            del padded_surface

        if 'elevation_bands' in targets:
            generate_tile_set(
                'DEM Elevation Bands',
                'elevation_bands',
                bounds, w, h,
                lambda fx, fy: colorize_elevation_bands(*sample_bilinear_masked(dem_raw, dem_valid, fx, fy)),
            )
        del dem_raw, dem_valid

    # 2. Slope
    if 'slope' in targets:
        slope_path = os.path.join(RASTER_DIR, 'Slope_ThaiNguyen.tif')
        with rasterio.open(slope_path) as src:
            slope_raw = src.read(1)
            slope_nd = src.nodata
            slope_valid = np.isfinite(slope_raw) & (slope_raw >= 0.0)
            if slope_nd is not None:
                slope_valid &= (slope_raw != slope_nd)

        print('[2/5] Dang cat tiles Do doc (Slope)...')
        generate_tile_set(
            'Slope',
            'slope',
            bounds, w, h,
            lambda fx, fy: colorize_slope(*sample_bilinear_masked(slope_raw, slope_valid, fx, fy)),
        )
        del slope_raw, slope_valid

    # 3. Forest 2017–2025 (2018+ tô đỏ phần mất rừng so với năm liền trước Y-1 -> Y)
    available_years = [y for y in FOREST_YEARS if os.path.exists(os.path.join(RASTER_DIR, f'Rung{y}.tif'))]
    if 'forest' in targets:
        print('[3/4] Dang cat tiles Phu rung (2017 - 2025, to do mat rung Y-1 -> Y)...')
        prev_year = None
        prev_forest = None
        for year in available_years:
            fpath = os.path.join(RASTER_DIR, f'Rung{year}.tif')
            with rasterio.open(fpath) as src:
                forest_raw = src.read(1)
            if prev_forest is not None and prev_year == year - 1:
                state_arr = forest_raw.copy()
                state_arr[(prev_forest == 1) & (forest_raw == 0)] = 2
            else:
                state_arr = forest_raw
            generate_tile_set(
                f'Rung {year}',
                os.path.join('forest', str(year)),
                bounds, w, h,
                lambda fx, fy, arr=state_arr: colorize_forest(sample_nearest(arr, fx, fy, 3)),
            )
            prev_forest = forest_raw
            prev_year = year
            del state_arr
        del prev_forest

    # 4. Forest raw mask nén (dùng ghép cặp khoảng năm động /tiles/forest-range/:from/:to)
    if 'forest_mask' in targets:
        print('[4/5] Dang sinh mask rung nen (2017 - 2025)...')
        for year in available_years:
            fpath = os.path.join(RASTER_DIR, f'Rung{year}.tif')
            with rasterio.open(fpath) as src:
                forest_raw = src.read(1)
            generate_tile_set(
                f'Mask {year}',
                os.path.join('forest_mask', str(year)),
                bounds, w, h,
                lambda fx, fy, arr=forest_raw: sample_nearest(arr, fx, fy, 3),
                ext='bin',
                max_zoom=FOREST_MASK_MAX_ZOOM,
            )
            del forest_raw

    # 4b. Đóng gói toàn bộ 9 năm phủ rừng 15m thành 1 file bitmask Uint16 nén (~3-5 MB) để ghép tile khít 0m
    if 'forest_grid' in targets and available_years:
        t_grid = time.time()
        print('[4b/5] Dang dong goi luoi rung 15m chuan 9 nam...')
        grid = None
        grid_bounds = None
        grid_shape = None
        for year in available_years:
            bit = year - 2017
            fpath = os.path.join(RASTER_DIR, f'Rung{year}.tif')
            with rasterio.open(fpath) as src:
                arr = src.read(1)
                if grid is None:
                    grid = np.zeros(arr.shape, dtype=np.uint16)
                    grid_bounds = src.bounds
                    grid_shape = arr.shape
            valid = arr != 3
            grid[valid] |= np.uint16(0x8000)
            grid[arr == 1] |= np.uint16(1 << bit)
            del arr

        grid_bin_path = os.path.join(TILES_DIR, 'forest_grid_2017_2025.bin')
        with open(grid_bin_path, 'wb') as f:
            f.write(zlib.compress(grid.astype('<u2').tobytes(), level=6))

        grid_meta_path = os.path.join(TILES_DIR, 'forest_grid_meta.json')
        with open(grid_meta_path, 'w', encoding='utf-8') as f:
            json.dump({
                'width': int(grid_shape[1]),
                'height': int(grid_shape[0]),
                'left': float(grid_bounds.left),
                'bottom': float(grid_bounds.bottom),
                'right': float(grid_bounds.right),
                'top': float(grid_bounds.top),
                'years': available_years,
            }, f, indent=2)
        del grid
        print(f'[OK] forest_grid_2017_2025.bin -> {os.path.getsize(grid_bin_path)/1024/1024:.2f} MB ({time.time() - t_grid:.1f}s)')

    # 4c. Đóng gói lưới phân cấp DEM (4 bit thấp) & Độ dốc (4 bit cao) 15 m cho tile động z7-z19
    if 'terrain_grid' in targets:
        t_tg = time.time()
        print('[4c/5] Dang dong goi luoi phan lop DEM & Do doc 15m...')
        with rasterio.open(os.path.join(RASTER_DIR, 'DEM_ThaiNguyen.tif')) as src_dem:
            dem_arr = src_dem.read(1)
            dem_nd = src_dem.nodata
            tg_bounds = src_dem.bounds
            tg_shape = dem_arr.shape
            dem_ok = np.isfinite(dem_arr) & (dem_arr > -1000.0)
            if dem_nd is not None:
                dem_ok &= (dem_arr != dem_nd)

        with rasterio.open(os.path.join(RASTER_DIR, 'Slope_ThaiNguyen.tif')) as src_slope:
            slope_arr = src_slope.read(1)
            slope_nd = src_slope.nodata
            if slope_arr.shape != tg_shape or src_slope.bounds != tg_bounds:
                raise ValueError('DEM_ThaiNguyen.tif va Slope_ThaiNguyen.tif khong khop kich thuoc/bounds.')
            slope_ok = np.isfinite(slope_arr) & (slope_arr >= 0.0)
            if slope_nd is not None:
                slope_ok &= (slope_arr != slope_nd)

        packed = np.zeros(tg_shape, dtype=np.uint8)
        elev_cls = np.zeros(tg_shape, dtype=np.uint8)
        elev_cls[dem_ok & (dem_arr < 50.0)] = 1
        elev_cls[dem_ok & (dem_arr >= 50.0) & (dem_arr < 150.0)] = 2
        elev_cls[dem_ok & (dem_arr >= 150.0) & (dem_arr < 300.0)] = 3
        elev_cls[dem_ok & (dem_arr >= 300.0) & (dem_arr < 500.0)] = 4
        elev_cls[dem_ok & (dem_arr >= 500.0) & (dem_arr < 800.0)] = 5
        elev_cls[dem_ok & (dem_arr >= 800.0) & (dem_arr < 1100.0)] = 6
        elev_cls[dem_ok & (dem_arr >= 1100.0)] = 7

        slope_cls = np.zeros(tg_shape, dtype=np.uint8)
        slope_cls[slope_ok & (slope_arr < 5.0)] = 1
        slope_cls[slope_ok & (slope_arr >= 5.0) & (slope_arr < 15.0)] = 2
        slope_cls[slope_ok & (slope_arr >= 15.0) & (slope_arr < 25.0)] = 3
        slope_cls[slope_ok & (slope_arr >= 25.0) & (slope_arr < 35.0)] = 4
        slope_cls[slope_ok & (slope_arr >= 35.0)] = 5

        packed = elev_cls | (slope_cls << 4)
        tg_bin_path = os.path.join(TILES_DIR, 'terrain_classes_grid.bin')
        with open(tg_bin_path, 'wb') as f:
            f.write(zlib.compress(packed.tobytes(), level=6))

        tg_meta_path = os.path.join(TILES_DIR, 'terrain_classes_meta.json')
        with open(tg_meta_path, 'w', encoding='utf-8') as f:
            json.dump({
                'width': int(tg_shape[1]),
                'height': int(tg_shape[0]),
                'left': float(tg_bounds.left),
                'bottom': float(tg_bounds.bottom),
                'right': float(tg_bounds.right),
                'top': float(tg_bounds.top),
            }, f, indent=2)
        del dem_arr, slope_arr, elev_cls, slope_cls, packed
        print(f'[OK] terrain_classes_grid.bin -> {os.path.getsize(tg_bin_path)/1024/1024:.2f} MB ({time.time() - t_tg:.1f}s)')

    # 5. Lưu metadata đồng bộ cho frontend
    sw = mercator_to_lonlat(bounds.left, bounds.bottom)
    ne = mercator_to_lonlat(bounds.right, bounds.top)
    metadata = {
        'bounds_4326': [sw[0], sw[1], ne[0], ne[1]],
        'minzoom': MIN_ZOOM,
        'maxzoom': MAX_ZOOM,
        'terrainMaxzoom': TERRAIN_MAX_ZOOM,
        'tileSize': TILE_SIZE,
        'terrainEncoding': 'mapbox',
        'forestYears': available_years,
        'layers': ['terrain', 'elevation_bands', 'slope', 'forest'],
    }
    meta_path = os.path.join(TILES_DIR, 'metadata.json')
    with open(meta_path, 'w', encoding='utf-8') as f:
        json.dump(metadata, f, ensure_ascii=False, indent=2)

    print(f'[5/5] Hoan tat trong {time.time() - t_start:.1f}s -> {meta_path}')


if __name__ == '__main__':
    main()
