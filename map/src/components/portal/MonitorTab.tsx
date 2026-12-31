import React from 'react';
import { Activity, Cpu, Database, HardDrive, Users } from 'lucide-react';
import clsx from 'clsx';
import {
  PORTAL_ROLE_META,
  fmtUptime,
  type ServerStatusSnapshot
} from './portalTypes';

interface MonitorTabProps {
  snapshot: ServerStatusSnapshot | null;
}

/**
 * Tab Giám sát Server trực tiếp dành riêng cho Quản trị viên (tự cập nhật mỗi 5s từ PortalApp).
 */
export const MonitorTab: React.FC<MonitorTabProps> = ({ snapshot }) => {
  const memPct = Math.min(100, Math.max(0, Number(snapshot?.memory?.sys_used_pct ?? 0)));
  const clients = Array.isArray(snapshot?.recent_clients) ? snapshot.recent_clients : [];
  const reqs = Array.isArray(snapshot?.recent_requests) ? snapshot.recent_requests : [];

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
            <Activity className="w-4.5 h-4.5 text-emerald-700" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-[#1e293b]">Giám sát Server trực tiếp</h2>
            <p className="text-[11px] text-[#475569] mt-0.5">
              {snapshot
                ? `${snapshot.hostname || 'server'} · ${snapshot.platform || ''} · Node ${snapshot.node_version || ''} · CPU load ${snapshot.cpu?.load_1m ?? 0}`
                : 'Đang chờ dữ liệu giám sát...'}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-medium text-emerald-800">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Tự cập nhật mỗi 5s
        </span>
      </div>

      {/* 4 KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[11.5px] text-[#475569]">
            <span>Uptime server</span>
            <Cpu className="w-4 h-4 text-[#059669]" />
          </div>
          <p className="text-xl font-semibold text-[#1e293b] tabular-nums mt-1">
            {fmtUptime(snapshot?.uptime_sec)}
          </p>
          <p className="text-[11px] text-[#475569] mt-0.5">
            Khởi động {snapshot?.started_at ? new Date(snapshot.started_at).toLocaleTimeString('vi-VN') : '—'}
          </p>
        </div>

        <div className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[11.5px] text-[#475569]">
            <span>RAM hệ thống</span>
            <HardDrive className="w-4 h-4 text-[#0284c7]" />
          </div>
          <p className="text-xl font-semibold text-[#1e293b] tabular-nums mt-1">{memPct}%</p>
          <div className="w-full h-1.5 rounded-full bg-[#e2e8f0] overflow-hidden mt-1.5">
            <div
              className={clsx(
                'h-full rounded-full transition-[width,background-color] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]',
                memPct >= 85 ? 'bg-red-500' : memPct >= 65 ? 'bg-amber-500' : 'bg-[#047857]'
              )}
              style={{ width: `${memPct}%` }}
            />
          </div>
          <p className="text-[11px] text-[#475569] mt-1 truncate">
            {snapshot?.memory?.sys_used_mb ?? 0} / {snapshot?.memory?.sys_total_mb ?? 0} MB · Node {snapshot?.memory?.rss_mb ?? 0} MB
          </p>
        </div>

        <div className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[11.5px] text-[#475569]">
            <span>Đang dùng (5p qua)</span>
            <Users className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-lg font-semibold text-[#1e293b] tabular-nums mt-1 whitespace-nowrap">
            {snapshot?.traffic?.logged_in_5m ?? 0} TK · {snapshot?.traffic?.guests_5m ?? 0} khách
          </p>
          <p className="text-[11px] text-[#475569] mt-0.5 truncate">
            1h qua: {snapshot?.traffic?.logged_in_1h ?? 0} TK · {snapshot?.traffic?.guests_1h ?? 0} khách ·{' '}
            {Number(snapshot?.traffic?.total_requests ?? 0).toLocaleString('vi-VN')} req
          </p>
        </div>

        <div className="bg-white border border-[#e6ebf1] rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between text-[11.5px] text-[#475569]">
            <span>PostgreSQL</span>
            <Database className={clsx('w-4 h-4', snapshot?.database?.connected ? 'text-emerald-600' : 'text-red-500')} />
          </div>
          <p className="text-xl font-semibold text-[#1e293b] tabular-nums mt-1">
            {snapshot?.database?.connected
              ? `${snapshot.database.total_connections} kết nối`
              : 'Mất kết nối'}
          </p>
          <p className="text-[11px] text-[#475569] mt-0.5">
            {snapshot?.database?.connected
              ? `${snapshot.database.active_queries} truy vấn đang chạy`
              : 'Kiểm tra dịch vụ DB'}
          </p>
        </div>
      </div>

      {/* 2 bảng chi tiết */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="bg-white border border-[#e6ebf1] rounded-2xl shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-[#f8fafc] border-b border-[#f1f5f9] flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#1e293b]">Thiết bị / IP gần nhất (1 giờ qua)</h3>
            <span className="text-[11px] text-[#475569] tabular-nums">{clients.length} phiên</span>
          </div>
          <div className="overflow-auto max-h-[420px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-white text-[11px] text-[#475569] border-b border-[#f1f5f9]">
                <tr>
                  <th className="py-2 px-3.5">Tài khoản / Khách</th>
                  <th className="py-2 px-2 text-right">Req</th>
                  <th className="py-2 px-3.5 text-right">Lần cuối</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {clients.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-[#475569]">
                      Chưa có kết nối nào trong 1 giờ qua.
                    </td>
                  </tr>
                ) : (
                  clients.map((c, idx) => {
                    const isGuest = Boolean(c.is_guest || !c.user);
                    const roleMeta = c.vai_tro ? (PORTAL_ROLE_META[c.vai_tro] || PORTAL_ROLE_META.khach) : PORTAL_ROLE_META.khach;
                    return (
                      <tr key={`${c.ip}-${c.user || 'guest'}-${idx}`} className="hover:bg-[#f8fafc]">
                        <td className="py-2.5 px-3.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                            <span
                              className={clsx(
                                'inline-block w-1.5 h-1.5 rounded-full shrink-0',
                                c.online_5m ? 'bg-emerald-500' : 'bg-slate-300'
                              )}
                              title={c.online_5m ? 'Hoạt động trong 5 phút qua' : 'Gần đây (5–60 phút)'}
                            />
                            {isGuest ? (
                              <span className="font-mono font-medium text-[#1e293b]">{c.ip}</span>
                            ) : (
                              <>
                                <span className="font-semibold text-[#1e293b]">{c.ho_ten || c.user}</span>
                                <span className="font-mono text-[11px] text-[#475569]">@{c.user}</span>
                              </>
                            )}
                            <span
                              className={clsx(
                                'px-1.5 py-0.5 rounded border text-[11px] font-medium',
                                isGuest
                                  ? 'bg-slate-100 text-slate-700 border-slate-200'
                                  : roleMeta.badgeCls
                              )}
                            >
                              {isGuest ? 'Khách' : roleMeta.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#475569] truncate max-w-[280px] mt-0.5">
                            {isGuest ? '' : `${c.ip} · `}
                            {c.last_path || ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-sans tabular-nums text-[#1e293b]">
                          {c.requests_1h}
                        </td>
                        <td className="py-2.5 px-3.5 text-right text-[11px] text-[#475569] whitespace-nowrap tabular-nums">
                          {new Date(c.last_seen).toLocaleTimeString('vi-VN')}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-[#e6ebf1] rounded-2xl shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-[#f8fafc] border-b border-[#f1f5f9] flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#1e293b]">Nhật ký request API gần nhất</h3>
            <span className="text-[11px] text-[#475569] tabular-nums">{reqs.length} dòng</span>
          </div>
          <div className="overflow-auto max-h-[420px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-white text-[11px] text-[#475569] border-b border-[#f1f5f9]">
                <tr>
                  <th className="py-2 px-3.5">Đường dẫn</th>
                  <th className="py-2 px-2 text-right">TT</th>
                  <th className="py-2 px-3.5 text-right">ms</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {reqs.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-[#475569]">
                      Chưa có request API mới.
                    </td>
                  </tr>
                ) : (
                  reqs.map((r, idx) => {
                    const stCls =
                      r.status >= 500
                        ? 'bg-red-100 text-red-800'
                        : r.status >= 400
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800';
                    const actor = r.user ? `${r.ho_ten || r.user} (@${r.user})` : `Khách · ${r.ip}`;
                    return (
                      <tr key={`${r.time}-${r.path}-${idx}`} className="hover:bg-[#f8fafc]">
                        <td className="py-2 px-3.5">
                          <div className="font-mono text-[11px] text-[#1e293b] truncate max-w-[300px]">
                            <strong>{r.method}</strong> {r.path}
                          </div>
                          <div className="text-[11px] text-[#475569] tabular-nums mt-0.5">
                            {new Date(r.time).toLocaleTimeString('vi-VN')} · {actor}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right">
                          <span className={clsx('px-1.5 py-0.5 rounded font-sans tabular-nums text-[11px] font-medium', stCls)}>
                            {r.status}
                          </span>
                        </td>
                        <td className="py-2 px-3.5 text-right font-sans text-[11px] text-[#334155] tabular-nums">
                          {r.ms}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
