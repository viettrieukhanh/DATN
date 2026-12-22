/**
 * Các kiểu dữ liệu chuẩn hóa cho hệ thống WebGIS Địa danh 1:25.000,
 * Địa hình DEM và Giám sát Lớp phủ Rừng tỉnh Thái Nguyên.
 */

export type ModuleMode = 'places' | 'forest' | 'terrain';

export type RasterOverlayLayer = 'none' | 'elevation_bands' | 'slope' | 'forest';

export type ForestCompareMode = 'single' | 'pair' | 'cumulative';

export type ForestChangeFilter = 'all' | 'loss' | 'gain';

export interface ForestZonePairSummary {
  from: number;
  to: number;
  total_loss_ha: number;
  total_gain_ha: number;
  zones_loss_count: number;
  zones_loss_ha: number;
  zones_gain_count: number;
  zones_gain_ha: number;
}

export function resolveForestComparePair(
  mode: ForestCompareMode,
  activeYear: number,
  fromYear: number,
  toYear: number
): { from: number; to: number } {
  if (mode === 'single') {
    return { from: activeYear, to: activeYear };
  }
  if (mode === 'pair') {
    return { from: Math.min(fromYear, toYear), to: Math.max(fromYear, toYear) };
  }
  const safeFrom = Math.min(fromYear, toYear);
  const safeTo = Math.max(safeFrom, Math.min(activeYear, toYear));
  return { from: safeFrom, to: safeTo };
}

export type BaseMapKind = 'street' | 'satellite' | 'map4d';

export type UserRole = 'dia_chinh' | 'bien_tap' | 'kiem_lam' | 'quan_tri' | 'giao_vien';

export interface AuthUser {
  id: number;
  username: string;
  ho_ten: string;
  vai_tro: UserRole;
  ma_xa: string | null;
}

export type PlaceGroup =
  | 'hanh_chinh'
  | 'dan_cu'
  | 'sv_diem'
  | 'tv_diem'
  | 'kx_diem'
  | 'kx_tuyen'
  | 'tv_tuyen';

export interface PlaceLayerMeta {
  label: string;
  color: string;
  textColor: string;
  haloColor: string;
  casingColor?: string;
  geomKind: 'point' | 'line';
  labelMinZoom: number;
}

export type VerificationStatus = 'chua_xac_nhan' | 'da_xac_nhan' | 'can_chinh_sua';

export type ProposalAction = 'them' | 'sua' | 'xoa';
export type ProposalMode = 'none' | 'add_point' | 'add_line';

export interface SelectedPlaceFeature {
  id: number;
  source_table: PlaceGroup;
  ma_xa: string | null;
  ten_xa: string | null;
  properties: Record<string, unknown>;
  geometry: GeoJSON.Geometry | null;
}

export interface SearchPlaceTarget {
  id: number;
  source_table: PlaceGroup;
  ten: string;
  ten_xa: string | null;
  geometry: GeoJSON.Geometry;
}

export interface GeoPointGeometry {
  type: 'Point';
  coordinates: [number, number];
}

export interface GeoMultiPolygonGeometry {
  type: 'MultiPolygon' | 'Polygon';
  coordinates: unknown;
}

export interface ProvinceSummary {
  ma_tinh: string;
  ten_tinh: string;
  so_xa: number;
  dien_tich_km2: number | string;
}

export interface CommuneSummary {
  ma_xa: string;
  ma_tinh: string;
  ten_xa: string;
  dien_tich_km2: number | string;
  tru_so?: string | null;
  sap_nhap_tu?: string | null;
  centroid?: GeoPointGeometry | null;
  do_cao_tb?: number | string | null;
  do_cao_max?: number | string | null;
  do_doc_tb?: number | string | null;
  pct_doc_cao?: number | string | null;
}

export interface CommuneFeatureProperties {
  ma_xa: string;
  ma_tinh: string;
  ten_xa: string;
  dien_tich_km2: number | string;
  tru_so?: string | null;
  sap_nhap_tu?: string | null;
  centroid?: GeoPointGeometry | null;
}

