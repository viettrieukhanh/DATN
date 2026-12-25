import React from 'react';
import { Mountain, Maximize2, Layers, Crosshair, Edit3, Ruler } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { ROLE_META } from '../../types/domain';

interface MapControlsProps {
  onFitBounds: () => void;
}

/**
 * Bộ điều khiển nổi trên bản đồ: thu phóng toàn tỉnh, chuyển góc nhìn phẳng/nổi, ranh giới xã,
 * tra cứu thông tin (địa hình, địa danh điểm/tuyến) và nút bật/tắt chế độ Chỉnh sửa địa danh (chỉ hiện với vai trò có quyền).
 */
export const MapControls: React.FC<MapControlsProps> = ({ onFitBounds }) => {
  const isTerrain3D = useAppStore((state) => state.isTerrain3D);
  const setIsTerrain3D = useAppStore((state) => state.setIsTerrain3D);
  const showCommuneBorders = useAppStore((state) => state.showCommuneBorders);
  const setShowCommuneBorders = useAppStore((state) => state.setShowCommuneBorders);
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
        onClick={onFitBounds}
        className="bg-white/95 backdrop-blur-sm border border-[#d8e4e0] text-[#0f241f] px-3 py-2 rounded-lg text-xs font-medium shadow-sm hover:bg-[#edf4f2] transition-colors flex items-center gap-2"
      >
        <Maximize2 className="w-3.5 h-3.5 text-[#0f766e]" />
        Thu phóng toàn tỉnh
      </button>

      <div
        role="group"
        aria-label="Chế độ hiển thị 2D hoặc 3D"
        className="bg-white/95 backdrop-blur-sm border border-[#d8e4e0] p-0.5 rounded-lg shadow-sm grid grid-cols-2 gap-0.5"
      >
        <button
          type="button"
          aria-pressed={!isTerrain3D}
          onClick={() => setIsTerrain3D(false)}
          className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
            !isTerrain3D
              ? 'bg-[#0f766e] text-white shadow-xs'
              : 'text-[#475e58] hover:text-[#0f241f] hover:bg-[#edf4f2]'
          }`}
        >
          2D
        </button>
        <button
          type="button"
          aria-pressed={isTerrain3D}
          onClick={() => setIsTerrain3D(true)}
          className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
            isTerrain3D
              ? 'bg-[#0f766e] text-white shadow-xs'
              : 'text-[#475e58] hover:text-[#0f241f] hover:bg-[#edf4f2]'
          }`}
        >
          <Mountain className="w-3.5 h-3.5" />
          3D
        </button>
      </div>

      <button
        type="button"
        aria-pressed={showCommuneBorders}
        onClick={() => setShowCommuneBorders(!showCommuneBorders)}
        className={`backdrop-blur-sm border px-3 py-2 rounded-lg text-xs font-medium shadow-sm transition-colors flex items-center gap-2 ${
          showCommuneBorders
            ? 'bg-white/95 text-[#0f766e] border-[#0f766e]/40 hover:bg-[#edf4f2]'
            : 'bg-white/95 text-[#475e58] border-[#d8e4e0] hover:bg-[#edf4f2]'
        }`}
      >
        <Layers className="w-3.5 h-3.5" />
        Ranh giới 92 xã
      </button>

      <button
        type="button"
        aria-pressed={isPointInspectMode}
        onClick={() => setIsPointInspectMode(!isPointInspectMode)}
        className={`backdrop-blur-sm border px-3 py-2 rounded-lg text-xs font-medium shadow-sm transition-colors flex items-center gap-2 ${
          isPointInspectMode
            ? 'bg-[#0f766e] text-white border-[#0f766e]'
            : 'bg-white/95 text-[#0f241f] border-[#d8e4e0] hover:bg-[#edf4f2]'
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
            ? 'bg-[#0f766e] text-white border-[#0f766e]'
            : 'bg-white/95 text-[#0f241f] border-[#d8e4e0] hover:bg-[#edf4f2]'
        }`}
      >
        <Ruler className="w-3.5 h-3.5" />
        Đo đạc
      </button>

      {canEditPlaces && (
        <button
          type="button"
          aria-pressed={isPlaceEditMode}
          onClick={() => setIsPlaceEditMode(!isPlaceEditMode)}
          className={`backdrop-blur-sm border px-3 py-2 rounded-lg text-xs font-medium shadow-sm transition-colors flex items-center gap-2 ${
            isPlaceEditMode
              ? 'bg-amber-600 text-white border-amber-700'
              : 'bg-white/95 text-[#0f241f] border-[#d8e4e0] hover:bg-amber-50'
          }`}
        >
          <Edit3 className="w-3.5 h-3.5" />
          Chỉnh sửa địa danh
        </button>
      )}
    </div>
  );
};
