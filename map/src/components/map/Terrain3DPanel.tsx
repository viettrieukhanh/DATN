import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  EyeOff,
  Layers,
  Mountain,
  Pause,
  Play,
  Sun,
  Trees,
  Waves
} from 'lucide-react';
import { apiUrl } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import {
  FOREST_YEARS,
  resolveForestComparePair,
  type ForestChangeFilter,
  type ForestCompareMode,
  type ForestZonePairSummary,
  type RasterOverlayLayer
} from '../../types/domain';

const HAS_MAP4D_KEY = Boolean((import.meta.env.VITE_MAP4D_API_KEY || '').trim());

const LAYER_OPTIONS: { id: RasterOverlayLayer; label: string; icon: React.ReactNode }[] = [
  { id: 'none', label: 'Không phủ', icon: <EyeOff className="w-3.5 h-3.5" /> },
  { id: 'elevation_bands', label: 'Đai cao DEM', icon: <Mountain className="w-3.5 h-3.5" /> },
  { id: 'slope', label: 'Độ dốc', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'forest', label: 'Phủ rừng', icon: <Trees className="w-3.5 h-3.5" /> }
];

const LEGENDS: Record<'elevation_bands' | 'slope', { title: string; items: { color: string; label: string }[] }> = {
  elevation_bands: {
    title: 'Đai cao địa hình (m)',
    items: [
      { color: '#3b9d6f', label: '< 50 m' },
      { color: '#78c679', label: '50 – 150 m' },
      { color: '#d9f0a3', label: '150 – 300 m' },
      { color: '#fee08b', label: '300 – 500 m' },
      { color: '#fdae61', label: '500 – 800 m' },
      { color: '#f46d43', label: '800 – 1100 m' },
      { color: '#a50026', label: '> 1100 m' }
    ]
  },
  slope: {
    title: 'Phân cấp độ dốc (°)',
    items: [
      { color: '#22c55e', label: '< 5° (Bằng)' },
      { color: '#eab308', label: '5 – 15° (Nhẹ)' },
      { color: '#f97316', label: '15 – 25° (TB)' },
      { color: '#ef4444', label: '25 – 35° (Mạnh)' },
      { color: '#9333ea', label: '> 35° (Rất dốc)' }
    ]
  }
};

/**
 * Bảng điều khiển nổi cho chế độ địa hình 3D (Terrain-RGB) và 4 nhóm lớp phủ raster.
 */
