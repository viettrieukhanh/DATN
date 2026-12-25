import React from 'react';
import { Ruler, Pentagon, Undo2, RotateCcw, X } from 'lucide-react';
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

  return (
    <div
      role="toolbar"
      aria-label="Thanh công cụ đo đạc"
      className="pointer-events-auto absolute top-3 sm:top-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-2rem)] bg-white/95 backdrop-blur-sm border border-[#d8e4e0] rounded-xl shadow-lg px-2.5 py-1.5 flex flex-col items-center gap-1.5"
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
              ? 'bg-[#0f766e] text-white border-[#0f766e]'
              : 'bg-white text-[#0f241f] border-[#d8e4e0] hover:bg-[#edf4f2]'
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
              ? 'bg-[#0f766e] text-white border-[#0f766e]'
              : 'bg-white text-[#0f241f] border-[#d8e4e0] hover:bg-[#edf4f2]'
          }`}
        >
          <Pentagon className="w-3.5 h-3.5 shrink-0" />
          <span>Diện tích vùng</span>
        </button>

        {measurePoints.length > 0 && (
          <>
            <span className="h-5 w-px bg-[#d8e4e0] mx-0.5 hidden sm:inline-block" aria-hidden="true" />
            <button
              type="button"
              onClick={onUndo}
              title="Hoàn tác điểm vừa chấm"
              className="h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white hover:bg-[#edf4f2] text-xs font-medium text-[#0f241f] inline-flex items-center gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Hoàn tác</span>
            </button>
            <button
              type="button"
              onClick={onClear}
              title="Xóa kết quả đo"
              className="h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white hover:bg-[#edf4f2] text-xs font-medium text-[#475e58] hover:text-[#0f241f] inline-flex items-center gap-1"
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
          className="h-8 w-8 rounded-lg border border-[#d8e4e0] bg-white hover:bg-[#edf4f2] text-[#475e58] hover:text-[#0f241f] inline-flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="text-[11px] text-[#0f241f] text-center leading-tight px-1">
        {measureMode === 'distance' && (
          measurePoints.length < 2 ? (
            <span className="text-[#475e58]">
              Chấm 2 điểm trở lên trên bản đồ để đo khoảng cách ({measurePoints.length} điểm).
            </span>
          ) : (
            <span>
              Tổng: <strong className="text-[#0f766e] tabular-nums">{fmtMeters(totalDist)}</strong>
              {measurePoints.length >= 3 && (
                <span className="text-[#475e58]"> · Chặng cuối: <strong className="tabular-nums">{fmtMeters(lastSegDist)}</strong></span>
              )}
              <span className="text-[#475e58]"> ({measurePoints.length} điểm)</span>
            </span>
          )
        )}

        {measureMode === 'area' && (
          measurePoints.length < 3 ? (
            <span className="text-[#475e58]">
              Chấm tối thiểu 3 đỉnh để khoanh vùng đo diện tích ({measurePoints.length}/3 đỉnh).
            </span>
          ) : (
            <span>
              Diện tích: <strong className="text-[#0f766e] tabular-nums">{fmtArea(areaSqm)}</strong>
              <span className="text-[#475e58]"> · Chu vi: <strong className="tabular-nums">{fmtMeters(perimeterM)}</strong></span>
            </span>
          )
        )}
      </div>
    </div>
  );
};
