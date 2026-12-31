import type { PlaceGroup, UserRole } from '../../types/domain';

export type PortalRole = 'quan_tri' | 'quan_ly' | 'bien_tap';

export type PortalTabId =
  | 'overview'
  | 'monitor'
  | 'proposals'
  | 'import'
  | 'batches'
  | 'users';

export const PORTAL_PAGE_SIZE = 10;

export const POINT_TABLE_OPTIONS: PlaceGroup[] = [
  'dan_cu',
  'hanh_chinh',
  'kx_diem',
  'sv_diem',
  'tv_diem'
];

export const LINE_TABLE_OPTIONS: PlaceGroup[] = ['kx_tuyen', 'tv_tuyen'];

export const ALL_PLACE_TABLE_OPTIONS: PlaceGroup[] = [
  ...POINT_TABLE_OPTIONS,
  ...LINE_TABLE_OPTIONS
];

export const PORTAL_TABLE_LABELS: Record<string, string> = {
  dan_cu: 'Dân cư',
  hanh_chinh: 'Hành chính',
  kx_diem: 'KT-XH (Điểm)',
  sv_diem: 'Sơn văn',
  tv_diem: 'Thủy văn (Điểm)',
  kx_tuyen: 'KT-XH/GT (Tuyến)',
  tv_tuyen: 'Thủy văn (Tuyến)'
};

export const PORTAL_ROLE_META: Record<UserRole, { label: string; badgeCls: string }> = {
  quan_tri: { label: 'Quản trị viên', badgeCls: 'bg-teal-100 text-teal-800 border-teal-200' },
  quan_ly: { label: 'Cán bộ quản lý', badgeCls: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  bien_tap: { label: 'Biên tập bản đồ', badgeCls: 'bg-sky-100 text-sky-800 border-sky-200' },
  dia_chinh: { label: 'Địa chính', badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  kiem_lam: { label: 'Kiểm lâm', badgeCls: 'bg-amber-100 text-amber-800 border-amber-200' },
  khach: { label: 'Khách', badgeCls: 'bg-slate-100 text-slate-700 border-slate-200' }
};

export const PORTAL_STATUS_META: Record<string, { label: string; cls: string }> = {
  cho_xu_ly: { label: 'Chờ xử lý', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  dang_xu_ly: { label: 'Đã tiếp thu', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  da_xu_ly: { label: 'Đã xử lý', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  cho_duyet: { label: 'Chờ duyệt', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  da_duyet: { label: 'Đã duyệt', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  tu_choi: { label: 'Từ chối', cls: 'bg-red-100 text-red-800 border-red-200' }
};

export const PORTAL_ACTION_LABELS: Record<string, string> = {
  them: 'Thêm mới',
  sua: 'Chỉnh sửa',
  xoa: 'Xóa'
};

export const EXPORT_CRS_OPTIONS = [
  { value: 'EPSG:3405', label: 'VN-2000 mặc định (UTM 48N · 105°00′)' },
  { value: 'VN2000_TM3_106_5', label: 'VN-2000 Thái Nguyên (múi 3° · 106°30′)' },
  { value: 'VN2000_TM3_105_0', label: 'VN-2000 múi 3° (105°00′)' },
  { value: 'EPSG:3406', label: 'VN-2000 UTM 49N (múi 6° · 111°00′)' },
  { value: 'EPSG:4326', label: 'WGS-84 (EPSG:4326)' }
];

export interface PortalBatchRecord {
  id: number;
  source_table: PlaceGroup;
  file_name: string;
  so_dong_cu: number;
  so_dong_moi: number;
  nguoi_gui: string;
  ghi_chu?: string | null;
  nguoi_duyet?: string | null;
  ly_do_tu_choi?: string | null;
  trang_thai: 'cho_duyet' | 'da_duyet' | 'tu_choi' | string;
  ngay_tao: string;
  ngay_duyet?: string | null;
}

export interface PortalUserRecord {
  id: number;
  username: string;
  ho_ten: string;
  vai_tro: UserRole;
  trang_thai: 'hoat_dong' | 'khoa' | string;
  is_online?: boolean;
  has_session?: boolean;
}

export interface MonitorClientEntry {
  is_guest?: boolean;
  user?: string | null;
  ho_ten?: string | null;
  vai_tro?: UserRole;
  ip: string;
  last_path?: string;
  requests_1h: number;
  last_seen: string;
  online_5m?: boolean;
}

export interface MonitorRequestEntry {
  method: string;
  path: string;
  status: number;
  ms: number;
  time: string;
  user?: string | null;
  ho_ten?: string | null;
  ip: string;
}

export interface ServerStatusSnapshot {
  hostname?: string;
  platform?: string;
  node_version?: string;
  uptime_sec?: number;
  started_at?: string;
  cpu?: { load_1m?: number };
  memory?: {
    sys_used_pct?: number;
    sys_used_mb?: number;
    sys_total_mb?: number;
    rss_mb?: number;
  };
  traffic?: {
    logged_in_5m?: number;
    guests_5m?: number;
    logged_in_1h?: number;
    guests_1h?: number;
    total_requests?: number;
  };
  database?: {
    connected?: boolean;
    total_connections?: number;
    active_queries?: number;
  };
  recent_clients?: MonitorClientEntry[];
  recent_requests?: MonitorRequestEntry[];
}

export interface CrsCandidate {
  code: string;
  label: string;
  is_projected?: boolean;
  match_pct?: number;
  sample_inside?: number;
  sample_total?: number;
}

export interface GeoJsonInspectResult {
  can_apply: boolean;
  target_table: PlaceGroup;
  message: string;
  current_count: number;
  totalFeatures: number;
  geomTypes?: Record<string, number>;
  missing_or_invalid_maxa?: number;
  isProjected?: boolean;
  auto_reprojected?: boolean;
  source_crs?: string;
  source_crs_label?: string;
  normalized_geojson?: GeoJSON.FeatureCollection;
  original_crs_candidates?: CrsCandidate[];
  crs_candidates?: CrsCandidate[];
  crs_options?: CrsCandidate[];
}

export function isPortalRole(role: UserRole | undefined | null): role is PortalRole {
  return role === 'quan_tri' || role === 'quan_ly' || role === 'bien_tap';
}

export function fmtDateTime(val?: string | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

export function fmtUptime(sec?: number): string {
  const s = Math.max(0, Number(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d}n ${h}g ${m}p` : h > 0 ? `${h}g ${m}p` : `${m}p ${s % 60}s`;
}

export function paginateItems<T>(items: T[], page: number, size = PORTAL_PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * size;
  return {
    page: safePage,
    totalPages,
    from: items.length === 0 ? 0 : start + 1,
    to: Math.min(start + size, items.length),
    slice: items.slice(start, start + size)
  };
}
