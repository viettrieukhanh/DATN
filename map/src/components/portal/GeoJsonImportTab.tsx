import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  RefreshCw,
  Send,
  ShieldAlert,
  X
} from 'lucide-react';
import clsx from 'clsx';
import type { PlaceGroup } from '../../types/domain';
import {
  ALL_PLACE_TABLE_OPTIONS,
  PORTAL_TABLE_LABELS,
  type GeoJsonInspectResult
} from './portalTypes';
import type { PortalDialogState } from './PortalDialog';

interface GeoJsonImportTabProps {
  isAdmin: boolean;
  countAcceptedProposals: (table: PlaceGroup) => number;
  apiFetch: (url: string, options?: RequestInit) => Promise<{ res: Response; data: Record<string, unknown> }>;
  onRefresh: () => Promise<void>;
  openDialog: (opts: Omit<PortalDialogState, 'onResolve'>) => Promise<string | boolean | undefined | null>;
}

/**
 * Tab Nộp & Chuẩn hóa dữ liệu GeoJSON (tự động nhận diện hệ tọa độ, chuyển về EPSG:4326, nộp lô hoặc áp dụng trực tiếp cho Admin).
 */
export const GeoJsonImportTab: React.FC<GeoJsonImportTabProps> = ({
  isAdmin,
  countAcceptedProposals,
  apiFetch,
  onRefresh,
  openDialog
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inspectSeqRef = useRef(0);
  const [targetTable, setTargetTable] = useState<PlaceGroup>('dan_cu');
  const [note, setNote] = useState('');
  const [fileName, setFileName] = useState('');
  const [rawGeoJson, setRawGeoJson] = useState<GeoJSON.GeoJsonObject | null>(null);
  const [currentGeoJson, setCurrentGeoJson] = useState<GeoJSON.GeoJsonObject | null>(null);
  const [inspectResult, setInspectResult] = useState<GeoJsonInspectResult | null>(null);
  const [inspectError, setInspectError] = useState('');
  const [statusMessage, setStatusMessage] = useState<{ text: string; tone: 'success' | 'info' } | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [overrideCrs, setOverrideCrs] = useState('');
  const [manualCrs, setManualCrs] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const resetForm = () => {
    if (fileInputRef.current) fileInputRef.current.value = '';
    setFileName('');
    setNote('');
    setRawGeoJson(null);
    setCurrentGeoJson(null);
    setInspectResult(null);
    setInspectError('');
    setStatusMessage(null);
    setOverrideCrs('');
    setManualCrs('');
  };

  const runInspect = async (
    geojson: GeoJSON.GeoJsonObject,
    table: PlaceGroup,
    sourceCrs: string | null = null
  ) => {
    const seq = ++inspectSeqRef.current;
    setIsInspecting(true);
    setInspectError('');
    setStatusMessage(null);
    try {
      const { res, data } = await apiFetch('/api/admin/import/inspect', {
        method: 'POST',
        body: JSON.stringify({
          target_table: table,
          geojson,
          auto_reproject: true,
          ...(sourceCrs ? { source_crs: sourceCrs } : {})
        })
      });
      if (seq !== inspectSeqRef.current) return;
      if (!res.ok) {
        setInspectResult(null);
        setInspectError(String(data.error || 'Kiểm tra thất bại.'));
        return;
      }
      const info = data as unknown as GeoJsonInspectResult;
      setInspectResult(info);
      setCurrentGeoJson(info.auto_reprojected && info.normalized_geojson ? info.normalized_geojson : geojson);
      if (info.source_crs) setOverrideCrs(info.source_crs);
      const cands = info.crs_candidates || [];
      if (cands.length > 0) setManualCrs(cands[0].code);
    } catch {
      if (seq !== inspectSeqRef.current) return;
      setInspectResult(null);
      setInspectError('Lỗi kết nối máy chủ khi kiểm tra file.');
    } finally {
      if (seq === inspectSeqRef.current) setIsInspecting(false);
    }
  };

  const loadFileAndInspect = async (file?: File | null) => {
    const chosen = file || fileInputRef.current?.files?.[0];
    if (!chosen) {
      await openDialog({
        mode: 'alert',
        title: 'Thiếu file dữ liệu',
        message: 'Vui lòng chọn file .geojson trước.',
        confirmText: 'Đã hiểu',
        tone: 'warning'
      });
      return;
    }
    setFileName(chosen.name);
    try {
      const parsed = JSON.parse(await chosen.text()) as GeoJSON.GeoJsonObject;
      setRawGeoJson(parsed);
      setCurrentGeoJson(parsed);
      await runInspect(parsed, targetTable, null);
    } catch {
      setRawGeoJson(null);
      setCurrentGeoJson(null);
      setInspectResult(null);
      setInspectError('Không đọc được file JSON/GeoJSON hợp lệ.');
    }
  };

  const handleSubmitBatch = async () => {
    if (!currentGeoJson) return;
    setIsSubmitting(true);
    try {
      const { res, data } = await apiFetch('/api/admin/import/submit-batch', {
        method: 'POST',
        body: JSON.stringify({
          target_table: targetTable,
          geojson: currentGeoJson,
          file_name: fileName,
          ghi_chu: note.trim()
        })
      });
      if (!res.ok) {
        await openDialog({
          mode: 'alert',
          title: 'Nộp lô thất bại',
          message: String(data.error || 'Nộp lô thất bại.'),
          confirmText: 'Đã hiểu',
          tone: 'danger'
        });
        return;
      }
      const created = data.data as { id?: number; source_table?: string } | undefined;
      setInspectResult(null);
      setNote('');
      setStatusMessage({
        tone: 'success',
        text: `Đã nộp lô #${created?.id ?? '—'} cho bảng ${created?.source_table || targetTable} — đang chờ Cán bộ quản lý phê duyệt.`
      });
      await onRefresh();
    } catch {
      await openDialog({
        mode: 'alert',
        title: 'Mất kết nối',
        message: 'Lỗi kết nối máy chủ khi nộp lô.',
        confirmText: 'Đã hiểu',
        tone: 'danger'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApplyDirect = async () => {
    if (!currentGeoJson) return;
    const ok = await openDialog({
      mode: 'confirm',
      title: `Thay thế bảng ${targetTable}?`,
      message: 'Thao tác sẽ ghi đè trực tiếp toàn bộ dữ liệu hiện tại của bảng gốc bằng file mới.',
      confirmText: 'Thay thế trực tiếp',
      tone: 'danger'
    });
    if (!ok) return;
    setIsSubmitting(true);
    try {
      const { res, data } = await apiFetch('/api/admin/import/apply', {
        method: 'POST',
        body: JSON.stringify({
          target_table: targetTable,
          geojson: currentGeoJson,
          confirm_replace: true
        })
      });
      if (!res.ok) {
        await openDialog({
          mode: 'alert',
          title: 'Cập nhật thất bại',
          message: String(data.error || 'Cập nhật thất bại.'),
          confirmText: 'Đã hiểu',
          tone: 'danger'
        });
        return;
      }
      setInspectResult(null);
      setStatusMessage({
        tone: 'success',
        text: `Cập nhật trực tiếp thành công: ${data.previous_count} → ${data.inserted_count} dòng.`
      });
      await onRefresh();
    } catch {
      await openDialog({
        mode: 'alert',
        title: 'Mất kết nối',
        message: 'Lỗi kết nối máy chủ khi cập nhật trực tiếp.',
        confirmText: 'Đã hiểu',
        tone: 'danger'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const origCandidates =
    inspectResult?.original_crs_candidates || inspectResult?.crs_candidates || [];
  const overrideOptions =
    origCandidates.length > 0
      ? origCandidates
      : (inspectResult?.crs_options || []).filter((o) => o.is_projected);
  const acceptedForTable = inspectResult ? countAcceptedProposals(inspectResult.target_table) : 0;

  return (
    <div className="space-y-4">
      <section className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs space-y-4">
        <div className="border-b border-[#e6ebf1] pb-3">
          <h2 className="text-sm font-semibold text-[#1e293b]">Nộp &amp; Chuẩn hóa dữ liệu GeoJSON</h2>
          <p className="text-xs text-[#475569] mt-0.5 leading-relaxed">
            Hệ thống tự nhận diện hệ tọa độ (VN-2000, Web Mercator, WGS-84) và chuyển về chuẩn{' '}
            <code className="font-mono text-[#1e293b]">EPSG:4326</code>.{' '}
            {isAdmin
              ? 'Bạn có thể kiểm tra hệ tọa độ hoặc thay thế trực tiếp bảng gốc.'
              : 'Sau khi file đạt chuẩn EPSG:4326, bấm "Nộp lô chờ duyệt" để Cán bộ quản lý xem xét.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-end text-xs">
          <div>
            <label className="block font-medium text-[#334155] mb-1">1. Bảng địa danh đích</label>
            <select
              value={targetTable}
              onChange={(e) => {
                const next = e.target.value as PlaceGroup;
                setTargetTable(next);
                if (rawGeoJson && inspectResult) {
                  void runInspect(rawGeoJson, next, null);
                }
              }}
              className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
            >
              {ALL_PLACE_TABLE_OPTIONS.map((code) => (
                <option key={code} value={code}>
                  {PORTAL_TABLE_LABELS[code]} ({code})
                </option>
              ))}
            </select>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void loadFileAndInspect(f);
            }}
          >
            <label className="block font-medium text-[#334155] mb-1">2. Chọn hoặc kéo-thả file .geojson</label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".geojson,.json,application/geo+json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadFileAndInspect(f);
              }}
              className={clsx(
                'w-full h-9 px-2 py-1.5 rounded-lg border text-xs transition-colors duration-200 file:mr-2 file:py-0.5 file:px-2 file:rounded file:border-0 file:bg-[#f1f5f9] file:text-[#047857] file:font-medium',
                dragOver
                  ? 'border-[#047857] bg-emerald-50 ring-2 ring-emerald-200'
                  : 'border-[#e6ebf1] bg-[#f8fafc]'
              )}
            />
          </div>

          <div>
            <label className="block font-medium text-[#334155] mb-1">3. Ghi chú đợt cập nhật</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Đã chuẩn hóa theo đề xuất #1–#5"
              className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={isInspecting}
              onClick={() => void loadFileAndInspect()}
              className="flex-1 h-9 px-4 rounded-lg bg-[#0284c7] hover:bg-sky-700 text-white font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {isInspecting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
              Kiểm tra
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="h-9 px-3 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] font-medium inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              Hủy
            </button>
          </div>
        </div>

        {/* Trạng thái kiểm tra / nộp */}
        {isInspecting && (
          <div className="ui-slide-down rounded-xl border border-[#e6ebf1] bg-[#f8fafc] px-4 py-3 text-xs text-[#334155] flex items-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#047857]" />
            Đang tự động nhận diện hệ tọa độ, chuẩn hóa về EPSG:4326 và đối chiếu 92 xã Thái Nguyên...
          </div>
        )}

        {inspectError && (
          <div className="ui-slide-down rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 font-medium flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            {inspectError}
          </div>
        )}

        {statusMessage && (
          <div className="ui-slide-down rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {statusMessage.text}
          </div>
        )}

        {inspectResult && !isInspecting && (
          <div className="ui-slide-down rounded-2xl border border-[#e6ebf1] bg-[#f8fafc] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-[#1e293b]">
                Kết quả chuẩn hóa bảng{' '}
                <code className="font-mono text-[#059669]">{inspectResult.target_table}</code>
                {fileName && <span className="font-normal text-[#475569] ml-1.5">({fileName})</span>}
              </div>
              <span
                className={clsx(
                  'px-2.5 py-0.5 rounded-full border text-[11px] font-semibold',
                  inspectResult.can_apply
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : 'bg-amber-100 text-amber-900 border-amber-200'
                )}
              >
                {inspectResult.can_apply ? 'Đạt chuẩn' : 'Cần xử lý'}
              </span>
            </div>

            <p className={clsx('font-medium', inspectResult.can_apply ? 'text-emerald-800' : 'text-amber-900')}>
              {inspectResult.message}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11.5px]">
              <div className="p-2.5 rounded-xl bg-white border border-[#f1f5f9]">
                <span className="text-[#475569] block text-[11px]">Hiện tại</span>
                <strong className="text-[#1e293b] tabular-nums">
                  {Number(inspectResult.current_count).toLocaleString('vi-VN')}
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-[#f1f5f9]">
                <span className="text-[#475569] block text-[11px]">File mới</span>
                <strong className="text-[#1e293b] tabular-nums">
                  {Number(inspectResult.totalFeatures).toLocaleString('vi-VN')}
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-[#f1f5f9]">
                <span className="text-[#475569] block text-[11px]">Hình học</span>
                <strong className="text-[#1e293b]">
                  {Object.entries(inspectResult.geomTypes || {})
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(', ') || 'Không có'}
                </strong>
              </div>
              <div className="p-2.5 rounded-xl bg-white border border-[#f1f5f9]">
                <span className="text-[#475569] block text-[11px]">Thiếu/lệch maxa</span>
                <strong className="text-[#1e293b] tabular-nums">
                  {Number(inspectResult.missing_or_invalid_maxa || 0).toLocaleString('vi-VN')}
                </strong>
              </div>
            </div>

            {/* Banner tự động chuyển đổi hệ tọa độ */}
            {inspectResult.auto_reprojected && (
              <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                <div className="text-sky-950">
                  Đã tự động chuyển từ{' '}
                  <strong>{inspectResult.source_crs_label || inspectResult.source_crs}</strong> →{' '}
                  <code className="font-mono font-semibold">EPSG:4326</code>.
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={overrideCrs}
                    onChange={(e) => setOverrideCrs(e.target.value)}
                    className="h-8 px-2 rounded-lg border border-sky-300 bg-white text-[11px]"
                  >
                    {overrideOptions.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                        {typeof c.match_pct === 'number' ? ` (${c.match_pct}%)` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => rawGeoJson && void runInspect(rawGeoJson, targetTable, overrideCrs)}
                    className="h-8 px-2.5 rounded-lg border border-sky-300 bg-white hover:bg-sky-100 text-sky-900 text-[11px] font-medium"
                  >
                    Đổi hệ nguồn
                  </button>
                </div>
              </div>
            )}

            {/* Chọn hệ nguồn thủ công khi không đủ độ khớp */}
            {!inspectResult.auto_reprojected && inspectResult.isProjected && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                <p className="font-semibold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Không đủ độ khớp để tự chuyển — chọn hệ nguồn để chuẩn hóa về EPSG:4326:
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={manualCrs}
                    onChange={(e) => setManualCrs(e.target.value)}
                    className="flex-1 h-9 px-2.5 rounded-lg border border-amber-300 bg-white text-xs"
                  >
                    {(inspectResult.crs_candidates || []).map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label} — khớp {c.match_pct}% ({c.sample_inside}/{c.sample_total} mẫu trong tỉnh)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => rawGeoJson && void runInspect(rawGeoJson, targetTable, manualCrs)}
                    className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                  >
                    Chuyển về EPSG:4326
                  </button>
                </div>
              </div>
            )}

            {/* Hành động sau khi đạt chuẩn */}
            {inspectResult.can_apply && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-emerald-950 font-medium">
                    Sẵn sàng: thay{' '}
                    <strong>{Number(inspectResult.current_count).toLocaleString('vi-VN')}</strong> dòng cũ →{' '}
                    <strong>{Number(inspectResult.totalFeatures).toLocaleString('vi-VN')}</strong> dòng mới.
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleSubmitBatch()}
                      className="h-9 px-4 rounded-lg bg-[#0284c7] hover:bg-sky-700 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Nộp lô chờ duyệt
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => void handleApplyDirect()}
                        className="h-9 px-4 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white font-semibold disabled:opacity-50"
                      >
                        Cập nhật trực tiếp (Admin)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={resetForm}
                      className="h-9 px-3 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] font-medium"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
                {acceptedForTable > 0 && (
                  <p className="text-[11px] text-emerald-900">
                    Khi Quản lý phê duyệt lô này, <strong>{acceptedForTable}</strong> đề xuất "Đã tiếp thu" của lớp{' '}
                    <code className="font-mono">{inspectResult.target_table}</code> sẽ tự động chuyển sang{' '}
                    <strong>Đã xử lý</strong>.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