export const Terrain3DPanel: React.FC = () => {
  const expanded = useAppStore((s) => s.isLayersPanelOpen);
  const setExpanded = useAppStore((s) => s.setLayersPanelOpen);
  const setSidebarCollapsed = useAppStore((s) => s.setSidebarCollapsed);
  const [playingForest, setPlayingForest] = useState(false);
  const [zoneSummaryMap, setZoneSummaryMap] = useState<Record<string, ForestZonePairSummary> | null>(null);

  const isTerrain3D = useAppStore((s) => s.isTerrain3D);
  const terrainExaggeration = useAppStore((s) => s.terrainExaggeration);
  const setTerrainExaggeration = useAppStore((s) => s.setTerrainExaggeration);
  const showHillshade = useAppStore((s) => s.showHillshade);
  const setShowHillshade = useAppStore((s) => s.setShowHillshade);
  const showContours = useAppStore((s) => s.showContours);
  const setShowContours = useAppStore((s) => s.setShowContours);
  const baseMapKind = useAppStore((s) => s.baseMapKind);
  const setBaseMapKind = useAppStore((s) => s.setBaseMapKind);
  const streetProvider = useAppStore((s) => s.streetProvider);
  const setStreetProvider = useAppStore((s) => s.setStreetProvider);
  const satelliteProvider = useAppStore((s) => s.satelliteProvider);
  const setSatelliteProvider = useAppStore((s) => s.setSatelliteProvider);
  const activeRasterLayer = useAppStore((s) => s.activeRasterLayer);
  const setActiveRasterLayer = useAppStore((s) => s.setActiveRasterLayer);
  const rasterOpacity = useAppStore((s) => s.rasterOpacity);
  const setRasterOpacity = useAppStore((s) => s.setRasterOpacity);
  const forestCompareMode = useAppStore((s) => s.forestCompareMode);
  const setForestCompareMode = useAppStore((s) => s.setForestCompareMode);
  const forestChangeFilter = useAppStore((s) => s.forestChangeFilter);
  const setForestChangeFilter = useAppStore((s) => s.setForestChangeFilter);
  const activeForestYear = useAppStore((s) => s.activeForestYear);
  const setActiveForestYear = useAppStore((s) => s.setActiveForestYear);
  const forestYearFrom = useAppStore((s) => s.forestYearFrom);
  const forestYearTo = useAppStore((s) => s.forestYearTo);
  const setForestYearRange = useAppStore((s) => s.setForestYearRange);

  const sliderMin = forestCompareMode === 'cumulative' ? forestYearFrom : 2017;
  const sliderMax = forestCompareMode === 'cumulative' ? forestYearTo : 2025;

  const comparePair = resolveForestComparePair(
    forestCompareMode,
    activeForestYear,
    forestYearFrom,
    forestYearTo
  );
  const isBaselineFrame = comparePair.from === comparePair.to;
  const activeSummary =
    forestCompareMode !== 'single' && !isBaselineFrame && zoneSummaryMap
      ? zoneSummaryMap[`${comparePair.from}_${comparePair.to}`] || null
      : null;

  useEffect(() => {
    if (activeRasterLayer !== 'forest' || zoneSummaryMap !== null) return;
    const controller = new AbortController();
    const token = useAppStore.getState().authToken;
    fetch(apiUrl('/api/forest/zones/summary'), {
      signal: controller.signal,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {})
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data === 'object') {
          setZoneSummaryMap(data as Record<string, ForestZonePairSummary>);
        }
      })
      .catch(() => {
        // Bỏ qua nếu server chưa sinh xong summary.json
      });
    return () => controller.abort();
  }, [activeRasterLayer, zoneSummaryMap]);

  useEffect(() => {
    if (activeRasterLayer !== 'forest' || forestCompareMode === 'pair' || sliderMin >= sliderMax) {
      if (playingForest) {
        const t = window.setTimeout(() => setPlayingForest(false), 0);
        return () => window.clearTimeout(t);
      }
      return;
    }
    if (!playingForest) return;
    const timer = setInterval(() => {
      const current = useAppStore.getState().activeForestYear;
      if (current >= sliderMax) {
        if (forestCompareMode === 'cumulative') {
          setPlayingForest(false);
          return;
        }
        setActiveForestYear(sliderMin);
        return;
      }
      setActiveForestYear(current + 1);
    }, 1100);
    return () => clearInterval(timer);
  }, [playingForest, activeRasterLayer, forestCompareMode, sliderMin, sliderMax, setActiveForestYear]);

  const showLossLegend = !isBaselineFrame && (forestChangeFilter === 'all' || forestChangeFilter === 'loss');
  const showGainLegend = !isBaselineFrame && (forestChangeFilter === 'all' || forestChangeFilter === 'gain');

  const activeLegend =
    activeRasterLayer === 'none'
      ? null
      : activeRasterLayer === 'forest'
        ? {
            title:
              forestCompareMode === 'single'
                ? `Hiện trạng phủ rừng năm ${activeForestYear}`
                : isBaselineFrame
                  ? `Mốc chuẩn phủ rừng năm ${comparePair.from}`
                  : forestCompareMode === 'pair'
                    ? `Đối chiếu biến động (${comparePair.from} → ${comparePair.to})`
                    : `Biến động tích lũy (${comparePair.from} → ${comparePair.to})`,
            items:
              forestCompareMode === 'single' || isBaselineFrame
                ? [
                    { color: '#15803d', label: `Rừng hiện hữu (${comparePair.to})` },
                    { color: 'transparent', label: 'Không phải rừng' }
                  ]
                : [
                    { color: '#15803d', label: `Rừng ổn định (${comparePair.to})` },
                    ...(showLossLegend ? [{ color: '#ef4444', label: 'Mất rừng (viền sẫm)' }] : []),
                    ...(showGainLegend ? [{ color: '#06b6d4', label: 'Bổ sung rừng (viền xanh đậm)' }] : []),
                    { color: 'transparent', label: 'Không phải rừng' }
                  ]
          }
        : LEGENDS[activeRasterLayer];

  return (
    <div
      className={`flex flex-col max-h-full bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_rgba(15,23,42,0.09)] text-xs text-slate-900 overflow-hidden ${
        expanded ? 'w-[300px] sm:w-[320px]' : 'w-auto'
      }`}
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => {
          const next = !expanded;
          setExpanded(next);
          if (next && typeof window !== 'undefined' && window.innerWidth < 1150) {
            setSidebarCollapsed(true);
          }
        }}
        className={`shrink-0 w-full px-3.5 py-2 flex items-center justify-between gap-2 text-[13px] font-medium text-slate-900 hover:bg-slate-50 transition-colors duration-200 ${
          expanded ? 'border-b border-slate-200 bg-slate-50/80' : ''
        }`}
      >
        <span className="flex items-center gap-2 whitespace-nowrap">
          <Layers className="w-4 h-4 text-emerald-700" />
          Lớp bản đồ
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-600 transition-transform duration-200 ease-out ${
            expanded ? 'rotate-180' : ''
          }`}
        />
      </button>

      {expanded && (
        <div className="ui-slide-down p-2.5 space-y-2.5 min-h-0 overflow-y-auto">
          {/* Nền bản đồ gốc */}
          <div className="space-y-1.5">
            <div className={`grid ${HAS_MAP4D_KEY ? 'grid-cols-3' : 'grid-cols-2'} bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 gap-0.5`}>
              <button
                type="button"
                onClick={() => setBaseMapKind('street')}
                className={`px-2 py-1 rounded-md font-medium transition-colors ${
                  baseMapKind === 'street' ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Bản đồ
              </button>
              <button
                type="button"
                onClick={() => setBaseMapKind('satellite')}
                className={`px-2 py-1 rounded-md font-medium transition-colors ${
                  baseMapKind === 'satellite' ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Vệ tinh
              </button>
              {HAS_MAP4D_KEY && (
                <button
                  type="button"
                  title="Bản đồ nền Map4D Việt Nam"
                  onClick={() => setBaseMapKind('map4d')}
                  className={`px-2 py-1 rounded-md font-medium transition-colors ${
                    baseMapKind === 'map4d' ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  Map4D
                </button>
              )}
            </div>

            {(baseMapKind === 'street' || baseMapKind === 'satellite') && (
              <div className="ui-slide-down flex items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-[11px]">
                <span className="font-medium text-slate-700 whitespace-nowrap">
                  {baseMapKind === 'street' ? 'Nguồn bản đồ' : 'Nguồn vệ tinh'}
                </span>
                <div className="flex bg-white p-0.5 rounded-md border border-slate-200 gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      baseMapKind === 'street' ? setStreetProvider('google') : setSatelliteProvider('google')
                    }
                    className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap ${
                      (baseMapKind === 'street' ? streetProvider : satelliteProvider) === 'google'
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Google
                  </button>
                  <button
                    type="button"
                    title={baseMapKind === 'street' ? 'ArcGIS World Topo Map' : 'ArcGIS World Imagery'}
                    onClick={() =>
                      baseMapKind === 'street' ? setStreetProvider('arcgis') : setSatelliteProvider('arcgis')
                    }
                    className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap ${
                      (baseMapKind === 'street' ? streetProvider : satelliteProvider) === 'arcgis'
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    ArcGIS
                  </button>
                  {baseMapKind === 'street' && (
                    <button
                      type="button"
                      title="OpenStreetMap"
                      onClick={() => setStreetProvider('osm')}
                      className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap ${
                        streetProvider === 'osm'
                          ? 'bg-emerald-700 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      OSM
                    </button>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowHillshade(!showHillshade)}
              className={`w-full px-2.5 py-1.5 rounded-lg border font-medium flex items-center justify-between transition-colors ${
                showHillshade
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Sun className="w-3.5 h-3.5" />
                Đổ bóng địa hình
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${showHillshade ? 'bg-emerald-700 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {showHillshade ? 'Bật' : 'Tắt'}
              </span>
            </button>
          </div>

          <button
            type="button"
            aria-pressed={showContours}
            onClick={() => setShowContours(!showContours)}
            className={`w-full px-2.5 py-1.5 rounded-lg border font-medium flex items-center justify-between transition-colors ${
              showContours
                ? 'bg-amber-50 border-amber-400 text-amber-900'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Waves className="w-3.5 h-3.5" />
              Đường đồng mức (40 m / 200 m)
            </span>
            <span className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${showContours ? 'bg-amber-600 text-white' : 'bg-slate-200 text-slate-700'}`}>
              {showContours ? 'Bật' : 'Tắt'}
            </span>
          </button>

          {isTerrain3D && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1.5">
              <div className="flex justify-between text-[11px] text-slate-700">
                <span className="font-medium text-slate-900">Độ phóng đại cao độ</span>
                <span className="font-semibold text-emerald-700 tabular-nums">{terrainExaggeration.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={1.0}
                max={3.0}
                step={0.1}
                value={terrainExaggeration}
                onChange={(e) => setTerrainExaggeration(Number(e.target.value))}
                className="w-full accent-emerald-700"
              />
            </div>
          )}

          {/* Chọn lớp phủ Raster */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-700">
              Lớp phủ phân tích
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {LAYER_OPTIONS.map((opt) => {
                const active = activeRasterLayer === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (opt.id !== 'forest') setPlayingForest(false);
                      setActiveRasterLayer(opt.id);
                    }}
                    className={`px-2 py-1.5 rounded-lg border text-left font-medium flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-900 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {opt.icon}
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Điều khiển 3 chế độ Phủ rừng */}
          {activeRasterLayer === 'forest' && (
            <div className="rounded-lg bg-slate-100/70 border border-emerald-700/25 p-2 space-y-1.5">
              <div className="grid grid-cols-3 bg-white p-0.5 rounded-md border border-slate-200 text-[11px]">
                {(
                  [
                    ['single', '1. Theo năm'],
                    ['pair', '2. Đối chiếu'],
                    ['cumulative', '3. Tích lũy']
                  ] as [ForestCompareMode, string][]
                ).map(([modeId, label]) => (
                  <button
                    key={modeId}
                    type="button"
                    onClick={() => {
                      setPlayingForest(false);
                      setForestCompareMode(modeId);
                    }}
                    className={`py-1 px-1 rounded font-medium transition-colors truncate ${
                      forestCompareMode === modeId
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {(forestCompareMode === 'pair' || forestCompareMode === 'cumulative') && (
                <>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <label className="flex flex-col gap-0.5 text-slate-700">
                      {forestCompareMode === 'cumulative' ? 'Năm mốc chuẩn' : 'Từ năm'}
                      <select
                        value={forestYearFrom}
                        onChange={(e) => {
                          setPlayingForest(false);
                          const nextFrom = Number(e.target.value);
                          setForestYearRange(nextFrom, Math.max(nextFrom + 1, forestYearTo));
                          if (forestCompareMode === 'cumulative') {
                            setActiveForestYear(nextFrom);
                          }
                        }}
                        className="h-7 px-1.5 rounded border border-slate-200 bg-white text-slate-900 font-medium"
                      >
                        {FOREST_YEARS.slice(0, -1).map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5 text-slate-700">
                      Đến năm
                      <select
                        value={forestYearTo}
                        onChange={(e) => {
                          setPlayingForest(false);
                          const nextTo = Number(e.target.value);
                          setForestYearRange(Math.min(forestYearFrom, nextTo - 1), nextTo);
                        }}
                        className="h-7 px-1.5 rounded border border-slate-200 bg-white text-slate-900 font-medium"
                      >
                        {FOREST_YEARS.slice(1).map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Bộ lọc riêng: Tất cả / Mất / Tăng */}
                  <div className="grid grid-cols-3 bg-white p-0.5 rounded-md border border-slate-200 text-[11px]">
                    {(
                      [
                        ['all', 'Tất cả'],
                        ['loss', 'Mất'],
                        ['gain', 'Tăng']
                      ] as [ForestChangeFilter, string][]
                    ).map(([filterId, label]) => (
                      <button
                        key={filterId}
                        type="button"
                        onClick={() => setForestChangeFilter(filterId)}
                        className={`py-0.5 px-1 rounded font-medium transition-colors whitespace-nowrap ${
                          forestChangeFilter === filterId
                            ? filterId === 'loss'
                              ? 'bg-red-600 text-white'
                              : filterId === 'gain'
                                ? 'bg-cyan-600 text-white'
                                : 'bg-emerald-700 text-white'
                            : 'text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {forestCompareMode !== 'pair' ? (
                <>
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="font-semibold text-emerald-700">
                      {forestCompareMode === 'single'
                        ? `Năm: ${activeForestYear}`
                        : isBaselineFrame
                          ? `Mốc chuẩn: ${comparePair.from}`
                          : `${comparePair.from} → ${comparePair.to}`}
                    </span>
                    <button
                      type="button"
                      disabled={sliderMin >= sliderMax}
                      onClick={() => {
                        if (!playingForest && activeForestYear >= sliderMax) {
                          setActiveForestYear(sliderMin);
                        }
                        setPlayingForest((p) => !p);
                      }}
                      className="px-2 py-0.5 rounded bg-white border border-slate-200 text-emerald-700 font-medium flex items-center gap-1 hover:bg-slate-50 disabled:opacity-45"
                    >
                      {playingForest ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      {playingForest ? 'Dừng' : `Chạy ${sliderMin}–${sliderMax}`}
                    </button>
                  </div>

                  <input
                    type="range"
                    min={sliderMin}
                    max={sliderMax}
                    step={1}
                    disabled={sliderMin >= sliderMax}
                    value={activeForestYear}
                    onChange={(e) => {
                      setPlayingForest(false);
                      setActiveForestYear(Number(e.target.value));
                    }}
                    className="w-full accent-emerald-700"
                  />
                  <div className="flex justify-between text-[11px] text-slate-700">
                    {FOREST_YEARS.filter((y) => y >= sliderMin && y <= sliderMax).map((y) => (
                      <button
                        key={y}
                        type="button"
                        onClick={() => {
                          setPlayingForest(false);
                          setActiveForestYear(y);
                        }}
                        className={y === activeForestYear ? 'font-semibold text-emerald-700' : 'hover:text-slate-900'}
                      >
                        {String(y).slice(2)}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 pt-0.5">
                  <span>Đang đối chiếu:</span>
                  <span>{comparePair.from} → {comparePair.to}</span>
                </div>
              )}

              {forestCompareMode === 'cumulative' && isBaselineFrame && (
                <p className="pt-1 border-t border-slate-200 text-[11px] leading-snug text-slate-700">
                  Mốc chuẩn <strong className="text-emerald-700">{comparePair.from}</strong>. Kéo thanh năm hoặc bấm <strong>Chạy</strong>.
                </p>
              )}

              {activeSummary && (
                <div className="pt-1 border-t border-slate-200 space-y-1 text-[11px]">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setForestChangeFilter(forestChangeFilter === 'loss' ? 'all' : 'loss')}
                      className={`text-left rounded border px-2 py-1 transition-opacity ${
                        forestChangeFilter === 'gain'
                          ? 'bg-red-50/50 border-red-200 opacity-45'
                          : 'bg-red-50 border-red-200'
                      }`}
                    >
                      <p className="text-[11px] text-red-700 font-medium leading-tight">
                        {forestCompareMode === 'cumulative' ? 'Mất ròng tích lũy' : 'Mất ròng đầu–cuối'}
                      </p>
                      <p className="font-semibold text-red-700 tabular-nums">
                        {activeSummary.total_loss_ha.toLocaleString('vi-VN')} ha
                      </p>
                      <p className="text-[11px] text-red-700/80 leading-tight tabular-nums">
                        {activeSummary.zones_loss_count.toLocaleString('vi-VN')} khoảnh ≥0,5 ha
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setForestChangeFilter(forestChangeFilter === 'gain' ? 'all' : 'gain')}
                      className={`text-left rounded border px-2 py-1 transition-opacity ${
                        forestChangeFilter === 'loss'
                          ? 'bg-cyan-50/50 border-cyan-200 opacity-45'
                          : 'bg-cyan-50 border-cyan-200'
                      }`}
                    >
                      <p className="text-[11px] text-cyan-800 font-medium leading-tight">
                        {forestCompareMode === 'cumulative' ? 'Bổ sung tích lũy' : 'Bổ sung ròng'}
                      </p>
                      <p className="font-semibold text-cyan-800 tabular-nums">
                        {activeSummary.total_gain_ha.toLocaleString('vi-VN')} ha
                      </p>
                      <p className="text-[11px] text-cyan-800/80 leading-tight tabular-nums">
                        {activeSummary.zones_gain_count.toLocaleString('vi-VN')} khoảnh ≥0,5 ha
                      </p>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Độ mờ & Chú giải */}
          {activeRasterLayer !== 'none' && (
            <>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-700">
                  <span>Độ mờ lớp phủ</span>
                  <span className="font-semibold">{Math.round(rasterOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.0}
                  step={0.05}
                  value={rasterOpacity}
                  onChange={(e) => setRasterOpacity(Number(e.target.value))}
                  className="w-full accent-emerald-700"
                />
              </label>

              {activeLegend && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-900">{activeLegend.title}</p>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                    {activeLegend.items.map((item) => (
                      <div key={item.label} className="flex items-center gap-1.5 text-[11px] text-slate-700">
                        <span
                          className="w-3 h-3 rounded-xs border border-black/15 shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate">{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
