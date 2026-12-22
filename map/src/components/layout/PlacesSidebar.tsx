import React from 'react';
import { MapPin, CheckCircle2, Edit3, Building2, PlusCircle, Spline, X, Ruler, GitMerge } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { CommuneSearch } from '../ui/CommuneSearch';
import { StatCard } from '../ui/StatCard';
import { PLACE_LAYER_META, ROLE_META, type PlaceGroup } from '../../types/domain';

/**
 * Sidebar phân hệ Tra cứu, Xác nhận & Đề xuất hiệu chỉnh địa danh 1:25.000.
 */
export const PlacesSidebar: React.FC = () => {
  const province = useAppStore((state) => state.province);
  const communes = useAppStore((state) => state.communes);
  const selectedCommuneId = useAppStore((state) => state.selectedCommuneId);
  const setSelectedCommuneId = useAppStore((state) => state.setSelectedCommuneId);
  const activePlaceGroups = useAppStore((state) => state.activePlaceGroups);
  const togglePlaceGroup = useAppStore((state) => state.togglePlaceGroup);
  const userRole = useAppStore((state) => state.userRole);
  const dataStatus = useAppStore((state) => state.dataStatus);
  const isPlaceEditMode = useAppStore((state) => state.isPlaceEditMode);
  const proposalMode = useAppStore((state) => state.proposalMode);
  const setProposalMode = useAppStore((state) => state.setProposalMode);
  const setSelectedPlaceFeature = useAppStore((state) => state.setSelectedPlaceFeature);

  const selectedCommune = communes.find((c) => c.ma_xa === selectedCommuneId) || null;
  const placeKeys = Object.keys(PLACE_LAYER_META) as PlaceGroup[];
  const readyTables = placeKeys.filter((k) => dataStatus?.tables?.[k]?.ready);
  const totalPlaceRows = placeKeys.reduce((sum, k) => sum + (dataStatus?.tables?.[k]?.count || 0), 0);
  const pointsReady = readyTables.length > 0;
  const roleInfo = ROLE_META[userRole];

  return (
    <aside className="w-full h-full bg-white border-b md:border-b-0 md:border-r border-[#d8e4e0] flex flex-col overflow-y-auto p-4 gap-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0f766e] mb-1">
          Tra cứu địa danh 1:25.000
        </p>
        <p className="text-xs text-[#475e58]">
          Vai trò hiện tại: <strong className="text-[#0f241f]">{roleInfo.label}</strong>
        </p>
      </div>

      <CommuneSearch />

      <div className="grid grid-cols-2 gap-3 bg-[#f4f8f7] rounded-xl px-3 border border-[#d8e4e0]">
        <StatCard
          title="Đơn vị hành chính"
          value={province ? `${province.so_xa} xã/phường` : `${communes.length} xã`}
          icon={<Building2 className="w-4 h-4 text-[#0f766e]" />}
        />
        <StatCard
          title="Diện tích tỉnh"
          value={province ? `${Number(province.dien_tich_km2).toLocaleString('vi-VN')} km²` : '—'}
          icon={<MapPin className="w-4 h-4 text-[#0284c7]" />}
        />
      </div>

      {selectedCommune && (
        <div className="rounded-xl border border-[#0f766e]/25 bg-white shadow-xs overflow-hidden">
          <div className="px-3 py-2 bg-[#edf4f2] border-b border-[#d8e4e0] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0f766e]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#0f766e]" />
              Đang chọn trên bản đồ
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

          <div className="p-3 space-y-2">
            <p className="text-[15px] font-bold text-[#0f241f] leading-snug">{selectedCommune.ten_xa}</p>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-2 text-[#475e58]">
                <Ruler className="w-3.5 h-3.5 text-[#0f766e] shrink-0" />
                <span>
                  Diện tích:{' '}
                  <strong className="text-[#0f241f] tabular-nums">
                    {Number(selectedCommune.dien_tich_km2).toLocaleString('vi-VN')} km²
                  </strong>
                </span>
              </div>
              {selectedCommune.tru_so && (
                <div className="flex items-start gap-2 text-[#475e58]">
                  <Building2 className="w-3.5 h-3.5 text-[#0284c7] shrink-0 mt-0.5" />
                  <span className="leading-snug">
                    <span className="text-[#0f241f] font-medium">Trụ sở:</span> {selectedCommune.tru_so}
                  </span>
                </div>
              )}
              {selectedCommune.sap_nhap_tu && (
                <div className="flex items-start gap-2 text-[#475e58] pt-1.5 border-t border-[#edf4f2]">
                  <GitMerge className="w-3.5 h-3.5 text-[#475e58] shrink-0 mt-0.5" />
                  <span className="text-[11px] leading-snug">
                    <span className="font-medium text-[#0f241f]">Sáp nhập từ:</span> {selectedCommune.sap_nhap_tu}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#475e58] mb-2">
          7 lớp địa danh (.gdb → PostGIS)
        </h3>
        <div className="flex flex-col gap-1.5">
          {placeKeys.map((group) => {
            const active = activePlaceGroups.includes(group);
            const meta = PLACE_LAYER_META[group];
            const count = dataStatus?.tables?.[group]?.count;
            return (
              <button
                key={group}
                type="button"
                aria-pressed={active}
                onClick={() => togglePlaceGroup(group)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors flex items-center justify-between gap-2 ${
                  active
                    ? 'bg-[#edf4f2] text-[#0f241f] border-[#0f766e]/60'
                    : 'bg-white text-[#475e58] border-[#d8e4e0] hover:bg-[#f4f8f7]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className={
                      meta.geomKind === 'line'
                        ? 'w-3.5 h-1.5 rounded-full shrink-0 border border-[#0f241f]/30'
                        : 'w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f241f]/35'
                    }
                    style={{ backgroundColor: meta.color, opacity: active ? 1 : 0.5 }}
                  />
                  <span className="truncate">{meta.label}</span>
                </span>
                <span className="text-[11px] font-mono text-[#475e58] shrink-0">
                  {typeof count === 'number' ? count.toLocaleString('vi-VN') : '—'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-dashed border-[#d8e4e0] bg-[#f4f8f7] p-3 space-y-1.5 text-xs text-[#475e58]">
        <div className="flex items-center gap-2 font-semibold text-[#0f241f]">
          {roleInfo.canEdit ? (
            <Edit3 className="w-4 h-4 text-[#0f766e]" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#0284c7]" />
          )}
          <span>
            {pointsReady
              ? `${readyTables.length}/7 bảng sẵn sàng (${totalPlaceRows.toLocaleString('vi-VN')} đối tượng)`
              : 'Đang chờ nạp dữ liệu .gdb 1:25.000'}
          </span>
        </div>
        <p>
          {pointsReady
            ? roleInfo.canEdit
              ? isPlaceEditMode
                ? 'Đang ở chế độ Chỉnh sửa địa danh: nhấn điểm/tuyến trên bản đồ để đề xuất sửa/xóa, hoặc chọn thêm mới bên dưới.'
                : 'Bật nút "Chỉnh sửa địa danh" trên góc trái bản đồ để chọn điểm/tuyến hoặc gửi đề xuất thêm mới.'
              : 'Bật/tắt từng lớp ở trên để xem trên cả bản đồ 2D và 3D. Nhãn tên địa danh tự hiện khi phóng to.'
            : roleInfo.canEdit
              ? 'Cán bộ địa chính có thể đối chiếu, xác nhận đúng hoặc đề xuất chỉnh sửa sau khi nạp dữ liệu.'
              : 'Chế độ chỉ xem cho người dùng công khai / kiểm lâm.'}
        </p>

        {pointsReady && roleInfo.canEdit && isPlaceEditMode && (
          <div className="grid grid-cols-2 gap-2 pt-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedPlaceFeature(null);
                setProposalMode(proposalMode === 'add_point' ? 'none' : 'add_point');
              }}
              className={`h-8 px-2 rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                proposalMode === 'add_point'
                  ? 'bg-[#0f766e] text-white border-[#0f766e]'
                  : 'bg-white text-[#0f766e] border-[#0f766e]/40 hover:bg-[#edf4f2]'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Thêm điểm</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedPlaceFeature(null);
                setProposalMode(proposalMode === 'add_line' ? 'none' : 'add_line');
              }}
              className={`h-8 px-2 rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                proposalMode === 'add_line'
                  ? 'bg-[#0f766e] text-white border-[#0f766e]'
                  : 'bg-white text-[#0f766e] border-[#0f766e]/40 hover:bg-[#edf4f2]'
              }`}
            >
              <Spline className="w-3.5 h-3.5 shrink-0" />
              <span>Thêm tuyến</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
