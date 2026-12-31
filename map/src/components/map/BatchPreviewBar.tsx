import React, { useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GitCompareArrows,
  X,
  XCircle
} from 'lucide-react';
import { PLACE_LAYER_META, type PlaceGroup, type UserRole } from '../../types/domain';

export interface BatchPreviewMeta {
  id: number;
  source_table: PlaceGroup;
  file_name: string;
  so_dong_cu: number;
  so_dong_moi: number;
  thieu_maxa: number;
  ghi_chu: string | null;
  trang_thai: 'cho_duyet' | 'da_duyet' | 'tu_choi';
  ly_do_tu_choi: string | null;
  nguoi_gui: string;
  nguoi_duyet: string | null;
  ngay_tao: string;
  ngay_duyet: string | null;
}

interface BatchPreviewBarProps {
  batch: BatchPreviewMeta;
  userRole: UserRole;
  proposalCount: number;
  batchFeatureCount: number;
  showBaseLayer: boolean;
  showProposalLayer: boolean;
  showBatchLayer: boolean;
  onToggleBaseLayer: () => void;
  onToggleProposalLayer: () => void;
  onToggleBatchLayer: () => void;
  onStepProposal: (delta: -1 | 1) => void;
  onApprove: () => Promise<void>;
  onReject: (reason: string) => Promise<void>;
  onExit: () => void;
}

