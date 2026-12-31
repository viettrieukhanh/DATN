import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import clsx from 'clsx';

export type DialogTone = 'primary' | 'success' | 'warning' | 'danger' | 'info';

export interface PortalDialogState {
  id?: number;
  mode: 'alert' | 'confirm' | 'prompt';
  title: string;
  message: string;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: 'text' | 'password';
  multiline?: boolean;
  confirmText?: string;
  cancelText?: string;
  tone?: DialogTone;
  validate?: (val: string) => string;
  onResolve: (result: string | boolean | undefined | null) => void;
}

const TONE_STYLES: Record<DialogTone, { dot: string; border: string; btn: string }> = {
  primary: {
    dot: 'bg-[#059669]',
    border: 'border-[#e6ebf1]',
    btn: 'bg-[#047857] hover:bg-[#065f46] text-white'
  },
  success: {
    dot: 'bg-emerald-600',
    border: 'border-emerald-200',
    btn: 'bg-emerald-600 hover:bg-emerald-700 text-white'
  },
  warning: {
    dot: 'bg-amber-500',
    border: 'border-amber-300',
    btn: 'bg-amber-600 hover:bg-amber-700 text-white'
  },
  danger: {
    dot: 'bg-red-600',
    border: 'border-red-200',
    btn: 'bg-red-600 hover:bg-red-700 text-white'
  },
  info: {
    dot: 'bg-[#0284c7]',
    border: 'border-sky-200',
    btn: 'bg-[#0284c7] hover:bg-sky-700 text-white'
  }
};

/**
 * Hộp thoại confirm / prompt / alert dùng chung cho 3 cổng nội bộ (thay thế popup mặc định trình duyệt).
 */
const PortalDialogInner: React.FC<{
  dialog: PortalDialogState;
  onClose: () => void;
}> = ({ dialog, onClose }) => {
  const [value, setValue] = useState(dialog.defaultValue || '');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dialog.onResolve(dialog.mode === 'prompt' ? null : dialog.mode === 'confirm' ? false : undefined);
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [dialog, onClose]);

  const tone = TONE_STYLES[dialog.tone || 'primary'];
  const cancelResult = dialog.mode === 'prompt' ? null : dialog.mode === 'confirm' ? false : undefined;

  const handleCancel = () => {
    dialog.onResolve(cancelResult);
    onClose();
  };

  const handleConfirm = () => {
    if (dialog.mode === 'prompt') {
      if (dialog.validate) {
        const msg = dialog.validate(value);
        if (msg) {
          setError(msg);
          return;
        }
      }
      dialog.onResolve(value);
      onClose();
      return;
    }
    dialog.onResolve(dialog.mode === 'confirm' ? true : undefined);
    onClose();
  };

  return (
    <div
      className="ui-fade-in fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="portal-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCancel();
      }}
    >
      <div
        className={clsx(
          'ui-pop-in w-full max-w-md bg-white border rounded-2xl shadow-2xl p-5 space-y-3.5 text-xs',
          tone.border
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className={clsx('w-2.5 h-2.5 rounded-full shrink-0', tone.dot)} />
            <h3 id="portal-dialog-title" className="text-sm font-semibold text-[#1e293b]">
              {dialog.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Đóng"
            className="p-1 rounded-md hover:bg-[#f1f5f9] text-[#334155]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {dialog.message && (
          <p className="text-[#1e293b] leading-relaxed whitespace-pre-line">{dialog.message}</p>
        )}

        {dialog.mode === 'prompt' && (
          <div className="space-y-1.5">
            {dialog.label && (
              <label className="block font-medium text-[#334155]">{dialog.label}</label>
            )}
            {dialog.multiline ? (
              <textarea
                rows={3}
                autoFocus
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (error) setError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleConfirm();
                  }
                }}
                placeholder={dialog.placeholder}
                className="w-full px-3 py-2 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857] resize-none"
              />
            ) : (
              <input
                type={dialog.inputType || 'text'}
                autoFocus
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (error) setError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleConfirm();
                  }
                }}
                placeholder={dialog.placeholder}
                className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
              />
            )}
          </div>
        )}

        {error && (
          <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          {dialog.mode !== 'alert' && (
            <button
              type="button"
              onClick={handleCancel}
              className="h-9 px-3.5 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] font-medium transition-colors"
            >
              {dialog.cancelText || 'Hủy'}
            </button>
          )}
          <button
            type="button"
            autoFocus={dialog.mode !== 'prompt'}
            onClick={handleConfirm}
            className={clsx('h-9 px-4 rounded-lg font-semibold transition-colors', tone.btn)}
          >
            {dialog.confirmText || 'Xác nhận'}
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Hộp thoại confirm / prompt / alert dùng chung cho 3 cổng nội bộ (remount theo key mỗi lần mở).
 */
export const PortalDialog: React.FC<{
  dialog: PortalDialogState | null;
  onClose: () => void;
}> = ({ dialog, onClose }) => {
  if (!dialog) return null;
  return <PortalDialogInner key={dialog.id ?? dialog.title} dialog={dialog} onClose={onClose} />;
};

/**
 * Thanh phân trang gọn gàng dùng chung cho các bảng trong Portal.
 */
export const PortalPagination: React.FC<{
  total: number;
  page: number;
  totalPages: number;
  from: number;
  to: number;
  onChange: (page: number) => void;
}> = ({ total, page, totalPages, from, to, onChange }) => {
  if (total === 0) return null;
  if (totalPages <= 1) {
    return (
      <div className="text-xs text-[#475569] pt-1">
        Hiển thị <strong className="text-[#1e293b]">{total}</strong> bản ghi
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[#475569]">
      <span>
        Hiển thị <strong className="text-[#1e293b]">{from}–{to}</strong> / {total} bản ghi (Trang {page}/{totalPages})
      </span>
      <div className="inline-flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#1e293b] inline-flex items-center gap-1 disabled:opacity-40 disabled:pointer-events-none"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Trước
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
          className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#1e293b] inline-flex items-center gap-1 disabled:opacity-40 disabled:pointer-events-none"
        >
          Sau
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
