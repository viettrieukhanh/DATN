import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarRange,
  LogOut,
  MapPin,
  Trees,
  TrendingDown,
  TrendingUp
} from 'lucide-react';
import { apiUrl } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import {
  FOREST_YEARS,
  type AuthUser,
  type ForestHotspotItem,
  type ForestHotspotKind,
  type ForestHotspotsResponse,
  type ForestStatRow
} from '../../types/domain';
import {
  ELEV_BINS,
  SLOPE_BINS,
  aggregateForestStats,
  fmtHa,
  fmtPct
} from './forestShared';

function canAccessForestPortal(role?: string | null): boolean {
  return role === 'kiem_lam' || role === 'quan_tri';
}

const TrendChart: React.FC<{
  series: { year: number; forestHa: number }[];
  fromYear: number;
  toYear: number;
}> = ({ series, fromYear, toYear }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (series.length < 2) return null;

  const w = 540;
  const h = 210;
  const padL = 52;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const vals = series.map((d) => d.forestHa);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = Math.max(rawMax - rawMin, rawMax * 0.04, 1);
  const yMin = Math.max(0, rawMin - span * 0.25);
  const yMax = rawMax + span * 0.2;

  const xAt = (i: number) => padL + (i / (series.length - 1)) * plotW;
  const yAt = (v: number) => padT + (1 - (v - yMin) / (yMax - yMin)) * plotH;
  const linePath = series.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(d.forestHa).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${xAt(series.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  const fromIdx = series.findIndex((d) => d.year === fromYear);
  const toIdx = series.findIndex((d) => d.year === toYear);
  const hiX1 = fromIdx >= 0 ? xAt(fromIdx) : null;
  const hiX2 = toIdx >= 0 ? xAt(toIdx) : null;
  const hovered = hoverIdx !== null ? series[hoverIdx] : null;
  const fmtTick = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : Math.round(v).toString());

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <h3 className="font-semibold text-[#1e293b]">Diễn biến diện tích rừng (2017–2025)</h3>
        {hovered ? (
          <span className="font-semibold text-[#047857] tabular-nums">
            Năm {hovered.year}: {fmtHa(hovered.forestHa)} ha
          </span>
        ) : (
          <span className="text-[11px] text-[#475569]">Rê chuột lên từng năm để xem chi tiết</span>
        )}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto block select-none" onMouseLeave={() => setHoverIdx(null)}>
        {hiX1 !== null && hiX2 !== null && hiX2 > hiX1 && (
          <rect x={hiX1} y={padT} width={hiX2 - hiX1} height={plotH} fill="#047857" fillOpacity={0.07} />
        )}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + t * plotH;
          const v = yMax - t * (yMax - yMin);
          return (
            <g key={t}>
              <line x1={padL} x2={w - padR} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={t === 1 ? undefined : '3,3'} strokeWidth={1} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={11} fill="#475569">
                {fmtTick(v)}
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill="#15803d" fillOpacity={0.14} />
        <path d={linePath} fill="none" stroke="#15803d" strokeWidth={2.4} strokeLinejoin="round" />
        {series.map((d, i) => {
          const inRange = d.year >= fromYear && d.year <= toYear;
          const active = hoverIdx === i;
          return (
            <g key={d.year}>
              <circle
                cx={xAt(i)}
                cy={yAt(d.forestHa)}
                r={active ? 5.5 : inRange ? 3.8 : 2.8}
                fill={active ? '#047857' : inRange ? '#15803d' : '#94a3b8'}
                stroke="#ffffff"
                strokeWidth={active ? 2 : 1.2}
              />
              <text x={xAt(i)} y={h - 8} textAnchor="middle" fontSize={11} fill={inRange ? '#1e293b' : '#475569'}>
                {d.year}
              </text>
              <rect
                x={xAt(i) - plotW / series.length / 2}
                y={padT}
                width={plotW / series.length}
                height={plotH + padB}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const ChangeBarChart: React.FC<{
  series: { year: number; lossHa: number; gainHa: number }[];
  fromYear: number;
  toYear: number;
}> = ({ series, fromYear, toYear }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (series.length === 0) return null;

  const w = 540;
  const h = 210;
  const padL = 52;
  const padR = 14;
  const padT = 18;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = Math.max(1, ...series.flatMap((d) => [d.lossHa, d.gainHa]));
  const slotW = plotW / series.length;
  const barW = Math.max(8, Math.min(20, (slotW - 14) / 2));
  const hovered = hoverIdx !== null ? series[hoverIdx] : null;
  const fmtTick = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : Math.round(v).toString());

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <h3 className="font-semibold text-[#1e293b]">Mất rừng / tăng rừng theo năm (ha)</h3>
        {hovered ? (
          <span className="text-[11px] font-semibold tabular-nums whitespace-nowrap">
            {hovered.year}: <span className="text-red-600">-{fmtHa(hovered.lossHa)}</span> ·{' '}
            <span className="text-cyan-700">+{fmtHa(hovered.gainHa)}</span> ha
          </span>
        ) : (
          <span className="flex items-center gap-3 text-[11px] text-[#334155]">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-red-500" />Mất rừng</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-cyan-500" />Tăng rừng</span>
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto block select-none" onMouseLeave={() => setHoverIdx(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + t * plotH;
          const v = maxVal * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} x2={w - padR} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={t === 1 ? undefined : '3,3'} strokeWidth={1} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={11} fill="#475569">
                {fmtTick(v)}
              </text>
            </g>
          );
        })}
        {series.map((d, i) => {
          const inRange = fromYear < toYear && d.year > fromYear && d.year <= toYear;
          const cx = padL + i * slotW + slotW / 2;
          const lossH = (d.lossHa / maxVal) * plotH;
          const gainH = (d.gainHa / maxVal) * plotH;
          const opacity = fromYear < toYear ? (inRange ? 1 : 0.3) : 0.9;
          return (
            <g key={d.year} onMouseEnter={() => setHoverIdx(i)}>
              <rect
                x={cx - barW - 1.5}
                y={padT + plotH - lossH}
                width={barW}
                height={Math.max(lossH, d.lossHa > 0 ? 1 : 0)}
                rx={2.5}
                fill="#ef4444"
                fillOpacity={opacity}
              />
              <rect
                x={cx + 1.5}
                y={padT + plotH - gainH}
                width={barW}
                height={Math.max(gainH, d.gainHa > 0 ? 1 : 0)}
                rx={2.5}
                fill="#06b6d4"
                fillOpacity={opacity}
              />
              <text x={cx} y={h - 8} textAnchor="middle" fontSize={11} fill={inRange ? '#1e293b' : '#475569'}>
                {d.year}
              </text>
              <rect x={padL + i * slotW} y={padT} width={slotW} height={plotH + padB} fill="transparent" />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

/**
 * Trang phân tích lớp phủ rừng chuyên sâu dành riêng cho tài khoản Kiểm lâm & Quản trị viên (/kiem-lam).
 */
export const ForestAnalyticsPage: React.FC = () => {
  const authToken = useAppStore((s) => s.authToken);
  const authUser = useAppStore((s) => s.authUser);
  const setAuthSession = useAppStore((s) => s.setAuthSession);
  const logout = useAppStore((s) => s.logout);
  const communes = useAppStore((s) => s.communes);
  const fetchCommunes = useAppStore((s) => s.fetchCommunes);

  const [authChecking, setAuthChecking] = useState(true);
  const [selectedMaXa, setSelectedMaXa] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('ma_xa') || '';
  });
  const [fromYear, setFromYear] = useState(2017);
  const [toYear, setToYear] = useState(2025);
  const [rows, setRows] = useState<ForestStatRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [distTab, setDistTab] = useState<'elev' | 'slope'>('elev');
  const [hotspotKind, setHotspotKind] = useState<ForestHotspotKind>('loss');
  const [hotspots, setHotspots] = useState<ForestHotspotItem[]>([]);
  const [hotspotsLoadedKey, setHotspotsLoadedKey] = useState('');
  const [topTab, setTopTab] = useState<'loss' | 'gain'>('loss');
  const hotspotReqKey = `${fromYear}:${toYear}:${hotspotKind}:${selectedMaXa}`;

  // Xác thực phiên & chỉ cho phép kiem_lam / quan_tri
  useEffect(() => {
    if (!authToken) {
      window.location.href = '/?login=1&next=/kiem-lam';
      return;
    }
    const controller = new AbortController();
    fetch(apiUrl('/api/auth/me'), {
      headers: { Authorization: `Bearer ${authToken}` },
      signal: controller.signal
    })
      .then(async (res) => {
        if (!res.ok) {
          logout(false);
          window.location.href = '/?login=1&next=/kiem-lam';
          return;
        }
        const payload = (await res.json()) as { user?: AuthUser };
        if (!payload.user || !canAccessForestPortal(payload.user.vai_tro)) {
          window.location.href = '/?portal_denied=1';
          return;
        }
        setAuthSession(authToken, payload.user);
        setAuthChecking(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setErrorMsg('Không kết nối được máy chủ để xác thực tài khoản.');
          setAuthChecking(false);
        }
      });
    return () => controller.abort();
  }, [authToken, logout, setAuthSession]);

  useEffect(() => {
    if (authChecking) return;
    void fetchCommunes();
    const controller = new AbortController();
    fetch(apiUrl('/api/forest/stats?from=2017&to=2025'), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { ready?: boolean; message?: string; data?: ForestStatRow[] };
      })
      .then((payload) => {
        if (!payload.ready) {
          setErrorMsg(payload.message || 'Chưa có dữ liệu chuỗi lớp phủ rừng 2017–2025.');
          setRows([]);
        } else {
          setErrorMsg(null);
          setRows(Array.isArray(payload.data) ? payload.data : []);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg('Không tải được dữ liệu thống kê lớp phủ rừng.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [authChecking, fetchCommunes]);

  useEffect(() => {
    if (authChecking || fromYear >= toYear) return;
    const controller = new AbortController();
    const qs = new URLSearchParams({
      from: String(fromYear),
      to: String(toYear),
      kind: hotspotKind,
      limit: '10'
    });
    if (selectedMaXa) qs.set('ma_xa', selectedMaXa);
    fetch(apiUrl(`/api/forest/hotspots?${qs.toString()}`), { signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as ForestHotspotsResponse) : null))
      .then((payload) => {
        if (!controller.signal.aborted) {
          setHotspots(payload?.ready && Array.isArray(payload.data) ? payload.data : []);
          setHotspotsLoadedKey(hotspotReqKey);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHotspots([]);
          setHotspotsLoadedKey(hotspotReqKey);
        }
      });
    return () => controller.abort();
  }, [authChecking, fromYear, toYear, hotspotKind, selectedMaXa, hotspotReqKey]);

  const hotspotsLoading = fromYear < toYear && hotspotsLoadedKey !== hotspotReqKey;

  const stats = useMemo(
    () => aggregateForestStats(rows, selectedMaXa || null, fromYear, toYear, 10),
    [rows, selectedMaXa, fromYear, toYear]
  );

  if (authChecking || !authUser || !canAccessForestPortal(authUser.vai_tro)) {
    return (
      <div className="min-h-screen bg-[#f4f6f8] flex items-center justify-center text-sm text-[#334155]">
        Đang xác thực quyền truy cập Kiểm lâm...
      </div>
    );
  }

  const activeBins = distTab === 'elev' ? ELEV_BINS : SLOPE_BINS;
  const distSource = stats ? (distTab === 'elev' ? stats.elev : stats.slope) : {};
  const distTotal = activeBins.reduce((s, b) => s + (distSource[b.key] || 0), 0);
  const highSlopePct = stats && stats.cumLoss > 0 ? (stats.cumLossHighSlope / stats.cumLoss) * 100 : 0;
  const isGainHotspot = hotspotKind === 'gain';
  const backHref = selectedMaXa ? `/?ma_xa=${encodeURIComponent(selectedMaXa)}` : '/';

  return (
    <div className="min-h-screen bg-[#f4f6f8] text-[#1e293b] flex flex-col">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 h-[60px] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
            <Trees className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h1 className="text-[15px] font-semibold text-[#1e293b] truncate leading-tight">
              Phân tích Kiểm lâm · Lớp phủ Rừng
            </h1>
            <p className="text-[11px] text-[#475569] truncate">
              {authUser.ho_ten} · Chuỗi Sentinel-2 (2017–2025)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href={backHref}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-[#1e293b] inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Bản đồ</span>
          </a>
          <button
            type="button"
            onClick={() => {
              logout(true);
              window.location.href = '/';
            }}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-xs font-medium text-[#334155] inline-flex items-center gap-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Đăng xuất</span>
          </button>
        </div>
      </header>

      <main className="w-full max-w-[1400px] mx-auto p-4 sm:p-6 space-y-5 ui-tab-fade">
        {/* Thanh lọc */}
        <section className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2">
              <span className="font-medium text-[#334155]">Khu vực</span>
              <select
                value={selectedMaXa}
                onChange={(e) => setSelectedMaXa(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-[#f8fafc] text-[#1e293b] min-w-[200px]"
              >
                <option value="">Toàn tỉnh Thái Nguyên</option>
                {communes.map((c) => (
                  <option key={c.ma_xa} value={c.ma_xa}>
                    {c.ten_xa} ({c.ma_xa})
                  </option>
                ))}
              </select>
            </label>

            <div className="inline-flex items-center gap-1.5">
              <CalendarRange className="w-4 h-4 text-emerald-700" />
              <select
                value={fromYear}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setFromYear(next);
                  if (next >= toYear) setToYear(Math.min(2025, next + 1));
                }}
                className="h-8 px-2 rounded-lg border border-slate-200 bg-[#f8fafc]"
              >
                {FOREST_YEARS.slice(0, -1).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <span className="text-[#475569]">→</span>
              <select
                value={toYear}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setToYear(next);
                  if (next <= fromYear) setFromYear(Math.max(2017, next - 1));
                }}
                className="h-8 px-2 rounded-lg border border-slate-200 bg-[#f8fafc]"
              >
                {FOREST_YEARS.slice(1).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          </div>

          <span className="text-[11px] text-[#475569]">
            Nguồn: <span className="font-medium text-[#1e293b]">lop_phu_rung_nam</span> (lưới 15 m hiệu chỉnh cos²lat)
          </span>
        </section>

        {loading && (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-[#334155]">
            Đang tải dữ liệu phân tích lớp phủ rừng...
          </div>
        )}

        {!loading && errorMsg && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center gap-2 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!loading && stats && (
          <>
            {/* 4 KPI */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
                <p className="text-[11.5px] font-medium text-[#334155] flex items-center gap-1.5">
                  <Trees className="w-3.5 h-3.5 text-[#15803d]" />
                  Rừng năm {stats.endYearActual}
                </p>
                <p className="text-2xl font-semibold text-[#1e293b] tabular-nums mt-1">{fmtHa(stats.endForestHa)} ha</p>
                <p className="text-[11px] font-medium text-[#15803d] tabular-nums mt-0.5">
                  Tỷ lệ che phủ {fmtPct(stats.coverPct)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
                <p className="text-[11.5px] font-medium text-[#334155]">Cân đối thuần</p>
                <p className={`text-2xl font-semibold tabular-nums mt-1 ${stats.netHa >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                  {fromYear < toYear ? `${stats.netHa >= 0 ? '+' : ''}${fmtHa(stats.netHa)} ha` : '—'}
                </p>
                <p className="text-[11px] text-[#475569] tabular-nums mt-0.5">Giai đoạn {fromYear} → {toYear}</p>
              </div>
              <div className="bg-red-50/70 border border-red-200/80 rounded-2xl p-4 shadow-xs">
                <p className="text-[11.5px] font-medium text-red-700 flex items-center gap-1.5">
                  <TrendingDown className="w-3.5 h-3.5" />
                  Mất rừng cộng dồn
                </p>
                <p className="text-2xl font-semibold text-red-700 tabular-nums mt-1">
                  {fromYear < toYear ? `${fmtHa(stats.cumLoss)} ha` : '—'}
                </p>
                <p className="text-[11px] text-red-700/80 tabular-nums mt-0.5">
                  Dốc ≥25°: {fmtHa(stats.cumLossHighSlope)} ha ({fmtPct(highSlopePct)})
                </p>
              </div>
              <div className="bg-cyan-50/70 border border-cyan-200/80 rounded-2xl p-4 shadow-xs">
                <p className="text-[11.5px] font-medium text-cyan-800 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  Tăng rừng cộng dồn
                </p>
                <p className="text-2xl font-semibold text-cyan-800 tabular-nums mt-1">
                  {fromYear < toYear ? `${fmtHa(stats.cumGain)} ha` : '—'}
                </p>
                <p className="text-[11px] text-cyan-800/80 tabular-nums mt-0.5">Tổng biến động từng năm</p>
              </div>
            </div>

            {/* 2 biểu đồ */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
                <TrendChart series={stats.trend} fromYear={fromYear} toYear={toYear} />
              </section>
              <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
                <ChangeBarChart series={stats.changes} fromYear={fromYear} toYear={toYear} />
              </section>
            </div>

            {/* Cơ cấu rừng + Top 10 điểm nóng */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#1e293b]">
                    Cơ cấu diện tích rừng ({stats.endYearActual})
                  </h3>
                  <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDistTab('elev')}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${distTab === 'elev' ? 'bg-white text-emerald-800 shadow-xs' : 'text-[#334155]'}`}
                    >
                      Đai cao
                    </button>
                    <button
                      type="button"
                      onClick={() => setDistTab('slope')}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${distTab === 'slope' ? 'bg-white text-emerald-800 shadow-xs' : 'text-[#334155]'}`}
                    >
                      Độ dốc
                    </button>
                  </div>
                </div>
                <div className="space-y-2.5">
                  {activeBins.map((bin) => {
                    const ha = distSource[bin.key] || 0;
                    const pct = distTotal > 0 ? (ha / distTotal) * 100 : 0;
                    return (
                      <div key={bin.key} className="space-y-1">
                        <div className="flex justify-between text-xs text-[#334155]">
                          <span className="font-medium text-[#1e293b]">{bin.label}</span>
                          <span className="tabular-nums">{fmtHa(ha)} ha ({fmtPct(pct)})</span>
                        </div>
                        <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-[width] duration-300 ease-out"
                            style={{ width: `${Math.min(100, pct)}%`, backgroundColor: bin.color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#1e293b] inline-flex items-center gap-1.5">
                    <MapPin className={`w-3.5 h-3.5 ${isGainHotspot ? 'text-cyan-600' : 'text-red-600'}`} />
                    Top 10 vùng biến động lớn ({fromYear} → {toYear})
                  </h3>
                  <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setHotspotKind('loss')}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${!isGainHotspot ? 'bg-white text-red-700 shadow-xs' : 'text-[#334155]'}`}
                    >
                      Mất rừng
                    </button>
                    <button
                      type="button"
                      onClick={() => setHotspotKind('gain')}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${isGainHotspot ? 'bg-white text-cyan-700 shadow-xs' : 'text-[#334155]'}`}
                    >
                      Tăng rừng
                    </button>
                  </div>
                </div>

                {hotspotsLoading ? (
                  <p className="text-xs text-[#475569] py-6 text-center">Đang tải điểm nóng...</p>
                ) : hotspots.length === 0 ? (
                  <p className="text-xs text-[#475569] py-6 text-center">
                    Chưa có khoảnh {isGainHotspot ? 'tăng' : 'mất'} rừng nổi bật (≥0,5 ha).
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
                    {hotspots.map((item) => (
                      <div key={item.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-full text-white text-[11px] font-medium flex items-center justify-center shrink-0 tabular-nums ${
                              isGainHotspot ? 'bg-cyan-600' : 'bg-red-600'
                            }`}
                          >
                            {item.rank}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#1e293b] truncate">{item.ten_xa}</p>
                            <p className="text-[11px] text-[#475569] truncate">
                              {[item.dominant_elev_band, item.dominant_slope_band].filter(Boolean).join(' · ') || '—'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-medium tabular-nums ${
                              isGainHotspot
                                ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                                : 'bg-red-50 text-red-700 border-red-200'
                            }`}
                          >
                            {isGainHotspot ? '+' : '-'}{fmtHa(item.area_ha)} ha
                          </span>
                          <a
                            href={`/?ma_xa=${encodeURIComponent(item.ma_xa)}`}
                            className="px-2 py-0.5 rounded-md border border-slate-200 hover:bg-slate-50 text-[11px] font-medium text-[#334155]"
                          >
                            Bản đồ
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Top 10 xã */}
            {!selectedMaXa && (stats.topLoss.length > 0 || stats.topGain.length > 0) && (
              <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#1e293b]">
                    Xếp hạng 10 xã biến động lớn nhất ({fromYear} → {toYear})
                  </h3>
                  <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setTopTab('loss')}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${topTab === 'loss' ? 'bg-white text-red-700 shadow-xs' : 'text-[#334155]'}`}
                    >
                      Mất nhiều nhất
                    </button>
                    <button
                      type="button"
                      onClick={() => setTopTab('gain')}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors ${topTab === 'gain' ? 'bg-white text-cyan-700 shadow-xs' : 'text-[#334155]'}`}
                    >
                      Tăng nhiều nhất
                    </button>
                  </div>
                </div>
                <div className="overflow-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[#f8fafc] text-[#334155] border-y border-slate-100">
                      <tr>
                        <th className="py-2 px-3 w-12">#</th>
                        <th className="py-2 px-3">Xã / phường</th>
                        <th className="py-2 px-3 text-right">Mất rừng (ha)</th>
                        <th className="py-2 px-3 text-right">Tăng rừng (ha)</th>
                        <th className="py-2 px-3 text-right w-28">Chi tiết</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(topTab === 'gain' ? stats.topGain : stats.topLoss).map((item, idx) => (
                        <tr key={item.ma_xa} className="hover:bg-[#f8fafc] transition-colors">
                          <td className="py-2 px-3 tabular-nums text-[#475569]">{idx + 1}</td>
                          <td className="py-2 px-3 font-medium text-[#1e293b]">{item.ten_xa}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-red-600 font-medium">
                            -{fmtHa(item.lossHa)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-cyan-700 font-medium">
                            +{fmtHa(item.gainHa)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedMaXa(item.ma_xa)}
                              className="px-2 py-0.5 rounded-md border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50 text-[11px] font-medium text-emerald-800 transition-colors"
                            >
                              Lọc xã
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
