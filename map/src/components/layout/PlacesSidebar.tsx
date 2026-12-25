import React, { useEffect, useState } from 'react';
import {
  MapPin,
  CheckCircle2,
  Edit3,
  Building2,
  X,
  Ruler,
  GitMerge,
  Eye,
  EyeOff,
  Table2,
  ClipboardList
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { CommuneSearch } from '../ui/CommuneSearch';
import { StatCard } from '../ui/StatCard';
import {
  LINE_EDIT_KIND_LABEL,
  PLACE_LAYER_META,
  PROPOSAL_STATUS_META,
  ROLE_META,
  type LineEditKind,
  type PlaceGroup
} from '../../types/domain';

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
  const setActivePlaceGroups = useAppStore((state) => state.setActivePlaceGroups);
  const placeTableLayer = useAppStore((state) => state.placeTableLayer);
  const setPlaceTableLayer = useAppStore((state) => state.setPlaceTableLayer);
  const mapZoom = useAppStore((state) => state.mapZoom);
  const authToken = useAppStore((state) => state.authToken);
  const userRole = useAppStore((state) => state.userRole);
  const showMyProposals = useAppStore((state) => state.showMyProposals);
  const setShowMyProposals = useAppStore((state) => state.setShowMyProposals);
  const proposals = useAppStore((state) => state.proposals);
  const proposalHistory = useAppStore((state) => state.proposalHistory);
  const fetchProposals = useAppStore((state) => state.fetchProposals);
  const selectedProposal = useAppStore((state) => state.selectedProposal);
  const setSelectedProposal = useAppStore((state) => state.setSelectedProposal);
  const setModuleMode = useAppStore((state) => state.setModuleMode);
  const setCoordJumpTarget = useAppStore((state) => state.setCoordJumpTarget);
  const dataStatus = useAppStore((state) => state.dataStatus);
  const isPlaceEditMode = useAppStore((state) => state.isPlaceEditMode);
  const [proposalSubTab, setProposalSubTab] = useState<'active' | 'history'>('active');

  const canSeeProposals = Boolean(
    authToken && (userRole === 'dia_chinh' || userRole === 'bien_tap' || userRole === 'quan_ly' || userRole === 'quan_tri')
  );

  useEffect(() => {
    if (canSeeProposals) {
      fetchProposals();
    }
  }, [canSeeProposals, fetchProposals]);

  const selectedCommune = communes.find((c) => c.ma_xa === selectedCommuneId) || null;
  const placeKeys = Object.keys(PLACE_LAYER_META) as PlaceGroup[];
  const allPlacesActive = activePlaceGroups.length === placeKeys.length;
  const readyTables = placeKeys.filter((k) => dataStatus?.tables?.[k]?.ready);
  const totalPlaceRows = placeKeys.reduce((sum, k) => sum + (dataStatus?.tables?.[k]?.count || 0), 0);
  const pointsReady = readyTables.length > 0;
  const roleInfo = ROLE_META[userRole];

  return (
    <aside className="w-full h-full bg-white border-b md:border-b-0 md:border-r border-[#d8e4e0] flex flex-col overflow-y-auto p-4 gap-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0f766e]">
          Tra cứu địa danh 1:25.000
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
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#475e58]">
            7 lớp địa danh
          </h3>
          <button
            type="button"
            onClick={() => setActivePlaceGroups(allPlacesActive ? [] : placeKeys)}
            className="text-[11px] font-medium text-[#0f766e] hover:underline"
          >
            {allPlacesActive ? 'Tắt tất cả' : 'Bật tất cả'}
          </button>
        </div>
        <div className="flex flex-col gap-1.5">
          {placeKeys.map((group) => {
            const active = activePlaceGroups.includes(group);
            const tableOpen = placeTableLayer === group;
            const meta = PLACE_LAYER_META[group];
            const count = dataStatus?.tables?.[group]?.count;
            const belowMinZoom = active && mapZoom < meta.minZoom;
            return (
              <div
                key={group}
                className={`rounded-lg border transition-colors flex items-stretch overflow-hidden ${
                  active
                    ? 'bg-[#edf4f2] border-[#0f766e]/70 shadow-xs'
                    : 'bg-white border-[#d8e4e0] hover:bg-[#f4f8f7]'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => togglePlaceGroup(group)}
                  className="flex-1 min-w-0 px-2.5 py-2 text-left flex items-center justify-between gap-2"
                >
                  <span className="flex items-start gap-2 min-w-0">
                    <span className="mt-0.5 shrink-0 text-[#0f766e]">
                      {active ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-[#94ada5]" />
                      )}
                    </span>
                    <span className="min-w-0 flex flex-col">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={
                            meta.geomKind === 'line'
                              ? 'w-3 h-1.5 rounded-full shrink-0 border border-[#0f241f]/30'
                              : 'w-2.5 h-2.5 rounded-full shrink-0 border border-[#0f241f]/35'
                          }
                          style={{ backgroundColor: meta.color, opacity: active ? 1 : 0.4 }}
                        />
                        <span
                          className={`text-xs truncate ${
                            active ? 'font-semibold text-[#0f241f]' : 'font-medium text-[#475e58]'
                          }`}
                        >
                          {meta.label}
                        </span>
                      </span>
                      {belowMinZoom && (
                        <span className="text-[10px] leading-tight mt-0.5 truncate text-amber-700 font-medium">
                          {`Phóng to từ Z ${meta.minZoom.toFixed(1)} để xem`}
                        </span>
                      )}
                    </span>
                  </span>
                  <span
                    className={`text-[11px] font-mono tabular-nums shrink-0 ${
                      active ? 'text-[#0f766e] font-semibold' : 'text-[#475e58]'
                    }`}
                  >
                    {typeof count === 'number' ? count.toLocaleString('vi-VN') : '—'}
                  </span>
                </button>

                {authToken && (
                  <button
                    type="button"
                    aria-pressed={tableOpen}
                    onClick={() => setPlaceTableLayer(tableOpen ? null : group)}
                    title={`Xem danh sách ${meta.label}`}
                    className={`px-2 border-l transition-colors flex items-center justify-center shrink-0 ${
                      tableOpen
                        ? 'bg-[#0f766e] text-white border-[#0f766e]'
                        : active
                          ? 'border-[#0f766e]/25 text-[#0f766e] hover:bg-[#0f766e]/10'
                          : 'border-[#d8e4e0] text-[#475e58] hover:bg-[#edf4f2] hover:text-[#0f766e]'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {canSeeProposals && (
        <div className="space-y-1.5">
          <button
            type="button"
            aria-pressed={showMyProposals}
            onClick={() => {
              const next = !showMyProposals;
              setShowMyProposals(next);
              if (next) fetchProposals();
            }}
            className={`w-full px-2.5 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 text-xs ${
              showMyProposals
                ? 'bg-amber-50 border-amber-400 text-amber-950 font-semibold shadow-xs'
                : 'bg-white border-[#d8e4e0] text-[#475e58] hover:bg-[#f4f8f7] font-medium'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {showMyProposals ? (
                <Eye className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-[#94ada5] shrink-0" />
              )}
              <ClipboardList className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="truncate">
                {userRole === 'dia_chinh' ? 'Đề xuất của tôi' : 'Lớp đề xuất đã gửi'}
              </span>
            </span>
            <span className="font-mono text-[11px] tabular-nums shrink-0 px-1.5 py-0.5 rounded bg-white border border-[#d8e4e0]">
              {proposals.length}
            </span>
          </button>

          {showMyProposals && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/40 overflow-hidden">
              <div className="grid grid-cols-2 border-b border-amber-200 bg-amber-100/50 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setProposalSubTab('active')}
                  className={`py-1.5 px-2 text-center transition-colors ${
                    proposalSubTab === 'active' ? 'bg-white text-amber-950' : 'text-[#475e58] hover:text-[#0f241f]'
                  }`}
                >
                  Đang mở ({proposals.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProposalSubTab('history')}
                  className={`py-1.5 px-2 text-center border-l border-amber-200 transition-colors ${
                    proposalSubTab === 'history' ? 'bg-white text-amber-950' : 'text-[#475e58] hover:text-[#0f241f]'
                  }`}
                >
                  Lịch sử ({proposalHistory.length})
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-amber-100">
                {proposalSubTab === 'active' ? (
                  proposals.length === 0 ? (
                    <p className="px-2.5 py-2 text-[11px] text-[#475e58]">
                      Chưa có yêu cầu đề xuất nào đang mở.
                    </p>
                  ) : (
                    proposals.map((p) => {
                      const st = PROPOSAL_STATUS_META[p.trang_thai];
                      const editKind = typeof p.du_lieu_moi?.kieu_chinh_sua === 'string'
                        ? (p.du_lieu_moi.kieu_chinh_sua as LineEditKind)
                        : null;
                      const actionText = editKind && editKind in LINE_EDIT_KIND_LABEL
                        ? LINE_EDIT_KIND_LABEL[editKind]
                        : p.loai_thao_tac === 'them'
                          ? 'Thêm mới'
                          : p.loai_thao_tac === 'xoa'
                            ? 'Đề xuất xóa'
                            : 'Chỉnh sửa';
                      const active = selectedProposal?.id === p.id && selectedProposal?.kind === p.kind;
                      return (
                        <button
                          key={`${p.kind}-${p.id}`}
                          type="button"
                          onClick={() => setSelectedProposal(p)}
                          className={`w-full px-2.5 py-1.5 text-left transition-colors text-[11px] ${
                            active ? 'bg-amber-100/90' : 'hover:bg-amber-100/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-semibold text-[#0f241f] truncate">
                              #{p.id} · {p.ten_hien_thi || '(Không tên)'}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-medium shrink-0 ${st.bg}`}>
                              {st.label}
                            </span>
                          </div>
                          <p className="text-[10.5px] text-[#475e58] truncate mt-0.5">
                            {PLACE_LAYER_META[p.source_table]?.label || p.source_table} · {actionText}
                            {userRole !== 'dia_chinh' && p.nguoi_gui ? ` · ${p.nguoi_gui}` : ''}
                          </p>
                          <p className="text-[10px] text-[#647d76] truncate tabular-nums">
                            Gửi: {p.ngay_tao ? new Date(p.ngay_tao).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                            {p.nguoi_xu_ly ? ` · XL: ${p.nguoi_xu_ly} (${p.ngay_cap_nhat ? new Date(p.ngay_cap_nhat).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'})` : ''}
                          </p>
                        </button>
                      );
                    })
                  )
                ) : proposalHistory.length === 0 ? (
                  <p className="px-2.5 py-2 text-[11px] text-[#475e58]">
                    Chưa có lịch sử rà soát nào.
                  </p>
                ) : (
                  proposalHistory.map((h) => {
                    const actionText = h.loai_thao_tac === 'them' ? 'Thêm mới' : h.loai_thao_tac === 'xoa' ? 'Đề xuất xóa' : 'Chỉnh sửa';
                    const isUpdated = h.ket_qua === 'da_cap_nhat';
                    const hasCoord = h.lng !== null && h.lng !== undefined && h.lat !== null && h.lat !== undefined
                      && Number.isFinite(Number(h.lng)) && Number.isFinite(Number(h.lat));
                    const openCoord = () => {
                      if (!hasCoord) return;
                      setModuleMode('places');
                      if (!activePlaceGroups.includes(h.source_table)) {
                        setActivePlaceGroups([...activePlaceGroups, h.source_table]);
                      }
                      setCoordJumpTarget({
                        lng: Number(h.lng),
                        lat: Number(h.lat),
                        label: h.ten_hien_thi || h.source_table
                      });
                    };
                    return (
                      <div
                        key={h.id}
                        role={hasCoord ? 'button' : undefined}
                        tabIndex={hasCoord ? 0 : undefined}
                        onClick={hasCoord ? openCoord : undefined}
                        onKeyDown={hasCoord ? (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openCoord(); } } : undefined}
                        className={`px-2.5 py-1.5 text-[11px] bg-white/60 space-y-0.5${hasCoord ? ' hover:bg-[#edf4f2] transition-colors cursor-pointer' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-semibold text-[#0f241f] truncate">
                            #{h.proposal_id || h.id} · {h.ten_hien_thi || '(Không tên)'}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-medium shrink-0 ${
                            isUpdated ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'
                          }`}>
                            {isUpdated ? `Đã xử lý${h.batch_id ? ` #${h.batch_id}` : ''}` : 'Bị từ chối'}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-[#475e58] truncate">
                          {PLACE_LAYER_META[h.source_table]?.label || h.source_table} · {actionText}
                          {hasCoord && <span className="text-[#0f766e]"> · Xem vị trí</span>}
                        </p>
                        {h.ly_do_tu_choi && (
                          <p className="text-[10.5px] text-red-700 leading-snug">
                            Lý do: {h.ly_do_tu_choi}
                          </p>
                        )}
                        <p className="text-[10px] text-[#647d76] truncate tabular-nums">
                          Gửi: {h.ngay_gui ? new Date(h.ngay_gui).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                          {' · '}
                          Lưu: {h.ngay_luu_tru ? new Date(h.ngay_luu_tru).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      )}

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
              : 'Đang chờ nạp dữ liệu địa danh 1:25.000'}
          </span>
        </div>
        <p>
          {pointsReady
            ? roleInfo.canEdit
              ? isPlaceEditMode
                ? 'Đang mở thanh công cụ Chỉnh sửa phía trên bản đồ.'
                : 'Bật nút "Chỉnh sửa địa danh" trên góc trái bản đồ để mở thanh công cụ thêm/sửa/cắt/nối.'
              : 'Bật/tắt từng lớp ở trên để xem trên cả bản đồ 2D và 3D. Nhãn tên địa danh tự hiện khi phóng to.'
            : roleInfo.canEdit
              ? 'Cán bộ địa chính có thể đối chiếu, xác nhận đúng hoặc đề xuất chỉnh sửa sau khi nạp dữ liệu.'
              : 'Chế độ chỉ xem cho người dùng công khai / kiểm lâm.'}
        </p>
      </div>
    </aside>
  );
};
