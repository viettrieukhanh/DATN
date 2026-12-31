import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarRange,
  MapPin,
  Trees,
  TrendingDown,
  TrendingUp,
  X
} from 'lucide-react';
import { apiUrl } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import {
  PLACE_LAYER_META,
  resolveForestComparePair,
  type ForestStatRow,
  type PlaceGroup
} from '../../types/domain';
import { CommuneSearch } from '../ui/CommuneSearch';
import { aggregateForestStats, fmtHa, fmtPct } from '../forest/forestShared';

const REF_LAYER_CHIPS: { group: PlaceGroup; label: string }[] = [
  { group: 'dan_cu', label: 'Dân cư' },
  { group: 'tv_tuyen', label: 'Sông suối' },
  { group: 'kx_tuyen', label: 'Đường QL/ĐT' },
  { group: 'hanh_chinh', label: 'Trụ sở' }
];

/**
 * Sidebar gọn nhẹ phân hệ Lớp phủ Rừng: giữ tìm kiếm, mốc xem, xã đang chọn & 4 KPI tóm tắt.
 * Biểu đồ, cơ cấu đai cao/độ dốc, Top 10 điểm nóng & xếp hạng xã được tách sang /kiem-lam.
 */
export const ForestSidebar: React.FC = () => {
  const forestCompareMode = useAppStore((state) => state.forestCompareMode);
  const activeForestYear = useAppStore((state) => state.activeForestYear);
  const forestYearFrom = useAppStore((state) => state.forestYearFrom);
  const forestYearTo = useAppStore((state) => state.forestYearTo);
  const communes = useAppStore((state) => state.communes);
  const selectedCommuneId = useAppStore((state) => state.selectedCommuneId);
  const setSelectedCommuneId = useAppStore((state) => state.setSelectedCommuneId);
  const refPlaceGroups = useAppStore((state) => state.refPlaceGroups);
  const toggleRefPlaceGroup = useAppStore((state) => state.toggleRefPlaceGroup);
  const showForestHotspots = useAppStore((state) => state.showForestHotspots);
  const setShowForestHotspots = useAppStore((state) => state.setShowForestHotspots);

  const activePair = useMemo(() => {
    if (forestCompareMode === 'single') {
      return {
        from: activeForestYear > 2017 ? activeForestYear - 1 : activeForestYear,
        to: activeForestYear
      };
    }
    return resolveForestComparePair(forestCompareMode, activeForestYear, forestYearFrom, forestYearTo);
  }, [forestCompareMode, activeForestYear, forestYearFrom, forestYearTo]);
  const viewFrom = activePair.from;
  const viewTo = activePair.to;

  const [rows, setRows] = useState<ForestStatRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingMsg, setPendingMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(apiUrl('/api/forest/stats?from=2017&to=2025'), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { ready?: boolean; message?: string; data?: ForestStatRow[] };
      })
      .then((payload) => {
        if (!payload.ready) {
          setPendingMsg(payload.message || 'Chưa có dữ liệu chuỗi lớp phủ rừng 2017–2025.');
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
        setErrorMsg('Không tải được thống kê lớp phủ rừng.');
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const selectedCommune = communes.find((c) => c.ma_xa === selectedCommuneId) || null;
  const stats = useMemo(
    () => aggregateForestStats(rows, selectedCommuneId, viewFrom, viewTo, 5),
    [rows, selectedCommuneId, viewFrom, viewTo]
  );
  const highSlopePct = stats && stats.cumLoss > 0 ? (stats.cumLossHighSlope / stats.cumLoss) * 100 : 0;

  return (
    <aside className="w-full max-h-full bg-transparent flex flex-col overflow-y-auto p-3.5 gap-3 [&>*]:shrink-0">
      <CommuneSearch />

      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 space-y-1 text-[11px] text-slate-700">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-900">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CalendarRange className="w-3.5 h-3.5 text-emerald-700" />
            Mốc đang xem
          </span>
          <strong className="text-emerald-700 tabular-nums">
            {viewFrom < viewTo ? `${viewFrom} → ${viewTo}` : `Năm ${viewTo}`}
          </strong>
        </div>
        <p className="leading-snug">
          Đổi chế độ/mốc năm ở <strong className="text-slate-900">Lớp bản đồ</strong> bên phải.
        </p>
      </div>

      {selectedCommune && (
        <div className="rounded-xl border border-emerald-700/25 bg-white shadow-xs overflow-hidden text-xs">
          <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-700" />
              Xã đang chọn
            </span>
            <div className="flex items-center gap-1.5">
              <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-sans tabular-nums font-semibold text-slate-900">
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
          <div className="p-3 space-y-0.5">
            <p className="text-sm font-semibold text-slate-900">{selectedCommune.ten_xa}</p>
            <p className="text-slate-700">
              Diện tích: <strong className="tabular-nums">{Number(selectedCommune.dien_tich_km2).toLocaleString('vi-VN')} km²</strong>
              {' · '}Mốc: <strong className="text-emerald-700 tabular-nums">{viewFrom < viewTo ? `${viewFrom} → ${viewTo}` : viewTo}</strong>
            </p>
          </div>
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          Đang tải thống kê lớp phủ rừng…
        </div>
      )}

      {!loading && (errorMsg || pendingMsg) && (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3 flex items-start gap-2 text-xs text-slate-700">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{errorMsg || pendingMsg}</span>
        </div>
      )}

      {!loading && stats && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <p className="text-[11px] text-slate-700 flex items-center gap-1">
              <Trees className="w-3 h-3 text-green-700" />
              Rừng năm {stats.endYearActual}
            </p>
            <p className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5">{fmtHa(stats.endForestHa)} ha</p>
            <p className="text-[11px] text-green-700 font-medium tabular-nums">Che phủ {fmtPct(stats.coverPct)}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <p className="text-[11px] text-slate-700">Cân đối thuần</p>
            <p className={`text-sm font-semibold tabular-nums mt-0.5 ${stats.netHa >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
              {viewFrom < viewTo ? `${stats.netHa >= 0 ? '+' : ''}${fmtHa(stats.netHa)} ha` : '—'}
            </p>
            <p className="text-[11px] text-slate-700 tabular-nums">
              {viewFrom < viewTo ? `${viewFrom} → ${viewTo}` : 'Mốc chuẩn'}
            </p>
          </div>
          <div className="rounded-xl border border-red-200/80 bg-red-50/70 p-2.5">
            <p className="text-[11px] text-red-700 flex items-center gap-1">
              <TrendingDown className="w-3 h-3" />
              {viewTo - viewFrom > 1 ? 'Mất cộng dồn' : 'Mất rừng năm'}
            </p>
            <p className="text-sm font-semibold text-red-700 tabular-nums mt-0.5">
              {viewFrom < viewTo ? `${fmtHa(stats.cumLoss)} ha` : '—'}
            </p>
            <p className="text-[11px] text-red-700/80 tabular-nums">
              {viewFrom < viewTo ? `Dốc ≥25°: ${fmtPct(highSlopePct)}` : 'Mốc gốc 2017'}
            </p>
          </div>
          <div className="rounded-xl border border-cyan-200/80 bg-cyan-50/70 p-2.5">
            <p className="text-[11px] text-cyan-800 flex items-center gap-1">
              <TrendingUp className="w-3 h-3" />
              {viewTo - viewFrom > 1 ? 'Tăng cộng dồn' : 'Tăng rừng năm'}
            </p>
            <p className="text-sm font-semibold text-cyan-800 tabular-nums mt-0.5">
              {viewFrom < viewTo ? `${fmtHa(stats.cumGain)} ha` : '—'}
            </p>
            <p className="text-[11px] text-cyan-800/80">
              {viewFrom < viewTo ? (viewTo - viewFrom > 1 ? 'Tổng biến động' : `So với ${viewFrom}`) : 'Mốc gốc 2017'}
            </p>
          </div>
        </div>
      )}

      {/* Bật/tắt nhanh lớp địa danh đối chiếu & điểm nóng trên bản đồ Phủ rừng */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
        <span className="block text-[11px] font-semibold text-slate-900">Địa danh đối chiếu</span>
        <div className="grid grid-cols-2 gap-1.5">
          {REF_LAYER_CHIPS.map(({ group, label }) => {
            const active = refPlaceGroups.includes(group);
            const dotColor = PLACE_LAYER_META[group].color;
            return (
              <button
                key={group}
                type="button"
                aria-pressed={active}
                onClick={() => toggleRefPlaceGroup(group)}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] transition-colors active:scale-[0.97] ${
                  active
                    ? 'bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold ring-1 ring-emerald-500/25'
                    : 'bg-slate-50 border-slate-200 text-slate-600 font-medium hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-slate-500/60"
                  style={{ backgroundColor: dotColor, opacity: active ? 1 : 0.35 }}
                />
                {label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={showForestHotspots}
            onClick={() => setShowForestHotspots(!showForestHotspots)}
            className={`col-span-2 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] transition-colors active:scale-[0.97] ${
              showForestHotspots
                ? 'bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold ring-1 ring-emerald-500/25'
                : 'bg-slate-50 border-slate-200 text-slate-600 font-medium hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            Điểm nóng biến động
          </button>
        </div>
      </div>
    </aside>
  );
};
