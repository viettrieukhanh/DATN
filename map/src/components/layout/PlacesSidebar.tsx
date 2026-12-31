import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Building2,
  X,
  Ruler,
  GitMerge,
  ChevronRight,
  Check,
  Minus,
  Table2,
  ClipboardList
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { CommuneSearch } from '../ui/CommuneSearch';
import { StatCard } from '../ui/StatCard';
import {
  PLACE_LAYER_META,
  type PlaceGroup
} from '../../types/domain';

const POINT_PLACE_GROUPS: PlaceGroup[] = ['hanh_chinh', 'dan_cu', 'sv_diem', 'tv_diem', 'kx_diem'];
const LINE_PLACE_GROUPS: PlaceGroup[] = ['kx_tuyen', 'tv_tuyen'];
const ALL_PLACE_GROUPS: PlaceGroup[] = [...POINT_PLACE_GROUPS, ...LINE_PLACE_GROUPS];

type TriState = 'checked' | 'indeterminate' | 'unchecked';

function getGroupTriState(activeCount: number, totalCount: number): TriState {
  if (totalCount <= 0 || activeCount <= 0) return 'unchecked';
  if (activeCount >= totalCount) return 'checked';
  return 'indeterminate';
}

const TriCheckbox: React.FC<{
  state: TriState;
  onClick: () => void;
  ariaLabel: string;
  accent?: 'teal' | 'amber';
}> = ({ state, onClick, ariaLabel, accent = 'teal' }) => {
  const active = state !== 'unchecked';
  const activeCls = accent === 'amber'
    ? 'bg-amber-600 border-amber-600 text-white'
    : 'bg-emerald-700 border-emerald-700 text-white';

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === 'indeterminate' ? 'mixed' : state === 'checked'}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
        active
          ? activeCls
          : 'bg-white border-slate-400 hover:border-emerald-700'
      }`}
    >
      {state === 'checked' && <Check className="w-3 h-3 stroke-[3]" />}
      {state === 'indeterminate' && <Minus className="w-3 h-3 stroke-[3]" />}
    </button>
  );
};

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
  const isProposalListOpen = useAppStore((state) => state.isProposalListOpen);
  const setProposalListOpen = useAppStore((state) => state.setProposalListOpen);
  const proposals = useAppStore((state) => state.proposals);
  const fetchProposals = useAppStore((state) => state.fetchProposals);
  const showCommuneBorders = useAppStore((state) => state.showCommuneBorders);
  const setShowCommuneBorders = useAppStore((state) => state.setShowCommuneBorders);
  const [openPlacesRoot, setOpenPlacesRoot] = useState(true);
  const [openPointsGroup, setOpenPointsGroup] = useState(true);
  const [openLinesGroup, setOpenLinesGroup] = useState(true);
  const [openAdminGroup, setOpenAdminGroup] = useState(true);

  const canSeeProposals = Boolean(
    authToken && (userRole === 'dia_chinh' || userRole === 'bien_tap' || userRole === 'quan_ly' || userRole === 'quan_tri')
  );

  useEffect(() => {
    if (canSeeProposals) {
      fetchProposals();
    }
  }, [canSeeProposals, fetchProposals]);

  const selectedCommune = communes.find((c) => c.ma_xa === selectedCommuneId) || null;
  const activePointsCount = POINT_PLACE_GROUPS.filter((g) => activePlaceGroups.includes(g)).length;
  const activeLinesCount = LINE_PLACE_GROUPS.filter((g) => activePlaceGroups.includes(g)).length;
  const activePlacesCount = activePointsCount + activeLinesCount;
  const pointsState = getGroupTriState(activePointsCount, POINT_PLACE_GROUPS.length);
  const linesState = getGroupTriState(activeLinesCount, LINE_PLACE_GROUPS.length);
  const allPlacesState = getGroupTriState(activePlacesCount, ALL_PLACE_GROUPS.length);

  const adminTotalCount = canSeeProposals ? 2 : 1;
  const adminActiveCount = (showCommuneBorders ? 1 : 0) + (canSeeProposals && showMyProposals ? 1 : 0);
  const adminGroupState = getGroupTriState(adminActiveCount, adminTotalCount);

  const toggleSubGroup = (groups: PlaceGroup[], state: TriState) => {
    if (state === 'checked') {
      const drop = new Set(groups);
      setActivePlaceGroups(activePlaceGroups.filter((g) => !drop.has(g)));
    } else {
      const next = new Set([...activePlaceGroups, ...groups]);
      setActivePlaceGroups(ALL_PLACE_GROUPS.filter((g) => next.has(g)));
    }
  };

  const toggleAdminGroup = () => {
    if (adminGroupState === 'checked') {
      setShowCommuneBorders(false);
      if (canSeeProposals && showMyProposals) setShowMyProposals(false);
    } else {
      setShowCommuneBorders(true);
      if (canSeeProposals && !showMyProposals) {
        setShowMyProposals(true);
        fetchProposals();
      }
    }
  };

  const renderPlaceRow = (group: PlaceGroup) => {
    const active = activePlaceGroups.includes(group);
    const tableOpen = placeTableLayer === group;
    const meta = PLACE_LAYER_META[group];
    const belowMinZoom = active && mapZoom < meta.minZoom;
    return (
      <div
        key={group}
        className={`rounded-md transition-colors flex items-stretch overflow-hidden ${
          active
            ? 'bg-emerald-50/80'
            : 'bg-transparent hover:bg-slate-50'
        }`}
      >
        <div
          role="button"
          tabIndex={0}
          onClick={() => togglePlaceGroup(group)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              togglePlaceGroup(group);
            }
          }}
          className="flex-1 min-w-0 px-2 py-1.5 flex items-center justify-between gap-2 cursor-pointer"
        >
          <span className="flex items-start gap-2 min-w-0">
            <span className="mt-0.5">
              <TriCheckbox
                state={active ? 'checked' : 'unchecked'}
                onClick={() => togglePlaceGroup(group)}
                ariaLabel={`Bật/tắt lớp ${meta.label}`}
              />
            </span>
            <span className="min-w-0 flex flex-col">
              <span className="flex items-center gap-1.5 min-w-0">
                <span
                  className={
                    meta.geomKind === 'line'
                      ? 'w-3.5 h-[4px] rounded-full shrink-0'
                      : 'w-2.5 h-2.5 rounded-full shrink-0 border border-slate-900/35'
                  }
                  style={{
                    backgroundColor: meta.color,
                    opacity: active ? (belowMinZoom ? 0.45 : 1) : 0.4,
                    ...(meta.geomKind === 'line'
                      ? { boxShadow: `0 0 0 1px ${meta.casingColor || 'rgba(15,23,42,0.35)'}` }
                      : {})
                  }}
                />
                <span
                  className={`text-xs truncate ${
                    belowMinZoom
                      ? 'font-medium text-slate-600'
                      : active
                        ? 'font-semibold text-slate-900'
                        : 'font-medium text-slate-700'
                  }`}
                >
                  {meta.label}
                </span>
              </span>
            </span>
          </span>
          {belowMinZoom && (
            <span className="text-[11px] leading-tight shrink-0 text-amber-700 font-medium tabular-nums">
              {`Z ≥ ${meta.minZoom.toFixed(1).replace('.', ',')}`}
            </span>
          )}
        </div>

        {canSeeProposals && (
          <button
            type="button"
            aria-pressed={tableOpen}
            onClick={() => setPlaceTableLayer(tableOpen ? null : group)}
            title={`Mở bảng thuộc tính ${meta.label}`}
            className={`px-1.5 border-l transition-colors flex items-center justify-center shrink-0 ${
              tableOpen
                ? 'bg-emerald-700 text-white border-emerald-700'
                : active
                  ? 'border-emerald-700/20 text-emerald-700 hover:bg-emerald-700/10'
                  : 'border-slate-200/70 text-slate-700 hover:bg-slate-100 hover:text-emerald-700'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <aside className="w-full max-h-full bg-transparent flex flex-col overflow-y-auto p-3.5 gap-3.5 [&>*]:shrink-0">
      <CommuneSearch />

      <div className="grid grid-cols-2 gap-3 bg-slate-50 rounded-xl px-3 border border-slate-200">
        <StatCard
          title="Hành chính"
          value={province ? `${province.so_xa} xã/phường` : `${communes.length} xã`}
          icon={<Building2 className="w-4 h-4 text-emerald-700" />}
        />
        <StatCard
          title="Diện tích"
          value={province ? `${Number(province.dien_tich_km2).toLocaleString('vi-VN')} km²` : '—'}
          icon={<MapPin className="w-4 h-4 text-sky-700" />}
        />
      </div>

      {selectedCommune && (
        <div className="rounded-xl border border-emerald-700/25 bg-white shadow-xs overflow-hidden">
          <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-700" />
              Đang chọn trên bản đồ
            </span>
            <div className="flex items-center gap-1.5">
              <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-mono font-semibold text-slate-900">
                {selectedCommune.ma_xa}
              </span>
              <button
                type="button"
                onClick={() => setSelectedCommuneId(null)}
                title="Bỏ chọn xã"
                className="p-0.5 rounded-md hover:bg-slate-200 text-slate-700 hover:text-slate-900 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3 space-y-2">
            <p className="text-[15px] font-semibold text-slate-900 leading-snug">{selectedCommune.ten_xa}</p>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <Ruler className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>
                  Diện tích:{' '}
                  <strong className="text-slate-900 tabular-nums">
                    {Number(selectedCommune.dien_tich_km2).toLocaleString('vi-VN')} km²
                  </strong>
                </span>
              </div>
              {selectedCommune.tru_so && (
                <div className="flex items-start gap-2 text-slate-700">
                  <Building2 className="w-3.5 h-3.5 text-sky-700 shrink-0 mt-0.5" />
                  <span className="leading-snug">
                    <span className="text-slate-900 font-medium">Trụ sở:</span> {selectedCommune.tru_so}
                  </span>
                </div>
              )}
              {selectedCommune.sap_nhap_tu && (
                <div className="flex items-start gap-2 text-slate-700 pt-1.5 border-t border-slate-100">
                  <GitMerge className="w-3.5 h-3.5 text-slate-700 shrink-0 mt-0.5" />
                  <span className="text-[11px] leading-snug">
                    <span className="font-medium text-slate-900">Sáp nhập từ:</span> {selectedCommune.sap_nhap_tu}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
        {/* Nhóm 1: Địa danh (7 lớp) */}
        <div className="p-2 space-y-1">
          <div className="flex items-center justify-between gap-2 px-1 py-1 rounded-md hover:bg-slate-50">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <button
                type="button"
                aria-expanded={openPlacesRoot}
                aria-label="Thu/mở nhóm Địa danh"
                onClick={() => setOpenPlacesRoot((v) => !v)}
                className="p-0.5 rounded hover:bg-slate-200/70 text-slate-700 shrink-0"
              >
                <ChevronRight
                  className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${openPlacesRoot ? 'rotate-90' : ''}`}
                />
              </button>
              <TriCheckbox
                state={allPlacesState}
                onClick={() => toggleSubGroup(ALL_PLACE_GROUPS, allPlacesState)}
                ariaLabel="Bật/tắt tất cả 7 lớp địa danh"
              />
              <button
                type="button"
                onClick={() => setOpenPlacesRoot((v) => !v)}
                className="text-xs font-semibold text-slate-900 truncate text-left"
              >
                Địa danh (7 lớp)
              </button>
            </div>
            <span className="text-[11.5px] font-sans text-emerald-700 font-semibold tabular-nums shrink-0 pr-0.5">
              {activePlacesCount}/7
            </span>
          </div>

          <div className="ui-collapse" data-open={openPlacesRoot}>
            <div>
            <div className="ml-2.5 pl-2.5 border-l border-slate-200 space-y-1 pt-1">
              {/* Nhóm con: Địa danh Điểm (5) */}
              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-2 px-1 py-1 rounded-md hover:bg-slate-50">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <button
                      type="button"
                      aria-expanded={openPointsGroup}
                      aria-label="Thu/mở nhóm Địa danh Điểm"
                      onClick={() => setOpenPointsGroup((v) => !v)}
                      className="p-0.5 rounded hover:bg-slate-200/70 text-slate-700 shrink-0"
                    >
                      <ChevronRight
                        className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${openPointsGroup ? 'rotate-90' : ''}`}
                      />
                    </button>
                    <TriCheckbox
                      state={pointsState}
                      onClick={() => toggleSubGroup(POINT_PLACE_GROUPS, pointsState)}
                      ariaLabel="Bật/tắt tất cả 5 lớp địa danh điểm"
                    />
                    <button
                      type="button"
                      onClick={() => setOpenPointsGroup((v) => !v)}
                      className="text-xs font-semibold text-slate-900 truncate text-left"
                    >
                      Địa danh Điểm (5)
                    </button>
                  </div>
                  <span className="text-[11.5px] font-sans text-slate-600 font-medium tabular-nums shrink-0 pr-0.5">
                    {activePointsCount}/5
                  </span>
                </div>
                <div className="ui-collapse" data-open={openPointsGroup}>
                  <div>
                  <div className="ml-2.5 pl-2 border-l border-slate-100 space-y-0.5 pt-0.5">
                    {POINT_PLACE_GROUPS.map(renderPlaceRow)}
                  </div>
                  </div>
                </div>
              </div>

              {/* Nhóm con: Địa danh Tuyến (2) */}
              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-2 px-1 py-1 rounded-md hover:bg-slate-50">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <button
                      type="button"
                      aria-expanded={openLinesGroup}
                      aria-label="Thu/mở nhóm Địa danh Tuyến"
                      onClick={() => setOpenLinesGroup((v) => !v)}
                      className="p-0.5 rounded hover:bg-slate-200/70 text-slate-700 shrink-0"
                    >
                      <ChevronRight
                        className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${openLinesGroup ? 'rotate-90' : ''}`}
                      />
                    </button>
                    <TriCheckbox
                      state={linesState}
                      onClick={() => toggleSubGroup(LINE_PLACE_GROUPS, linesState)}
                      ariaLabel="Bật/tắt cả 2 lớp địa danh tuyến"
                    />
                    <button
                      type="button"
                      onClick={() => setOpenLinesGroup((v) => !v)}
                      className="text-xs font-semibold text-slate-900 truncate text-left"
                    >
                      Địa danh Tuyến (2)
                    </button>
                  </div>
                  <span className="text-[11.5px] font-sans text-slate-600 font-medium tabular-nums shrink-0 pr-0.5">
                    {activeLinesCount}/2
                  </span>
                </div>
                <div className="ui-collapse" data-open={openLinesGroup}>
                  <div>
                  <div className="ml-2.5 pl-2 border-l border-slate-100 space-y-0.5 pt-0.5">
                    {LINE_PLACE_GROUPS.map(renderPlaceRow)}
                  </div>
                  </div>
                </div>
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* Nhóm 2: Ranh giới & Quản lý */}
        <div className="p-2 space-y-1">
          <div className="flex items-center justify-between gap-2 px-1 py-1 rounded-md hover:bg-slate-50">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <button
                type="button"
                aria-expanded={openAdminGroup}
                aria-label="Thu/mở nhóm Ranh giới và Quản lý"
                onClick={() => setOpenAdminGroup((v) => !v)}
                className="p-0.5 rounded hover:bg-slate-200/70 text-slate-700 shrink-0"
              >
                <ChevronRight
                  className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${openAdminGroup ? 'rotate-90' : ''}`}
                />
              </button>
              <TriCheckbox
                state={adminGroupState}
                onClick={toggleAdminGroup}
                ariaLabel="Bật/tắt nhóm Ranh giới và Quản lý"
              />
              <button
                type="button"
                onClick={() => setOpenAdminGroup((v) => !v)}
                className="text-xs font-semibold text-slate-900 truncate text-left"
              >
                Ranh giới &amp; Quản lý
              </button>
            </div>
            <span className="text-[11.5px] font-sans text-slate-600 font-medium tabular-nums shrink-0 pr-0.5">
              {adminActiveCount}/{adminTotalCount}
            </span>
          </div>

          <div className="ui-collapse" data-open={openAdminGroup}>
            <div>
            <div className="ml-2.5 pl-2.5 border-l border-slate-200 space-y-1 pt-1">
              <div
                role="button"
                tabIndex={0}
                onClick={() => setShowCommuneBorders(!showCommuneBorders)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setShowCommuneBorders(!showCommuneBorders);
                  }
                }}
                className={`px-2 py-1.5 rounded-md border flex items-center gap-2 cursor-pointer transition-colors ${
                  showCommuneBorders
                    ? 'bg-slate-100/75 border-emerald-700/40'
                    : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200'
                }`}
              >
                <TriCheckbox
                  state={showCommuneBorders ? 'checked' : 'unchecked'}
                  onClick={() => setShowCommuneBorders(!showCommuneBorders)}
                  ariaLabel="Bật/tắt Ranh giới hành chính"
                />
                <span
                  aria-hidden="true"
                  className="w-3 h-2.5 rounded-[2px] border-[1.5px] border-emerald-700 bg-emerald-700/10 shrink-0"
                  style={{ opacity: showCommuneBorders ? 1 : 0.4 }}
                />
                <span className={`text-xs truncate ${showCommuneBorders ? 'font-semibold text-slate-900' : 'font-medium text-slate-700'}`}>
                  Ranh giới hành chính
                </span>
              </div>

              {canSeeProposals && (
                <>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      const next = !showMyProposals;
                      setShowMyProposals(next);
                      if (next) fetchProposals();
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        const next = !showMyProposals;
                        setShowMyProposals(next);
                        if (next) fetchProposals();
                      }
                    }}
                    className={`px-2 py-1.5 rounded-md border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      showMyProposals
                        ? 'bg-amber-50 border-amber-400 text-amber-950'
                        : 'bg-white border-transparent text-slate-700 hover:bg-slate-50 hover:border-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <TriCheckbox
                        state={showMyProposals ? 'checked' : 'unchecked'}
                        accent="amber"
                        onClick={() => {
                          const next = !showMyProposals;
                          setShowMyProposals(next);
                          if (next) fetchProposals();
                        }}
                        ariaLabel="Bật/tắt lớp Đề xuất của tôi"
                      />
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rotate-45 bg-amber-500 border border-amber-800/40 shrink-0"
                        style={{ opacity: showMyProposals ? 1 : 0.45 }}
                      />
                      <span className={`text-xs truncate ${showMyProposals ? 'font-semibold text-amber-950' : 'font-medium text-slate-700'}`}>
                        {userRole === 'dia_chinh' ? 'Đề xuất của tôi' : 'Lớp đề xuất đã gửi'}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <span className="font-sans font-medium text-[11.5px] tabular-nums px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-900">
                        {proposals.length}
                      </span>
                      {showMyProposals && (
                        <button
                          type="button"
                          aria-pressed={isProposalListOpen}
                          title={isProposalListOpen ? 'Ẩn danh sách đề xuất' : 'Mở danh sách đề xuất'}
                          onClick={(e) => {
                            e.stopPropagation();
                            setProposalListOpen(!isProposalListOpen);
                          }}
                          className={`p-1 rounded border transition-colors ${
                            isProposalListOpen
                              ? 'bg-amber-600 text-white border-amber-700'
                              : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-100'
                          }`}
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </span>
                  </div>
                </>
              )}
            </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
