import React, { useMemo } from 'react';
import {
  Check,
  GitBranchPlus,
  MapPin,
  Merge,
  MousePointerClick,
  Move,
  PlusCircle,
  RotateCcw,
  Scissors,
  Spline,
  Split,
  Undo2,
  X
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  distanceMeters,
  extendLineFromEnd,
  measureLineMeters,
  mergeTwoLines,
  splitLineAtPoint
} from '../../utils/lineGeometry';
import {
  PLACE_LAYER_META,
  ROLE_META,
  type LineEditKind,
  type PlaceGroup,
  type ProposalMode,
  type SelectedPlaceFeature
} from '../../types/domain';

interface EditToolbarProps {
  targetGeomKind: 'point' | 'line' | null;
  targetTable: PlaceGroup | null;
  effectiveGeometry: GeoJSON.Geometry | null;
  lineEditKind: LineEditKind | null;
  onSelectLineTool: (kind: LineEditKind) => void;
  isRelocating: boolean;
  onToggleRelocate: () => void;
  onResetRelocate: () => void;
  draftPoint: [number, number] | null;
  draftLine: [number, number][];
  mergeTarget: SelectedPlaceFeature | null;
  onClearMergeTarget: () => void;
  keepPart: 'A' | 'B';
  onChangeKeepPart: (part: 'A' | 'B') => void;
  tenDoan2: string;
  onChangeTenDoan2: (val: string) => void;
  reshapeGeometry: GeoJSON.Geometry | null;
  reshapeChangeCount: number;
  reshapeTooManyVertices: number;
  onResetReshape: () => void;
  editStepCount: number;
  onConfirmLineTool: (
    nextGeom: GeoJSON.Geometry,
    meta: { kind: LineEditKind; mergeTargetId?: number; tenDoan2?: string }
  ) => void;
  onUndoGeometryStep: () => void;
  onResetGeometry: () => void;
  onUndoVertex: () => void;
  onClearToolDraft: () => void;
  onClearAllDraft: () => void;
}

