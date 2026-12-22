import React from 'react';

export const ChartCard: React.FC<{ title: string; subtitle?: string; children: React.ReactNode }> = ({ title, subtitle, children }) => (
  <div className="pt-6 pb-2">
    <h3 className="text-sm font-medium text-textPrimary tracking-wide uppercase mb-1">{title}</h3>
    {subtitle && <p className="text-xs text-textSecondary mb-4 italic">{subtitle}</p>}
    <div className="opacity-90">{children}</div>
  </div>
);
