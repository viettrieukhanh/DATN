import React from 'react';
import { Trees, CalendarRange, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { FOREST_YEARS } from '../../types/domain';
import { CommuneSearch } from '../ui/CommuneSearch';

/**
 * Sidebar phân hệ Giám sát & So sánh biến động lớp phủ rừng Sentinel-2 (2017–2025).
 */
export const ForestSidebar: React.FC = () => {
  const forestYearFrom = useAppStore((state) => state.forestYearFrom);
  const forestYearTo = useAppStore((state) => state.forestYearTo);
  const setForestYearRange = useAppStore((state) => state.setForestYearRange);
  const communes = useAppStore((state) => state.communes);
  const selectedCommuneId = useAppStore((state) => state.selectedCommuneId);
  const setSelectedCommuneId = useAppStore((state) => state.setSelectedCommuneId);
  const dataStatus = useAppStore((state) => state.dataStatus);

  const selectedCommune = communes.find((c) => c.ma_xa === selectedCommuneId) || null;
  const forestReady = Boolean(dataStatus?.tables?.lop_phu_rung_nam?.ready);

  return (
    <aside className="w-full h-full bg-white border-b md:border-b-0 md:border-r border-[#d8e4e0] flex flex-col overflow-y-auto p-4 gap-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0f766e] mb-1">
          Giám sát lớp phủ rừng (2017–2025)
        </p>
        <p className="text-xs text-[#475e58]">
          Nguồn Esri – Impact Observatory Sentinel-2 (10 m, lớp <span className="font-mono">Trees</span>).
        </p>
      </div>

      <CommuneSearch />

      <div className="rounded-xl border border-[#d8e4e0] bg-[#f4f8f7] p-3 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0f241f]">
          <CalendarRange className="w-4 h-4 text-[#0f766e]" />
          <span>Mốc so sánh biến động</span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <label className="flex flex-col gap-1 text-[#475e58]">
            Từ năm
            <select
              value={forestYearFrom}
              onChange={(e) => setForestYearRange(Number(e.target.value), forestYearTo)}
              className="h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white text-[#0f241f]"
            >
              {FOREST_YEARS.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[#475e58]">
            Đến năm
            <select
              value={forestYearTo}
              onChange={(e) => setForestYearRange(forestYearFrom, Number(e.target.value))}
              className="h-8 px-2 rounded-lg border border-[#d8e4e0] bg-white text-[#0f241f]"
            >
              {FOREST_YEARS.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {selectedCommune && (
        <div className="rounded-xl border border-[#0f766e]/25 bg-white shadow-xs overflow-hidden text-xs">
          <div className="px-3 py-2 bg-[#edf4f2] border-b border-[#d8e4e0] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0f766e]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#0f766e]" />
              Xã đang chọn
            </span>
            <div className="flex items-center gap-1.5">
              <span className="px-1.5 py-0.5 rounded bg-white border border-[#d8e4e0] text-[10.5px] font-mono font-semibold text-[#0f241f]">
                {selectedCommune.ma_xa}
              </span>
              <button
                type="button"
                onClick={() => setSelectedCommuneId(null)}
                title="Bỏ chọn xã"
                className="p-0.5 rounded-md hover:bg-[#d8e4e0] text-[#475e58] hover:text-[#0f241f] transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="p-3 space-y-1">
            <p className="text-sm font-bold text-[#0f241f]">{selectedCommune.ten_xa}</p>
            <p className="text-[#475e58]">
              Giai đoạn đối chiếu: <strong className="text-[#0f766e] tabular-nums">{forestYearFrom} → {forestYearTo}</strong>
            </p>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-dashed border-[#d8e4e0] bg-[#f4f8f7] p-3 space-y-2 text-xs text-[#475e58]">
        <div className="flex items-center gap-2 font-semibold text-[#0f241f]">
          <Trees className="w-4 h-4 text-[#0f766e]" />
          <span>{forestReady ? 'Đã có số liệu chuỗi rừng' : 'Đang chờ nạp chuỗi Sentinel-2 (2019–2025)'}</span>
        </div>
        <p>
          Sau khi gom đủ raster 2019–2024 và cắt tiles vào <span className="font-mono">/tiles/forest/</span> (Tuần 2–4), khu vực này sẽ hiển thị biểu đồ diện tích mất/tăng rừng theo xã và theo đai độ cao.
        </p>
      </div>
    </aside>
  );
};
