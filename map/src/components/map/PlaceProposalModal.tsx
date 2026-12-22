import React, { useState } from 'react';
import { X, Send, Trash2, MapPin, Edit3, PlusCircle, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiUrl } from '../../services/api';
import {
  PLACE_LAYER_META,
  ROLE_META,
  type PlaceGroup,
  type ProposalAction,
  type SelectedPlaceFeature,
  type UserRole
} from '../../types/domain';

const POINT_TABLES: PlaceGroup[] = ['dan_cu', 'hanh_chinh', 'kx_diem', 'sv_diem', 'tv_diem'];
const LINE_TABLES: PlaceGroup[] = ['kx_tuyen', 'tv_tuyen'];

interface PlaceProposalModalProps {
  mode: 'view_edit' | 'add_point' | 'add_line';
  userRole: UserRole;
  authToken: string | null;
  feature: SelectedPlaceFeature | null;
  draftPoint: [number, number] | null;
  draftLine: [number, number][];
  isRelocating: boolean;
  onToggleRelocate: () => void;
  onUndoVertex: () => void;
  onClearDraft: () => void;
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

/**
 * Thẻ xem chi tiết địa danh và gửi yêu cầu Thêm / Sửa / Xóa cho cán bộ địa chính.
 * Mọi thao tác đều chỉ ghi vào bảng đề xuất (không sửa trực tiếp 7 bảng gốc).
 */
export const PlaceProposalModal: React.FC<PlaceProposalModalProps> = ({
  mode,
  userRole,
  authToken,
  feature,
  draftPoint,
  draftLine,
  isRelocating,
  onToggleRelocate,
  onUndoVertex,
  onClearDraft,
  onClose
}) => {
  const canEdit = ROLE_META[userRole].canEdit;
  const isAdd = mode === 'add_point' || mode === 'add_line';
  const defaultTable: PlaceGroup = mode === 'add_line' ? 'tv_tuyen' : mode === 'add_point' ? 'dan_cu' : (feature?.source_table || 'dan_cu');

  const [action, setAction] = useState<ProposalAction>(isAdd ? 'them' : 'sua');
  const [sourceTable, setSourceTable] = useState<PlaceGroup>(defaultTable);
  const [tenDiaDanh, setTenDiaDanh] = useState(
    isAdd ? '' : (readStr(feature?.properties, 'tendiadanh') || readStr(feature?.properties, 'tt_diadanh'))
  );
  const [danhTuChung, setDanhTuChung] = useState(isAdd ? '' : readStr(feature?.properties, 'danhtuchung'));
  const [danhTuRieng, setDanhTuRieng] = useState(isAdd ? '' : readStr(feature?.properties, 'danhturieng'));
  const [nhomDoiTuong, setNhomDoiTuong] = useState(isAdd ? '' : readStr(feature?.properties, 'nhomdoituong'));
  const [maDoiTuong, setMaDoiTuong] = useState(isAdd ? '' : readStr(feature?.properties, 'madoituong'));
  const [ghiChu, setGhiChu] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const isLine = PLACE_LAYER_META[sourceTable].geomKind === 'line';
  const origPoint = feature ? extractPointCoords(feature.geometry) : null;
  const activePointCoords = draftPoint || origPoint;

  const canSubmit = (() => {
    if (!canEdit || submitting) return false;
    if (mode === 'add_point' && !draftPoint) return false;
    if (mode === 'add_line' && draftLine.length < 2) return false;
    if (action === 'them' && !tenDiaDanh.trim()) return false;
    if (action === 'xoa' && !ghiChu.trim()) return false;
    return true;
  })();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setResultMsg(null);

    try {
      const endpoint = isLine ? '/api/proposals/lines' : '/api/proposals/points';
      let geomMoi: GeoJSON.Geometry | null = null;
      if (action === 'them') {
        geomMoi = isLine
          ? { type: 'LineString', coordinates: draftLine }
          : { type: 'Point', coordinates: draftPoint! };
      } else if (action === 'sua' && !isLine && draftPoint) {
        geomMoi = { type: 'Point', coordinates: draftPoint };
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }

      const payload = {
        source_table: sourceTable,
        object_id: action === 'them' ? null : feature?.id,
        loai_thao_tac: action,
        ma_xa: feature?.ma_xa || null,
        geom_moi: action === 'xoa' ? null : geomMoi,
        du_lieu_moi:
          action === 'xoa'
            ? null
            : {
                tendiadanh: tenDiaDanh.trim() || null,
                danhtuchung: danhTuChung.trim() || null,
                danhturieng: danhTuRieng.trim() || null,
                nhomdoituong: nhomDoiTuong.trim() || null,
                madoituong: maDoiTuong.trim() || null
              },
        ghi_chu: ghiChu.trim() || null
      };

      const res = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      });
      const json = (await res.json()) as { success?: boolean; data?: { id?: number }; error?: string };
      if (!res.ok) {
        setResultMsg({ kind: 'err', text: json.error || `Gửi yêu cầu thất bại (HTTP ${res.status}).` });
      } else {
        setResultMsg({
          kind: 'ok',
          text: `Đã gửi yêu cầu #${json.data?.id} (Chờ xử lý). Dữ liệu gốc được giữ nguyên cho đến khi cập nhật từ bản xử lý.`
        });
        if (isAdd) onClearDraft();
      }
    } catch {
      setResultMsg({ kind: 'err', text: 'Không kết nối được tới máy chủ API.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="absolute bottom-8 right-3 sm:right-4 z-30 w-[320px] sm:w-[350px] max-h-[78vh] flex flex-col bg-white/95 backdrop-blur-sm border border-[#d8e4e0] rounded-xl shadow-xl text-xs text-[#0f241f] overflow-hidden"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-3 py-2.5 bg-[#edf4f2] border-b border-[#d8e4e0]">
        <div className="flex items-center gap-2 min-w-0">
          {isAdd ? (
            <PlusCircle className="w-4 h-4 text-[#0f766e] shrink-0" />
          ) : (
            <MapPin className="w-4 h-4 text-[#0f766e] shrink-0" />
          )}
          <span className="font-bold truncate">
            {mode === 'add_point'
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
          className="p-1 rounded hover:bg-[#d8e4e0] text-[#475e58]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-3 overflow-y-auto space-y-2.5">
        {!isAdd && feature && (
          <div className="text-[11px] text-[#475e58] bg-[#f4f8f7] rounded-lg px-2.5 py-1.5 border border-[#d8e4e0] flex items-center justify-between">
            <span>
              Bảng: <strong className="font-mono text-[#0f241f]">{feature.source_table}</strong>
            </span>
            <span>{feature.ten_xa || feature.ma_xa || 'Chưa rõ xã'}</span>
          </div>
        )}

        {isAdd && (
          <div>
            <label className="block text-[11px] font-semibold text-[#475e58] mb-1">Lớp địa danh đích</label>
            <select
              value={sourceTable}
              onChange={(e) => setSourceTable(e.target.value as PlaceGroup)}
              className="w-full h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white text-xs"
            >
              {(mode === 'add_line' ? LINE_TABLES : POINT_TABLES).map((tbl) => (
                <option key={tbl} value={tbl}>
                  {PLACE_LAYER_META[tbl].label} ({tbl})
                </option>
              ))}
            </select>
          </div>
        )}

        {!isAdd && canEdit && (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setAction('sua')}
              className={`h-8 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                action === 'sua'
                  ? 'bg-[#0f766e] text-white border-[#0f766e]'
                  : 'bg-white text-[#475e58] border-[#d8e4e0] hover:bg-[#f4f8f7]'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" /> Đề xuất sửa
            </button>
            <button
              type="button"
              onClick={() => setAction('xoa')}
              className={`h-8 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                action === 'xoa'
                  ? 'bg-red-600 text-white border-red-600'
                  : 'bg-white text-[#475e58] border-[#d8e4e0] hover:bg-red-50'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" /> Đề xuất xóa
            </button>
          </div>
        )}

        {/* Trạng thái tọa độ / hình học */}
        {mode === 'add_point' && (
          <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-2">
            {draftPoint
              ? `Vị trí đã chấm: ${draftPoint[1].toFixed(6)}, ${draftPoint[0].toFixed(6)} (nhấn lại bản đồ để dời)`
              : 'Nhấn lên bản đồ để chọn vị trí điểm cần đề xuất thêm mới.'}
          </div>
        )}

        {mode === 'add_line' && (
          <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-2 space-y-1.5">
            <p>
              Đã chấm <strong>{draftLine.length}</strong> đỉnh tuyến (cần ít nhất 2 điểm trên bản đồ).
            </p>
            {draftLine.length > 0 && (
              <div className="flex gap-2">
                <button type="button" onClick={onUndoVertex} className="px-2 py-0.5 rounded bg-white border border-amber-300 font-medium">
                  Hoàn tác đỉnh
                </button>
                <button type="button" onClick={onClearDraft} className="px-2 py-0.5 rounded bg-white border border-amber-300 font-medium">
                  Xóa vẽ lại
                </button>
              </div>
            )}
          </div>
        )}

        {!isAdd && !isLine && activePointCoords && (
          <div className="text-[11px] bg-[#f4f8f7] border border-[#d8e4e0] rounded-lg px-2.5 py-2 flex items-center justify-between gap-2">
            <span className="font-mono">
              {activePointCoords[1].toFixed(6)}, {activePointCoords[0].toFixed(6)}
              {draftPoint && <strong className="text-amber-700 ml-1">(mới)</strong>}
            </span>
            {canEdit && action === 'sua' && (
              <button
                type="button"
                onClick={onToggleRelocate}
                className={`px-2 py-1 rounded text-[10.5px] font-medium border shrink-0 ${
                  isRelocating
                    ? 'bg-amber-500 text-white border-amber-600'
                    : 'bg-white text-[#0f766e] border-[#0f766e]/40 hover:bg-[#edf4f2]'
                }`}
              >
                {isRelocating ? 'Đang chọn trên bản đồ…' : 'Dời vị trí'}
              </button>
            )}
          </div>
        )}

        {/* Thuộc tính hiển thị / chỉnh sửa */}
        {action !== 'xoa' && (
          <div className="space-y-2">
            <div>
              <label className="block text-[11px] font-medium text-[#475e58] mb-0.5">
                Tên địa danh {action === 'them' && <span className="text-red-500">*</span>}
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={tenDiaDanh}
                onChange={(e) => setTenDiaDanh(e.target.value)}
                placeholder="VD: Xóm Tân Thành"
                className="w-full h-8 px-2.5 rounded-lg border border-[#d8e4e0] bg-white disabled:bg-[#f4f8f7] text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-[#475e58] mb-0.5">Danh từ chung</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={danhTuChung}
                  onChange={(e) => setDanhTuChung(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white disabled:bg-[#f4f8f7] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#475e58] mb-0.5">Danh từ riêng</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={danhTuRieng}
                  onChange={(e) => setDanhTuRieng(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white disabled:bg-[#f4f8f7] text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-[#475e58] mb-0.5">Nhóm đối tượng</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={nhomDoiTuong}
                  onChange={(e) => setNhomDoiTuong(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white disabled:bg-[#f4f8f7] text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#475e58] mb-0.5">Mã đối tượng</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={maDoiTuong}
                  onChange={(e) => setMaDoiTuong(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white disabled:bg-[#f4f8f7] text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {canEdit ? (
          <>
            <div>
              <label className="block text-[11px] font-medium text-[#475e58] mb-0.5">
                Lý do / Ghi chú gửi bên xử lý {action === 'xoa' && <span className="text-red-500">*</span>}
              </label>
              <textarea
                rows={2}
                value={ghiChu}
                onChange={(e) => setGhiChu(e.target.value)}
                placeholder={action === 'xoa' ? 'Bắt buộc ghi rõ lý do đề xuất xóa...' : 'Mô tả ngắn nội dung cần hiệu chỉnh...'}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#d8e4e0] bg-white text-xs resize-none"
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

            <button
              type="submit"
              disabled={!canSubmit}
              className={`w-full h-9 rounded-lg text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-opacity disabled:opacity-45 ${
                action === 'xoa' ? 'bg-red-600 hover:bg-red-700' : 'bg-[#0f766e] hover:opacity-90'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              {submitting
                ? 'Đang gửi yêu cầu...'
                : action === 'them'
                  ? 'Gửi đề xuất thêm mới'
                  : action === 'xoa'
                    ? 'Gửi đề xuất xóa'
                    : 'Gửi đề xuất chỉnh sửa'}
            </button>
          </>
        ) : (
          <p className="text-[11px] text-[#475e58] italic border-t border-[#d8e4e0] pt-2">
            Chế độ chỉ xem ({ROLE_META[userRole].shortLabel}). Chuyển sang vai trò Địa chính để gửi đề xuất hiệu chỉnh.
          </p>
        )}
      </form>
    </div>
  );
};
