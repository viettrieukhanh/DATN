import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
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
  resolveForestComparePair,
  type ForestChangeFilter,
  type ForestCompareMode,
  type ForestZonePairSummary,
  type RasterOverlayLayer
} from '../../types/domain';

const FOREST_YEARS = [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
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
  const [expanded, setExpanded] = useState(true);
  const [playingForest, setPlayingForest] = useState(false);
  const [zoneSummaryMap, setZoneSummaryMap] = useState<Record<string, ForestZonePairSummary> | null>(null);

  const isTerrain3D = useAppStore((s) => s.isTerrain3D);
  const setIsTerrain3D = useAppStore((s) => s.setIsTerrain3D);
  const terrainExaggeration = useAppStore((s) => s.terrainExaggeration);
  const setTerrainExaggeration = useAppStore((s) => s.setTerrainExaggeration);
  const showHillshade = useAppStore((s) => s.showHillshade);
  const setShowHillshade = useAppStore((s) => s.setShowHillshade);
  const showContours = useAppStore((s) => s.showContours);
  const setShowContours = useAppStore((s) => s.setShowContours);
  const baseMapKind = useAppStore((s) => s.baseMapKind);
  const setBaseMapKind = useAppStore((s) => s.setBaseMapKind);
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
    fetch(apiUrl('/api/forest/zones/summary'), { signal: controller.signal })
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
    if (!playingForest || activeRasterLayer !== 'forest' || forestCompareMode === 'pair' || sliderMin >= sliderMax) return;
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
      className="absolute bottom-8 right-3 sm:right-4 z-20 w-[290px] sm:w-[310px] bg-white/95 backdrop-blur-sm border border-[#d8e4e0] rounded-xl shadow-lg text-xs text-[#0f241f] overflow-hidden"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-2.5 flex items-center justify-between bg-[#edf4f2]/80 border-b border-[#d8e4e0] font-semibold text-[#0f241f] hover:bg-[#edf4f2]"
      >
        <span className="flex items-center gap-2">
          <Mountain className="w-4 h-4 text-[#0f766e]" />
          Mô hình 3D &amp; Lớp phủ Raster
        </span>
        {expanded ? <ChevronDown className="w-4 h-4 text-[#475e58]" /> : <ChevronUp className="w-4 h-4 text-[#475e58]" />}
      </button>

      {expanded && (
        <div className="p-3 space-y-3 max-h-[65vh] overflow-y-auto">
          {/* Nền bản đồ & Hillshade */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex bg-[#edf4f2] p-0.5 rounded-lg border border-[#d8e4e0]">
              <button
                type="button"
                onClick={() => setBaseMapKind('street')}
                className={`px-2 py-1 rounded-md font-medium transition-colors ${
                  baseMapKind === 'street' ? 'bg-white text-[#0f766e] shadow-xs' : 'text-[#475e58]'
                }`}
              >
                Bản đồ
              </button>
              <button
                type="button"
                onClick={() => setBaseMapKind('satellite')}
                className={`px-2 py-1 rounded-md font-medium transition-colors ${
                  baseMapKind === 'satellite' ? 'bg-white text-[#0f766e] shadow-xs' : 'text-[#475e58]'
                }`}
              >
                Vệ tinh
              </button>
              <button
                type="button"
                disabled={!HAS_MAP4D_KEY}
                title={HAS_MAP4D_KEY ? 'Bản đồ nền Map4D Việt Nam' : 'Chưa cấu hình VITE_MAP4D_API_KEY trong map/.env'}
                onClick={() => setBaseMapKind('map4d')}
                className={`px-2 py-1 rounded-md font-medium transition-colors disabled:opacity-40 ${
                  baseMapKind === 'map4d' ? 'bg-white text-[#0f766e] shadow-xs' : 'text-[#475e58]'
                }`}
              >
                Map4D
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowHillshade(!showHillshade)}
              className={`px-2.5 py-1 rounded-lg border font-medium flex items-center gap-1 transition-colors ${
                showHillshade
                  ? 'bg-[#0f766e]/10 border-[#0f766e]/40 text-[#0f766e]'
                  : 'bg-[#f4f8f7] border-[#d8e4e0] text-[#475e58]'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Đổ bóng
            </button>
          </div>

          <button
            type="button"
            aria-pressed={showContours}
            onClick={() => setShowContours(!showContours)}
            className={`w-full px-2.5 py-1.5 rounded-lg border font-medium flex items-center justify-between transition-colors ${
              showContours
                ? 'bg-amber-50 border-amber-400 text-amber-900'
                : 'bg-[#f4f8f7] border-[#d8e4e0] text-[#475e58] hover:bg-[#edf4f2]'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <Waves className="w-3.5 h-3.5" />
              Đường đồng mức (40 m / 200 m)
            </span>
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${showContours ? 'bg-amber-600 text-white' : 'bg-[#d8e4e0] text-[#475e58]'}`}>
              {showContours ? 'Bật' : 'Tắt'}
            </span>
          </button>

          {/* Điều khiển khối 3D DEM */}
          <div className="rounded-lg bg-[#f4f8f7] border border-[#d8e4e0] p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium">Địa hình nổi 3D (DEM 15 m)</span>
              <button
                type="button"
                onClick={() => setIsTerrain3D(!isTerrain3D)}
                className={`px-2 py-0.5 rounded font-semibold ${
                  isTerrain3D ? 'bg-[#0f766e] text-white' : 'bg-[#d8e4e0] text-[#475e58]'
                }`}
              >
                {isTerrain3D ? 'Bật' : 'Tắt'}
              </button>
            </div>

            {isTerrain3D && (
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#475e58]">
                  <span>Độ phóng đại cao độ</span>
                  <span className="font-semibold text-[#0f766e]">{terrainExaggeration.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={3.0}
                  step={0.1}
                  value={terrainExaggeration}
                  onChange={(e) => setTerrainExaggeration(Number(e.target.value))}
                  className="w-full accent-[#0f766e]"
                />
              </label>
            )}
          </div>

          {/* Chọn lớp phủ Raster */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#475e58]">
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
                        ? 'bg-[#0f766e] text-white border-[#0f766e]'
                        : 'bg-white text-[#0f241f] border-[#d8e4e0] hover:bg-[#edf4f2]'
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
            <div className="rounded-lg bg-[#edf4f2]/70 border border-[#0f766e]/25 p-2.5 space-y-2">
              <div className="grid grid-cols-3 bg-white/80 p-0.5 rounded-md border border-[#d8e4e0] text-[10.5px]">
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
                        ? 'bg-[#0f766e] text-white'
                        : 'text-[#475e58] hover:text-[#0f241f]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {(forestCompareMode === 'pair' || forestCompareMode === 'cumulative') && (
                <>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <label className="flex flex-col gap-0.5 text-[#475e58]">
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
                        className="h-7 px-1.5 rounded border border-[#d8e4e0] bg-white text-[#0f241f] font-medium"
                      >
                        {FOREST_YEARS.slice(0, -1).map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-0.5 text-[#475e58]">
                      Đến năm
                      <select
                        value={forestYearTo}
                        onChange={(e) => {
                          setPlayingForest(false);
                          const nextTo = Number(e.target.value);
                          setForestYearRange(Math.min(forestYearFrom, nextTo - 1), nextTo);
                        }}
                        className="h-7 px-1.5 rounded border border-[#d8e4e0] bg-white text-[#0f241f] font-medium"
                      >
                        {FOREST_YEARS.slice(1).map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Bộ lọc riêng: Tất cả / Chỉ mất rừng / Chỉ bổ sung */}
                  <div className="grid grid-cols-3 bg-white/80 p-0.5 rounded-md border border-[#d8e4e0] text-[10.5px]">
                    {(
                      [
                        ['all', 'Tất cả'],
                        ['loss', 'Mất rừng'],
                        ['gain', 'Bổ sung']
                      ] as [ForestChangeFilter, string][]
                    ).map(([filterId, label]) => (
                      <button
                        key={filterId}
                        type="button"
                        onClick={() => setForestChangeFilter(filterId)}
                        className={`py-1 px-1 rounded font-medium transition-colors ${
                          forestChangeFilter === filterId
                            ? filterId === 'loss'
                              ? 'bg-red-600 text-white'
                              : filterId === 'gain'
                                ? 'bg-cyan-600 text-white'
                                : 'bg-[#0f766e] text-white'
                            : 'text-[#475e58] hover:text-[#0f241f]'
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
                    <span className="font-semibold text-[#0f766e]">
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
                      className="px-2 py-1 rounded bg-white border border-[#d8e4e0] text-[#0f766e] font-medium flex items-center gap-1 hover:bg-[#f4f8f7] disabled:opacity-45"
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
                    className="w-full accent-[#0f766e]"
                  />
                  <div className="flex justify-between text-[10px] text-[#475e58]">
                    {FOREST_YEARS.filter((y) => y >= sliderMin && y <= sliderMax).map((y) => (
                      <button
                        key={y}
                        type="button"
                        onClick={() => {
                          setPlayingForest(false);
                          setActiveForestYear(y);
                        }}
                        className={y === activeForestYear ? 'font-bold text-[#0f766e]' : 'hover:text-[#0f241f]'}
                      >
                        {String(y).slice(2)}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#0f766e] pt-0.5">
                  <span>Đang đối chiếu:</span>
                  <span>{comparePair.from} → {comparePair.to}</span>
                </div>
              )}

              {forestCompareMode === 'cumulative' && isBaselineFrame && (
                <p className="pt-1 border-t border-[#d8e4e0] text-[10.5px] text-[#475e58]">
                  Đang hiện lớp phủ chuẩn năm <strong className="text-[#0f766e]">{comparePair.from}</strong>. Kéo thanh năm hoặc bấm <strong>Chạy</strong> để xem biến đổi tích lũy.
                </p>
              )}

              {activeSummary && (
                <div className="pt-1 border-t border-[#d8e4e0] space-y-1 text-[11px]">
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
                      <p className="text-[10px] text-red-700 font-medium">
                        {forestCompareMode === 'cumulative' ? 'Mất tích lũy' : 'Mất rừng'}
                      </p>
                      <p className="font-bold text-red-700">
                        {activeSummary.total_loss_ha.toLocaleString('vi-VN')} ha
                      </p>
                      <p className="text-[10px] text-red-600/80">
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
                      <p className="text-[10px] text-cyan-700 font-medium">
                        {forestCompareMode === 'cumulative' ? 'Bổ sung tích lũy' : 'Bổ sung'}
                      </p>
                      <p className="font-bold text-cyan-700">
                        {activeSummary.total_gain_ha.toLocaleString('vi-VN')} ha
                      </p>
                      <p className="text-[10px] text-cyan-600/80">
                        {activeSummary.zones_gain_count.toLocaleString('vi-VN')} khoảnh ≥0,5 ha
                      </p>
                    </button>
                  </div>
                  <p className="text-[10px] text-[#475e58]">
                    Nhấn vào bất kỳ vùng mất rừng hoặc bổ sung nào trên bản đồ để đo diện tích.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Độ mờ & Chú giải */}
          {activeRasterLayer !== 'none' && (
            <>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#475e58]">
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
                  className="w-full accent-[#0f766e]"
                />
              </label>

              {activeLegend && (
                <div className="rounded-lg bg-[#f4f8f7] border border-[#d8e4e0] p-2 space-y-1.5">
                  <p className="text-[11px] font-semibold text-[#0f241f]">{activeLegend.title}</p>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                    {activeLegend.items.map((item) => (
                      <div key={item.label} className="flex items-center gap-1.5 text-[11px] text-[#475e58]">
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
