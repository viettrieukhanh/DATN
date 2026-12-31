import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Map as MapIcon,
  Search,
  X
} from 'lucide-react';
import clsx from 'clsx';
import type { ProposalHistoryRecord, ProposalRecord } from '../../types/domain';
import { apiUrl } from '../../services/api';
import {
  ALL_PLACE_TABLE_OPTIONS,
  EXPORT_CRS_OPTIONS,
  LINE_TABLE_OPTIONS,
  POINT_TABLE_OPTIONS,
  PORTAL_ACTION_LABELS,
  PORTAL_STATUS_META,
  PORTAL_TABLE_LABELS,
  fmtDateTime,
  paginateItems
} from './portalTypes';
import { PortalPagination, type PortalDialogState } from './PortalDialog';

type ProposalSubTab = 'points' | 'lines' | 'history';

interface ProposalsTabProps {
  points: ProposalRecord[];
  lines: ProposalRecord[];
  history: ProposalHistoryRecord[];
  isEditor: boolean;
  authToken: string | null;
  apiFetch: (url: string, options?: RequestInit) => Promise<{ res: Response; data: Record<string, unknown> }>;
  onRefresh: () => Promise<void>;
  onSessionExpired: (msg?: string) => void;
  openDialog: (opts: Omit<PortalDialogState, 'onResolve'>) => Promise<string | boolean | undefined | null>;
}

function notifyPortalSync() {
  try {
    window.localStorage.setItem('webgis_portal_sync', String(Date.now()));
  } catch { /* ignore */ }
}

function summarizeDiff(row: {
  loai_thao_tac: string;
  du_lieu_cu?: Record<string, unknown> | null;
  du_lieu_moi?: Record<string, unknown> | null;
  geom_moi?: GeoJSON.Geometry | null;
  ghi_chu?: string | null;
  ly_do_tu_choi?: string | null;
}): string {
  const parts: string[] = [];
  const oldName = typeof row.du_lieu_cu?.tendiadanh === 'string' ? row.du_lieu_cu.tendiadanh : '';
  const newName = typeof row.du_lieu_moi?.tendiadanh === 'string' ? row.du_lieu_moi.tendiadanh : '';
  if (row.loai_thao_tac === 'them' && newName) parts.push(`Thêm: ${newName}`);
  else if (row.loai_thao_tac === 'sua') {
    if (newName && newName !== oldName) parts.push(`Tên: "${oldName}" → "${newName}"`);
    if (row.geom_moi) parts.push('Đề xuất sửa hình học');
  } else if (row.loai_thao_tac === 'xoa') {
    parts.push('Yêu cầu xóa đối tượng');
  }
  if (row.ghi_chu) parts.push(`Ghi chú: ${row.ghi_chu}`);
  if (row.ly_do_tu_choi) parts.push(`Lý do từ chối: ${row.ly_do_tu_choi}`);
  return parts.join(' | ') || '—';
}

/**
 * Tab Đề xuất địa danh (Điểm / Tuyến / Lịch sử rà soát) kèm xuất SHP (.zip) & GeoJSON cho ArcGIS / QGIS.
 */