function fmtLength(m: number): string {
  return m >= 1000
    ? `${(m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
    : `${Math.round(m).toLocaleString('vi-VN')} m`;
}

/**
 * Thanh công cụ nổi 1 hàng giữa-trên bản đồ theo ngữ cảnh khi bật chế độ "Chỉnh sửa địa danh".
 * Gom toàn bộ công cụ hình học (Dời điểm, Nắn đỉnh, Cắt bỏ, Tách, Nối đỉnh, Gộp) về 1 chỗ.
 */
export const EditToolbar: React.FC<EditToolbarProps> = ({
  targetGeomKind,
  targetTable,
  effectiveGeometry,
  lineEditKind,
  onSelectLineTool,
  isRelocating,
  onToggleRelocate,
  onResetRelocate,
  draftPoint,
  draftLine,
  mergeTarget,
  onClearMergeTarget,
  keepPart,
  onChangeKeepPart,
  tenDoan2,
  onChangeTenDoan2,
  reshapeGeometry,
  reshapeChangeCount,
  reshapeTooManyVertices,
  onResetReshape,
  editStepCount,
  onConfirmLineTool,
  onUndoGeometryStep,
  onResetGeometry,
  onUndoVertex,
  onClearToolDraft,
  onClearAllDraft
}) => {
  const moduleMode = useAppStore((s) => s.moduleMode);
  const isPlaceEditMode = useAppStore((s) => s.isPlaceEditMode);
  const setIsPlaceEditMode = useAppStore((s) => s.setIsPlaceEditMode);
  const isToolsRibbonOpen = useAppStore((s) => s.isToolsRibbonOpen);
  const userRole = useAppStore((s) => s.userRole);
  const proposalMode = useAppStore((s) => s.proposalMode);
  const setProposalMode = useAppStore((s) => s.setProposalMode);
  const setSelectedPlaceFeature = useAppStore((s) => s.setSelectedPlaceFeature);

  const isLineTarget = targetGeomKind === 'line';

  const splitResult = useMemo(() => {
    if (!isLineTarget || !effectiveGeometry || !draftPoint) return null;
    if (lineEditKind !== 'cat_bo' && lineEditKind !== 'tach') return null;
    return splitLineAtPoint(effectiveGeometry, draftPoint);
  }, [isLineTarget, effectiveGeometry, draftPoint, lineEditKind]);

  const extendResult = useMemo(() => {
    if (!isLineTarget || !effectiveGeometry || lineEditKind !== 'noi_dai' || draftLine.length === 0) return null;
    return extendLineFromEnd(effectiveGeometry, draftLine);
  }, [isLineTarget, effectiveGeometry, lineEditKind, draftLine]);

  const mergeResult = useMemo(() => {
    if (!isLineTarget || !effectiveGeometry || lineEditKind !== 'gop' || !mergeTarget?.geometry) return null;
    return mergeTwoLines(effectiveGeometry, mergeTarget.geometry);
  }, [isLineTarget, effectiveGeometry, lineEditKind, mergeTarget]);

  const relocateShiftMeters = useMemo(() => {
    if (
      targetGeomKind !== 'point'
      || !draftPoint
      || effectiveGeometry?.type !== 'Point'
      || !Array.isArray(effectiveGeometry.coordinates)
      || effectiveGeometry.coordinates.length < 2
    ) {
      return 0;
    }
    return distanceMeters(
      [Number(effectiveGeometry.coordinates[0]), Number(effectiveGeometry.coordinates[1])],
      draftPoint
    );
  }, [targetGeomKind, draftPoint, effectiveGeometry]);

  if (moduleMode !== 'places' || !isPlaceEditMode || !ROLE_META[userRole].canEdit) {
    return null;
  }

  // Khi Ribbon đang mở và chưa chọn đối tượng có công cụ con (Dời điểm / Sửa tuyến),
  // ẩn hẳn EditToolbar để tránh thẻ trắng trơ trọi nút X và lặp lại bộ đếm đỉnh trong modal.
  if (isToolsRibbonOpen && targetGeomKind === null) {
    return null;
  }

  const pickMode = (next: ProposalMode) => {
    onClearAllDraft();
    if (next === 'add_point' || next === 'add_line') {
      setSelectedPlaceFeature(null);
    }
    setProposalMode(next);
  };

  const isSelectMode =
    proposalMode !== 'add_point' && proposalMode !== 'add_line';

  return (
    <div
      role="toolbar"
      aria-label="Thanh công cụ chỉnh sửa địa danh"
      className="ui-slide-down pointer-events-auto max-w-full bg-white border border-slate-200 rounded-xl shadow-lg px-2 py-1.5 flex flex-col items-center gap-1.5"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1 flex-nowrap whitespace-nowrap max-w-full overflow-x-auto">
        {!isToolsRibbonOpen && (
          <>
            <button
              type="button"
              aria-pressed={isSelectMode}
              onClick={() => pickMode('none')}
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                isSelectMode
                  ? 'bg-[#047857] text-white border-[#047857]'
                  : 'bg-white text-[#1e293b] border-[#e6ebf1] hover:bg-[#f1f5f9]'
              }`}
            >
              <MousePointerClick className="w-3.5 h-3.5 shrink-0" />
              <span>Chọn</span>
            </button>

            <button
              type="button"
              aria-pressed={proposalMode === 'add_point'}
              onClick={() => pickMode('add_point')}
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                proposalMode === 'add_point'
                  ? 'bg-[#047857] text-white border-[#047857]'
                  : 'bg-white text-[#1e293b] border-[#e6ebf1] hover:bg-[#f1f5f9]'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Thêm điểm</span>
            </button>

            <button
              type="button"
              aria-pressed={proposalMode === 'add_line'}
              onClick={() => pickMode('add_line')}
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                proposalMode === 'add_line'
                  ? 'bg-[#047857] text-white border-[#047857]'
                  : 'bg-white text-[#1e293b] border-[#e6ebf1] hover:bg-[#f1f5f9]'
              }`}
            >
              <Spline className="w-3.5 h-3.5 shrink-0" />
              <span>Thêm tuyến</span>
            </button>
          </>
        )}

        {targetGeomKind === 'point' && (
          <>
            {!isToolsRibbonOpen && (
              <span className="h-5 w-px bg-[#e2e8f0] mx-0.5 hidden sm:inline-block" aria-hidden="true" />
            )}
            <button
              type="button"
              aria-pressed={isRelocating}
              onClick={onToggleRelocate}
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                isRelocating
                  ? 'bg-amber-500 text-white border-amber-600'
                  : 'bg-white text-[#059669] border-[#047857]/40 hover:bg-[#f1f5f9]'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span>{isRelocating ? 'Đang dời' : 'Dời vị trí'}</span>
            </button>
          </>
        )}

        {targetGeomKind === 'line' && (
          <>
            {!isToolsRibbonOpen && (
              <span className="h-5 w-px bg-[#e2e8f0] mx-0.5 hidden sm:inline-block" aria-hidden="true" />
            )}
            {(
              [
                ['nan_chinh', 'Nắn đỉnh', Move],
                ['cat_bo', 'Cắt bỏ', Scissors],
                ['tach', 'Tách', Split],
                ['noi_dai', 'Nối đỉnh', GitBranchPlus],
                ['gop', 'Gộp', Merge]
              ] as const
            ).map(([kind, label, Icon]) => (
              <button
                key={kind}
                type="button"
                aria-pressed={lineEditKind === kind}
                onClick={() => onSelectLineTool(kind)}
                className={`h-8 px-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1 transition-colors ${
                  lineEditKind === kind
                    ? 'bg-[#047857] text-white border-[#047857]'
                    : 'bg-white text-[#1e293b] border-[#e6ebf1] hover:bg-[#f1f5f9]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            ))}

            {!isToolsRibbonOpen && editStepCount > 0 && (
              <>
                <button
                  type="button"
                  onClick={onUndoGeometryStep}
                  title="Hoàn tác bước sửa hình học trước"
                  className="h-8 px-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-medium inline-flex items-center gap-1"
                >
                  <Undo2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Hoàn tác ({editStepCount})</span>
                </button>
                <button
                  type="button"
                  onClick={onResetGeometry}
                  title="Khôi phục về hình học gốc"
                  className="h-8 px-2 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] hover:text-[#1e293b] text-xs font-medium inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Về gốc</span>
                </button>
              </>
            )}
          </>
        )}

        {(!isToolsRibbonOpen || targetGeomKind !== null) && (
          <span className="h-5 w-px bg-[#e2e8f0] mx-0.5 shrink-0" aria-hidden="true" />
        )}

        <button
          type="button"
          onClick={() => {
            onClearAllDraft();
            setIsPlaceEditMode(false);
          }}
          title="Đóng chế độ chỉnh sửa"
          className="h-8 w-8 shrink-0 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] hover:text-[#1e293b] inline-flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Hàng 2: dải thao tác nhanh theo đúng công cụ đang bật */}
      {isLineTarget && lineEditKind !== null ? (
        <div className="ui-slide-down w-full bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap text-[11px]">
          {lineEditKind === 'nan_chinh' && (
            <>
              <span>
                {reshapeTooManyVertices > 0 ? (
                  <>
                    Khung nhìn có <strong>{reshapeTooManyVertices}</strong> đỉnh (&gt; 120) — hãy{' '}
                    <strong>phóng to</strong> vào đoạn cần nắn.
                  </>
                ) : (
                  <>
                    Kéo đỉnh trắng / chấm vàng chèn đỉnh · Đã chỉnh <strong>{reshapeChangeCount}</strong> thao tác
                    {reshapeGeometry && (
                      <>
                        {' '}· Tổng: <strong>{fmtLength(measureLineMeters(reshapeGeometry))}</strong>
                      </>
                    )}
                  </>
                )}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!reshapeGeometry || reshapeChangeCount === 0}
                  onClick={() => {
                    if (reshapeGeometry) onConfirmLineTool(reshapeGeometry, { kind: 'nan_chinh' });
                  }}
                  className="h-7 px-2.5 rounded bg-[#047857] hover:bg-[#065f46] text-white font-semibold inline-flex items-center gap-1 disabled:opacity-45"
                >
                  <Check className="w-3.5 h-3.5" />
                  Xác nhận
                </button>
                {!isToolsRibbonOpen && reshapeChangeCount > 0 && (
                  <button
                    type="button"
                    onClick={onResetReshape}
                    className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                  >
                    Đặt lại
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSelectLineTool('nan_chinh')}
                  className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                >
                  Đóng
                </button>
              </div>
            </>
          )}

          {(lineEditKind === 'cat_bo' || lineEditKind === 'tach') && (
            !splitResult ? (
              <div className="w-full flex items-center justify-between gap-2">
                <span>Nhấn trực tiếp lên tuyến đang chọn để đặt điểm cắt.</span>
                <button
                  type="button"
                  onClick={() => onSelectLineTool(lineEditKind)}
                  className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                >
                  Đóng
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-medium">
                    A: {fmtLength(measureLineMeters({ type: 'LineString', coordinates: splitResult.partA }))}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 font-medium">
                    B: {fmtLength(measureLineMeters({ type: 'LineString', coordinates: splitResult.partB }))}
                  </span>
                  {lineEditKind === 'cat_bo' && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onChangeKeepPart('A')}
                        className={`h-7 px-2 rounded border font-semibold ${
                          keepPart === 'A'
                            ? 'bg-emerald-600 text-white border-emerald-700'
                            : 'bg-white text-emerald-800 border-emerald-300'
                        }`}
                      >
                        Giữ A
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeKeepPart('B')}
                        className={`h-7 px-2 rounded border font-semibold ${
                          keepPart === 'B'
                            ? 'bg-rose-600 text-white border-rose-700'
                            : 'bg-white text-rose-800 border-rose-300'
                        }`}
                      >
                        Giữ B
                      </button>
                    </div>
                  )}
                  {lineEditKind === 'tach' && (
                    <input
                      type="text"
                      value={tenDoan2}
                      onChange={(e) => onChangeTenDoan2(e.target.value)}
                      placeholder="Tên đoạn 2 (tùy chọn)"
                      className="h-7 w-40 px-2 rounded border border-amber-300 bg-white text-[11px] text-[#1e293b]"
                    />
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const others = splitResult.otherParts || [];
                      if (lineEditKind === 'cat_bo') {
                        const kept = keepPart === 'A' ? splitResult.partA : splitResult.partB;
                        const merged = [kept, ...others];
                        onConfirmLineTool(
                          merged.length === 1
                            ? { type: 'LineString', coordinates: merged[0] }
                            : { type: 'MultiLineString', coordinates: merged },
                          { kind: 'cat_bo' }
                        );
                      } else {
                        const merged = [splitResult.partA, splitResult.partB, ...others];
                        onConfirmLineTool(
                          { type: 'MultiLineString', coordinates: merged },
                          { kind: 'tach', tenDoan2: tenDoan2.trim() || undefined }
                        );
                      }
                    }}
                    className="h-7 px-2.5 rounded bg-[#047857] hover:bg-[#065f46] text-white font-semibold inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {lineEditKind === 'cat_bo' ? 'Xác nhận cắt' : 'Xác nhận tách'}
                  </button>
                  {!isToolsRibbonOpen && (
                    <button
                      type="button"
                      onClick={onClearToolDraft}
                      className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                    >
                      Chọn lại
                    </button>
                  )}
                </div>
              </>
            )
          )}

          {lineEditKind === 'noi_dai' && (
            <>
              <span>
                Đã chấm <strong>{draftLine.length}</strong> đỉnh
                {extendResult && (
                  <>
                    {' '}· Đầu <strong>{extendResult.attachedEnd === 'start' ? 'bắt đầu' : 'kết thúc'}</strong> ·
                    Tổng: <strong>{fmtLength(measureLineMeters(extendResult.geometry))}</strong>
                  </>
                )}
              </span>
              <div className="flex items-center gap-1.5">
                {extendResult && (
                  <button
                    type="button"
                    onClick={() => onConfirmLineTool(extendResult.geometry, { kind: 'noi_dai' })}
                    className="h-7 px-2.5 rounded bg-[#047857] hover:bg-[#065f46] text-white font-semibold inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Xác nhận nối
                  </button>
                )}
                {!isToolsRibbonOpen && draftLine.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={onUndoVertex}
                      className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                    >
                      Hoàn tác đỉnh
                    </button>
                    <button
                      type="button"
                      onClick={onClearToolDraft}
                      className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                    >
                      Xóa vẽ lại
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onSelectLineTool('noi_dai')}
                  className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                >
                  Đóng
                </button>
              </div>
            </>
          )}

          {lineEditKind === 'gop' && (
            !mergeTarget ? (
              <div className="w-full flex items-center justify-between gap-2">
                <span>
                  Nhấn vào 1 tuyến khác cùng lớp (
                  <strong>{targetTable ? PLACE_LAYER_META[targetTable].label : 'tuyến'}</strong>) trên bản đồ.
                </span>
                <button
                  type="button"
                  onClick={() => onSelectLineTool('gop')}
                  className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                >
                  Đóng
                </button>
              </div>
            ) : (
              <>
                <span>
                  Gộp với{' '}
                  <strong>
                    {typeof mergeTarget.properties?.tendiadanh === 'string' && mergeTarget.properties.tendiadanh
                      ? mergeTarget.properties.tendiadanh
                      : `#${mergeTarget.id}`}
                  </strong>
                  {mergeResult && (
                    <>
                      {' '}· {mergeResult.joined ? `Nối liền (${Math.round(mergeResult.gapMeters)} m)` : `MultiLineString (${fmtLength(mergeResult.gapMeters)})`} ·
                      Tổng: <strong>{fmtLength(measureLineMeters(mergeResult.geometry))}</strong>
                    </>
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  {mergeResult && (
                    <button
                      type="button"
                      onClick={() => onConfirmLineTool(mergeResult.geometry, { kind: 'gop', mergeTargetId: mergeTarget.id })}
                      className="h-7 px-2.5 rounded bg-[#047857] hover:bg-[#065f46] text-white font-semibold inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Xác nhận gộp
                    </button>
                  )}
                  {!isToolsRibbonOpen && (
                    <button
                      type="button"
                      onClick={onClearMergeTarget}
                      className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
                    >
                      Chọn tuyến khác
                    </button>
                  )}
                </div>
              </>
            )
          )}
        </div>
      ) : targetGeomKind === 'point' && isRelocating ? (
        <div className="ui-slide-down w-full bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap text-[11px]">
          <span>
            {draftPoint ? (
              <>
                Kéo chấm cam để chỉnh · Đã dời <strong>{fmtLength(relocateShiftMeters)}</strong>
              </>
            ) : (
              'Kéo chấm cam trên bản đồ đến vị trí mới'
            )}
          </span>
          <div className="flex items-center gap-1.5">
            {!isToolsRibbonOpen && draftPoint && (
              <button
                type="button"
                onClick={onResetRelocate}
                className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
              >
                Đặt lại
              </button>
            )}
            <button
              type="button"
              onClick={onToggleRelocate}
              className="h-7 px-2.5 rounded bg-[#047857] hover:bg-[#065f46] text-white font-semibold inline-flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" />
              Xong
            </button>
          </div>
        </div>
      ) : proposalMode === 'add_line' && draftLine.length > 0 ? (
        <div className="ui-slide-down w-full bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
          <span>
            Đang vẽ tuyến mới: <strong>{draftLine.length}</strong> đỉnh (tối thiểu 2 đỉnh).
          </span>
          {!isToolsRibbonOpen && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onUndoVertex}
                className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
              >
                Hoàn tác đỉnh
              </button>
              <button
                type="button"
                onClick={onClearToolDraft}
                className="h-7 px-2 rounded bg-white border border-amber-300 font-medium"
              >
                Xóa vẽ lại
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};

