import React from 'react';
import {
  Activity,
  Database,
  FileSpreadsheet,
  GitPullRequest,
  Layers,
  Users
} from 'lucide-react';
import clsx from 'clsx';
import type { SystemDataStatus } from '../../types/domain';
import type { PortalTabId } from './portalTypes';

interface OverviewTabProps {
  dataStatus: SystemDataStatus | null;
  pendingBatchesCount: number;
  openProposalsCount: number;
  usersCount: number;
  onlineUsersCount: number;
  onNavigateTab: (tab: PortalTabId) => void;
}

/**
 * Trang Tổng quan dành cho Quản trị viên: KPI điều hành nhanh + trạng thái các bảng PostGIS.
 */
export const OverviewTab: React.FC<OverviewTabProps> = ({
  dataStatus,
  pendingBatchesCount,
  openProposalsCount,
  usersCount,
  onlineUsersCount,
  onNavigateTab
}) => {
  const tableEntries = Object.entries(dataStatus?.tables || {});
  const readyCount = tableEntries.filter(([, info]) => info.ready).length;

  const kpis = [
    {
      label: 'Lô chờ phê duyệt',
      value: pendingBatchesCount,
      sub: 'Hàng đợi cập nhật CSDL gốc',
      icon: Layers,
      accent: 'text-amber-700 bg-amber-50 border-amber-200',
      tab: 'batches' as PortalTabId
    },
    {
      label: 'Đề xuất đang mở',
      value: openProposalsCount,
      sub: 'Điểm & tuyến chờ xử lý',
      icon: GitPullRequest,
      accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      tab: 'proposals' as PortalTabId
    },
    {
      label: 'Tài khoản hệ thống',
      value: usersCount,
      sub: `${onlineUsersCount} đang trực tuyến`,
      icon: Users,
      accent: 'text-slate-700 bg-slate-100 border-slate-200',
      tab: 'users' as PortalTabId
    },
    {
      label: 'Bảng PostGIS sẵn sàng',
      value: tableEntries.length > 0 ? `${readyCount}/${tableEntries.length}` : '—',
      sub: dataStatus?.database || 'DATN_TN',
      icon: Database,
      accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
      tab: 'monitor' as PortalTabId
    }
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {kpis.map((item, idx) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onNavigateTab(item.tab)}
              style={{ animationDelay: `${idx * 40}ms` }}
              className="ui-tab-fade text-left bg-white border border-[#e6ebf1] hover:border-[#047857]/45 hover:-translate-y-[1px] active:scale-[0.99] rounded-2xl p-4 shadow-xs hover:shadow-md transition-[border-color,box-shadow,transform] duration-200 ease-out group"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11.5px] font-medium text-[#475569]">{item.label}</p>
                  <p className="text-2xl font-semibold text-[#1e293b] tabular-nums mt-1">{item.value}</p>
                  <p className="text-[11px] text-[#475569] mt-0.5">{item.sub}</p>
                </div>
                <span className={clsx('w-9 h-9 rounded-xl border flex items-center justify-center shrink-0', item.accent)}>
                  <Icon className="w-4.5 h-4.5" />
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Trạng thái bảng PostGIS */}
      <section className="bg-white border border-[#e6ebf1] rounded-2xl shadow-xs overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#e6ebf1] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#059669]" />
            <div>
              <h2 className="text-sm font-semibold text-[#1e293b]">
                Hiện trạng CSDL PostGIS &amp; lớp phủ
              </h2>
              <p className="text-[11px] text-[#475569]">
                CSDL: <span className="font-sans font-medium text-[#047857]">{dataStatus?.database || 'DATN_TN'}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('monitor')}
              className="h-8 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] hover:bg-[#f1f5f9] text-xs font-medium text-[#1e293b] inline-flex items-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5 text-[#059669]" />
              Giám sát Server
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('import')}
              className="h-8 px-3 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Nộp GeoJSON
            </button>
          </div>
        </div>

        <div className="p-4">
          {tableEntries.length === 0 ? (
            <p className="text-xs text-[#475569] py-6 text-center">
              Chưa nhận được thông tin bảng dữ liệu từ máy chủ.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {tableEntries.map(([name, info]) => (
                <div
                  key={name}
                  className="px-3 py-2.5 rounded-xl border border-[#f1f5f9] bg-[#f8fafc] flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-sans font-medium text-[#1e293b] truncate" title={name}>
                    {name}
                  </span>
                  <span
                    className={clsx(
                      'px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 tabular-nums',
                      info.ready
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    )}
                  >
                    {info.ready ? `${Number(info.count).toLocaleString('vi-VN')} dòng` : 'Chờ dữ liệu'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
