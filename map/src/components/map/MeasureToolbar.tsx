import React from 'react';
import { Ruler, Pentagon, Activity, Undo2, RotateCcw, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  distanceMeters,
  measureLineMeters,
  measurePolygonAreaSqm,
  measurePolygonPerimeterMeters,
  type LngLat
} from '../../utils/lineGeometry';
import type { MeasureMode } from '../../types/domain';

interface MeasureToolbarProps {
  measurePoints: LngLat[];
  onChangeMode: (mode: Exclude<MeasureMode, 'none'>) => void;
  onUndo: () => void;
  onClear: () => void;
  onClose: () => void;
}

function fmtMeters(m: number): string {
  return m >= 1000
    ? `${(m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 3 })} km`
    : `${m.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m`;
}

function fmtArea(sqm: number): string {
  const ha = sqm / 10000;
  return `${ha.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ha (${Math.round(sqm).toLocaleString('vi-VN')} m²)`;
}

/**
 * Thanh công cụ đo đạc nổi trên bản đồ: Khoảng cách (2+ điểm) và Diện tích vùng.
 */
export const MeasureToolbar: React.FC<MeasureToolbarProps> = ({
  measurePoints,
  onChangeMode,
  onUndo,
  onClear,
  onClose
}) => {
  const measureMode = useAppStore((s) => s.measureMode);
  const isToolsRibbonOpen = useAppStore((s) => s.isToolsRibbonOpen);
  if (measureMode === 'none') return null;

  const totalDist =
    measureMode === 'distance' && measurePoints.length >= 2
      ? measureLineMeters({ type: 'LineString', coordinates: measurePoints })
      : 0;
  const lastSegDist =
    measureMode === 'distance' && measurePoints.length >= 3
      ? distanceMeters(measurePoints[measurePoints.length - 2], measurePoints[measurePoints.length - 1])
      : 0;

  const areaSqm = measureMode === 'area' ? measurePolygonAreaSqm(measurePoints) : 0;
  const perimeterM = measureMode === 'area' ? measurePolygonPerimeterMeters(measurePoints) : 0;

  const statusText = (
    <div className="text-[11px] text-[#1e293b] text-center leading-tight px-1">
      {measureMode === 'distance' && (
        measurePoints.length < 2 ? (
          <span className="text-[#334155]">
            Chấm 2 điểm trở lên trên bản đồ để đo khoảng cách ({measurePoints.length} điểm).
          </span>
        ) : (
          <span>
            Tổng: <strong className="text-[#059669] tabular-nums">{fmtMeters(totalDist)}</strong>
            {measurePoints.length >= 3 && (
              <span className="text-[#334155]"> · Chặng cuối: <strong className="tabular-nums">{fmtMeters(lastSegDist)}</strong></span>
            )}
            <span className="text-[#334155]"> ({measurePoints.length} điểm)</span>
          </span>
        )
      )}

      {measureMode === 'profile' && (
        measurePoints.length < 2 ? (
          <span className="text-[#334155]">
            Chấm tối thiểu 2 điểm trên bản đồ để dựng mặt cắt địa hình ({measurePoints.length}/2 điểm).
          </span>
        ) : (
          <span>
            Tuyến mặt cắt: <strong className="text-amber-700 tabular-nums">
              {fmtMeters(measureLineMeters({ type: 'LineString', coordinates: measurePoints }))}
            </strong>
            <span className="text-[#334155]"> ({measurePoints.length} đỉnh — nhấn thêm để kéo dài tuyến)</span>
          </span>
        )
      )}

      {measureMode === 'area' && (
        measurePoints.length < 3 ? (
          <span className="text-[#334155]">
            Chấm tối thiểu 3 đỉnh để khoanh vùng đo diện tích ({measurePoints.length}/3 đỉnh).
          </span>
        ) : (
          <span>
            Diện tích: <strong className="text-[#059669] tabular-nums">{fmtArea(areaSqm)}</strong>
            <span className="text-[#334155]"> · Chu vi: <strong className="tabular-nums">{fmtMeters(perimeterM)}</strong></span>
          </span>
        )
      )}
    </div>
  );

  if (isToolsRibbonOpen) {
    return (
      <div
        role="toolbar"
        aria-label="Kết quả đo đạc"
        className="ui-slide-down pointer-events-auto max-w-full bg-white border border-slate-200 rounded-xl shadow-md px-2.5 py-1 flex items-center gap-2"
        onMouseEnter={(e) => e.stopPropagation()}
        onMouseMove={(e) => e.stopPropagation()}
      >
        {statusText}
        <button
          type="button"
          onClick={onClose}
          title="Đóng công cụ đo đạc"
          className="h-6 w-6 shrink-0 rounded-md border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] hover:text-[#1e293b] inline-flex items-center justify-center transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="toolbar"
      aria-label="Thanh công cụ đo đạc"
      className="ui-slide-down pointer-events-auto max-w-full bg-white border border-slate-200 rounded-xl shadow-lg px-2.5 py-1.5 flex flex-col items-center gap-1.5"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1 flex-wrap justify-center">
        <button
          type="button"
          aria-pressed={measureMode === 'distance'}
          onClick={() => onChangeMode('distance')}
          className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
            measureMode === 'distance'
              ? 'bg-[#047857] text-white border-[#047857]'
              : 'bg-white text-[#1e293b] border-[#e6ebf1] hover:bg-[#f1f5f9]'
          }`}
        >
          <Ruler className="w-3.5 h-3.5 shrink-0" />
          <span>Khoảng cách</span>
        </button>

        <button
          type="button"
          aria-pressed={measureMode === 'area'}
          onClick={() => onChangeMode('area')}
          className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
            measureMode === 'area'
              ? 'bg-[#047857] text-white border-[#047857]'
              : 'bg-white text-[#1e293b] border-[#e6ebf1] hover:bg-[#f1f5f9]'
          }`}
        >
          <Pentagon className="w-3.5 h-3.5 shrink-0" />
          <span>Diện tích vùng</span>
        </button>

        <button
          type="button"
          aria-pressed={measureMode === 'profile'}
          onClick={() => onChangeMode('profile')}
          className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
            measureMode === 'profile'
              ? 'bg-amber-600 text-white border-amber-700'
              : 'bg-white text-[#1e293b] border-[#e6ebf1] hover:bg-amber-50'
          }`}
        >
          <Activity className="w-3.5 h-3.5 shrink-0" />
          <span>Mặt cắt</span>
        </button>

        {measurePoints.length > 0 && (
          <>
            <span className="h-5 w-px bg-[#e2e8f0] mx-0.5 hidden sm:inline-block" aria-hidden="true" />
            <button
              type="button"
              onClick={onUndo}
              title="Hoàn tác điểm vừa chấm"
              className="h-8 px-2 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-xs font-medium text-[#1e293b] inline-flex items-center gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Hoàn tác</span>
            </button>
            <button
              type="button"
              onClick={onClear}
              title="Xóa kết quả đo"
              className="h-8 px-2 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-xs font-medium text-[#334155] hover:text-[#1e293b] inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Xóa</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onClose}
          title="Đóng công cụ đo đạc"
          className="h-8 w-8 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] hover:text-[#1e293b] inline-flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {statusText}
    </div>
  );
};
