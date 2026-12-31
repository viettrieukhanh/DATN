import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  LogOut,
  MapPin,
  Mountain,
  Trees,
  UserCircle2,
  Wrench,
  X
} from 'lucide-react';
import clsx from 'clsx';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl } from '../../services/api';
import { type AuthUser, type ModuleMode } from '../../types/domain';
import { ChangePasswordModal } from '../ui/ChangePasswordModal';

const MODULE_TABS: { id: ModuleMode; label: string; icon: React.ReactNode }[] = [
  { id: 'places', label: 'Địa danh', icon: <MapPin className="w-4 h-4" /> },
  { id: 'forest', label: 'Phủ rừng', icon: <Trees className="w-4 h-4" /> },
  { id: 'terrain', label: 'Địa hình', icon: <Mountain className="w-4 h-4" /> }
];

const PORTAL_DENIED_MSG = 'Tài khoản hiện tại không có quyền truy cập cổng nội bộ tương ứng.';

function isAllowedPortalPath(p: string | null): boolean {
  return Boolean(p && /^\/(admin|phe-duyet|xu-ly|kiem-lam)(\/)?$/.test(p));
}

/**
 * Thanh điều hướng chính: chuyển đổi 3 phân hệ, đăng nhập nội bộ (không tự đăng ký) và kiểm tra trạng thái DB.
 */
