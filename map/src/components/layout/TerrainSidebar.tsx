import React, { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl } from '../../services/api';
import type { DistBin, TerrainStatRow } from '../../types/domain';
import { CommuneSearch } from '../ui/CommuneSearch';
import { X, AlertCircle } from 'lucide-react';

const ELEV_BINS: { key: string; label: string; color: string }[] = [
  { key: '<50', label: '< 50 m', color: '#3b9d6f' },
  { key: '50-150', label: '50–150 m', color: '#78c679' },
  { key: '150-300', label: '150–300 m', color: '#d9f0a3' },
  { key: '300-500', label: '300–500 m', color: '#fee08b' },
  { key: '500-800', label: '500–800 m', color: '#fdae61' },
  { key: '800-1100', label: '800–1100 m', color: '#f46d43' },
  { key: '>=1100', label: '≥ 1100 m', color: '#a50026' }
];

const SLOPE_BINS: { key: string; label: string; color: string }[] = [
  { key: '<5', label: '< 5° (Bằng)', color: '#22c55e' },
  { key: '5-15', label: '5–15° (Nhẹ)', color: '#eab308' },
  { key: '15-25', label: '15–25° (TB)', color: '#f97316' },
  { key: '25-35', label: '25–35° (Mạnh)', color: '#ef4444' },
  { key: '>=35', label: '≥ 35° (Rất dốc)', color: '#9333ea' }
];

const ASPECT_DIRS: { key: string; label: string }[] = [
  { key: 'B', label: 'Bắc' },
  { key: 'DB', label: 'Đông Bắc' },
  { key: 'D', label: 'Đông' },
  { key: 'DN', label: 'Đông Nam' },
  { key: 'N', label: 'Nam' },
  { key: 'TN', label: 'Tây Nam' },
  { key: 'T', label: 'Tây' },
  { key: 'TB', label: 'Tây Bắc' }
];

function fmtNum(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toLocaleString('vi-VN', { maximumFractionDigits: digits });
}

function sumDist(
  rows: TerrainStatRow[],
  field: 'phan_bo_dai_cao' | 'phan_bo_do_doc' | 'phan_bo_huong_suon'
): Record<string, DistBin> {
  const haMap: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    const src = r[field];
    if (!src) continue;
    for (const [k, v] of Object.entries(src)) {
      const ha = Number(v?.ha || 0);
      haMap[k] = (haMap[k] || 0) + ha;
      total += ha;
    }
  }
  const out: Record<string, DistBin> = {};
  for (const [k, ha] of Object.entries(haMap)) {
    out[k] = { ha, pct: total > 0 ? (ha / total) * 100 : 0 };
  }
  return out;
}

/**
 * Biểu đồ thanh ngang phân bố 8 hướng sườn địa hình, làm nổi bật hướng chủ đạo kèm giải thích ngắn.
 */
