import React, { useMemo, useState } from 'react';
import { Check, Map as MapIcon, Search, X } from 'lucide-react';
import clsx from 'clsx';
import type { PlaceGroup } from '../../types/domain';
import {
  ALL_PLACE_TABLE_OPTIONS,
  PORTAL_STATUS_META,
  PORTAL_TABLE_LABELS,
  fmtDateTime,
  paginateItems,
  type PortalBatchRecord
} from './portalTypes';
import { PortalPagination, type PortalDialogState } from './PortalDialog';

interface BatchesTabProps {
  batches: PortalBatchRecord[];
  isManager: boolean;
  countAcceptedProposals: (table: PlaceGroup) => number;
  apiFetch: (url: string, options?: RequestInit) => Promise<{ res: Response; data: Record<string, unknown> }>;
  onRefresh: () => Promise<void>;
  openDialog: (opts: Omit<PortalDialogState, 'onResolve'>) => Promise<string | boolean | undefined | null>;
}

/**
 * Tab hàng đợi lô GeoJSON chờ phê duyệt / lịch sử nộp lô.
 */
export const BatchesTab: React.FC<BatchesTabProps> = ({
  batches,
  isManager,
  countAcceptedProposals,
  apiFetch,
  onRefresh,
  openDialog
}) => {
  const [search, setSearch] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return batches.filter((b) => {
      if (tableFilter && b.source_table !== tableFilter) return false;
      if (statusFilter && b.trang_thai !== statusFilter) return false;
      if (q) {
        const hay = `${b.id} ${b.file_name || ''} ${b.nguoi_gui || ''} ${b.ghi_chu || ''} ${b.ly_do_tu_choi || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [batches, search, tableFilter, statusFilter]);

  const paged = paginateItems(filtered, page);

  const handleApprove = async (batch: PortalBatchRecord) => {
    const acceptedCount = countAcceptedProposals(batch.source_table);
    const extraWarn =
      acceptedCount > 0
        ? `\n\nLưu ý: Hệ thống sẽ tự động chuyển ${acceptedCount} đề xuất "Đã tiếp thu" của lớp ${batch.source_table} sang Đã xử lý.`
        : '';
    const ok = await openDialog({
      mode: 'confirm',
      title: `Phê duyệt lô #${batch.id}`,
      message: `Xác nhận cập nhật trực tiếp dữ liệu lô #${batch.id} vào bảng gốc?${extraWarn}`,
      confirmText: 'Phê duyệt & Cập nhật',
      tone: 'primary'
    });
    if (!ok) return;
    setBusyId(batch.id);
    try {
      const { res, data } = await apiFetch(
        `/api/admin/import/batches/${encodeURIComponent(batch.id)}/approve`,
        { method: 'POST' }
      );
      if (!res.ok) {
        setNotice({ text: String(data.error || 'Phê duyệt thất bại.'), isError: true });
        return;
      }
      const archived = Number(data.archived_proposals_count || 0);
      setNotice({
        isError: false,
        text: `Dữ liệu bảng ${data.target_table} đã được phê duyệt và cập nhật (${data.previous_count} → ${data.inserted_count} dòng), đã xóa file tạm${archived > 0 ? `; đã tự động chuyển ${archived} đề xuất sang Đã xử lý` : ''}.`
      });
      await onRefresh();
    } catch {
      setNotice({ text: 'Lỗi kết nối máy chủ khi phê duyệt lô.', isError: true });
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (batch: PortalBatchRecord) => {
    const reason = await openDialog({
      mode: 'prompt',
      title: `Từ chối lô #${batch.id}`,
      message: 'Nhập lý do từ chối để bộ phận Biên tập bản đồ nắm rõ và nộp lại:',
      label: 'Lý do từ chối',
      placeholder: 'VD: Sai vị trí 2 điểm dân cư ở xã...',
      multiline: true,
      confirmText: 'Từ chối lô',
      tone: 'danger',
      validate: (v) => (!v.trim() ? 'Vui lòng nhập lý do từ chối.' : '')
    });
    if (typeof reason !== 'string') return;
    setBusyId(batch.id);
    try {
      const { res, data } = await apiFetch(
        `/api/admin/import/batches/${encodeURIComponent(batch.id)}/reject`,
        {
          method: 'POST',
          body: JSON.stringify({ ly_do_tu_choi: reason.trim() })
        }
      );
      if (!res.ok) {
        setNotice({ text: String(data.error || 'Từ chối thất bại.'), isError: true });
        return;
      }
      setNotice({
        isError: false,
        text: `Đã từ chối lô #${batch.id} và xóa file tạm (lưu lại lý do để rà soát).`
      });
      await onRefresh();
    } catch {
      setNotice({ text: 'Lỗi kết nối máy chủ khi từ chối lô.', isError: true });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs space-y-3.5">
      <div className="border-b border-[#e6ebf1] pb-3 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div>
          <h2 className="text-sm font-semibold text-[#1e293b]">
            Lô GeoJSON cập nhật CSDL gốc{' '}
            <span className="text-[#475569] font-normal">({filtered.length})</span>
          </h2>
          <p className="text-xs text-[#475569] mt-0.5">
            Khi Cán bộ quản lý <strong>Phê duyệt</strong>, dữ liệu sẽ cập nhật trực tiếp vào bảng gốc và xóa file tạm.
          </p>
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
              placeholder="Tìm file, người gửi..."
              className="h-8 w-48 pl-8 pr-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857] text-xs"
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
            <option value="">Tất cả bảng</option>
            {ALL_PLACE_TABLE_OPTIONS.map((code) => (
              <option key={code} value={code}>{PORTAL_TABLE_LABELS[code]}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] text-xs"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="cho_duyet">Chờ duyệt</option>
            <option value="da_duyet">Đã duyệt</option>
            <option value="tu_choi">Từ chối</option>
          </select>
        </div>
      </div>

      {notice && (
        <div
          className={clsx(
            'ui-slide-down rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-start justify-between gap-2',
            notice.isError
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          )}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setNotice(null)}
            className="p-0.5 rounded hover:bg-black/5 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="overflow-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-[#f8fafc] text-[#334155] border-y border-[#f1f5f9]">
            <tr>
              <th className="py-2.5 px-2.5 w-16">STT</th>
              <th className="py-2.5 px-2.5">Bảng đích</th>
              <th className="py-2.5 px-2.5">Tên file</th>
              <th className="py-2.5 px-2.5">Số dòng (Cũ → Mới)</th>
              <th className="py-2.5 px-2.5">Người gửi &amp; Ghi chú</th>
              <th className="py-2.5 px-2.5">Trạng thái</th>
              <th className="py-2.5 px-2.5 text-right">Hành động</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#f1f5f9]">
            {paged.slice.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-[#475569]">
                  Không có lô GeoJSON nào khớp bộ lọc.
                </td>
              </tr>
            ) : (
              paged.slice.map((b, idx) => {
                const st = PORTAL_STATUS_META[b.trang_thai] || {
                  label: b.trang_thai,
                  cls: 'bg-slate-100 text-slate-800 border-slate-200'
                };
                const isBusy = busyId === b.id;
                return (
                  <tr key={b.id} className="hover:bg-[#f8fafc] transition-colors duration-150 align-top">
                    <td className="py-2.5 px-2.5 font-sans tabular-nums whitespace-nowrap">
                      <div className="text-[#1e293b]">{paged.from + idx}</div>
                      <div className="text-[11px] text-[#475569]">Lô #{b.id}</div>
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <div className="font-medium text-[#1e293b]">
                        {PORTAL_TABLE_LABELS[b.source_table] || b.source_table}
                      </div>
                      <div className="font-mono text-[11px] text-[#475569]">{b.source_table}</div>
                    </td>
                    <td className="py-2.5 px-2.5 text-[#1e293b] max-w-[200px] break-all">
                      {b.file_name}
                    </td>
                    <td className="py-2.5 px-2.5 font-sans tabular-nums whitespace-nowrap text-[#334155]">
                      {Number(b.so_dong_cu).toLocaleString('vi-VN')} →{' '}
                      <strong className="text-[#1e293b]">
                        {Number(b.so_dong_moi).toLocaleString('vi-VN')}
                      </strong>
                    </td>
                    <td className="py-2.5 px-2.5 text-[11px] max-w-xs">
                      <div>
                        Gửi: <strong className="text-[#1e293b]">{b.nguoi_gui}</strong> ·{' '}
                        <span className="tabular-nums text-[#475569]">{fmtDateTime(b.ngay_tao)}</span>
                      </div>
                      {b.ghi_chu && <div className="text-[#334155] mt-0.5">{b.ghi_chu}</div>}
                      {b.ly_do_tu_choi && (
                        <div className="text-red-700 mt-0.5">Lý do: {b.ly_do_tu_choi}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <span className={clsx('px-2 py-0.5 rounded-md border text-[11px] font-medium', st.cls)}>
                        {st.label}
                      </span>
                      {(b.nguoi_duyet || b.ngay_duyet) && (
                        <div className="mt-1 text-[11px] text-[#475569] tabular-nums">
                          {b.trang_thai === 'tu_choi' ? 'Từ chối' : 'Duyệt'}: {b.nguoi_duyet || '—'} ·{' '}
                          {fmtDateTime(b.ngay_duyet)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {b.trang_thai === 'cho_duyet' && (
                          <a
                            href={`/?preview_batch=${encodeURIComponent(b.id)}`}
                            className="px-2.5 py-1 rounded-md border border-[#047857]/40 bg-emerald-50 hover:bg-emerald-100 active:scale-[0.96] text-[#047857] text-[11px] font-semibold inline-flex items-center gap-1 transition-[background-color,transform] duration-150"
                          >
                            <MapIcon className="w-3 h-3" />
                            Đối chiếu
                          </a>
                        )}
                        {isManager && b.trang_thai === 'cho_duyet' && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleApprove(b)}
                              className="px-2.5 py-1 rounded-md bg-[#047857] hover:bg-[#065f46] active:scale-[0.96] text-white text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 transition-[background-color,transform] duration-150"
                            >
                              <Check className="w-3 h-3" />
                              Phê duyệt
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleReject(b)}
                              className="px-2 py-1 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 active:scale-[0.96] text-red-800 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-50 transition-[background-color,transform] duration-150"
                            >
                              <X className="w-3 h-3" />
                              Từ chối
                            </button>
                          </>
                        )}
                        {b.trang_thai !== 'cho_duyet' && (
                          <span className="text-[11px] text-[#475569]">
                            {b.trang_thai === 'tu_choi' ? 'Đã xóa file tạm' : 'Đã cập nhật CSDL'}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <PortalPagination
        total={filtered.length}
        page={paged.page}
        totalPages={paged.totalPages}
        from={paged.from}
        to={paged.to}
        onChange={setPage}
      />
    </section>
  );
};