export const ProposalsTab: React.FC<ProposalsTabProps> = ({
  points,
  lines,
  history,
  isEditor,
  authToken,
  apiFetch,
  onRefresh,
  onSessionExpired,
  openDialog
}) => {
  const [subTab, setSubTab] = useState<ProposalSubTab>('points');
  const [search, setSearch] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [histResultFilter, setHistResultFilter] = useState('');
  const [page, setPage] = useState(1);

  // Xuất dữ liệu popover
  const exportRef = useRef<HTMLDivElement | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportCrs, setExportCrs] = useState('EPSG:3405');
  const [exportAcceptedOnly, setExportAcceptedOnly] = useState(true);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const isHistory = subTab === 'history';
  const tableOptions =
    subTab === 'points'
      ? POINT_TABLE_OPTIONS
      : subTab === 'lines'
        ? LINE_TABLE_OPTIONS
        : ALL_PLACE_TABLE_OPTIONS;

  const switchSubTab = (next: ProposalSubTab) => {
    setSubTab(next);
    setPage(1);
    setExportOpen(false);
    const nextOpts =
      next === 'points'
        ? POINT_TABLE_OPTIONS
        : next === 'lines'
          ? LINE_TABLE_OPTIONS
          : ALL_PLACE_TABLE_OPTIONS;
    if (tableFilter && !nextOpts.includes(tableFilter as typeof nextOpts[number])) {
      setTableFilter('');
    }
  };

  const filteredPointsOrLines = useMemo(() => {
    if (isHistory) return [];
    const raw = subTab === 'points' ? points : lines;
    const q = search.trim().toLowerCase();
    return raw.filter((row) => {
      if (tableFilter && row.source_table !== tableFilter) return false;
      if (statusFilter && row.trang_thai !== statusFilter) return false;
      if (q) {
        const hay = `${row.id} ${row.ten_hien_thi || ''} ${row.ten_xa || ''} ${row.nguoi_gui || ''} ${row.nguoi_xu_ly || ''} ${row.ghi_chu || ''} ${row.ly_do_tu_choi || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [isHistory, subTab, points, lines, search, tableFilter, statusFilter]);

  const filteredHistory = useMemo(() => {
    if (!isHistory) return [];
    const q = search.trim().toLowerCase();
    return history.filter((row) => {
      if (tableFilter && row.source_table !== tableFilter) return false;
      if (histResultFilter && row.ket_qua !== histResultFilter) return false;
      if (q) {
        const hay = `${row.id} ${row.proposal_id || ''} ${row.ten_hien_thi || ''} ${row.ten_xa || ''} ${row.nguoi_gui || ''} ${row.nguoi_xu_ly || ''} ${row.ghi_chu || ''} ${row.ly_do_tu_choi || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [isHistory, history, search, tableFilter, histResultFilter]);

  const activeTotal = isHistory ? filteredHistory.length : filteredPointsOrLines.length;
  const pagedActive = paginateItems(filteredPointsOrLines, page);
  const pagedHistory = paginateItems(filteredHistory, page);

  const handleUpdateStatus = async (row: ProposalRecord, nextStatus: 'dang_xu_ly' | 'tu_choi') => {
    let reason: string | null = null;
    if (nextStatus === 'tu_choi') {
      const input = await openDialog({
        mode: 'prompt',
        title: `Từ chối đề xuất #${row.id}`,
        message: 'Nhập lý do từ chối để lưu lại trong lịch sử rà soát:',
        label: 'Lý do từ chối',
        placeholder: 'VD: Tọa độ gốc đã đúng...',
        multiline: true,
        confirmText: 'Từ chối',
        tone: 'danger',
        validate: (v) => (!v.trim() ? 'Vui lòng nhập lý do từ chối.' : '')
      });
      if (typeof input !== 'string') return;
      reason = input.trim();
    }
    const { res, data } = await apiFetch(
      `/api/proposals/${subTab}/${encodeURIComponent(row.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ trang_thai: nextStatus, ly_do_tu_choi: reason })
      }
    );
    if (!res.ok) {
      await openDialog({
        mode: 'alert',
        title: 'Không cập nhật được',
        message: String(data.error || `Lỗi HTTP ${res.status}`),
        confirmText: 'Đã hiểu',
        tone: 'danger'
      });
      return;
    }
    notifyPortalSync();
    await onRefresh();
  };

  const triggerExport = async (format: 'shp' | 'geojson') => {
    if (isHistory) return;
    const effectiveStatus = exportAcceptedOnly ? 'dang_xu_ly' : statusFilter;
    const params = new URLSearchParams({
      kind: subTab,
      format,
      crs: exportCrs
    });
    if (effectiveStatus) params.set('trang_thai', effectiveStatus);
    if (tableFilter) params.set('source_table', tableFilter);

    const ext = format === 'shp' ? 'zip' : 'geojson';
    const label = format === 'shp' ? 'SHP (.zip)' : 'GeoJSON';
    setIsExporting(true);
    try {
      const res = await fetch(apiUrl(`/api/proposals/export?${params.toString()}`), {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.status === 401 && authToken) {
          onSessionExpired(err.error);
          return;
        }
        await openDialog({
          mode: 'alert',
          title: 'Lỗi xuất file',
          message: err.error || `Xuất ${label} thất bại (HTTP ${res.status})`,
          confirmText: 'Đã hiểu',
          tone: 'danger'
        });
        return;
      }
      const disp = res.headers.get('Content-Disposition') || '';
      const fnameMatch = disp.match(/filename="([^"]+)"/i);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fnameMatch
        ? fnameMatch[1]
        : `de_xuat_${subTab}_${effectiveStatus || 'tat_ca'}_${exportCrs.replace(/[:/]/g, '_')}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      setExportOpen(false);
    } catch {
      await openDialog({
        mode: 'alert',
        title: 'Lỗi kết nối',
        message: `Không kết nối được máy chủ khi xuất ${label}.`,
        confirmText: 'Đã hiểu',
        tone: 'danger'
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <section className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs space-y-4">
      {/* Header tabs + bộ lọc + Xuất dữ liệu */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 border-b border-[#e6ebf1] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['points', 'Đề xuất Điểm', points.length],
              ['lines', 'Đề xuất Tuyến', lines.length],
              ['history', 'Lịch sử rà soát', history.length]
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              onClick={() => switchSubTab(id)}
              className={clsx(
                'h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-[background-color,color,transform] duration-200 active:scale-[0.97]',
                subTab === id
                  ? 'bg-[#047857] text-white shadow-xs'
                  : 'bg-[#f8fafc] text-[#1e293b] hover:bg-[#e2e8f0]'
              )}
            >
              {label} <span className="opacity-80 tabular-nums">({count})</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#475569] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm tên, xã, người gửi..."
              className="h-8 w-44 pl-8 pr-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857] text-xs"
            />
          </div>

          <select
            value={tableFilter}
            onChange={(e) => {
              setTableFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] text-xs"
          >
            <option value="">
              {subTab === 'points' ? 'Tất cả lớp điểm' : subTab === 'lines' ? 'Tất cả lớp tuyến' : 'Tất cả lớp'}
            </option>
            {tableOptions.map((code) => (
              <option key={code} value={code}>{PORTAL_TABLE_LABELS[code]}</option>
            ))}
          </select>

          {!isHistory ? (
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] text-xs"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="cho_xu_ly">Chờ xử lý</option>
              <option value="dang_xu_ly">Đã tiếp thu</option>
            </select>
          ) : (
            <select
              value={histResultFilter}
              onChange={(e) => {
                setHistResultFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] text-xs"
            >
              <option value="">Tất cả kết quả</option>
              <option value="da_cap_nhat">Đã xử lý</option>
              <option value="tu_choi">Bị từ chối</option>
            </select>
          )}

          {!isHistory && (
            <div ref={exportRef} className="relative shrink-0">
              <button
                type="button"
                aria-expanded={exportOpen}
                onClick={() => setExportOpen((v) => !v)}
                className="h-8 px-3 rounded-lg bg-[#f8fafc] hover:bg-[#e2e8f0] border border-[#e6ebf1] text-xs font-medium text-[#1e293b] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#059669]" />
                Xuất dữ liệu
                <ChevronDown className={clsx('w-3 h-3 text-[#475569] transition-transform duration-200 ease-out', exportOpen && 'rotate-180')} />
              </button>

              {exportOpen && (
                <div className="ui-slide-down absolute right-0 mt-1.5 w-80 rounded-2xl border border-[#e6ebf1] bg-white shadow-xl p-3.5 z-30 space-y-2.5 text-xs">
                  <div className="font-semibold text-[#1e293b]">Xuất đề xuất cho ArcGIS / QGIS</div>
                  <div>
                    <label className="block text-[11px] text-[#475569] mb-1">Hệ tọa độ đầu ra</label>
                    <select
                      value={exportCrs}
                      onChange={(e) => setExportCrs(e.target.value)}
                      className="w-full h-8 px-2 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] text-xs"
                    >
                      {EXPORT_CRS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-[#1e293b] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={exportAcceptedOnly}
                      onChange={(e) => setExportAcceptedOnly(e.target.checked)}
                      className="rounded border-[#e6ebf1] accent-[#059669]"
                    />
                    <span>
                      Chỉ xuất đề xuất <strong>Đã tiếp thu</strong>
                    </span>
                  </label>
                  <p className="text-[11px] text-[#475569] leading-snug">
                    Gói SHP (.zip) gồm đủ .shp, .shx, .dbf, .prj, .cpg (UTF-8) — giải nén mở thẳng trên ArcGIS.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => void triggerExport('shp')}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white font-semibold disabled:opacity-50"
                    >
                      Tải SHP (.zip)
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => void triggerExport('geojson')}
                      className="flex-1 h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#1e293b] font-semibold disabled:opacity-50"
                    >
                      Tải GeoJSON
                    </button>
                    <button
                      type="button"
                      onClick={() => setExportOpen(false)}
                      className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#475569]"
                    >
                      Đóng
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bảng dữ liệu */}
      <div key={subTab} className="ui-tab-fade">
      {activeTotal === 0 ? (
        <p className="text-xs text-[#475569] py-8 text-center">
          {isHistory
            ? 'Chưa có bản ghi lịch sử rà soát nào khớp bộ lọc.'
            : 'Không có yêu cầu nào trong bộ lọc hiện tại.'}
        </p>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[#f8fafc] text-[#334155] border-y border-[#f1f5f9]">
              <tr>
                <th className="py-2.5 px-2.5 w-16">STT</th>
                <th className="py-2.5 px-2.5">Lớp</th>
                <th className="py-2.5 px-2.5">Thao tác</th>
                <th className="py-2.5 px-2.5">Tên địa danh / ID gốc</th>
                <th className="py-2.5 px-2.5">Xã</th>
                <th className="py-2.5 px-2.5">Nội dung / Ghi chú</th>
                <th className="py-2.5 px-2.5">Trạng thái</th>
                <th className="py-2.5 px-2.5 text-right">{isHistory ? 'Lưu trữ' : 'Hành động'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {isHistory
                ? pagedHistory.slice.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-[#f8fafc] transition-colors duration-150 align-top">
                      <td className="py-2.5 px-2.5 font-sans tabular-nums whitespace-nowrap">
                        <div className="text-[#1e293b]">{pagedHistory.from + idx}</div>
                        <div className="text-[11px] text-[#475569]">Mã #{row.proposal_id || row.id}</div>
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        <div className="text-[#1e293b]">{PORTAL_TABLE_LABELS[row.source_table] || row.source_table}</div>
                        <div className="text-[11px] text-[#475569]">{row.loai_de_xuat === 'lines' ? 'Tuyến' : 'Điểm'}</div>
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap font-medium text-[#1e293b]">
                        {PORTAL_ACTION_LABELS[row.loai_thao_tac] || row.loai_thao_tac}
                      </td>
                      <td className="py-2.5 px-2.5">
                        <div className="font-semibold text-[#1e293b]">{row.ten_hien_thi || '(Không tên)'}</div>
                        <div className="text-[11px] text-[#475569] font-sans">
                          {row.source_table} · {row.object_id ? `#${row.object_id}` : 'Mới'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap text-[#334155]">
                        {row.ten_xa || row.ma_xa || '—'}
                      </td>
                      <td className="py-2.5 px-2.5 max-w-xs text-[11px] text-[#334155]">
                        <div>{summarizeDiff(row)}</div>
                        <div className="mt-0.5 text-[11px] text-[#475569] tabular-nums">
                          Địa chính gửi: <strong className="text-[#1e293b]">{row.nguoi_gui}</strong> · {fmtDateTime(row.ngay_gui)}
                        </div>
                        {row.nguoi_xu_ly && (
                          <div className="mt-0.5 text-[11px] text-[#475569] tabular-nums">
                            Biên tập: <strong className="text-[#1e293b]">{row.nguoi_xu_ly}</strong> · {fmtDateTime(row.ngay_xu_ly)}
                          </div>
                        )}
                        {row.nguoi_duyet_lo && (
                          <div className="mt-0.5 text-[11px] text-[#475569]">
                            Quản lý duyệt lô: <strong className="text-[#1e293b]">{row.nguoi_duyet_lo}</strong>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap">
                        {row.ket_qua === 'da_cap_nhat' ? (
                          <span className="px-2 py-0.5 rounded-md border border-emerald-200 bg-emerald-100 text-emerald-800 text-[11px] font-medium">
                            Đã xử lý{row.batch_id ? ` (Lô #${row.batch_id})` : ''}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md border border-red-200 bg-red-100 text-red-800 text-[11px] font-medium">
                            Bị từ chối
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap text-[11px] text-[#475569] tabular-nums">
                        {fmtDateTime(row.ngay_luu_tru)}
                      </td>
                    </tr>
                  ))
                : pagedActive.slice.map((row, idx) => {
                    const st = PORTAL_STATUS_META[row.trang_thai] || {
                      label: row.trang_thai,
                      cls: 'bg-slate-100 text-slate-800 border-slate-200'
                    };
                    return (
                      <tr key={row.id} className="hover:bg-[#f8fafc] transition-colors duration-150 align-top">
                        <td className="py-2.5 px-2.5 font-sans tabular-nums whitespace-nowrap">
                          <div className="text-[#1e293b]">{pagedActive.from + idx}</div>
                          <div className="text-[11px] text-[#475569]">Mã #{row.id}</div>
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-[#1e293b]">
                          {PORTAL_TABLE_LABELS[row.source_table] || row.source_table}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap font-medium text-[#1e293b]">
                          {PORTAL_ACTION_LABELS[row.loai_thao_tac] || row.loai_thao_tac}
                        </td>
                        <td className="py-2.5 px-2.5">
                          <div className="font-semibold text-[#1e293b]">{row.ten_hien_thi || '(Không tên)'}</div>
                          <div className="text-[11px] text-[#475569] font-sans">
                            {row.source_table} · {row.object_id ? `#${row.object_id}` : 'Mới'}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap text-[#334155]">
                          {row.ten_xa || row.ma_xa || '—'}
                        </td>
                        <td className="py-2.5 px-2.5 max-w-xs text-[11px] text-[#334155]">
                          <div>{summarizeDiff(row)}</div>
                          <div className="mt-0.5 text-[11px] text-[#475569] tabular-nums">
                            Địa chính gửi: <strong className="text-[#1e293b]">{row.nguoi_gui}</strong> · {fmtDateTime(row.ngay_tao)}
                          </div>
                          {row.nguoi_xu_ly ? (
                            <div className="mt-0.5 text-[11px] text-[#475569] tabular-nums">
                              Biên tập xử lý: <strong className="text-[#1e293b]">{row.nguoi_xu_ly}</strong> · {fmtDateTime(row.ngay_cap_nhat)}
                            </div>
                          ) : row.ngay_cap_nhat && row.ngay_cap_nhat !== row.ngay_tao ? (
                            <div className="mt-0.5 text-[11px] text-[#475569] tabular-nums">
                              Cập nhật: {fmtDateTime(row.ngay_cap_nhat)}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          <span className={clsx('px-2 py-0.5 rounded-md border text-[11px] font-medium', st.cls)}>
                            {st.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <a
                              href={`/?proposal_kind=${encodeURIComponent(subTab)}&proposal_id=${encodeURIComponent(row.id)}`}
                              className="px-2 py-1 rounded-md border border-[#047857]/40 bg-emerald-50 hover:bg-emerald-100 text-[#059669] text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <MapIcon className="w-3 h-3" />
                              Bản đồ
                            </a>
                            {isEditor && row.trang_thai === 'cho_xu_ly' && (
                              <button
                                type="button"
                                onClick={() => void handleUpdateStatus(row, 'dang_xu_ly')}
                                className="px-2 py-1 rounded-md border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-[11px] font-medium inline-flex items-center gap-1"
                              >
                                <Check className="w-3 h-3" />
                                Tiếp thu
                              </button>
                            )}
                            {isEditor ? (
                              <button
                                type="button"
                                onClick={() => void handleUpdateStatus(row, 'tu_choi')}
                                className="px-2 py-1 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-[11px] font-medium inline-flex items-center gap-1"
                              >
                                <X className="w-3 h-3" />
                                Từ chối
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#475569] self-center ml-0.5">Chỉ theo dõi</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>
      )}
      </div>

      {isHistory ? (
        <PortalPagination
          total={filteredHistory.length}
          page={pagedHistory.page}
          totalPages={pagedHistory.totalPages}
          from={pagedHistory.from}
          to={pagedHistory.to}
          onChange={setPage}
        />
      ) : (
        <PortalPagination
          total={filteredPointsOrLines.length}
          page={pagedActive.page}
          totalPages={pagedActive.totalPages}
          from={pagedActive.from}
          to={pagedActive.to}
          onChange={setPage}
        />
      )}
    </section>
  );
};
