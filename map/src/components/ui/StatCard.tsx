import React from 'react';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: React.ReactNode;
}

export const StatCard: React.FC<StatCardProps> = ({ title, value, icon }) => (
  <div className="flex flex-col gap-1 py-3 border-b border-surfaceHighlight/40">
    <div className="flex items-center gap-2">
      <div className="opacity-60">{icon}</div>
      <span className="text-xs text-textSecondary font-medium uppercase tracking-wider">{title}</span>
    </div>
    <span className="text-xl sm:text-2xl font-light text-textPrimary tracking-tight pl-6 whitespace-nowrap" title={String(value)}>
      {value}
    </span>
  </div>
);
