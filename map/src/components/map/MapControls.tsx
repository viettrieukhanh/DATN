import React from 'react';
import { Crosshair, Edit3, Ruler } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { ROLE_META } from '../../types/domain';

/**
 * Bộ điều khiển nổi trên bản đồ: tra cứu thông tin (địa hình, địa danh điểm/tuyến),
 * đo đạc / mặt cắt và nút bật/tắt chế độ Chỉnh sửa địa danh (chỉ hiện với vai trò có quyền).
 */
export const MapControls: React.FC = () => {
  const isPointInspectMode = useAppStore((state) => state.isPointInspectMode);
  const setIsPointInspectMode = useAppStore((state) => state.setIsPointInspectMode);
  const isPlaceEditMode = useAppStore((state) => state.isPlaceEditMode);
  const setIsPlaceEditMode = useAppStore((state) => state.setIsPlaceEditMode);
  const measureMode = useAppStore((state) => state.measureMode);
  const setMeasureMode = useAppStore((state) => state.setMeasureMode);
  const moduleMode = useAppStore((state) => state.moduleMode);
  const userRole = useAppStore((state) => state.userRole);
  const canEditPlaces = moduleMode === 'places' && ROLE_META[userRole].canEdit;

  return (
    <div
      className="absolute top-3 left-3 sm:top-4 sm:left-4 z-20 flex flex-col gap-2"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-pressed={isPointInspectMode}
        onClick={() => setIsPointInspectMode(!isPointInspectMode)}
        className={`backdrop-blur-sm border px-3 py-2 rounded-lg text-xs font-medium shadow-sm transition-colors flex items-center gap-2 ${
          isPointInspectMode
            ? 'bg-[#047857] text-white border-[#047857]'
            : 'bg-white/95 text-[#1e293b] border-[#e6ebf1] hover:bg-[#f1f5f9]'
        }`}
      >
        <Crosshair className="w-3.5 h-3.5" />
        Tra cứu
      </button>

      <button
        type="button"
        aria-pressed={measureMode !== 'none'}
        onClick={() => setMeasureMode(measureMode === 'none' ? 'distance' : 'none')}
        className={`backdrop-blur-sm border px-3 py-2 rounded-lg text-xs font-medium shadow-sm transition-colors flex items-center gap-2 ${
          measureMode !== 'none'
            ? 'bg-[#047857] text-white border-[#047857]'
            : 'bg-white/95 text-[#1e293b] border-[#e6ebf1] hover:bg-[#f1f5f9]'
        }`}
      >
        <Ruler className="w-3.5 h-3.5" />
        Đo &amp; Mặt cắt
      </button>

      {canEditPlaces && (
        <button
          type="button"
          aria-pressed={isPlaceEditMode}
          onClick={() => setIsPlaceEditMode(!isPlaceEditMode)}
          className={`backdrop-blur-sm border px-3 py-2 rounded-lg text-xs font-medium shadow-sm transition-colors flex items-center gap-2 ${
            isPlaceEditMode
              ? 'bg-amber-600 text-white border-amber-700'
              : 'bg-white/95 text-[#1e293b] border-[#e6ebf1] hover:bg-amber-50'
          }`}
        >
          <Edit3 className="w-3.5 h-3.5" />
          Chỉnh sửa địa danh
        </button>
      )}
    </div>
  );
};
