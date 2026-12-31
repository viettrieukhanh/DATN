import type { ForestStatRow } from '../../types/domain';

export const ELEV_BINS: { key: string; label: string; color: string }[] = [
  { key: '<50', label: '< 50 m', color: '#3b9d6f' },
  { key: '50-150', label: '50–150 m', color: '#78c679' },
  { key: '150-300', label: '150–300 m', color: '#d9f0a3' },
  { key: '300-500', label: '300–500 m', color: '#fee08b' },
  { key: '500-800', label: '500–800 m', color: '#fdae61' },
  { key: '800-1100', label: '800–1100 m', color: '#f46d43' },
  { key: '>=1100', label: '≥ 1100 m', color: '#a50026' }
];

export const SLOPE_BINS: { key: string; label: string; color: string }[] = [
  { key: '<5', label: '< 5°', color: '#22c55e' },
  { key: '5-15', label: '5–15°', color: '#eab308' },
  { key: '15-25', label: '15–25°', color: '#f97316' },
  { key: '25-35', label: '25–35°', color: '#ef4444' },
  { key: '>=35', label: '≥ 35°', color: '#9333ea' }
];

export function fmtHa(val: number): string {
  return val.toLocaleString('vi-VN', { maximumFractionDigits: val >= 1000 ? 0 : 1 });
}

export function fmtPct(val: number): string {
  return `${val.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
}

export interface AggregatedForestStats {
  endYearActual: number;
  endForestHa: number;
  coverPct: number;
  cumLoss: number;
  cumGain: number;
  cumLossHighSlope: number;
  netHa: number;
  trend: { year: number; forestHa: number }[];
  changes: { year: number; lossHa: number; gainHa: number }[];
  elev: Record<string, number>;
  slope: Record<string, number>;
  topLoss: { ma_xa: string; ten_xa: string; lossHa: number; gainHa: number }[];
  topGain: { ma_xa: string; ten_xa: string; lossHa: number; gainHa: number }[];
}

/**
 * Gộp chuỗi thống kê lớp phủ rừng theo toàn tỉnh hoặc 1 xã trong khoảng [viewFrom, viewTo].
 */
export function aggregateForestStats(
  rows: ForestStatRow[],
  selectedCommuneId: string | null,
  viewFrom: number,
  viewTo: number,
  topLimit = 10
): AggregatedForestStats | null {
  if (rows.length === 0) return null;
  const filtered = selectedCommuneId ? rows.filter((r) => r.ma_xa === selectedCommuneId) : rows;
  if (filtered.length === 0) return null;

  const byYear = new Map<number, {
    forestHa: number;
    lossHa: number;
    gainHa: number;
    lossHighSlopeHa: number;
    areaHa: number;
    pctWeightedSum: number;
    elev: Record<string, number>;
    slope: Record<string, number>;
  }>();

  for (const r of filtered) {
    let bucket = byYear.get(r.nam);
    if (!bucket) {
      bucket = {
        forestHa: 0,
        lossHa: 0,
        gainHa: 0,
        lossHighSlopeHa: 0,
        areaHa: 0,
        pctWeightedSum: 0,
        elev: {},
        slope: {}
      };
      byYear.set(r.nam, bucket);
    }
    bucket.forestHa += Number(r.dt_rung_ha || 0);
    bucket.lossHa += Number(r.dt_mat_rung_ha || 0);
    bucket.gainHa += Number(r.dt_tang_rung_ha || 0);
    bucket.lossHighSlopeHa += Number(r.dt_mat_doc_cao_ha || 0);
    const areaHa = Number(r.dien_tich_km2 || 0) * 100;
    bucket.areaHa += areaHa;
    bucket.pctWeightedSum += Number(r.ty_le_rung_pct || 0) * areaHa;

    if (r.phan_bo_theo_dai_cao) {
      for (const [k, v] of Object.entries(r.phan_bo_theo_dai_cao)) {
        bucket.elev[k] = (bucket.elev[k] || 0) + Number(v || 0);
      }
    }
    if (r.phan_bo_theo_do_doc) {
      for (const [k, v] of Object.entries(r.phan_bo_theo_do_doc)) {
        bucket.slope[k] = (bucket.slope[k] || 0) + Number(v || 0);
      }
    }
  }

  const years = Array.from(byYear.keys()).sort((a, b) => a - b);
  const trend = years.map((y) => ({ year: y, forestHa: byYear.get(y)!.forestHa }));
  const changes = years
    .filter((y) => y > 2017)
    .map((y) => {
      const b = byYear.get(y)!;
      return { year: y, lossHa: b.lossHa, gainHa: b.gainHa };
    });

  const endBucket = byYear.get(viewTo) || byYear.get(years[years.length - 1])!;
  const endYearActual = byYear.has(viewTo) ? viewTo : years[years.length - 1];
  const coverPct = endBucket.areaHa > 0 ? endBucket.pctWeightedSum / endBucket.areaHa : 0;

  let cumLoss = 0;
  let cumGain = 0;
  let cumLossHighSlope = 0;
  if (viewFrom < viewTo) {
    for (const y of years) {
      if (y > viewFrom && y <= viewTo) {
        const b = byYear.get(y)!;
        cumLoss += b.lossHa;
        cumGain += b.gainHa;
        cumLossHighSlope += b.lossHighSlopeHa;
      }
    }
  }

  const topLoss: { ma_xa: string; ten_xa: string; lossHa: number; gainHa: number }[] = [];
  const topGain: { ma_xa: string; ten_xa: string; lossHa: number; gainHa: number }[] = [];
  if (!selectedCommuneId && viewFrom < viewTo) {
    const communeAgg = new Map<string, { ten_xa: string; lossHa: number; gainHa: number }>();
    for (const r of rows) {
      if (r.nam > viewFrom && r.nam <= viewTo) {
        const cur = communeAgg.get(r.ma_xa) || { ten_xa: r.ten_xa, lossHa: 0, gainHa: 0 };
        cur.lossHa += Number(r.dt_mat_rung_ha || 0);
        cur.gainHa += Number(r.dt_tang_rung_ha || 0);
        communeAgg.set(r.ma_xa, cur);
      }
    }
    for (const [ma_xa, v] of communeAgg.entries()) {
      topLoss.push({ ma_xa, ...v });
      topGain.push({ ma_xa, ...v });
    }
    topLoss.sort((a, b) => b.lossHa - a.lossHa);
    topGain.sort((a, b) => b.gainHa - a.gainHa);
  }

  return {
    endYearActual,
    endForestHa: endBucket.forestHa,
    coverPct,
    cumLoss,
    cumGain,
    cumLossHighSlope,
    netHa: cumGain - cumLoss,
    trend,
    changes,
    elev: endBucket.elev,
    slope: endBucket.slope,
    topLoss: topLoss.slice(0, topLimit),
    topGain: topGain.slice(0, topLimit)
  };
}