export const TopNavbar: React.FC = () => {
  const moduleMode = useAppStore((state) => state.moduleMode);
  const setModuleMode = useAppStore((state) => state.setModuleMode);
  const authUser = useAppStore((state) => state.authUser);
  const authToken = useAppStore((state) => state.authToken);
  const initAuth = useAppStore((state) => state.initAuth);
  const setAuthSession = useAppStore((state) => state.setAuthSession);
  const setSessionNotice = useAppStore((state) => state.setSessionNotice);
  const logout = useAppStore((state) => state.logout);
  const selectedCommuneId = useAppStore((state) => state.selectedCommuneId);
  const isSidebarCollapsed = useAppStore((state) => state.isSidebarCollapsed);
  const isTerrain3D = useAppStore((state) => state.isTerrain3D);
  const setIsTerrain3D = useAppStore((state) => state.setIsTerrain3D);
  const isToolsRibbonOpen = useAppStore((state) => state.isToolsRibbonOpen);
  const toggleToolsRibbon = useAppStore((state) => state.toggleToolsRibbon);
  const isPointInspectMode = useAppStore((state) => state.isPointInspectMode);
  const measureMode = useAppStore((state) => state.measureMode);
  const isPlaceEditMode = useAppStore((state) => state.isPlaceEditMode);
  const fetchDataStatus = useAppStore((state) => state.fetchDataStatus);

  const [loginOpen, setLoginOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('login') === '1' && !authToken;
  });
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showLoginPwd, setShowLoginPwd] = useState(false);
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [confirmForceLogin, setConfirmForceLogin] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);
  const pendingPortalNextRef = useRef<string | null>(null);
  const queryHandledRef = useRef(false);

  useEffect(() => {
    fetchDataStatus();
    initAuth();
  }, [fetchDataStatus, initAuth]);

  // Đóng modal đăng nhập bằng phím Escape
  useEffect(() => {
    if (!loginOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setConfirmForceLogin(false);
        setShowLoginPwd(false);
        setLoginOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [loginOpen]);

  // Xử lý chuyển hướng từ cổng nội bộ (/admin, /phe-duyet, /xu-ly) về trang đăng nhập chung
  useEffect(() => {
    if (queryHandledRef.current || typeof window === 'undefined') return;
    queryHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const hasLogin = params.get('login') === '1';
    const nextParam = params.get('next');
    const hasDenied = params.get('portal_denied') === '1';
    if (!hasLogin && !nextParam && !hasDenied) return;

    if (hasDenied) {
      setSessionNotice(PORTAL_DENIED_MSG);
    }
    if (hasLogin) {
      pendingPortalNextRef.current = isAllowedPortalPath(nextParam) ? nextParam : null;
    }

    params.delete('login');
    params.delete('next');
    params.delete('portal_denied');
    const rest = params.toString();
    const cleanUrl = `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
  }, [setSessionNotice]);

  async function submitLogin(force = false) {
    setLoginBusy(true);
    setLoginErr(null);
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password, force })
      });
      const payload = (await res.json()) as {
        success?: boolean;
        token?: string;
        user?: AuthUser;
        code?: string;
        error?: string;
      };
      if (res.status === 409 && payload.code === 'SESSION_ACTIVE') {
        setConfirmForceLogin(true);
        setLoginErr(payload.error || 'Tài khoản này đang được sử dụng ở nơi khác.');
        return;
      }
      if (!res.ok || !payload.token || !payload.user) {
        setConfirmForceLogin(false);
        setLoginErr(payload.error || 'Đăng nhập thất bại.');
        return;
      }
      setConfirmForceLogin(false);
      setAuthSession(payload.token, payload.user);
      setLoginOpen(false);
      setUsername('');
      setPassword('');
      setShowLoginPwd(false);

      const requestedPortal = pendingPortalNextRef.current;
      pendingPortalNextRef.current = null;
      if (requestedPortal) {
        const role = payload.user.vai_tro;
        if (/^\/kiem-lam/.test(requestedPortal)) {
          if (role === 'kiem_lam' || role === 'quan_tri') {
            window.location.href = '/kiem-lam/';
            return;
          }
          setSessionNotice(PORTAL_DENIED_MSG);
          return;
        }
        if (role === 'quan_tri' || role === 'quan_ly' || role === 'bien_tap') {
          window.location.href = role === 'quan_tri' ? '/admin/' : role === 'quan_ly' ? '/phe-duyet/' : '/xu-ly/';
          return;
        }
        setSessionNotice(PORTAL_DENIED_MSG);
      }
    } catch {
      setLoginErr('Không kết nối được tới máy chủ API.');
    } finally {
      setLoginBusy(false);
    }
  }

  function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    submitLogin(false);
  }

  const isAdmin = authUser?.vai_tro === 'quan_tri';
  const isManager = authUser?.vai_tro === 'quan_ly';
  const isRanger = authUser?.vai_tro === 'kiem_lam';
  const canAccessPortal = isAdmin || isManager || isRanger || authUser?.vai_tro === 'bien_tap';
  const portalBase = isAdmin ? '/admin/' : isManager ? '/phe-duyet/' : isRanger ? '/kiem-lam/' : '/xu-ly/';
  const adminHref = selectedCommuneId
    ? `${portalBase}?ma_xa=${encodeURIComponent(selectedCommuneId)}`
    : portalBase;

  const hasActiveTool = isPointInspectMode || measureMode !== 'none' || isPlaceEditMode;

  return (
    <>
      <header
        className={clsx(
          'pointer-events-none absolute top-3 sm:top-4 inset-x-3 sm:inset-x-4 z-30 flex items-center justify-between xl:justify-end gap-2 transition-[padding] duration-200',
          isSidebarCollapsed ? 'md:pl-[192px] xl:pl-0' : 'md:pl-[364px] xl:pl-0'
        )}
      >
        <div className="flex justify-start xl:absolute xl:left-1/2 xl:-translate-x-1/2 min-w-0">
          <nav
            aria-label="Phân hệ chức năng"
            className="pointer-events-auto flex items-center bg-white border border-slate-200 shadow-[0_8px_24px_rgba(15,23,42,0.08)] p-1 rounded-full gap-0.5 shrink-0"
          >
            {MODULE_TABS.map((tab) => {
              const active = moduleMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  title={tab.label}
                  aria-label={tab.label}
                  onClick={() => setModuleMode(tab.id)}
                  className={clsx(
                    'h-9 px-2.5 xl:px-3.5 rounded-full text-[13px] flex items-center gap-1.5 transition-[background-color,color,box-shadow,transform] duration-200 ease-out active:scale-[0.97] whitespace-nowrap',
                    active
                      ? 'bg-emerald-700 text-white shadow-xs font-medium'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100 font-medium'
                  )}
                >
                  <span className={active ? 'text-white' : 'text-slate-600'}>{tab.icon}</span>
                  <span className="hidden xl:inline">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pointer-events-auto flex items-center gap-1 bg-white border border-slate-200 shadow-[0_8px_24px_rgba(15,23,42,0.08)] p-1 rounded-full shrink-0">
          <button
            type="button"
            aria-expanded={isToolsRibbonOpen}
            onClick={toggleToolsRibbon}
            className={clsx(
              'relative h-9 px-2.5 lg:px-3 rounded-full text-[13px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap border',
              isToolsRibbonOpen || hasActiveTool
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'border-transparent text-slate-700 hover:text-slate-900 hover:bg-slate-100'
            )}
            title="Mở/đóng thanh nhóm công cụ"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Công cụ</span>
            <ChevronDown
              className={clsx(
                'w-3.5 h-3.5 opacity-80 transition-transform duration-200 ease-out',
                isToolsRibbonOpen && 'rotate-180'
              )}
            />
            {!isToolsRibbonOpen && hasActiveTool && (
              <span className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-600 ring-2 ring-white" />
            )}
          </button>

          <span className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" aria-hidden="true" />

          <div
            role="group"
            aria-label="Chế độ hiển thị 2D hoặc 3D"
            className="flex items-center bg-slate-100 p-0.5 rounded-full h-9 gap-0.5"
          >
            <button
              type="button"
              aria-pressed={!isTerrain3D}
              onClick={() => setIsTerrain3D(false)}
              className={clsx(
                'px-2 sm:px-2.5 h-full rounded-full text-[12.5px] transition-all',
                !isTerrain3D
                  ? 'bg-white text-emerald-800 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900 font-medium'
              )}
            >
              2D
            </button>
            <button
              type="button"
              aria-pressed={isTerrain3D}
              onClick={() => setIsTerrain3D(true)}
              className={clsx(
                'px-2 sm:px-2.5 h-full rounded-full text-[12.5px] flex items-center gap-1 transition-all',
                isTerrain3D
                  ? 'bg-white text-emerald-800 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900 font-medium'
              )}
            >
              <Mountain className="w-3.5 h-3.5" />
              <span>3D</span>
            </button>
          </div>

          <span className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" aria-hidden="true" />

          {authUser ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setChangePwdOpen(true)}
                title="Đổi mật khẩu tài khoản"
                className="flex items-center gap-1.5 h-9 px-2 lg:px-2.5 rounded-full bg-slate-100 hover:bg-slate-200/80 text-[12.5px] text-slate-900 transition-colors"
              >
                <UserCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="hidden xl:inline font-medium max-w-[130px] truncate">{authUser.ho_ten}</span>
                <KeyRound className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              </button>
              {canAccessPortal && (
                <a
                  href={adminHref}
                  className="h-9 px-2.5 lg:px-3 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-[12.5px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <span className="hidden lg:inline">
                    {isAdmin ? 'Quản trị' : isManager ? 'Phê duyệt' : isRanger ? 'Kiểm lâm' : 'Xử lý'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => logout()}
                title="Đăng xuất"
                className="h-9 w-9 rounded-full hover:bg-red-50 text-slate-600 hover:text-red-700 flex items-center justify-center transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="Đăng nhập"
              title="Đăng nhập"
              onClick={() => {
                setLoginErr(null);
                setConfirmForceLogin(false);
                setLoginOpen(true);
              }}
              className="h-9 px-2.5 lg:px-3.5 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-[13px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Đăng nhập</span>
            </button>
          )}
        </div>
      </header>

      {loginOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setConfirmForceLogin(false);
              setShowLoginPwd(false);
              setLoginOpen(false);
            }
          }}
          className="ui-fade-in fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="ui-pop-in w-full max-w-sm bg-white border border-[#e6ebf1] rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-[#f1f5f9] border-b border-[#e6ebf1]">
              <div>
                <h2 id="login-modal-title" className="text-sm font-semibold text-[#1e293b]">Đăng nhập cán bộ</h2>
                <p className="text-[11px] text-[#334155]">Tài khoản do Quản trị viên cấp (không tự đăng ký).</p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => {
                  setConfirmForceLogin(false);
                  setShowLoginPwd(false);
                  setLoginOpen(false);
                }}
                className="p-1 rounded hover:bg-[#e2e8f0] text-[#334155]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleLogin} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">Tên đăng nhập</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setConfirmForceLogin(false);
                  }}
                  placeholder="VD: diachinh, bientap, admin"
                  className="w-full h-9 px-3 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:outline-none focus:border-[#047857]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">Mật khẩu</label>
                <div className="relative">
                  <input
                    type={showLoginPwd ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setConfirmForceLogin(false);
                    }}
                    placeholder="••••••••"
                    className="w-full h-9 pl-3 pr-9 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] focus:bg-white focus:outline-none focus:border-[#047857]"
                  />
                  <button
                    type="button"
                    aria-label={showLoginPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    title={showLoginPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    onClick={() => setShowLoginPwd((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#475569] hover:text-[#1e293b] hover:bg-[#e2e8f0]/70 transition-colors"
                  >
                    {showLoginPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              {loginErr && (
                <p className={`text-[11px] rounded-lg px-2.5 py-1.5 border ${
                  confirmForceLogin
                    ? 'text-amber-900 bg-amber-50 border-amber-200'
                    : 'text-red-700 bg-red-50 border-red-200'
                }`}>
                  {loginErr}
                </p>
              )}
              {confirmForceLogin ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={loginBusy}
                    onClick={() => submitLogin(true)}
                    className="flex-1 h-9 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-50"
                  >
                    {loginBusy ? 'Đang xử lý...' : 'Đăng nhập & Ngắt phiên cũ'}
                  </button>
                  <button
                    type="button"
                    disabled={loginBusy}
                    onClick={() => {
                      setConfirmForceLogin(false);
                      setLoginErr(null);
                    }}
                    className="px-3 h-9 rounded-lg border border-[#e6ebf1] bg-white text-[#334155] font-medium hover:bg-[#f1f5f9]"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="w-full h-9 rounded-lg bg-[#047857] text-white font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {loginBusy ? 'Đang xác thực...' : 'Đăng nhập'}
                </button>
              )}
            </form>
          </div>
        </div>
      )}

      <ChangePasswordModal
        open={changePwdOpen}
        authToken={authToken}
        username={authUser?.username}
        onClose={() => setChangePwdOpen(false)}
        onSessionExpired={(msg) => {
          logout(false);
          setSessionNotice(msg || 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.');
        }}
      />
    </>
  );
};