const BATCH_STATUS_BADGE: Record<BatchPreviewMeta['trang_thai'], { label: string; cls: string }> = {
  cho_duyet: { label: 'Chờ duyệt', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  da_duyet: { label: 'Đã duyệt', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  tu_choi: { label: 'Từ chối', cls: 'bg-red-50 text-red-700 border-red-200' }
};

function fmtBatchTime(val: string | null | undefined): string {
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

/**
 * Thanh đối chiếu nổi khi Quản trị / Biên tập mở xem trước lô GeoJSON (cô lập đúng 1 trong 7 bảng địa danh).
 */
export const BatchPreviewBar: React.FC<BatchPreviewBarProps> = ({
  batch,
  userRole,
  proposalCount,
  batchFeatureCount,
  showBaseLayer,
  showProposalLayer,
  showBatchLayer,
  onToggleBaseLayer,
  onToggleProposalLayer,
  onToggleBatchLayer,
  onStepProposal,
  onApprove,
  onReject,
  onExit
}) => {
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);

  const meta = PLACE_LAYER_META[batch.source_table];
  const st = BATCH_STATUS_BADGE[batch.trang_thai] || BATCH_STATUS_BADGE.cho_duyet;
  const canDecide = userRole === 'quan_ly' && batch.trang_thai === 'cho_duyet';

  return (
    <div
      role="region"
      aria-label="Thanh đối chiếu lô GeoJSON"
      className="ui-slide-down pointer-events-auto max-w-full bg-white border border-slate-200 rounded-xl shadow-lg px-2.5 py-1.5 flex flex-col items-center gap-1.5"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5 flex-nowrap whitespace-nowrap max-w-full overflow-x-auto text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#1e293b] shrink-0">
          <GitCompareArrows className="w-3.5 h-3.5 text-[#059669]" />
          <span>Lô #{batch.id}</span>
          <span className="text-[#059669]">· {meta?.label || batch.source_table}</span>
          <span className="font-mono text-[11px] text-[#334155]">
            ({Number(batch.so_dong_cu).toLocaleString('vi-VN')}→{Number(batch.so_dong_moi).toLocaleString('vi-VN')})
          </span>
        </span>

        <span className={`px-1.5 py-0.5 rounded border text-[11px] font-medium shrink-0 ${st.cls}`}>
          {st.label}
        </span>

        <span className="h-5 w-px bg-[#e2e8f0] shrink-0" aria-hidden="true" />

        <button
          type="button"
          aria-pressed={showBaseLayer}
          onClick={onToggleBaseLayer}
          className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition-colors ${
            showBaseLayer
              ? 'bg-[#f1f5f9] text-[#1e293b] border-[#047857]/40'
              : 'bg-white text-[#334155] border-[#e6ebf1]'
          }`}
        >
          {showBaseLayer ? <Eye className="w-3 h-3 text-[#059669]" /> : <EyeOff className="w-3 h-3" />}
          <span>Lớp gốc</span>
        </button>

        <button
          type="button"
          aria-pressed={showProposalLayer}
          onClick={onToggleProposalLayer}
          className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors ${
            showProposalLayer
              ? 'bg-amber-50 text-amber-900 border-amber-300'
              : 'bg-white text-[#334155] border-[#e6ebf1]'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
          <span>Địa chính ({proposalCount})</span>
        </button>

        {proposalCount > 0 && (
          <div className="inline-flex items-center border border-[#e6ebf1] rounded-lg overflow-hidden shrink-0">
            <button
              type="button"
              title="Đề xuất địa chính trước"
              onClick={() => onStepProposal(-1)}
              className="h-7 w-6 bg-white hover:bg-[#f1f5f9] text-[#1e293b] inline-flex items-center justify-center border-r border-[#e6ebf1]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Đề xuất địa chính tiếp theo"
              onClick={() => onStepProposal(1)}
              className="h-7 w-6 bg-white hover:bg-[#f1f5f9] text-[#1e293b] inline-flex items-center justify-center"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          aria-pressed={showBatchLayer}
          onClick={onToggleBatchLayer}
          className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors ${
            showBatchLayer
              ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
              : 'bg-white text-[#334155] border-[#e6ebf1]'
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          <span>Xử lý gửi ({batchFeatureCount.toLocaleString('vi-VN')})</span>
        </button>

        {canDecide && (
          <>
            <span className="h-5 w-px bg-[#e2e8f0] shrink-0" aria-hidden="true" />
            {confirmApprove ? (
              <div className="inline-flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onApprove();
                    } finally {
                      setBusy(false);
                      setConfirmApprove(false);
                    }
                  }}
                  className="h-7 px-2.5 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  {busy ? 'Đang cập nhật...' : 'Xác nhận duyệt'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmApprove(false)}
                  className="h-7 px-2 rounded-lg border border-[#e6ebf1] bg-white text-[11px] text-[#334155]"
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setRejecting(false);
                  setConfirmApprove(true);
                }}
                className="h-7 px-2.5 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Phê duyệt</span>
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setConfirmApprove(false);
                setRejecting((v) => !v);
              }}
              className="h-7 px-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Từ chối</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onExit}
          title="Thoát chế độ đối chiếu"
          className="h-7 w-7 shrink-0 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] hover:text-[#1e293b] inline-flex items-center justify-center"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="w-full flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] text-[#334155] tabular-nums">
        <span>
          Biên tập gửi: <strong className="text-[#1e293b]">{batch.nguoi_gui}</strong> ({fmtBatchTime(batch.ngay_tao)})
        </span>
        {(batch.nguoi_duyet || batch.ngay_duyet) && (
          <span>
            · {batch.trang_thai === 'tu_choi' ? 'Quản lý từ chối' : 'Quản lý duyệt'}:{' '}
            <strong className="text-[#1e293b]">{batch.nguoi_duyet || '—'}</strong> ({fmtBatchTime(batch.ngay_duyet)})
          </span>
        )}
      </div>

      {rejecting && canDecide && (
        <div className="ui-slide-down w-full flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2 py-1 text-[11px]">
          <input
            type="text"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Nhập lý do từ chối lô gửi lại bên xử lý..."
            className="flex-1 h-7 px-2 rounded border border-red-200 bg-white text-[#1e293b] focus:outline-none focus:border-red-400"
          />
          <button
            type="button"
            disabled={busy || !rejectReason.trim()}
            onClick={async () => {
              if (!rejectReason.trim()) return;
              setBusy(true);
              try {
                await onReject(rejectReason.trim());
                setRejecting(false);
                setRejectReason('');
              } finally {
                setBusy(false);
              }
            }}
            className="h-7 px-2.5 rounded bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-45 shrink-0"
          >
            {busy ? 'Đang gửi...' : 'Gửi từ chối'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRejecting(false);
              setRejectReason('');
            }}
            className="h-7 px-2 rounded border border-[#e6ebf1] bg-white text-[#334155] shrink-0"
          >
            Hủy
          </button>
        </div>
      )}
    </div>
  );
};
