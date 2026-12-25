import React, { useState } from 'react';
import { ClipboardList, Clock, Edit3, Trash2, X, XCircle } from 'lucide-react';
import { apiUrl } from '../../services/api';
import { distanceMeters } from '../../utils/lineGeometry';
import {
  LINE_EDIT_KIND_LABEL,
  PLACE_LAYER_META,
  PROPOSAL_STATUS_META,
  type LineEditKind,
  type ProposalRecord,
  type UserRole
} from '../../types/domain';

interface ProposalDetailCardProps {
  proposal: ProposalRecord;
  userRole: UserRole;
  authToken: string | null;
  onEdit?: () => void;
  onUpdated?: (info?: { status: 'dang_xu_ly' | 'tu_choi'; archived?: boolean }) => void;
  onDeleted: () => void;
  onClose: () => void;
}

/**
 * Thẻ xem chi tiết 1 đề xuất đã gửi trên bản đồ (trạng thái, kiểu cắt/nối, người gửi),
 * cho phép Quản trị / Biên tập phản hồi trực tiếp và cho phép chỉnh sửa/hủy khi còn chờ xử lý.
 */
export const ProposalDetailCard: React.FC<ProposalDetailCardProps> = ({
  proposal,
  userRole,
  authToken,
  onEdit,
  onUpdated,
  onDeleted,
  onClose
}) => {
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const st = PROPOSAL_STATUS_META[proposal.trang_thai];
  const editKind =
    typeof proposal.du_lieu_moi?.kieu_chinh_sua === 'string'
      ? (proposal.du_lieu_moi.kieu_chinh_sua as LineEditKind)
      : null;
  const actionLabel =
    editKind && editKind in LINE_EDIT_KIND_LABEL
      ? LINE_EDIT_KIND_LABEL[editKind]
      : proposal.loai_thao_tac === 'them'
        ? 'Thêm mới'
        : proposal.loai_thao_tac === 'xoa'
          ? 'Đề xuất xóa'
          : 'Chỉnh sửa';
  const tenDoan2 = typeof proposal.du_lieu_moi?.ten_doan_2 === 'string' ? proposal.du_lieu_moi.ten_doan_2 : '';
  const tuyenGopId = proposal.du_lieu_moi?.tuyen_gop_id;

  const oldName = String(proposal.du_lieu_cu?.tendiadanh || proposal.du_lieu_cu?.danhturieng || '').trim();
  const newName = String(proposal.du_lieu_moi?.tendiadanh || proposal.du_lieu_moi?.danhturieng || '').trim();
  const nameChanged = Boolean(proposal.loai_thao_tac === 'sua' && oldName && newName && oldName !== newName);
  const pointShiftMeters = (() => {
    if (
      proposal.loai_thao_tac === 'sua'
      && proposal.geom_cu?.type === 'Point'
      && proposal.geom_moi?.type === 'Point'
      && Array.isArray(proposal.geom_cu.coordinates)
      && Array.isArray(proposal.geom_moi.coordinates)
    ) {
      return distanceMeters(
        [Number(proposal.geom_cu.coordinates[0]), Number(proposal.geom_cu.coordinates[1])],
        [Number(proposal.geom_moi.coordinates[0]), Number(proposal.geom_moi.coordinates[1])]
      );
    }
    return null;
  })();

  const canCancel =
    Boolean(authToken)
    && userRole === 'dia_chinh'
    && proposal.trang_thai === 'cho_xu_ly';
  const canEditProposal =
    Boolean(authToken && onEdit)
    && proposal.trang_thai === 'cho_xu_ly'
    && (userRole === 'quan_tri' || userRole === 'dia_chinh');
  const canReviewEditor = Boolean(authToken && userRole === 'bien_tap');

  async function handleUpdateStatus(nextStatus: 'dang_xu_ly' | 'tu_choi') {
    if (!authToken || statusBusy || busy) return;
    if (nextStatus === 'tu_choi' && !rejectReason.trim()) {
      setErr('Vui lòng nhập lý do từ chối để phản hồi cán bộ địa chính.');
      return;
    }
    setStatusBusy(true);
    setErr(null);
    try {
      const res = await fetch(apiUrl(`/api/proposals/${proposal.kind}/${proposal.id}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          trang_thai: nextStatus,
          ...(nextStatus === 'tu_choi' ? { ly_do_tu_choi: rejectReason.trim() } : {})
        })
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; archived?: boolean };
      if (!res.ok) {
        setErr(json.error || `Không cập nhật được trạng thái (HTTP ${res.status}).`);
        return;
      }
      setRejecting(false);
      setRejectReason('');
      onUpdated?.({ status: nextStatus, archived: Boolean(json.archived) });
    } catch {
      setErr('Không kết nối được máy chủ API.');
    } finally {
      setStatusBusy(false);
    }
  }

  async function handleCancel() {
    if (!canCancel || !authToken || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(apiUrl(`/api/proposals/${proposal.kind}/${proposal.id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setErr(json.error || `Không hủy được đề xuất (HTTP ${res.status}).`);
        return;
      }
      onDeleted();
    } catch {
      setErr('Không kết nối được máy chủ API.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="absolute bottom-10 left-3 sm:left-4 z-30 w-[305px] sm:w-[335px] bg-white/95 backdrop-blur-sm border border-[#d8e4e0] rounded-xl shadow-xl text-xs text-[#0f241f] overflow-hidden"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-3 py-2 bg-[#edf4f2] border-b border-[#d8e4e0]">
        <span className="flex items-center gap-1.5 font-bold truncate">
          <ClipboardList className="w-4 h-4 text-amber-600 shrink-0" />
          Đề xuất #{proposal.id}
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Đóng"
          className="p-0.5 rounded hover:bg-[#d8e4e0] text-[#475e58]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[#0f766e]">
            {PLACE_LAYER_META[proposal.source_table]?.label || proposal.source_table}
          </span>
          <span className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold ${st.bg}`}>
            {st.label}
          </span>
        </div>

        <p className="text-[14px] font-bold leading-snug">{proposal.ten_hien_thi || '(Không tên)'}</p>

        <div className="rounded-lg bg-[#f4f8f7] border border-[#d8e4e0] px-2.5 py-2 space-y-1 text-[11px]">
          <div className="flex justify-between gap-2">
            <span className="text-[#475e58]">Thao tác</span>
            <strong className="text-[#0f241f]">{actionLabel}</strong>
          </div>
          {proposal.ten_xa && (
            <div className="flex justify-between gap-2">
              <span className="text-[#475e58]">Xã/phường</span>
              <span className="font-medium text-right">{proposal.ten_xa}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-[#475e58]">Người gửi</span>
            <span className="font-medium text-right">{proposal.nguoi_gui}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#475e58]">Thời gian gửi</span>
            <span className="tabular-nums text-right">
              {proposal.ngay_tao ? new Date(proposal.ngay_tao).toLocaleString('vi-VN') : '—'}
            </span>
          </div>
          {proposal.nguoi_xu_ly ? (
            <>
              <div className="flex justify-between gap-2">
                <span className="text-[#475e58]">Người xử lý</span>
                <span className="font-medium text-right">{proposal.nguoi_xu_ly}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#475e58]">Thời gian xử lý</span>
                <span className="tabular-nums text-right">
                  {proposal.ngay_cap_nhat ? new Date(proposal.ngay_cap_nhat).toLocaleString('vi-VN') : '—'}
                </span>
              </div>
            </>
          ) : (
            proposal.ngay_cap_nhat && proposal.ngay_cap_nhat !== proposal.ngay_tao && (
              <div className="flex justify-between gap-2">
                <span className="text-[#475e58]">Cập nhật lúc</span>
                <span className="tabular-nums text-right">
                  {new Date(proposal.ngay_cap_nhat).toLocaleString('vi-VN')}
                </span>
              </div>
            )
          )}
          {tenDoan2 && (
            <div className="flex justify-between gap-2">
              <span className="text-[#475e58]">Tên đoạn 2</span>
              <span className="font-medium text-right">{tenDoan2}</span>
            </div>
          )}
          {tuyenGopId !== undefined && tuyenGopId !== null && String(tuyenGopId) !== '' && (
            <div className="flex justify-between gap-2">
              <span className="text-[#475e58]">Gộp với tuyến</span>
              <span className="font-mono">#{String(tuyenGopId)}</span>
            </div>
          )}
        </div>

        {proposal.loai_thao_tac === 'sua' && (nameChanged || pointShiftMeters !== null) && (
          <div className="rounded-lg bg-amber-50/70 border border-amber-200 px-2.5 py-2 space-y-1 text-[11px]">
            <p className="font-semibold text-amber-900">Đối chiếu Cũ → Mới</p>
            {nameChanged && (
              <p className="text-[#0f241f]">
                Tên: <span className="line-through text-[#475e58]">{oldName}</span> → <strong>{newName}</strong>
              </p>
            )}
            {pointShiftMeters !== null && (
              <p className="text-[#0f241f]">
                Dịch chuyển vị trí:{' '}
                <strong className="tabular-nums">
                  {pointShiftMeters >= 1000
                    ? `${(pointShiftMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
                    : `${Math.round(pointShiftMeters).toLocaleString('vi-VN')} m`}
                </strong>
              </p>
            )}
          </div>
        )}

        {proposal.ghi_chu && (
          <p className="text-[11px] text-[#475e58]">
            <strong className="text-[#0f241f]">Ghi chú:</strong> {proposal.ghi_chu}
          </p>
        )}

        {proposal.ly_do_tu_choi && (
          <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
            <strong>Lý do từ chối:</strong> {proposal.ly_do_tu_choi}
          </p>
        )}

        {err && <p className="text-[11px] text-red-700">{err}</p>}

        {canReviewEditor && (
          <div className="pt-2 border-t border-[#d8e4e0] space-y-1.5">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#475e58]">
              Phản hồi đề xuất
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={statusBusy || proposal.trang_thai === 'dang_xu_ly'}
                onClick={() => handleUpdateStatus('dang_xu_ly')}
                className="h-7 px-2 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-45"
              >
                <Clock className="w-3 h-3 shrink-0" />
                Tiếp thu
              </button>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => {
                  setErr(null);
                  setRejecting((v) => !v);
                }}
                className="h-7 px-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-45"
              >
                <XCircle className="w-3 h-3 shrink-0" />
                Từ chối
              </button>
            </div>

            {rejecting && (
              <div className="space-y-1.5 bg-red-50/70 border border-red-200 rounded-lg p-2">
                <textarea
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Nhập lý do từ chối gửi lại cán bộ địa chính..."
                  className="w-full px-2 py-1 rounded border border-red-200 bg-white text-[11px] resize-none focus:outline-none focus:border-red-400"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => handleUpdateStatus('tu_choi')}
                    className="flex-1 h-7 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    {statusBusy ? 'Đang gửi...' : 'Gửi từ chối'}
                  </button>
                  <button
                    type="button"
                    disabled={statusBusy}
                    onClick={() => {
                      setRejecting(false);
                      setRejectReason('');
                    }}
                    className="px-2.5 h-7 rounded border border-[#d8e4e0] bg-white text-[11px] font-medium text-[#475e58]"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {(canEditProposal || canCancel) && (
          <div className="flex gap-1.5">
            {canEditProposal && (
              <button
                type="button"
                disabled={busy}
                onClick={onEdit}
                className="flex-1 h-8 rounded-lg border border-[#0f766e]/40 bg-[#edf4f2] hover:bg-[#dcebe6] text-[#0f766e] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Chỉnh sửa
              </button>
            )}
            {canCancel && (
              confirmCancel ? (
                <div className="flex-1 flex gap-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCancel}
                    className="flex-1 h-8 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    {busy ? 'Đang hủy...' : 'Xác nhận hủy'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmCancel(false)}
                    className="h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white hover:bg-[#edf4f2] text-[#475e58] text-[11px]"
                  >
                    Không
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmCancel(true)}
                  className="flex-1 h-8 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hủy yêu cầu
                </button>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
};