const AspectBars: React.FC<{ dist: Record<string, DistBin> }> = ({ dist }) => {
  let topDir = ASPECT_DIRS[0];
  let maxPct = 0;
  for (const d of ASPECT_DIRS) {
    const pct = dist[d.key]?.pct || 0;
    if (pct > maxPct) {
      maxPct = pct;
      topDir = d;
    }
  }
  const scaleMax = Math.max(maxPct, 15);
  const flatEntry = dist.Phang;

  return (
    <div className="space-y-2">
      <div className="space-y-0.5">
        <p className="text-[11px] text-slate-900">
          Hướng chủ đạo:{' '}
          <strong className="text-sky-700">
            {maxPct > 0 ? `${topDir.label} (${fmtNum(maxPct, 1)}%)` : '—'}
          </strong>
        </p>
        <p className="text-[11px] text-slate-700 leading-snug">
          Hướng mặt dốc địa hình quay về (ảnh hưởng nắng, ẩm và thoát nước).
        </p>
      </div>

      <div className="space-y-1.5">
        {ASPECT_DIRS.map((d) => {
          const entry = dist[d.key];
          const ha = entry?.ha || 0;
          const pct = entry?.pct || 0;
          const isTop = maxPct > 0 && d.key === topDir.key;
          return (
            <div key={d.key} className="space-y-0.5">
              <div className="flex justify-between text-[11px] text-slate-700">
                <span className={isTop ? 'font-semibold text-sky-700' : 'font-medium text-slate-900'}>
                  {d.label}
                </span>
                <span className={`tabular-nums ${isTop ? 'font-semibold text-sky-700' : ''}`}>
                  {fmtNum(ha, 0)} ha ({fmtNum(pct, 1)}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width] duration-200"
                  style={{
                    width: `${Math.min(100, (pct / scaleMax) * 100)}%`,
                    backgroundColor: isTop ? '#0284c7' : '#7dd3fc'
                  }}
                />
              </div>
            </div>
          );
        })}

        {flatEntry && flatEntry.pct > 0 && (
          <div className="pt-1 border-t border-slate-100 flex justify-between text-[11px] text-slate-700">
            <span className="font-medium text-slate-900">Bằng phẳng</span>
            <span className="tabular-nums">{fmtNum(flatEntry.ha, 0)} ha ({fmtNum(flatEntry.pct, 1)}%)</span>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * Sidebar phân hệ Phân tích Địa hình DEM, Độ dốc (Slope) và Mặt cắt địa hình.
 */
export const TerrainSidebar: React.FC = () => {
  const communes = useAppStore((state) => state.communes);
  const selectedCommuneId = useAppStore((state) => state.selectedCommuneId);
  const setSelectedCommuneId = useAppStore((state) => state.setSelectedCommuneId);
  const setActiveRasterLayer = useAppStore((state) => state.setActiveRasterLayer);

  const [rows, setRows] = useState<TerrainStatRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingMsg, setPendingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [distTab, setDistTab] = useState<'elev' | 'slope' | 'aspect'>('elev');

  useEffect(() => {
    const controller = new AbortController();
    fetch(apiUrl('/api/terrain/stats'), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { ready?: boolean; message?: string; data?: TerrainStatRow[] };
      })
      .then((payload) => {
        if (!payload.ready) {
          setPendingMsg(payload.message || 'Chưa có dữ liệu địa hình cấp xã.');
          setRows([]);
        } else {
          setPendingMsg(null);
          setRows(Array.isArray(payload.data) ? payload.data : []);
        }
        setErrorMsg(null);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg('Không tải được thống kê địa hình.');
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const selectedCommune = communes.find((c) => c.ma_xa === selectedCommuneId) || null;

  const stats = useMemo(() => {
    if (rows.length === 0) return null;
    const target = selectedCommuneId ? rows.filter((r) => r.ma_xa === selectedCommuneId) : rows;
    if (target.length === 0) return null;

    let minElev = Infinity;
    let maxElev = -Infinity;
    let elevWeighted = 0;
    let slopeWeighted = 0;
    let pct15Weighted = 0;
    let pct25Weighted = 0;
    let totalW = 0;

    for (const r of target) {
      const w = Number(r.dt_tinh_ha || r.dien_tich_km2 * 100 || 0);
      if (r.do_cao_min !== null && r.do_cao_min < minElev) minElev = r.do_cao_min;
      if (r.do_cao_max !== null && r.do_cao_max > maxElev) maxElev = r.do_cao_max;
      if (w > 0) {
        elevWeighted += Number(r.do_cao_tb || 0) * w;
        slopeWeighted += Number(r.do_doc_tb || 0) * w;
        pct15Weighted += Number(r.pct_doc_15 || 0) * w;
        pct25Weighted += Number(r.pct_doc_cao || 0) * w;
        totalW += w;
      }
    }

    const topSteep = !selectedCommuneId
      ? [...rows]
          .filter((r) => r.pct_doc_cao !== null)
          .sort((a, b) => (b.pct_doc_cao || 0) - (a.pct_doc_cao || 0))
          .slice(0, 5)
      : [];

    return {
      minElev: Number.isFinite(minElev) ? minElev : null,
      maxElev: Number.isFinite(maxElev) ? maxElev : null,
      avgElev: totalW > 0 ? elevWeighted / totalW : null,
      avgSlope: totalW > 0 ? slopeWeighted / totalW : null,
      pct15: totalW > 0 ? pct15Weighted / totalW : null,
      pct25: totalW > 0 ? pct25Weighted / totalW : null,
      elevDist: sumDist(target, 'phan_bo_dai_cao'),
      slopeDist: sumDist(target, 'phan_bo_do_doc'),
      aspectDist: sumDist(target, 'phan_bo_huong_suon'),
      topSteep
    };
  }, [rows, selectedCommuneId]);

  const activeBins = distTab === 'elev' ? ELEV_BINS : SLOPE_BINS;
  const distSource = stats ? (distTab === 'elev' ? stats.elevDist : stats.slopeDist) : {};

  return (
    <aside className="w-full max-h-full bg-transparent flex flex-col overflow-y-auto p-3 gap-2.5 [&>*]:shrink-0">
      <CommuneSearch />

      {selectedCommune && (
        <div className="rounded-xl border border-emerald-700/25 bg-white shadow-xs overflow-hidden text-xs">
          <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-700" />
              Xã đang chọn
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
          <div className="px-3 py-2">
            <p className="text-sm font-semibold text-slate-900">{selectedCommune.ten_xa}</p>
          </div>
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          Đang tải chỉ số địa hình…
        </div>
      )}

      {!loading && (errorMsg || pendingMsg) && (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3 flex items-start gap-2 text-xs text-slate-700">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{errorMsg || pendingMsg}</span>
        </div>
      )}

      {!loading && stats && (
        <>
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
              <p className="text-[11px] text-slate-700">Biên độ cao độ</p>
              <p className="text-xs font-semibold text-slate-900 tabular-nums mt-0.5">
                {fmtNum(stats.minElev, 0)} – {fmtNum(stats.maxElev, 0)} m
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
              <p className="text-[11px] text-slate-700">Độ cao TB</p>
              <p className="text-sm font-semibold text-emerald-700 tabular-nums mt-0.5">
                {fmtNum(stats.avgElev, 1)} m
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
              <p className="text-[11px] text-slate-700">Độ dốc TB</p>
              <p className="text-sm font-semibold text-sky-700 tabular-nums mt-0.5">
                {fmtNum(stats.avgSlope, 1)}°
              </p>
            </div>
            <div className="rounded-xl border border-red-200/80 bg-red-50/70 px-2.5 py-2">
              <p className="text-[11px] text-red-700">Tỷ lệ dốc cao</p>
              <p className="text-xs font-semibold text-red-700 tabular-nums mt-0.5">
                &gt;25°: {fmtNum(stats.pct25, 1)}%
              </p>
              <p className="text-[11px] text-red-700/80 tabular-nums leading-tight">
                &gt;15°: {fmtNum(stats.pct15, 1)}%
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
            <div className="grid grid-cols-3 bg-slate-100 p-0.5 rounded-md border border-slate-200 text-[11px]">
              {(
                [
                  ['elev', 'Đai cao'],
                  ['slope', 'Độ dốc'],
                  ['aspect', 'Hướng sườn']
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setDistTab(tab);
                    if (tab === 'elev') setActiveRasterLayer('elevation_bands');
                    else if (tab === 'slope') setActiveRasterLayer('slope');
                  }}
                  className={`py-1 rounded font-medium transition-colors ${
                    distTab === tab ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {distTab === 'aspect' ? (
              <AspectBars dist={stats.aspectDist} />
            ) : (
              <div className="space-y-1">
                {activeBins.map((bin) => {
                  const entry = distSource[bin.key];
                  const ha = entry?.ha || 0;
                  const pct = entry?.pct || 0;
                  return (
                    <div key={bin.key} className="space-y-0.5">
                      <div className="flex justify-between text-[11px] leading-tight text-slate-700">
                        <span className="font-medium text-slate-900">{bin.label}</span>
                        <span className="tabular-nums">{fmtNum(ha, 0)} ha ({fmtNum(pct, 1)}%)</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-[width] duration-200"
                          style={{ width: `${Math.min(100, pct)}%`, backgroundColor: bin.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {stats.topSteep.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-900">
                Top 5 xã dốc cao (&gt;25°)
              </p>
              <div className="space-y-0.5">
                {stats.topSteep.map((item, idx) => (
                  <button
                    key={item.ma_xa}
                    type="button"
                    onClick={() => setSelectedCommuneId(item.ma_xa)}
                    className="w-full px-2 py-1 rounded-lg border border-transparent hover:border-slate-200 hover:bg-slate-50 text-left flex items-center justify-between gap-2 text-xs transition-colors"
                  >
                    <span className="truncate text-slate-900">
                      <span className="text-slate-600 mr-1 tabular-nums">{idx + 1}.</span>
                      {item.ten_xa}
                    </span>
                    <span className="text-red-600 font-semibold tabular-nums shrink-0">
                      {fmtNum(item.pct_doc_cao, 1)}%
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-600 leading-snug">
            Nguồn: <span className="font-mono">dia_hinh</span> (DEM/Slope/Aspect 15 m, hiệu chỉnh cos²lat).
          </p>
        </>
      )}
    </aside>
  );
};
