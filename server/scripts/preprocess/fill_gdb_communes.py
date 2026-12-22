"""
Chuẩn hóa 7 file GeoJSON địa danh 1:25.000 trong DuLieuTongHop/DATA/CSDL/:
  1. Điền maTinh = '19' cho toàn bộ đối tượng.
  2. Điền maXa (mã 92 xã/phường mới từ DPDVHC2Cap.shp) theo thứ tự ưu tiên:
       - Giữ mã maXa sẵn có nếu hợp lệ (HanhChinh).
       - Đối chiếu tên xã mới (ten_XaMoi / DVHCXaMoi) với DPDVHC2Cap.ten.
       - Giao không gian (Points: intersects; Lines: xã chứa đoạn tuyến dài nhất).
  3. Phát hiện & chuyển đổi thật tọa độ từ EPSG:3405 (mét) sang EPSG:4326 (độ)
     nếu file GeoJSON bị ghi sai nhãn CRS84 trong khi giá trị vẫn ở hệ mét.

Script an toàn khi chạy lại nhiều lần (idempotent).
"""

import json
import os
import pyogrio
from pyproj import Transformer
from shapely.geometry import mapping, shape
from shapely.ops import transform as shapely_transform
from shapely.strtree import STRtree

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
CSDL_DIR = os.path.join(BASE_DIR, 'DuLieuTongHop', 'DATA', 'CSDL')
XA_SHP = os.path.join(BASE_DIR, 'DuLieuTongHop', 'ThaiNguyen_RanhGioi', 'ThaiNguyenPhuongXa', 'DPDVHC2Cap.shp')

FILES = [
    ('xuLy_DanCu.geojson', 'ten_XaMoi'),
    ('xuLy_HanhChinh.geojson', None),
    ('xuLy_KXDiem.geojson', None),
    ('xuLy_KXTuyen.geojson', None),
    ('xuLy_SVDiem.geojson', 'DVHCXaMoi'),
    ('xuLy_TVDiem.geojson', 'DVHCXaMoi'),
    ('xuLy_TVTuyen.geojson', None),
]


def load_communes():
    xa = pyogrio.read_dataframe(XA_SHP)[['maDonViHan', 'ten', 'geometry']].copy()
    xa['code'] = xa['maDonViHan'].astype(str).str.strip()
    xa['name'] = xa['ten'].astype(str).str.strip()
    valid_codes = set(xa['code'])
    name_to_code = {row['name'].lower(): row['code'] for _, row in xa.iterrows()}
    geoms = list(xa['geometry'])
    codes = list(xa['code'])
    tree = STRtree(geoms)
    return valid_codes, name_to_code, geoms, codes, tree


def is_projected_meters(geom) -> bool:
    if geom is None or geom.is_empty:
        return False
    minx, miny, maxx, maxy = geom.bounds
    return max(abs(minx), abs(maxx)) > 180.0 or max(abs(miny), abs(maxy)) > 90.0


def main():
    valid_codes, name_to_code, xa_geoms, xa_codes, tree = load_communes()
    to_4326 = Transformer.from_crs('EPSG:3405', 'EPSG:4326', always_xy=True).transform
    to_3405 = Transformer.from_crs('EPSG:4326', 'EPSG:3405', always_xy=True).transform

    print('=' * 88)
    print('  CHUAN HOA maTinh, maXa & HE TOA DO EPSG:4326 CHO 7 FILE GEOJSON DIA DANH')
    print('=' * 88)

    for fname, name_col in FILES:
        fpath = os.path.join(CSDL_DIR, fname)
        with open(fpath, 'r', encoding='utf-8') as f:
            data = json.load(f)

        stats = {
            'total': len(data['features']),
            'kept_code': 0,
            'by_name': 0,
            'by_spatial': 0,
            'missing_ma_xa': 0,
            'reprojected': 0,
            'null_geom': 0,
        }
        missing_samples = []
        mismatch_samples = []

        for ft in data['features']:
            props = ft.setdefault('properties', {})
            props['maTinh'] = '19'

            raw_geom = ft.get('geometry')
            geom_orig = shape(raw_geom) if raw_geom else None
            if geom_orig is None or geom_orig.is_empty:
                stats['null_geom'] += 1
                geom_3405 = None
                geom_4326 = None
            elif is_projected_meters(geom_orig):
                geom_3405 = geom_orig
                geom_4326 = shapely_transform(to_4326, geom_orig)
                ft['geometry'] = mapping(geom_4326)
                stats['reprojected'] += 1
            else:
                geom_4326 = geom_orig
                geom_3405 = shapely_transform(to_3405, geom_orig)

            # Tìm mã xã theo không gian (EPSG:3405)
            spatial_code = None
            if geom_3405 is not None:
                cand_idx = list(tree.query(geom_3405, predicate='intersects'))
                if len(cand_idx) == 1:
                    spatial_code = xa_codes[cand_idx[0]]
                elif len(cand_idx) > 1:
                    best_code = xa_codes[cand_idx[0]]
                    best_len = -1.0
                    for idx in cand_idx:
                        inter = geom_3405.intersection(xa_geoms[idx])
                        length = inter.length if hasattr(inter, 'length') else 0.0
                        if length > best_len:
                            best_len = length
                            best_code = xa_codes[idx]
                    spatial_code = best_code

            # Điền maXa theo thứ tự ưu tiên: sẵn có -> tên xã mới -> giao không gian
            existing_code = str(props.get('maXa')).strip() if props.get('maXa') not in (None, '', ' ') else ''
            name_val = str(props.get(name_col)).strip() if (name_col and props.get(name_col) not in (None, '', ' ')) else ''
            name_code = name_to_code.get(name_val.lower()) if name_val else None

            if existing_code and existing_code in valid_codes:
                props['maXa'] = existing_code
                stats['kept_code'] += 1
                if spatial_code and spatial_code != existing_code:
                    mismatch_samples.append((props.get('OBJECTID'), existing_code, spatial_code))
            elif name_code:
                props['maXa'] = name_code
                stats['by_name'] += 1
                if spatial_code and spatial_code != name_code:
                    mismatch_samples.append((props.get('OBJECTID'), name_code, spatial_code))
            elif spatial_code:
                props['maXa'] = spatial_code
                stats['by_spatial'] += 1
            else:
                props['maXa'] = None
                stats['missing_ma_xa'] += 1
                missing_samples.append((
                    props.get('OBJECTID'),
                    props.get('tendiaDanh') or props.get('TT_diaDanh'),
                    'null_geom' if geom_3405 is None else 'outside_xa',
                ))

        data['crs'] = {'type': 'name', 'properties': {'name': 'urn:ogc:def:crs:OGC:1.3:CRS84'}}

        with open(fpath, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False)

        print(
            f"{fname:24s} | total={stats['total']:4d} | kept={stats['kept_code']:2d} "
            f"| name={stats['by_name']:4d} | spatial={stats['by_spatial']:3d} "
            f"| null_maXa={stats['missing_ma_xa']:2d} | reproj={stats['reprojected']:4d} "
            f"| mismatch={len(mismatch_samples):3d}"
        )
        if missing_samples:
            print(f'   -> Thieu maXa: {missing_samples}')
        if mismatch_samples and len(mismatch_samples) <= 5:
            print(f'   -> Lech nhe (ten/ma vs vi tri): {mismatch_samples}')

    print('=' * 88)
    print('[OK] Da cap nhat xong ca 7 file trong DuLieuTongHop/DATA/CSDL/')


if __name__ == '__main__':
    main()
