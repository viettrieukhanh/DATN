import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { apiUrl } from '../../services/api';

interface ChangePasswordModalProps {
  open: boolean;
  authToken: string | null;
  username?: string;
  onClose: () => void;
  onSessionExpired?: (msg?: string) => void;
}

/**
 * Modal cho phép tài khoản đang đăng nhập tự đổi mật khẩu của chính mình.
 * Dùng chung cho TopNavbar (bản đồ chính) và PortalApp (/admin, /phe-duyet, /xu-ly).
 */
const ChangePasswordModalInner: React.FC<Omit<ChangePasswordModalProps, 'open'>> = ({
  authToken,
  username,
  onClose,
  onSessionExpired
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cur = currentPassword.trim();
    const next = newPassword.trim();
    const conf = confirmPassword.trim();

    if (!cur || !next || !conf) {
      setError('Vui lòng điền đầy đủ các trường mật khẩu.');
      return;
    }
    if (next.length < 6) {
      setError('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    if (next === cur) {
      setError('Mật khẩu mới phải khác mật khẩu hiện tại.');
      return;
    }
    if (next !== conf) {
      setError('Xác nhận mật khẩu mới không khớp.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/change-password'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({
          current_password: cur,
          new_password: next
        })
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.status === 401 && onSessionExpired) {
        onSessionExpired(data.error);
        onClose();
        return;
      }
      if (!res.ok) {
        setError(data.error || `Đổi mật khẩu thất bại (HTTP ${res.status}).`);
        return;
      }
      setSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      setError('Không kết nối được tới máy chủ API.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="ui-fade-in fixed inset-0 z-[75] bg-[#0f172a]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-pwd-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ui-pop-in w-full max-w-sm bg-white border border-[#e6ebf1] rounded-2xl shadow-2xl overflow-hidden text-xs">
        <div className="px-4 py-3 bg-[#f8fafc] border-b border-[#f1f5f9] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="w-4 h-4 text-[#059669] shrink-0" />
            <div className="min-w-0">
              <h2 id="change-pwd-title" className="text-sm font-semibold text-[#1e293b] truncate">
                Đổi mật khẩu
              </h2>
              {username && (
                <p className="text-[11px] font-mono text-[#475569] truncate">@{username}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1 rounded-md hover:bg-[#e2e8f0] text-[#334155]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {success ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed font-medium">
                  Đã cập nhật mật khẩu thành công. Phiên đăng nhập hiện tại vẫn được giữ nguyên.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full h-9 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white font-semibold"
              >
                Đóng
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block font-medium text-[#334155] mb-1">Mật khẩu hiện tại</label>
                <div className="relative">
                  <input
                    type={showPwd ? 'text' : 'password'}
                    autoFocus
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full h-9 pl-3 pr-9 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    title={showPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#475569] hover:text-[#1e293b]"
                  >
                    {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#334155] mb-1">
                  Mật khẩu mới (≥6 ký tự)
                </label>
                <input
                  type={showPwd ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#334155] mb-1">
                  Xác nhận mật khẩu mới
                </label>
                <input
                  type={showPwd ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-red-700 font-medium">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-3.5 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#334155] font-medium"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white font-semibold disabled:opacity-50"
                >
                  {submitting ? 'Đang lưu...' : 'Cập nhật mật khẩu'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({ open, ...rest }) => {
  if (!open) return null;
  return <ChangePasswordModalInner {...rest} />;
};
