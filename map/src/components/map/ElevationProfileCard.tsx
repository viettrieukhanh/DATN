import React, { useEffect, useId, useMemo, useState } from 'react';
import { Activity, ChevronDown, MapPin, X } from 'lucide-react';
import { apiUrl } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import {
  resolveForestComparePair,
  type ElevationProfileExtremes,
  type ElevationProfileResult,
  type ElevationProfileSample,
  type ForestProfileStatus
} from '../../types/domain';
import type { LngLat } from '../../utils/lineGeometry';

interface ElevationProfileCardProps {
  points: LngLat[];
  onHoverSample: (sample: ElevationProfileSample | null) => void;
  onSelectSample: (sample: ElevationProfileSample) => void;
  onExtremesChange: (extremes: ElevationProfileExtremes | null) => void;
  onClose: () => void;
}

const FOREST_STATUS_META: Record<ForestProfileStatus, { label: string; color: string; pill: string }> = {
  stable: { label: 'Rừng ổn định', color: '#15803d', pill: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
  loss: { label: 'Mất rừng', color: '#ef4444', pill: 'bg-red-50 border-red-200 text-red-700' },
  gain: { label: 'Bổ sung rừng', color: '#06b6d4', pill: 'bg-cyan-50 border-cyan-200 text-cyan-800' },
  none: { label: 'Không rừng', color: '#94a3b8', pill: 'bg-slate-50 border-slate-200 text-slate-600' }
};

function fmtDist(m: number): string {
  return m >= 1000
    ? `${(m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
    : `${Math.round(m).toLocaleString('vi-VN')} m`;
}

function fmtElev(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return '—';
  return `${m.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m`;
}

/**
 * Khung ngang gọn phía dưới bản đồ hiển thị biểu đồ SVG mặt cắt địa hình dọc tuyến:
 * bắt chính xác vị trí chuột qua getScreenCTM(), nhấn để phóng tới điểm trên bản đồ,
 * đánh dấu đỉnh A/B/C..., cờ Cao nhất/Thấp nhất/Dốc nhất và dải màu phủ rừng.
 */
export const ElevationProfileCard: React.FC<ElevationProfileCardProps> = ({
  points,
  onHoverSample,
  onSelectSample,
  onExtremesChange,
  onClose
}) => {
  const gradId = useId().replace(/:/g, '');
  const [expanded, setExpanded] = useState(true);
  const [resultState, setResultState] = useState<{
    key: string;
    profile: ElevationProfileResult | null;
    errorMsg: string | null;
  }>({ key: '', profile: null, errorMsg: null });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const moduleMode = useAppStore((s) => s.moduleMode);
  const activeRasterLayer = useAppStore((s) => s.activeRasterLayer);
  const forestCompareMode = useAppStore((s) => s.forestCompareMode);
  const activeForestYear = useAppStore((s) => s.activeForestYear);
  const forestYearFrom = useAppStore((s) => s.forestYearFrom);
  const forestYearTo = useAppStore((s) => s.forestYearTo);

  const showForestOverlay = moduleMode === 'forest' || activeRasterLayer === 'forest';
  const forestPair = useMemo(() => {
    if (!showForestOverlay) return null;
    if (forestCompareMode === 'single') {
      return { from: Math.min(forestYearFrom, forestYearTo), to: Math.max(forestYearFrom, forestYearTo) };
    }
    return resolveForestComparePair(forestCompareMode, activeForestYear, forestYearFrom, forestYearTo);
  }, [showForestOverlay, forestCompareMode, activeForestYear, forestYearFrom, forestYearTo]);

  const requestKey = useMemo(() => {
    const coordKey = points.map((p) => `${p[0]},${p[1]}`).join(';');
    const fKey = forestPair ? `|f:${forestPair.from}-${forestPair.to}` : '';
    return `${coordKey}${fKey}`;
  }, [points, forestPair]);

  useEffect(() => {
    const controller = new AbortController();
    const payload = forestPair
      ? { coordinates: points, from: forestPair.from, to: forestPair.to }
      : { coordinates: points };

    fetch(apiUrl('/api/terrain/profile'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as ElevationProfileResult & { error?: string };
        if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
        return body;
      })
      .then((data) => {
        setResultState({ key: requestKey, profile: data, errorMsg: null });
        onExtremesChange(data.ready && data.inside ? (data.extremes ?? null) : null);
        setHoverIdx(null);
        onHoverSample(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        onExtremesChange(null);
        setResultState({
          key: requestKey,
          profile: null,
          errorMsg: err instanceof Error ? err.message : 'Không tính được mặt cắt địa hình.'
        });
      });

    return () => controller.abort();
  }, [points, forestPair, requestKey, onHoverSample, onExtremesChange]);

  useEffect(() => {
    return () => {
      onHoverSample(null);
      onExtremesChange(null);
    };
  }, [onHoverSample, onExtremesChange]);

  const loading = resultState.key !== requestKey;
  const profile = resultState.profile;
  const errorMsg = resultState.errorMsg;
  const forestSummary = showForestOverlay ? (profile?.forest_summary ?? null) : null;
  const hasForestStrip = Boolean(forestSummary);
  const communesCrossed = profile?.communes_crossed ?? [];

  // Tỷ lệ gọn 640×142 (156 có dải rừng) đặt sát đáy giữa; chừa khoảng đầu để nhãn điểm không đè đường biểu đồ
  const w = 640;
  const stripH = hasForestStrip ? 10 : 0;
  const stripGap = hasForestStrip ? 5 : 0;
  const padL = 48;
  const padR = 16;
  const padT = 30;
  const padB = 20 + stripH + stripGap;
  const h = hasForestStrip ? 158 : 143;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const chart = useMemo(() => {
    if (!profile || !profile.inside || profile.samples.length === 0) return null;
    const minVal = profile.min_elevation_m ?? 0;
    const maxVal = profile.max_elevation_m ?? 100;
    const span = Math.max(maxVal - minVal, 12);
    const yMin = Math.max(0, minVal - span * 0.22);
    const yMax = maxVal + span * 0.36;
    const totalD = Math.max(profile.total_distance_m, 1);

    const xAt = (dist: number) => padL + (dist / totalD) * plotW;
    const yAt = (elev: number) => padT + (1 - (elev - yMin) / (yMax - yMin)) * plotH;

    const lineSegs: string[] = [];
    const areaSegs: string[] = [];
    const colorLineSegs: { x1: number; y1: number; x2: number; y2: number; color: string }[] = [];
    let curPts: { x: number; y: number }[] = [];

    const flush = () => {
      if (curPts.length < 2) {
        curPts = [];
        return;
      }
      const line = curPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      lineSegs.push(line);
      const baseY = (padT + plotH).toFixed(1);
      areaSegs.push(`${line} L${curPts[curPts.length - 1].x.toFixed(1)},${baseY} L${curPts[0].x.toFixed(1)},${baseY} Z`);
      curPts = [];
    };

    const samples = profile.samples;
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      if (s.elevation_m === null) {
        flush();
        continue;
      }
      const pt = { x: xAt(s.distance_m), y: yAt(s.elevation_m) };
      curPts.push(pt);
      if (hasForestStrip && i > 0) {
        const prev = samples[i - 1];
        if (prev.elevation_m !== null) {
          const st = s.forest_status || prev.forest_status || 'none';
          colorLineSegs.push({
            x1: xAt(prev.distance_m),
            y1: yAt(prev.elevation_m),
            x2: pt.x,
            y2: pt.y,
            color: FOREST_STATUS_META[st].color
          });
        }
      }
    }
    flush();

    const stripRuns: { x: number; width: number; color: string; status: ForestProfileStatus }[] = [];
    if (hasForestStrip && samples.length > 0) {
      const n = samples.length;
      for (let i = 0; i < n; i += 1) {
        const st = samples[i].forest_status;
        if (!st) continue;
        const x1 = i === 0 ? padL : xAt((samples[i - 1].distance_m + samples[i].distance_m) / 2);
        const x2 = i === n - 1 ? padL + plotW : xAt((samples[i].distance_m + samples[i + 1].distance_m) / 2);
        const color = FOREST_STATUS_META[st].color;
        const last = stripRuns[stripRuns.length - 1];
        if (last && last.status === st && Math.abs(last.x + last.width - x1) < 0.5) {
          last.width = x2 - last.x;
        } else {
          stripRuns.push({ x: x1, width: Math.max(1, x2 - x1), color, status: st });
        }
      }
    }

    // Đặt nhãn cực trị có đường dẫn nhỏ & tách va chạm để không bao giờ đè lên đường biểu đồ hay chồng chữ
    const flags: {
      key: string;
      x: number;
      y: number;
      labelY: number;
      text: string;
      color: string;
      anchor: 'start' | 'middle' | 'end';
      isBelow: boolean;
    }[] = [];
    const ext = profile.extremes;
    const pickAnchor = (x: number): 'start' | 'middle' | 'end' =>
      x < padL + 52 ? 'start' : x > w - padR - 52 ? 'end' : 'middle';

    // Tính vị trí an toàn phía trên đường biểu đồ (lấy cao nhất trong lân cận ±40px)
    const maxCurveAbove = (cx: number) => {
      let minScreenY = Infinity;
      for (const s of samples) {
        if (s.elevation_m === null) continue;
        const sx = xAt(s.distance_m);
        if (Math.abs(sx - cx) <= 40) {
          const sy = yAt(s.elevation_m);
          if (sy < minScreenY) minScreenY = sy;
        }
      }
      return Number.isFinite(minScreenY) ? minScreenY : padT + plotH / 2;
    };

    const rawFlags: {
      key: string;
      x: number;
      y: number;
      text: string;
      color: string;
      isBelow: boolean;
    }[] = [];

    if (ext?.max && ext.max.elevation_m !== null) {
      rawFlags.push({
        key: 'max',
        x: xAt(ext.max.distance_m),
        y: yAt(ext.max.elevation_m),
        text: `▲ ${fmtElev(ext.max.elevation_m)}`,
        color: '#dc2626',
        isBelow: false
      });
    }
    if (ext?.steepest && ext.steepest.elevation_m !== null && ext.steepest.slope_deg !== null) {
      rawFlags.push({
        key: 'steep',
        x: xAt(ext.steepest.distance_m),
        y: yAt(ext.steepest.elevation_m),
        text: `◿ ${ext.steepest.slope_deg.toLocaleString('vi-VN')}°`,
        color: '#7c3aed',
        isBelow: false
      });
    }
    if (ext?.min && ext.min.elevation_m !== null) {
      const mx = xAt(ext.min.distance_m);
      const my = yAt(ext.min.elevation_m);
      rawFlags.push({
        key: 'min',
        x: mx,
        y: my,
        text: `▼ ${fmtElev(ext.min.elevation_m)}`,
        color: '#059669',
        // Ưu tiên đặt dưới đáy thung lũng nếu đủ chỗ trên trục X
        isBelow: padT + plotH - my >= 18
      });
    }

    rawFlags.sort((a, b) => a.x - b.x);
    for (const rf of rawFlags) {
      let labelY: number;
      if (rf.isBelow) {
        labelY = Math.min(padT + plotH - 4, rf.y + 15);
      } else {
        labelY = Math.max(padT + 8, maxCurveAbove(rf.x) - 9);
        for (const prev of flags) {
          if (!prev.isBelow && Math.abs(prev.x - rf.x) < 76 && Math.abs(prev.labelY - labelY) < 13) {
            labelY = Math.max(padT + 8, prev.labelY - 13);
            if (Math.abs(prev.labelY - labelY) < 11) {
              labelY = Math.min(padT + plotH - 4, prev.labelY + 13);
            }
          }
        }
      }
      flags.push({
        ...rf,
        labelY,
        anchor: pickAnchor(rf.x)
      });
    }

    return { yMin, yMax, totalD, xAt, yAt, lineSegs, areaSegs, colorLineSegs, stripRuns, flags };
  }, [profile, plotH, plotW, hasForestStrip]);

  if (points.length < 2) return null;

  const hoveredSample = hoverIdx !== null && profile ? profile.samples[hoverIdx] || null : null;
  const isDiffYears = forestSummary ? forestSummary.from < forestSummary.to : false;
  const vertices = profile?.vertices ?? [];

  // Quy đổi chính xác vị trí chuột sang hệ tọa độ viewBox (không lệch khi SVG co giãn hoặc letterbox)
  const getSampleIndexAtEvent = (e: React.MouseEvent<SVGSVGElement>): number | null => {
    if (!chart || !profile || profile.samples.length === 0) return null;
    const svg = e.currentTarget;
    const ctm = svg.getScreenCTM();
    let localX: number;
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      localX = pt.matrixTransform(ctm.inverse()).x;
    } else {
      const rect = svg.getBoundingClientRect();
      localX = ((e.clientX - rect.left) / rect.width) * w;
    }
    const targetDist = Math.max(0, Math.min(chart.totalD, ((localX - padL) / plotW) * chart.totalD));
    const samples = profile.samples;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < samples.length; i += 1) {
      const diff = Math.abs(samples[i].distance_m - targetDist);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handleSvgMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const idx = getSampleIndexAtEvent(e);
    if (idx === null || !profile) return;
    if (idx !== hoverIdx) {
      setHoverIdx(idx);
      const sample = profile.samples[idx] || null;
      onHoverSample(sample && sample.elevation_m !== null ? sample : null);
    }
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation();
    const idx = getSampleIndexAtEvent(e);
    if (idx === null || !profile) return;
    const sample = profile.samples[idx];
    if (sample && sample.elevation_m !== null) {
      setHoverIdx(idx);
      onHoverSample(sample);
      onSelectSample(sample);
    }
  };

  const handleSvgLeave = () => {
    setHoverIdx(null);
    onHoverSample(null);
  };

  const jumpToExtreme = (idx: number | undefined) => {
    if (idx === undefined || !profile) return;
    const sample = profile.samples[idx];
    if (!sample) return;
    setHoverIdx(idx);
    onHoverSample(sample);
    onSelectSample(sample);
  };

  return (
    <div
      className="ui-slide-up pointer-events-auto absolute bottom-0 left-1/2 -translate-x-1/2 w-[min(680px,calc(100%-1.5rem))] z-30 bg-white border border-b-0 border-[#e6ebf1] rounded-t-xl shadow-[0_-4px_16px_rgba(15,23,42,0.1)] overflow-hidden text-xs text-[#1e293b]"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      {/* Thanh tiêu đề gọn */}
      <div className="px-3 py-1.5 bg-[#f1f5f9]/95 border-b border-[#e6ebf1] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Activity className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span className="font-semibold text-[12px] shrink-0">
            {showForestOverlay ? 'Mặt cắt địa hình & phủ rừng' : 'Mặt cắt địa hình'}
          </span>
          {loading && profile ? (
            <span className="text-[11px] text-amber-700 font-medium shrink-0">· Đang cập nhật…</span>
          ) : profile ? (
            <span className="text-[11px] text-[#334155] tabular-nums shrink-0">
              · {fmtDist(profile.total_distance_m)}
              {forestSummary ? ` (${forestSummary.from}${isDiffYears ? `→${forestSummary.to}` : ''})` : ''}
            </span>
          ) : null}
          {communesCrossed.length > 0 && (
            <span
              className="hidden sm:inline-flex items-center gap-0.5 text-[11px] text-[#334155] truncate max-w-[270px]"
              title={communesCrossed.join(' → ')}
            >
              <MapPin className="w-3 h-3 text-[#059669] shrink-0" />
              <span className="truncate">{communesCrossed.join(' → ')}</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'Thu gọn biểu đồ' : 'Mở rộng biểu đồ'}
            className="h-6 px-1.5 rounded hover:bg-[#e2e8f0] text-[#334155] hover:text-[#1e293b] inline-flex items-center gap-0.5 text-[11px] font-medium"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ease-out ${expanded ? '' : 'rotate-180'}`}
            />
            <span className="hidden sm:inline">{expanded ? 'Thu gọn' : 'Mở'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Đóng mặt cắt"
            className="h-6 w-6 rounded hover:bg-[#e2e8f0] text-[#334155] hover:text-[#1e293b] inline-flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="px-3 py-2 space-y-1.5">
          {loading && !profile && (
            <p className="text-[#334155] py-3 text-center text-[11px]">Đang lấy mẫu độ cao, xã/phường và lớp phủ rừng…</p>
          )}
          {errorMsg && (
            <p className="text-red-600 py-2.5 text-center text-[11px]">{errorMsg}</p>
          )}
          {!errorMsg && profile && (!profile.ready || !profile.inside) && (
            <p className="text-[#334155] py-2.5 text-center text-[11px]">
              {profile.message || 'Tuyến vẽ nằm ngoài phạm vi DEM tỉnh Thái Nguyên.'}
            </p>
          )}

          {!errorMsg && profile && profile.ready && profile.inside && chart && (
            <>
              {/* Hàng chỉ số gọn (bấm vào Thấp nhất / Cao nhất / Dốc max để zoom tới điểm đó) */}
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => jumpToExtreme(profile.extremes?.min?.sample_index)}
                    title="Nhấn để phóng tới điểm thấp nhất trên bản đồ"
                    className="px-1.5 py-0.5 rounded bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 tabular-nums transition-colors"
                  >
                    ▼ Thấp: <strong>{fmtElev(profile.min_elevation_m)}</strong>
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToExtreme(profile.extremes?.max?.sample_index)}
                    title="Nhấn để phóng tới điểm cao nhất trên bản đồ"
                    className="px-1.5 py-0.5 rounded bg-red-50 hover:bg-red-100 border border-red-200 text-red-800 tabular-nums transition-colors"
                  >
                    ▲ Cao: <strong>{fmtElev(profile.max_elevation_m)}</strong>
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToExtreme(profile.extremes?.steepest?.sample_index)}
                    title="Nhấn để phóng tới vị trí dốc nhất trên bản đồ"
                    className="px-1.5 py-0.5 rounded bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-800 tabular-nums transition-colors"
                  >
                    ◿ Dốc max: <strong>{profile.max_slope_deg !== null ? `${profile.max_slope_deg.toLocaleString('vi-VN')}°` : '—'}</strong>
                  </button>
                </div>

                {forestSummary && (
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    {(
                      isDiffYears
                        ? ([
                            ['stable', forestSummary.stable_pct, forestSummary.stable_m, 'Ổn định'],
                            ['loss', forestSummary.loss_pct, forestSummary.loss_m, 'Mất'],
                            ['gain', forestSummary.gain_pct, forestSummary.gain_m, 'Tăng'],
                            ['none', forestSummary.none_pct, forestSummary.none_m, 'Không rừng']
                          ] as const)
                        : ([
                            ['stable', forestSummary.stable_pct, forestSummary.stable_m, 'Có rừng'],
                            ['none', forestSummary.none_pct, forestSummary.none_m, 'Không rừng']
                          ] as const)
                    ).map(([st, pct, meters, label]) => (
                      <span
                        key={st}
                        title={`${label}: ${fmtDist(meters)} (${pct.toLocaleString('vi-VN')}%)`}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-medium tabular-nums ${FOREST_STATUS_META[st].pill}`}
                      >
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: FOREST_STATUS_META[st].color }}
                        />
                        {label} {pct.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Thanh đọc thông tin cố định khi rê chuột */}
              <div className="min-h-[20px] px-2 py-0.5 rounded-md bg-[#f8fafc] border border-[#e6ebf1] flex flex-wrap items-center justify-between gap-x-2.5 text-[11px]">
                {hoveredSample && hoveredSample.elevation_m !== null ? (
                  <>
                    <div className="flex flex-wrap items-center gap-x-2.5 tabular-nums">
                      <span className="text-[#334155]">
                        A+: <strong className="text-[#1e293b]">{fmtDist(hoveredSample.distance_m)}</strong>
                      </span>
                      <span className="text-[#334155]">
                        Cao: <strong className="text-[#059669]">{fmtElev(hoveredSample.elevation_m)}</strong>
                      </span>
                      {hoveredSample.slope_deg !== null && (
                        <span className="text-[#334155]">
                          Dốc: <strong className="text-[#7c3aed]">{hoveredSample.slope_deg.toLocaleString('vi-VN')}°</strong>
                          {hoveredSample.slope_class && <span className="text-[#1e293b]"> ({hoveredSample.slope_class})</span>}
                        </span>
                      )}
                      {hasForestStrip && hoveredSample.forest_status && (
                        <span
                          className="font-semibold"
                          style={{ color: FOREST_STATUS_META[hoveredSample.forest_status].color }}
                        >
                          {!isDiffYears && hoveredSample.forest_status === 'stable'
                            ? 'Có rừng'
                            : FOREST_STATUS_META[hoveredSample.forest_status].label}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[#334155] tabular-nums">
                      {hoveredSample.commune_name && (
                        <span className="font-medium text-[#1e293b]">{hoveredSample.commune_name}</span>
                      )}
                      <span className="font-mono text-[11px]">
                        {hoveredSample.lat.toFixed(5)}, {hoveredSample.lng.toFixed(5)}
                      </span>
                    </div>
                  </>
                ) : (
                  <span className="text-[#334155]">
                    Rê chuột để dò điểm · Nhấn lên biểu đồ hoặc nhãn cực trị để phóng tới vị trí đó trên bản đồ.
                  </span>
                )}
              </div>

              {/* Biểu đồ SVG gọn, bắt chuột pixel-exact bằng getScreenCTM() */}
              <svg
                viewBox={`0 0 ${w} ${h}`}
                className="w-full h-auto block cursor-crosshair select-none"
                onMouseMove={handleSvgMove}
                onMouseLeave={handleSvgLeave}
                onClick={handleSvgClick}
              >
                <defs>
                  <linearGradient id={`prof-grad-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={hasForestStrip ? '#15803d' : '#059669'} stopOpacity={0.26} />
                    <stop offset="100%" stopColor={hasForestStrip ? '#15803d' : '#059669'} stopOpacity={0.04} />
                  </linearGradient>
                </defs>

                {/* Lưới ngang & nhãn trục cao độ */}
                {[0, 0.5, 1].map((t) => {
                  const y = padT + t * plotH;
                  const v = chart.yMax - t * (chart.yMax - chart.yMin);
                  return (
                    <g key={t}>
                      <line
                        x1={padL}
                        x2={w - padR}
                        y1={y}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeDasharray={t === 1 ? undefined : '3,3'}
                        strokeWidth={t === 1 ? 1 : 0.8}
                      />
                      <text x={padL - 6} y={y + 3.5} textAnchor="end" fontSize={10} fontWeight={500} fill="#475569">
                        {Math.round(v)} m
                      </text>
                    </g>
                  );
                })}

                {/* Vạch dọc & nhãn đỉnh A, B, C... */}
                {vertices.map((v) => {
                  const vx = chart.xAt(v.distance_m);
                  return (
                    <g key={v.label}>
                      <line
                        x1={vx}
                        x2={vx}
                        y1={padT}
                        y2={padT + plotH}
                        stroke="#94a3b8"
                        strokeWidth={0.8}
                        strokeDasharray="2.5,2.5"
                        opacity={0.75}
                      />
                      <circle cx={vx} cy={padT - 14} r={7.5} fill="#d97706" stroke="#ffffff" strokeWidth={1.3} />
                      <text x={vx} y={padT - 10.8} textAnchor="middle" fontSize={9} fontWeight={700} fill="#ffffff">
                        {v.label}
                      </text>
                    </g>
                  );
                })}

                {chart.areaSegs.map((d, i) => (
                  <path key={`a-${i}`} d={d} fill={`url(#prof-grad-${gradId})`} />
                ))}

                {hasForestStrip ? (
                  chart.colorLineSegs.map((seg, i) => (
                    <line
                      key={`c-${i}`}
                      x1={seg.x1}
                      y1={seg.y1}
                      x2={seg.x2}
                      y2={seg.y2}
                      stroke={seg.color}
                      strokeWidth={2.4}
                      strokeLinecap="round"
                    />
                  ))
                ) : (
                  chart.lineSegs.map((d, i) => (
                    <path key={`l-${i}`} d={d} fill="none" stroke="#059669" strokeWidth={2.1} strokeLinejoin="round" />
                  ))
                )}

                {chart.flags.map((f) => {
                  const textY = f.labelY;
                  const tickEndY = f.isBelow ? textY - 9 : textY + 3;
                  return (
                    <g key={f.key} pointerEvents="none">
                      {Math.abs(tickEndY - f.y) > 4 && (
                        <line
                          x1={f.x}
                          x2={f.x}
                          y1={f.y}
                          y2={tickEndY}
                          stroke={f.color}
                          strokeWidth={0.9}
                          strokeDasharray="2,2"
                          opacity={0.75}
                        />
                      )}
                      <circle cx={f.x} cy={f.y} r={3.6} fill={f.color} stroke="#ffffff" strokeWidth={1.4} />
                      <text
                        x={f.x}
                        y={textY}
                        textAnchor={f.anchor}
                        fontSize={9.5}
                        fontWeight={700}
                        fill={f.color}
                        stroke="#ffffff"
                        strokeWidth={3}
                        strokeLinejoin="round"
                        paintOrder="stroke"
                      >
                        {f.text}
                      </text>
                    </g>
                  );
                })}

                {hasForestStrip && (
                  <g>
                    {chart.stripRuns.map((run, i) => (
                      <rect
                        key={`s-${i}`}
                        x={run.x}
                        y={padT + plotH + stripGap}
                        width={run.width}
                        height={stripH}
                        fill={run.color}
                      />
                    ))}
                    <rect
                      x={padL}
                      y={padT + plotH + stripGap}
                      width={plotW}
                      height={stripH}
                      fill="none"
                      stroke="#cbd5e1"
                      strokeWidth={0.7}
                    />
                  </g>
                )}

                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const x = padL + t * plotW;
                  const d = t * chart.totalD;
                  return (
                    <text
                      key={t}
                      x={x}
                      y={h - 4}
                      textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'}
                      fontSize={10}
                      fontWeight={500}
                      fill="#475569"
                    >
                      {fmtDist(d)}
                    </text>
                  );
                })}

                {hoveredSample && hoveredSample.elevation_m !== null && (
                  <g pointerEvents="none">
                    <line
                      x1={chart.xAt(hoveredSample.distance_m)}
                      x2={chart.xAt(hoveredSample.distance_m)}
                      y1={padT}
                      y2={padT + plotH + stripGap + stripH}
                      stroke="#0f172a"
                      strokeWidth={1.1}
                      strokeDasharray="2.5,2"
                    />
                    <circle
                      cx={chart.xAt(hoveredSample.distance_m)}
                      cy={chart.yAt(hoveredSample.elevation_m)}
                      r={4.8}
                      fill={
                        hasForestStrip && hoveredSample.forest_status
                          ? FOREST_STATUS_META[hoveredSample.forest_status].color
                          : '#d97706'
                      }
                      stroke="#ffffff"
                      strokeWidth={1.8}
                    />
                  </g>
                )}

                {/* Vùng bắt chuột toàn khung vẽ (đảm bảo di mượt không đứt quãng) */}
                <rect x={padL} y={padT} width={plotW} height={plotH + stripGap + stripH} fill="transparent" />
              </svg>
            </>
          )}
        </div>
      )}
    </div>
  );
};
