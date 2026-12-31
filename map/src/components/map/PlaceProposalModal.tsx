import React, { useState } from 'react';
import {
  X,
  Send,
  Trash2,
  MapPin,
  Edit3,
  PlusCircle,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { apiUrl } from '../../services/api';
import { measureLineMeters } from '../../utils/lineGeometry';
import {
  PLACE_LAYER_META,
  ROLE_META,
  type LineEditKind,
  type PlaceGroup,
  type ProposalAction,
  type ProposalRecord,
  type SelectedPlaceFeature,
  type UserRole
} from '../../types/domain';

const POINT_TABLES: PlaceGroup[] = ['dan_cu', 'hanh_chinh', 'kx_diem', 'sv_diem', 'tv_diem'];
const LINE_TABLES: PlaceGroup[] = ['kx_tuyen', 'tv_tuyen'];
const PLACE_NAME_PLACEHOLDERS: Record<PlaceGroup, string> = {
  dan_cu: 'VD: Xóm Tân Thành',
  hanh_chinh: 'VD: UBND xã Tân Cương',
  kx_diem: 'VD: Đồi Chè Tân Cương',
  sv_diem: 'VD: Vườn quốc gia Tam Đảo',
  tv_diem: 'VD: Hồ Núi Cốc',
  kx_tuyen: 'VD: Đèo Bông Lau',
  tv_tuyen: 'VD: Suối Cát'
};

interface LineToolAppliedMeta {
  kind?: LineEditKind;
  mergeTargetId?: number;
  tenDoan2?: string;
}

interface PlaceProposalModalProps {
  mode: 'view_edit' | 'add_point' | 'add_line';
  action: ProposalAction;
  onChangeAction: (next: ProposalAction) => void;
  userRole: UserRole;
  authToken: string | null;
  feature: SelectedPlaceFeature | null;
  editingProposal?: ProposalRecord | null;
  workingGeometry: GeoJSON.Geometry | null;
  editStepCount: number;
  appliedLineMeta: LineToolAppliedMeta;
  hasPendingLineTool: boolean;
  draftPoint: [number, number] | null;
  draftLine: [number, number][];
  onClearDraft: () => void;
  onSubmitted: () => void;
  onClose: () => void;
}

function readStr(obj: Record<string, unknown> | undefined, key: string): string {
  if (!obj) return '';
  const val = obj[key];
  return typeof val === 'string' || typeof val === 'number' ? String(val) : '';
}

function extractPointCoords(geom: GeoJSON.Geometry | null): [number, number] | null {
  if (geom && geom.type === 'Point' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
    return [Number(geom.coordinates[0]), Number(geom.coordinates[1])];
  }
  return null;
}

function fmtLength(m: number): string {
  return m >= 1000
    ? `${(m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
    : `${Math.round(m).toLocaleString('vi-VN')} m`;
}

/**
 * Thẻ xem chi tiết địa danh và gửi yêu cầu Thêm / Sửa (kèm Cắt, Tách, Nối đỉnh, Gộp tuyến) / Xóa.
 * Mọi thao tác đều chỉ ghi vào bảng đề xuất (không sửa trực tiếp 7 bảng gốc).
 */
export const PlaceProposalModal: React.FC<PlaceProposalModalProps> = ({
  mode,
  action,
  onChangeAction,
  userRole,
  authToken,
  feature,
  editingProposal = null,
  workingGeometry,
  editStepCount,
  appliedLineMeta,
  hasPendingLineTool,
  draftPoint,
  draftLine,
  onClearDraft,
  onSubmitted,
  onClose
}) => {
  const canEdit = ROLE_META[userRole].canEdit;
  const isEditingProposal = Boolean(editingProposal);
  const isAdd = !isEditingProposal && (mode === 'add_point' || mode === 'add_line');
  const defaultTable: PlaceGroup = editingProposal
    ? editingProposal.source_table
    : mode === 'add_line'
      ? 'tv_tuyen'
      : mode === 'add_point'
        ? 'dan_cu'
        : (feature?.source_table || 'dan_cu');
  const baseProps = editingProposal
    ? (editingProposal.du_lieu_moi || editingProposal.du_lieu_cu || undefined)
    : feature?.properties;

  const [sourceTable, setSourceTable] = useState<PlaceGroup>(defaultTable);
  const [tenDiaDanh, setTenDiaDanh] = useState(
    isAdd
      ? ''
      : (readStr(baseProps, 'tendiadanh')
        || readStr(baseProps, 'tt_diadanh')
        || editingProposal?.ten_hien_thi
        || '')
  );
  const [danhTuChung, setDanhTuChung] = useState(isAdd ? '' : readStr(baseProps, 'danhtuchung'));
  const [danhTuRieng, setDanhTuRieng] = useState(isAdd ? '' : readStr(baseProps, 'danhturieng'));
  const [nhomDoiTuong, setNhomDoiTuong] = useState(isAdd ? '' : readStr(baseProps, 'nhomdoituong'));
  const [maDoiTuong, setMaDoiTuong] = useState(isAdd ? '' : readStr(baseProps, 'madoituong'));
  const [ghiChu, setGhiChu] = useState(editingProposal?.ghi_chu || '');
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const canDeleteProposal =
    Boolean(isEditingProposal && editingProposal && authToken)
    && userRole === 'dia_chinh'
    && editingProposal?.trang_thai === 'cho_xu_ly';

  async function handleDeleteProposal() {
    if (!canDeleteProposal || !editingProposal || !authToken || deleting) return;
    setDeleting(true);
    setResultMsg(null);
    try {
      const res = await fetch(apiUrl(`/api/proposals/${editingProposal.kind}/${editingProposal.id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setResultMsg({ kind: 'err', text: json.error || `Không xóa được đề xuất (HTTP ${res.status}).` });
        setConfirmDelete(false);
        return;
      }
      onSubmitted();
      onClose();
    } catch {
      setResultMsg({ kind: 'err', text: 'Không kết nối được tới máy chủ API.' });
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const isLine = PLACE_LAYER_META[sourceTable].geomKind === 'line';
  const sourceBaseGeometry = editingProposal
    ? (editingProposal.geom_moi || editingProposal.geom_cu)
    : (feature?.geometry || null);
  const effectiveGeometry = workingGeometry || sourceBaseGeometry;
  const origPoint = extractPointCoords(effectiveGeometry);
  const activePointCoords = draftPoint || origPoint;

  const canSubmit = (() => {
    if (!canEdit || submitting) return false;
    if (mode === 'add_point' && !draftPoint) return false;
    if (mode === 'add_line' && draftLine.length < 2) return false;
    if (action === 'them' && !tenDiaDanh.trim()) return false;
    if (action === 'xoa' && !ghiChu.trim()) return false;
    if (hasPendingLineTool) return false;
    return true;
  })();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setResultMsg(null);

    try {
      const endpoint = isEditingProposal && editingProposal
        ? `/api/proposals/${editingProposal.kind}/${editingProposal.id}`
        : (isLine ? '/api/proposals/lines' : '/api/proposals/points');
      const method = isEditingProposal ? 'PUT' : 'POST';

      let geomMoi: GeoJSON.Geometry | null = null;
      if (isEditingProposal && editingProposal) {
        if (action !== 'xoa') {
          geomMoi = !isLine && draftPoint
            ? { type: 'Point', coordinates: draftPoint }
            : effectiveGeometry;
        }
      } else if (action === 'them') {
        geomMoi = isLine
          ? { type: 'LineString', coordinates: draftLine }
          : { type: 'Point', coordinates: draftPoint! };
      } else if (action === 'sua') {
        if (!isLine && draftPoint) {
          geomMoi = { type: 'Point', coordinates: draftPoint };
        } else if (isLine && workingGeometry) {
          geomMoi = workingGeometry;
        }
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }

      const duLieuMoi =
        action === 'xoa'
          ? null
          : {
              tendiadanh: tenDiaDanh.trim() || null,
              danhtuchung: danhTuChung.trim() || null,
              danhturieng: danhTuRieng.trim() || null,
              nhomdoituong: nhomDoiTuong.trim() || null,
              madoituong: maDoiTuong.trim() || null,
              ...(isLine && appliedLineMeta.kind ? { kieu_chinh_sua: appliedLineMeta.kind } : {}),
              ...(isLine && appliedLineMeta.mergeTargetId ? { tuyen_gop_id: appliedLineMeta.mergeTargetId } : {}),
              ...(isLine && appliedLineMeta.tenDoan2?.trim() ? { ten_doan_2: appliedLineMeta.tenDoan2.trim() } : {})
            };

      const payload = isEditingProposal
        ? {
            geom_moi: action === 'xoa' ? null : geomMoi,
            du_lieu_moi: duLieuMoi,
            ghi_chu: ghiChu.trim() || null
          }
        : {
            source_table: sourceTable,
            object_id: action === 'them' ? null : feature?.id,
            loai_thao_tac: action,
            ma_xa: feature?.ma_xa || null,
            geom_moi: action === 'xoa' ? null : geomMoi,
            du_lieu_moi: duLieuMoi,
            ghi_chu: ghiChu.trim() || null
          };

      const res = await fetch(apiUrl(endpoint), {
        method,
        headers,
        body: JSON.stringify(payload)
      });
      const json = (await res.json()) as { success?: boolean; data?: { id?: number }; error?: string };
      if (!res.ok) {
        setResultMsg({ kind: 'err', text: json.error || `Gửi yêu cầu thất bại (HTTP ${res.status}).` });
      } else {
        setResultMsg({
          kind: 'ok',
          text: isEditingProposal && editingProposal
            ? `Đã cập nhật đề xuất #${editingProposal.id}. Lớp "Đề xuất" trên bản đồ đã được làm mới.`
            : `Đã gửi yêu cầu #${json.data?.id} (Chờ xử lý). Đã cập nhật lớp "Đề xuất" trên bản đồ để bạn kiểm tra lại.`
        });
        onClearDraft();
        onSubmitted();
      }
    } catch {
      setResultMsg({ kind: 'err', text: 'Không kết nối được tới máy chủ API.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="ui-pop-in absolute bottom-8 right-3 sm:right-4 z-30 w-[330px] sm:w-[365px] max-h-[78vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl text-xs text-[#1e293b] overflow-hidden"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-3 py-2.5 bg-[#f1f5f9] border-b border-[#e6ebf1]">
        <div className="flex items-center gap-2 min-w-0">
          {isAdd ? (
            <PlusCircle className="w-4 h-4 text-[#059669] shrink-0" />
          ) : (
            <MapPin className="w-4 h-4 text-[#059669] shrink-0" />
          )}
          <span className="font-semibold truncate">
            {isEditingProposal && editingProposal
              ? `Chỉnh sửa đề xuất #${editingProposal.id}`
              : mode === 'add_point'
                ? 'Đề xuất thêm điểm mới'
                : mode === 'add_line'
                  ? 'Đề xuất thêm tuyến mới'
                  : `${PLACE_LAYER_META[sourceTable].label} #${feature?.id}`}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Đóng"
          className="p-1 rounded hover:bg-[#e2e8f0] text-[#334155]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-3 overflow-y-auto space-y-2.5">
        {!isAdd && (isEditingProposal ? editingProposal : feature) && (
          <div className="text-[11px] text-[#334155] bg-[#f8fafc] rounded-lg px-2.5 py-1.5 border border-[#e6ebf1] flex items-center justify-between gap-2">
            <span>
              Bảng: <strong className="font-mono text-[#1e293b]">{sourceTable}</strong>
            </span>
            <span className="truncate">
              {isEditingProposal && editingProposal
                ? (editingProposal.ten_xa || editingProposal.ma_xa || 'Chưa rõ xã')
                : (feature?.ten_xa || feature?.ma_xa || 'Chưa rõ xã')}
            </span>
          </div>
        )}

        {isAdd && (
          <div>
            <label className="block text-[11px] font-semibold text-[#334155] mb-1">Lớp địa danh đích</label>
            <select
              value={sourceTable}
              onChange={(e) => setSourceTable(e.target.value as PlaceGroup)}
              className="w-full h-8 px-2 rounded-lg border border-[#e6ebf1] bg-white text-xs"
            >
              {(mode === 'add_line' ? LINE_TABLES : POINT_TABLES).map((tbl) => (
                <option key={tbl} value={tbl}>
                  {PLACE_LAYER_META[tbl].label}
                </option>
              ))}
            </select>
          </div>
        )}

        {!isAdd && !isEditingProposal && canEdit && (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onChangeAction('sua')}
              className={`h-8 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                action === 'sua'
                  ? 'bg-[#047857] text-white border-[#047857]'
                  : 'bg-white text-[#334155] border-[#e6ebf1] hover:bg-[#f8fafc]'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" /> Đề xuất sửa
            </button>
            <button
              type="button"
              onClick={() => onChangeAction('xoa')}
              className={`h-8 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                action === 'xoa'
                  ? 'bg-red-600 text-white border-red-600'
                  : 'bg-white text-[#334155] border-[#e6ebf1] hover:bg-red-50'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" /> Đề xuất xóa
            </button>
          </div>
        )}

        {!isAdd && isLine && action !== 'xoa' && editStepCount > 0 && effectiveGeometry && (
          <div className="text-[11px] bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-2.5 py-2">
            Đã xác nhận <strong>{editStepCount}</strong> bước sửa hình học · Tổng:{' '}
            <strong>{fmtLength(measureLineMeters(effectiveGeometry))}</strong>
            {appliedLineMeta.tenDoan2 && (
              <span className="block text-[11px] mt-0.5">
                Tên đoạn 2: <strong>{appliedLineMeta.tenDoan2}</strong>
              </span>
            )}
          </div>
        )}

        {mode === 'add_point' && (
          <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-2">
            {draftPoint
              ? `Vị trí đã chấm: ${draftPoint[1].toFixed(6)}, ${draftPoint[0].toFixed(6)} (kéo chấm cam hoặc nhấn bản đồ để chỉnh)`
              : 'Nhấn lên bản đồ để chọn vị trí điểm cần đề xuất thêm mới.'}
          </div>
        )}

        {mode === 'add_line' && (
          <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-2">
            Đã chấm <strong>{draftLine.length}</strong> đỉnh tuyến (cần ít nhất 2 điểm trên bản đồ).
          </div>
        )}

        {!isAdd && !isLine && activePointCoords && (
          <div className="text-[11px] bg-[#f8fafc] border border-[#e6ebf1] rounded-lg px-2.5 py-2 flex items-center justify-between gap-2">
            <span className="font-mono">
              {activePointCoords[1].toFixed(6)}, {activePointCoords[0].toFixed(6)}
              {draftPoint && <strong className="text-amber-700 ml-1">(mới)</strong>}
            </span>
            {canEdit && action !== 'xoa' && (
              <span className="text-[11px] text-[#334155] shrink-0">Bấm Dời vị trí để kéo</span>
            )}
          </div>
        )}

        {/* Thuộc tính hiển thị / chỉnh sửa */}
        {action !== 'xoa' && (
          <div className="space-y-2">
            <div>
              <label className="block text-[11px] font-medium text-[#334155] mb-0.5">
                Tên địa danh {action === 'them' && <span className="text-red-500">*</span>}
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={tenDiaDanh}
                onChange={(e) => setTenDiaDanh(e.target.value)}
                placeholder={PLACE_NAME_PLACEHOLDERS[sourceTable]}
                className="w-full h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-white disabled:bg-[#f8fafc] text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-[#334155] mb-0.5">Danh từ chung</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={danhTuChung}
                  onChange={(e) => setDanhTuChung(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#e6ebf1] bg-white disabled:bg-[#f8fafc] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#334155] mb-0.5">Danh từ riêng</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={danhTuRieng}
                  onChange={(e) => setDanhTuRieng(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#e6ebf1] bg-white disabled:bg-[#f8fafc] text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-[#334155] mb-0.5">Nhóm đối tượng</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={nhomDoiTuong}
                  onChange={(e) => setNhomDoiTuong(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#e6ebf1] bg-white disabled:bg-[#f8fafc] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#334155] mb-0.5">Mã đối tượng</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={maDoiTuong}
                  onChange={(e) => setMaDoiTuong(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#e6ebf1] bg-white disabled:bg-[#f8fafc] text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {canEdit ? (
          <>
            <div>
              <label className="block text-[11px] font-medium text-[#334155] mb-0.5">
                Lý do / Ghi chú gửi bên xử lý {action === 'xoa' && <span className="text-red-500">*</span>}
              </label>
              <textarea
                rows={2}
                value={ghiChu}
                onChange={(e) => setGhiChu(e.target.value)}
                placeholder={action === 'xoa' ? 'Bắt buộc ghi rõ lý do đề xuất xóa...' : 'Mô tả ngắn nội dung cần hiệu chỉnh...'}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#e6ebf1] bg-white text-xs resize-none"
              />
            </div>

            {resultMsg && (
              <div
                className={`rounded-lg px-2.5 py-2 text-[11px] flex items-start gap-1.5 border ${
                  resultMsg.kind === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {resultMsg.kind === 'ok' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span>{resultMsg.text}</span>
              </div>
            )}

            {hasPendingLineTool && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Bấm <strong>Xác nhận</strong> bước sửa hình học trên thanh công cụ (hoặc nhấn lại nút công cụ để đóng) rồi gửi đề xuất.
              </p>
            )}

            <button
              type="submit"
              disabled={!canSubmit || deleting}
              className={`w-full h-9 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-opacity disabled:opacity-45 ${
                action === 'xoa' ? 'bg-red-600 hover:bg-red-700' : 'bg-[#059669] hover:opacity-90'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              {submitting
                ? 'Đang gửi yêu cầu...'
                : isEditingProposal
                  ? 'Lưu cập nhật đề xuất'
                  : action === 'them'
                    ? 'Gửi đề xuất thêm mới'
                    : action === 'xoa'
                      ? 'Gửi đề xuất xóa'
                      : 'Gửi đề xuất chỉnh sửa'}
            </button>

            {canDeleteProposal && (
              confirmDelete ? (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleDeleteProposal}
                    className="flex-1 h-8 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {deleting ? 'Đang xóa...' : 'Xác nhận xóa đề xuất'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 h-8 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] text-[11px] font-medium disabled:opacity-50"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={submitting || deleting}
                  onClick={() => setConfirmDelete(true)}
                  className="w-full h-8 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xóa đề xuất
                </button>
              )
            )}
          </>
        ) : (
          <p className="text-[11px] text-[#334155] italic border-t border-[#e6ebf1] pt-2">
            Chế độ chỉ xem ({ROLE_META[userRole].shortLabel}). Đăng nhập bằng tài khoản Địa chính để gửi đề xuất hiệu chỉnh.
          </p>
        )}
      </form>
    </div>
  );
};
