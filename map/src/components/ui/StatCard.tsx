import React from 'react';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: React.ReactNode;
}

export const StatCard: React.FC<StatCardProps> = ({ title, value, icon }) => (
  <div className="flex flex-col justify-between gap-1 py-2.5 min-w-0">
    <div className="flex items-center gap-1.5 min-w-0">
      <div className="text-slate-500 shrink-0">{icon}</div>
      <span className="text-[11px] text-slate-600 font-medium uppercase tracking-wider truncate">{title}</span>
    </div>
    <span className="text-[17px] sm:text-lg font-semibold text-slate-900 tracking-tight tabular-nums pl-5 whitespace-nowrap" title={String(value)}>
      {value}
    </span>
  </div>
);
