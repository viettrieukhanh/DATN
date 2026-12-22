import React from 'react';
import { Mountain, Layers, Activity } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { CommuneSearch } from '../ui/CommuneSearch';

/**
 * Sidebar phân hệ Phân tích Địa hình DEM, Độ dốc (Slope) và Mặt cắt địa hình.
 */
export const TerrainSidebar: React.FC = () => {
  const isTerrain3D = useAppStore((state) => state.isTerrain3D);
  const setIsTerrain3D = useAppStore((state) => state.setIsTerrain3D);
  const showSlopeLayer = useAppStore((state) => state.showSlopeLayer);
  const setShowSlopeLayer = useAppStore((state) => state.setShowSlopeLayer);
  const dataStatus = useAppStore((state) => state.dataStatus);

  const terrainReady = Boolean(dataStatus?.tables?.dia_hinh?.ready);

  return (
    <aside className="w-full h-full bg-white border-b md:border-b-0 md:border-r border-[#d8e4e0] flex flex-col overflow-y-auto p-4 gap-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0f766e] mb-1">
          Phân tích Địa hình DEM &amp; Slope
        </p>
        <p className="text-xs text-[#475e58]">
          Hỗ trợ kiểm lâm xác định điểm nóng sườn dốc cao và giáo viên quan sát hình thái núi.
        </p>
      </div>

      <CommuneSearch />

      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setIsTerrain3D(!isTerrain3D)}
          className={`w-full px-3 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
            isTerrain3D
              ? 'bg-[#0f766e] text-white border-[#0f766e]'
              : 'bg-[#f4f8f7] text-[#0f241f] border-[#d8e4e0] hover:bg-[#edf4f2]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Mountain className="w-4 h-4" />
            Chế độ Địa hình nổi (3D DEM)
          </span>
          <span>{isTerrain3D ? 'Đang bật' : 'Tắt'}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSlopeLayer(!showSlopeLayer)}
          className={`w-full px-3 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
            showSlopeLayer
              ? 'bg-[#0284c7] text-white border-[#0284c7]'
              : 'bg-[#f4f8f7] text-[#0f241f] border-[#d8e4e0] hover:bg-[#edf4f2]'
          }`}
        >
          <span className="flex items-center gap-2">
            <Layers className="w-4 h-4" />
            Lớp phân cấp độ dốc (&gt;15° / &gt;25°)
          </span>
          <span>{showSlopeLayer ? 'Đang bật' : 'Tắt'}</span>
        </button>
      </div>

      <div className="rounded-xl border border-dashed border-[#d8e4e0] bg-[#f4f8f7] p-3 space-y-2 text-xs text-[#475e58]">
        <div className="flex items-center gap-2 font-semibold text-[#0f241f]">
          <Activity className="w-4 h-4 text-[#0284c7]" />
          <span>{terrainReady ? 'Đã có chỉ số địa hình cấp xã' : 'Đang chờ chuẩn hóa DEM & Slope'}</span>
        </div>
        <p>
          Khi có bộ Terrain-RGB &amp; Slope tiles (Tuần 2) và API <span className="font-mono">/api/terrain/profile</span> (Tuần 5), công cụ vẽ mặt cắt địa hình dọc tuyến tiếp cận sẽ kích hoạt tại đây.
        </p>
      </div>
    </aside>
  );
};
