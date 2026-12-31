import React, { useEffect, useState } from 'react';
import { ClipboardList, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  LINE_EDIT_KIND_LABEL,
  PLACE_LAYER_META,
  PROPOSAL_STATUS_META,
  type LineEditKind
} from '../../types/domain';

interface ProposalListPopupProps {
  onClose: () => void;
}

/**
 * Thẻ danh sách đề xuất Đang mở / Lịch sử neo ở cột phải cùng Lớp bản đồ,
 * giữ vùng trung tâm bản đồ luôn thoáng và không gây cuộn trong PlacesSidebar.
 */
export const ProposalListPopup: React.FC<ProposalListPopupProps> = ({ onClose }) => {
  const userRole = useAppStore((s) => s.userRole);
  const proposals = useAppStore((s) => s.proposals);
  const proposalHistory = useAppStore((s) => s.proposalHistory);
  const selectedProposal = useAppStore((s) => s.selectedProposal);
  const setSelectedProposal = useAppStore((s) => s.setSelectedProposal);
  const activePlaceGroups = useAppStore((s) => s.activePlaceGroups);
  const setActivePlaceGroups = useAppStore((s) => s.setActivePlaceGroups);
  const setModuleMode = useAppStore((s) => s.setModuleMode);
  const setCoordJumpTarget = useAppStore((s) => s.setCoordJumpTarget);

  const [subTab, setSubTab] = useState<'active' | 'history'>('active');

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const title = userRole === 'dia_chinh' ? 'Đề xuất của tôi' : 'Lớp đề xuất đã gửi';

  return (
    <div
      role="dialog"
      aria-label={title}
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
      className="ui-slide-down pointer-events-auto w-[300px] sm:w-[320px] min-h-0 max-h-full flex flex-col bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_rgba(15,23,42,0.09)] text-xs text-slate-900 overflow-hidden"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2.5 bg-amber-50/80 border-b border-amber-200/80">
        <span className="flex items-center gap-2 font-semibold text-amber-950 truncate">
          <ClipboardList className="w-4 h-4 text-amber-600 shrink-0" />
          <span className="truncate">{title}</span>
        </span>
        <button
          type="button"
          aria-label="Đóng danh sách đề xuất"
          title="Đóng danh sách (vẫn giữ điểm đề xuất trên bản đồ)"
          onClick={onClose}
          className="p-1 rounded-md hover:bg-amber-100 text-amber-900 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="shrink-0 grid grid-cols-2 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => setSubTab('active')}
          className={`py-2 px-2 text-center transition-colors ${
            subTab === 'active'
              ? 'bg-white text-amber-900 border-b-2 border-amber-600'
              : 'text-slate-700 hover:text-slate-900'
          }`}
        >
          Đang mở ({proposals.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('history')}
          className={`py-2 px-2 text-center border-l border-slate-200 transition-colors ${
            subTab === 'history'
              ? 'bg-white text-amber-900 border-b-2 border-amber-600'
              : 'text-slate-700 hover:text-slate-900'
          }`}
        >
          Lịch sử ({proposalHistory.length})
        </button>
      </div>

      <div className="min-h-0 overflow-y-auto divide-y divide-slate-100">
        {subTab === 'active' ? (
          proposals.length === 0 ? (
            <p className="px-3.5 py-4 text-[11px] text-slate-600 text-center">
              Chưa có yêu cầu đề xuất nào đang mở.
            </p>
          ) : (
            proposals.map((p) => {
              const st = PROPOSAL_STATUS_META[p.trang_thai];
              const editKind = typeof p.du_lieu_moi?.kieu_chinh_sua === 'string'
                ? (p.du_lieu_moi.kieu_chinh_sua as LineEditKind)
                : null;
              const actionText = editKind && editKind in LINE_EDIT_KIND_LABEL
                ? LINE_EDIT_KIND_LABEL[editKind]
                : p.loai_thao_tac === 'them'
                  ? 'Thêm mới'
                  : p.loai_thao_tac === 'xoa'
                    ? 'Đề xuất xóa'
                    : 'Chỉnh sửa';
              const active = selectedProposal?.id === p.id && selectedProposal?.kind === p.kind;
              return (
                <button
                  key={`${p.kind}-${p.id}`}
                  type="button"
                  onClick={() => {
                    setSelectedProposal(p);
                    if (typeof window !== 'undefined' && window.innerWidth < 768) {
                      onClose();
                    }
                  }}
                  className={`w-full px-3.5 py-2.5 text-left transition-colors text-[11px] ${
                    active ? 'bg-amber-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">
                      #{p.id} · {p.ten_hien_thi || '(Không tên)'}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium shrink-0 ${st.bg}`}>
                      {st.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700 truncate mt-0.5">
                    {PLACE_LAYER_META[p.source_table]?.label || p.source_table} · {actionText}
                    {userRole !== 'dia_chinh' && p.nguoi_gui ? ` · ${p.nguoi_gui}` : ''}
                  </p>
                  <p className="text-[11px] text-slate-600 truncate tabular-nums mt-0.5">
                    Gửi: {p.ngay_tao ? new Date(p.ngay_tao).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                    {p.nguoi_xu_ly ? ` · XL: ${p.nguoi_xu_ly} (${p.ngay_cap_nhat ? new Date(p.ngay_cap_nhat).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'})` : ''}
                  </p>
                </button>
              );
            })
          )
        ) : proposalHistory.length === 0 ? (
          <p className="px-3.5 py-4 text-[11px] text-slate-600 text-center">
            Chưa có lịch sử rà soát nào.
          </p>
        ) : (
          proposalHistory.map((h) => {
            const actionText = h.loai_thao_tac === 'them' ? 'Thêm mới' : h.loai_thao_tac === 'xoa' ? 'Đề xuất xóa' : 'Chỉnh sửa';
            const isUpdated = h.ket_qua === 'da_cap_nhat';
            const hasCoord = h.lng !== null && h.lng !== undefined && h.lat !== null && h.lat !== undefined
              && Number.isFinite(Number(h.lng)) && Number.isFinite(Number(h.lat));
            const openCoord = () => {
              if (!hasCoord) return;
              setModuleMode('places');
              if (!activePlaceGroups.includes(h.source_table)) {
                setActivePlaceGroups([...activePlaceGroups, h.source_table]);
              }
              setCoordJumpTarget({
                lng: Number(h.lng),
                lat: Number(h.lat),
                label: h.ten_hien_thi || h.source_table
              });
              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                onClose();
              }
            };
            return (
              <div
                key={h.id}
                role={hasCoord ? 'button' : undefined}
                tabIndex={hasCoord ? 0 : undefined}
                onClick={hasCoord ? openCoord : undefined}
                onKeyDown={hasCoord ? (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openCoord(); } } : undefined}
                className={`px-3.5 py-2.5 text-[11px] space-y-0.5${hasCoord ? ' hover:bg-slate-50 transition-colors cursor-pointer' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 truncate">
                    #{h.proposal_id || h.id} · {h.ten_hien_thi || '(Không tên)'}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium shrink-0 ${
                    isUpdated ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'
                  }`}>
                    {isUpdated ? `Đã xử lý${h.batch_id ? ` #${h.batch_id}` : ''}` : 'Bị từ chối'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-700 truncate">
                  {PLACE_LAYER_META[h.source_table]?.label || h.source_table} · {actionText}
                  {hasCoord && <span className="text-emerald-700 font-medium"> · Xem vị trí</span>}
                </p>
                {h.ly_do_tu_choi && (
                  <p className="text-[11px] text-red-700 leading-snug">
                    Lý do: {h.ly_do_tu_choi}
                  </p>
                )}
                <p className="text-[11px] text-slate-600 truncate tabular-nums">
                  Gửi: {h.ngay_gui ? new Date(h.ngay_gui).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                  {' · '}
                  Lưu: {h.ngay_luu_tru ? new Date(h.ngay_luu_tru).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                </p>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