export interface CommuneFeature {
  type: 'Feature';
  id?: string | number;
  properties: CommuneFeatureProperties;
  geometry: GeoMultiPolygonGeometry;
}

export interface CommuneFeatureCollection {
  type: 'FeatureCollection';
  features: CommuneFeature[];
}

export interface TableStatusItem {
  ready: boolean;
  table_exists?: boolean;
  count: number;
}

export interface SystemDataStatus {
  database: string;
  tables: Record<string, TableStatusItem>;
}

export const ROLE_META: Record<UserRole, { label: string; shortLabel: string; canEdit: boolean }> = {
  dia_chinh: {
    label: 'Cán bộ địa chính xã/phường',
    shortLabel: 'Địa chính',
    canEdit: true
  },
  bien_tap: {
    label: 'Cán bộ xử lý địa danh (ArcGIS/QGIS)',
    shortLabel: 'Xử lý địa danh',
    canEdit: false
  },
  kiem_lam: {
    label: 'Kiểm lâm / Cán bộ lâm nghiệp',
    shortLabel: 'Kiểm lâm',
    canEdit: false
  },
  quan_tri: {
    label: 'Quản trị viên hệ thống',
    shortLabel: 'Quản trị',
    canEdit: true
  },
  giao_vien: {
    label: 'Người dùng xem công khai',
    shortLabel: 'Chỉ xem',
    canEdit: false
  }
};

export const PLACE_LAYER_META: Record<PlaceGroup, PlaceLayerMeta> = {
  hanh_chinh: {
    label: 'Hành chính',
    color: '#a855f7',
    textColor: '#f3e8ff',
    haloColor: '#1e1b4b',
    geomKind: 'point',
    labelMinZoom: 10.5
  },
  dan_cu: {
    label: 'Dân cư',
    color: '#2dd4bf',
    textColor: '#fde047',
    haloColor: '#111827',
    geomKind: 'point',
    labelMinZoom: 12
  },
  sv_diem: {
    label: 'Sơn văn',
    color: '#d6a374',
    textColor: '#e7c29f',
    haloColor: '#1c1917',
    geomKind: 'point',
    labelMinZoom: 11.5
  },
  tv_diem: {
    label: 'Thủy văn (Điểm)',
    color: '#38bdf8',
    textColor: '#38bdf8',
    haloColor: '#0c1a2a',
    geomKind: 'point',
    labelMinZoom: 11
  },
  kx_diem: {
    label: 'KT - XH (Điểm)',
    color: '#f8fafc',
    textColor: '#f8fafc',
    haloColor: '#0f172a',
    geomKind: 'point',
    labelMinZoom: 12
  },
  kx_tuyen: {
    label: 'KT - XH / GT (Tuyến)',
    color: '#ffffff',
    textColor: '#ffffff',
    haloColor: '#1e293b',
    casingColor: '#334155',
    geomKind: 'line',
    labelMinZoom: 11
  },
  tv_tuyen: {
    label: 'Thủy văn (Tuyến)',
    color: '#0ea5e9',
    textColor: '#38bdf8',
    haloColor: '#0c1a2a',
    geomKind: 'line',
    labelMinZoom: 11
  }
};

export const PLACE_GROUP_LABEL: Record<PlaceGroup, string> = {
  hanh_chinh: PLACE_LAYER_META.hanh_chinh.label,
  dan_cu: PLACE_LAYER_META.dan_cu.label,
  sv_diem: PLACE_LAYER_META.sv_diem.label,
  tv_diem: PLACE_LAYER_META.tv_diem.label,
  kx_diem: PLACE_LAYER_META.kx_diem.label,
  kx_tuyen: PLACE_LAYER_META.kx_tuyen.label,
  tv_tuyen: PLACE_LAYER_META.tv_tuyen.label
};
