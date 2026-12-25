import React, { useEffect, useRef, useState } from 'react';
import { MapPin, Trees, Mountain, Database, ArrowRight, LogIn, LogOut, UserCircle2, X } from 'lucide-react';
import clsx from 'clsx';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl } from '../../services/api';
import { type AuthUser, type ModuleMode } from '../../types/domain';

const MODULE_TABS: { id: ModuleMode; label: string; icon: React.ReactNode }[] = [
  { id: 'places', label: 'Địa danh', icon: <MapPin className="w-4 h-4" /> },
  { id: 'forest', label: 'Phủ rừng', icon: <Trees className="w-4 h-4" /> },
  { id: 'terrain', label: 'Địa hình', icon: <Mountain className="w-4 h-4" /> }
];

/**
 * Thanh điều hướng chính: chuyển đổi 3 phân hệ, đăng nhập nội bộ (không tự đăng ký) và kiểm tra trạng thái DB.
 */
export const TopNavbar: React.FC = () => {
  const moduleMode = useAppStore((state) => state.moduleMode);
  const setModuleMode = useAppStore((state) => state.setModuleMode);
  const authUser = useAppStore((state) => state.authUser);
  const initAuth = useAppStore((state) => state.initAuth);
  const setAuthSession = useAppStore((state) => state.setAuthSession);
  const logout = useAppStore((state) => state.logout);
  const selectedCommuneId = useAppStore((state) => state.selectedCommuneId);
  const dataStatus = useAppStore((state) => state.dataStatus);
  const fetchDataStatus = useAppStore((state) => state.fetchDataStatus);

  const [statusOpen, setStatusOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [confirmForceLogin, setConfirmForceLogin] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchDataStatus();
    initAuth();
  }, [fetchDataStatus, initAuth]);

  useEffect(() => {
    if (!statusOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setStatusOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStatusOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [statusOpen]);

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
  const canAccessPortal = isAdmin || isManager || authUser?.vai_tro === 'bien_tap';
  const portalBase = isAdmin ? '/admin/' : isManager ? '/phe-duyet/' : '/xu-ly/';
  const adminHref = selectedCommuneId
    ? `${portalBase}?ma_xa=${encodeURIComponent(selectedCommuneId)}`
    : portalBase;

  const tables = dataStatus?.tables || {};
  const readyCount = Object.values(tables).filter((t) => t.ready).length;
  const totalTables = Object.keys(tables).length;

  return (
    <>
      <header className="relative bg-white border-b border-[#d8e4e0] shadow-xs z-30 font-sans shrink-0">
        <div className="h-[3px] w-full bg-gradient-to-r from-[#0f766e] via-[#0d9488] to-[#0284c7]" />
        <div className="h-16 flex items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#0f766e]/12 to-[#0284c7]/12 border border-[#0f766e]/20 flex items-center justify-center shrink-0">
              <Trees className="w-5 h-5 text-[#0f766e]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="hidden sm:block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#0f766e]">
                WEBGIS THÁI NGUYÊN
              </span>
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-[#0f241f] truncate">
                Địa danh &amp; <span className="text-[#0f766e] font-semibold">Lớp phủ Rừng</span>
              </h1>
            </div>
          </div>

          <nav
            aria-label="Phân hệ chức năng"
            className="flex items-center bg-[#edf4f2] border border-[#d8e4e0] p-1 rounded-lg gap-1 shrink-0"
          >
            {MODULE_TABS.map((tab) => {
              const active = moduleMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setModuleMode(tab.id)}
                  className={clsx(
                    'px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors',
                    active
                      ? 'bg-[#0f766e] text-white shadow-xs'
                      : 'text-[#475e58] hover:text-[#0f241f] hover:bg-white/70'
                  )}
                >
                  {tab.icon}
                  <span className="hidden md:inline">{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <div ref={popoverRef} className="relative">
                <button
                  type="button"
                  onClick={() => setStatusOpen((prev) => !prev)}
                  className="h-9 px-2.5 rounded-lg border border-[#d8e4e0] bg-[#f4f8f7] hover:bg-[#edf4f2] text-xs text-[#0f241f] flex items-center gap-1.5 transition-colors"
                  title="Trạng thái bảng dữ liệu PostGIS"
                >
                  <Database className="w-3.5 h-3.5 text-[#0f766e]" />
                  <span className="hidden sm:inline font-mono">
                    {totalTables > 0 ? `${readyCount}/${totalTables} bảng` : 'DB'}
                  </span>
                </button>

                {statusOpen && (
                  <div className="absolute right-0 mt-2 w-72 bg-white border border-[#d8e4e0] rounded-xl shadow-lg p-3 z-50">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#edf4f2]">
                      <span className="text-xs font-semibold text-[#0f241f]">Trạng thái CSDL</span>
                      <span className="text-[11px] font-mono text-[#0f766e]">
                        {dataStatus?.database || 'DATN_TN'}
                      </span>
                    </div>
                    <ul className="space-y-1.5 text-xs max-h-72 overflow-y-auto">
                      {Object.entries(tables).map(([name, info]) => (
                        <li key={name} className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[#0f241f] truncate">{name}</span>
                          <span
                            className={clsx(
                              'px-1.5 py-0.5 rounded text-[11px] font-medium shrink-0',
                              info.ready
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            )}
                          >
                            {info.ready ? `${info.count} dòng` : 'Chờ dữ liệu'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {authUser ? (
              <div className="flex items-center gap-1.5">
                <div className="hidden lg:flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-[#edf4f2] border border-[#0f766e]/25 text-xs text-[#0f241f]">
                  <UserCircle2 className="w-4 h-4 text-[#0f766e]" />
                  <span className="font-medium max-w-[160px] truncate">{authUser.ho_ten}</span>
                </div>
                {canAccessPortal && (
                  <a
                    href={adminHref}
                    className="h-9 px-3 rounded-lg bg-[#0f241f] hover:bg-[#0f766e] text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <span className="hidden sm:inline">
                      {isAdmin ? 'Quản trị' : isManager ? 'Phê duyệt' : 'Xử lý GIS'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => logout()}
                  title="Đăng xuất"
                  className="h-9 px-2.5 rounded-lg border border-[#d8e4e0] bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-xs text-[#475e58] flex items-center gap-1 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setLoginErr(null);
                  setConfirmForceLogin(false);
                  setLoginOpen(true);
                }}
                className="h-9 px-3 rounded-lg bg-[#0f766e] hover:opacity-90 text-white text-xs font-medium flex items-center gap-1.5 transition-opacity"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Đăng nhập</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {loginOpen && (
        <div className="fixed inset-0 z-50 bg-[#0f241f]/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white border border-[#d8e4e0] rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-[#edf4f2] border-b border-[#d8e4e0]">
              <div>
                <h2 className="text-sm font-bold text-[#0f241f]">Đăng nhập cán bộ</h2>
                <p className="text-[11px] text-[#475e58]">Tài khoản do Quản trị viên cấp (không tự đăng ký).</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmForceLogin(false);
                  setLoginOpen(false);
                }}
                className="p-1 rounded hover:bg-[#d8e4e0] text-[#475e58]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleLogin} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-[#475e58] mb-1">Tên đăng nhập</label>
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
                  className="w-full h-9 px-3 rounded-lg border border-[#d8e4e0] bg-[#f4f8f7] focus:outline-none focus:border-[#0f766e]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475e58] mb-1">Mật khẩu</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setConfirmForceLogin(false);
                  }}
                  placeholder="••••••••"
                  className="w-full h-9 px-3 rounded-lg border border-[#d8e4e0] bg-[#f4f8f7] focus:outline-none focus:border-[#0f766e]"
                />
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
                    className="px-3 h-9 rounded-lg border border-[#d8e4e0] bg-white text-[#475e58] font-medium hover:bg-[#edf4f2]"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="w-full h-9 rounded-lg bg-[#0f766e] text-white font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {loginBusy ? 'Đang xác thực...' : 'Đăng nhập'}
                </button>
              )}
            </form>
          </div>
        </div>
      )}
    </>
  );
};
