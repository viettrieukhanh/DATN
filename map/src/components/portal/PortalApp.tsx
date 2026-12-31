import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileUp,
  GitPullRequest,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  RefreshCw,
  Users,
  X
} from 'lucide-react';
import clsx from 'clsx';
import { useAppStore } from '../../store/useAppStore';
import { apiUrl } from '../../services/api';
import type {
  AuthUser,
  PlaceGroup,
  ProposalHistoryRecord,
  ProposalRecord,
  SystemDataStatus
} from '../../types/domain';
import {
  PORTAL_ROLE_META,
  PORTAL_TABLE_LABELS,
  isPortalRole,
  type PortalBatchRecord,
  type PortalTabId,
  type PortalUserRecord,
  type ServerStatusSnapshot
} from './portalTypes';
import { PortalDialog, type PortalDialogState } from './PortalDialog';
import { OverviewTab } from './OverviewTab';
import { MonitorTab } from './MonitorTab';
import { UsersTab } from './UsersTab';
import { GeoJsonImportTab } from './GeoJsonImportTab';
import { BatchesTab } from './BatchesTab';
import { ProposalsTab } from './ProposalsTab';
import { ChangePasswordModal } from '../ui/ChangePasswordModal';

interface NavItemDef {
  id: PortalTabId;
  label: string;
  icon: React.FC<{ className?: string }>;
  badge?: number;
  badgeTone?: 'amber' | 'sky' | 'red';
}

/**
 * Khung ứng dụng gộp cho 3 cổng nội bộ (/admin, /phe-duyet, /xu-ly).
 * Mỗi vai trò có sidebar riêng và tab mặc định phù hợp, dùng chung phiên đăng nhập & WebSocket /ws/session với bản đồ chính.
 */
export const PortalApp: React.FC = () => {
  const authToken = useAppStore((s) => s.authToken);
  const authUser = useAppStore((s) => s.authUser);
  const setAuthSession = useAppStore((s) => s.setAuthSession);
  const logout = useAppStore((s) => s.logout);
  const sessionNotice = useAppStore((s) => s.sessionNotice);
  const setSessionNotice = useAppStore((s) => s.setSessionNotice);

  const [authChecking, setAuthChecking] = useState(true);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PortalTabId>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [dataStatus, setDataStatus] = useState<SystemDataStatus | null>(null);
  const [monitorSnapshot, setMonitorSnapshot] = useState<ServerStatusSnapshot | null>(null);
  const [points, setPoints] = useState<ProposalRecord[]>([]);
  const [lines, setLines] = useState<ProposalRecord[]>([]);
  const [history, setHistory] = useState<ProposalHistoryRecord[]>([]);
  const [batches, setBatches] = useState<PortalBatchRecord[]>([]);
  const [users, setUsers] = useState<PortalUserRecord[]>([]);
  const [dialog, setDialog] = useState<PortalDialogState | null>(null);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  const initializedRoleRef = useRef<string | null>(null);
  const dialogSeqRef = useRef(0);
  const sessionNoticeRef = useRef<string | null>(sessionNotice);
  useEffect(() => {
    sessionNoticeRef.current = sessionNotice;
  }, [sessionNotice]);

  const openDialog = useCallback((opts: Omit<PortalDialogState, 'onResolve' | 'id'>) => {
    const id = ++dialogSeqRef.current;
    return new Promise<string | boolean | undefined | null>((resolve) => {
      setDialog({ ...opts, id, onResolve: resolve });
    });
  }, []);

  const handleSessionExpired = useCallback(
    (msg?: string) => {
      logout(false);
      setSessionNotice(
        msg || 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại từ bản đồ chính.'
      );
    },
    [logout, setSessionNotice]
  );

  const apiFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const hasBody = options.body !== undefined && options.body !== null;
      const headers: Record<string, string> = {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...((options.headers as Record<string, string>) || {})
      };
      const res = await fetch(apiUrl(url), { ...options, headers });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.status === 401 && !url.startsWith('/api/auth/login') && authToken) {
        handleSessionExpired(typeof data.error === 'string' ? data.error : undefined);
      }
      return { res, data };
    },
    [authToken, handleSessionExpired]
  );

  const [verifyNonce, setVerifyNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!authToken) {
        if (sessionNoticeRef.current) return;
        window.location.replace(`/?login=1&next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      try {
        const res = await fetch(apiUrl('/api/auth/me'), {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          logout(false);
          window.location.replace(`/?login=1&next=${encodeURIComponent(window.location.pathname)}`);
          return;
        }
        if (!res.ok) {
          setConnectError('Máy chủ tạm thời gián đoạn, vui lòng thử lại sau ít giây.');
          setAuthChecking(false);
          return;
        }
        const payload = (await res.json().catch(() => ({}))) as { user?: AuthUser };
        if (cancelled) return;
        if (!payload.user || !isPortalRole(payload.user.vai_tro)) {
          window.location.replace('/?portal_denied=1');
          return;
        }
        setAuthSession(authToken, payload.user);
        const role = payload.user.vai_tro;
        const expectedPath = role === 'quan_tri' ? '/admin/' : role === 'quan_ly' ? '/phe-duyet/' : '/xu-ly/';
        if (window.location.pathname !== expectedPath) {
          window.history.replaceState({}, '', expectedPath + window.location.search);
        }
        if (initializedRoleRef.current !== role) {
          initializedRoleRef.current = role;
          setActiveTab(role === 'quan_tri' ? 'overview' : role === 'quan_ly' ? 'batches' : 'proposals');
        }
        document.title =
          role === 'quan_tri'
            ? 'Quản trị Hệ thống — WebGIS Thái Nguyên'
            : role === 'quan_ly'
              ? 'Phê duyệt Dữ liệu — WebGIS Thái Nguyên'
              : 'Biên tập bản đồ — WebGIS Thái Nguyên';
        setConnectError(null);
        setAuthChecking(false);
      } catch {
        if (!cancelled) {
          setConnectError('Không kết nối được tới máy chủ API.');
          setAuthChecking(false);
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [authToken, verifyNonce, logout, setAuthSession]);

  const isAdmin = authUser?.vai_tro === 'quan_tri';
  const isManager = authUser?.vai_tro === 'quan_ly';
  const isEditor = authUser?.vai_tro === 'bien_tap';

  const loadAll = useCallback(async () => {
    if (!authToken || !authUser || !isPortalRole(authUser.vai_tro)) return;
    setIsRefreshing(true);
    try {
      const reqs = [
        apiFetch('/api/proposals/points'),
        apiFetch('/api/proposals/lines'),
        apiFetch('/api/proposals/history'),
        apiFetch('/api/admin/import/batches')
      ];
      if (authUser.vai_tro === 'quan_tri') {
        reqs.push(apiFetch('/api/system/data-status'));
        reqs.push(apiFetch('/api/admin/users'));
        reqs.push(apiFetch('/api/admin/server-status'));
      }
      const [ptsOut, linesOut, histOut, batchOut, sysOut, userOut, monOut] = await Promise.all(reqs);

      const ptsData = ptsOut.data as { ready?: boolean; data?: ProposalRecord[] };
      const linesData = linesOut.data as { ready?: boolean; data?: ProposalRecord[] };
      const histData = histOut.data as { ready?: boolean; data?: ProposalHistoryRecord[] };
      const batchData = batchOut.data as { ready?: boolean; data?: PortalBatchRecord[] };

      setPoints(ptsData.ready && Array.isArray(ptsData.data) ? ptsData.data : []);
      setLines(linesData.ready && Array.isArray(linesData.data) ? linesData.data : []);
      setHistory(histData.ready && Array.isArray(histData.data) ? histData.data : []);
      setBatches(batchData.ready && Array.isArray(batchData.data) ? batchData.data : []);

      if (sysOut && sysOut.res.ok) {
        setDataStatus(sysOut.data as unknown as SystemDataStatus);
      }
      if (userOut && userOut.res.ok) {
        const uData = userOut.data as { ready?: boolean; data?: PortalUserRecord[] };
        setUsers(uData.ready && Array.isArray(uData.data) ? uData.data : []);
      }
      if (monOut && monOut.res.ok) {
        setMonitorSnapshot(monOut.data as unknown as ServerStatusSnapshot);
      }
    } catch {
      // Giữ dữ liệu hiện tại nếu mạng chập chờn
    } finally {
      setIsRefreshing(false);
    }
  }, [authToken, authUser, apiFetch]);

  const initialLoadedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (authChecking || !authUser || !isPortalRole(authUser.vai_tro)) return;
    const key = `${authUser.id}:${authUser.vai_tro}`;
    if (initialLoadedKeyRef.current === key) return;
    initialLoadedKeyRef.current = key;
    const timer = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authChecking, authUser, loadAll]);

  // Tự động cập nhật giám sát server mỗi 5s (chỉ Quản trị viên)
  useEffect(() => {
    if (authChecking || !isAdmin) return;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const { res, data } = await apiFetch('/api/admin/server-status');
        if (res.ok) setMonitorSnapshot(data as unknown as ServerStatusSnapshot);
      } catch { /* ignore */ }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [authChecking, isAdmin, apiFetch]);

  // Đồng bộ liên tab trình duyệt
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'webgis_portal_sync' && authUser) void loadAll();
    };
    const onVisible = () => {
      if (!document.hidden && authUser) void loadAll();
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authUser, loadAll]);

  const countAcceptedProposals = useCallback(
    (sourceTable: PlaceGroup) =>
      [...points, ...lines].filter(
        (r) => r.source_table === sourceTable && r.trang_thai === 'dang_xu_ly'
      ).length,
    [points, lines]
  );

  const pendingBatchesCount = useMemo(
    () => batches.filter((b) => b.trang_thai === 'cho_duyet').length,
    [batches]
  );
  const openProposalsCount = points.length + lines.length;
  const onlineUsersCount = useMemo(
    () => users.filter((u) => u.is_online).length,
    [users]
  );

  const rejectedLatestBatches = useMemo(() => {
    if (!isEditor) return [];
    const latestByTable = new Map<string, PortalBatchRecord>();
    for (const b of batches) {
      if (!latestByTable.has(b.source_table)) {
        latestByTable.set(b.source_table, b);
      }
    }
    return [...latestByTable.values()].filter((b) => b.trang_thai === 'tu_choi');
  }, [isEditor, batches]);

  const navItems: NavItemDef[] = useMemo(() => {
    if (isAdmin) {
      return [
        { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
        { id: 'monitor', label: 'Giám sát Server', icon: Activity },
        { id: 'users', label: 'Tài khoản', icon: Users, badge: users.length || undefined, badgeTone: 'sky' },
        { id: 'batches', label: 'Lô GeoJSON', icon: Layers, badge: pendingBatchesCount || undefined, badgeTone: 'amber' },
        { id: 'proposals', label: 'Đề xuất địa danh', icon: GitPullRequest, badge: openProposalsCount || undefined, badgeTone: 'sky' },
        { id: 'import', label: 'Nộp GeoJSON', icon: FileUp }
      ];
    }
    if (isManager) {
      return [
        { id: 'batches', label: 'Lô chờ duyệt', icon: Layers, badge: pendingBatchesCount || undefined, badgeTone: 'amber' },
        { id: 'proposals', label: 'Đề xuất địa danh', icon: GitPullRequest, badge: openProposalsCount || undefined, badgeTone: 'sky' }
      ];
    }
    return [
      { id: 'proposals', label: 'Đề xuất địa danh', icon: GitPullRequest, badge: openProposalsCount || undefined, badgeTone: 'sky' },
      { id: 'import', label: 'Nộp GeoJSON', icon: FileUp },
      {
        id: 'batches',
        label: 'Lô đã nộp',
        icon: Layers,
        badge: rejectedLatestBatches.length || pendingBatchesCount || undefined,
        badgeTone: rejectedLatestBatches.length > 0 ? 'red' : 'amber'
      }
    ];
  }, [isAdmin, isManager, users.length, pendingBatchesCount, openProposalsCount, rejectedLatestBatches.length]);

  const activeNavMeta = navItems.find((i) => i.id === activeTab) || navItems[0];
  const portalEyebrow = isAdmin
    ? 'Quản trị Hệ thống'
    : isManager
      ? 'Cán bộ Quản lý'
      : 'Biên tập bản đồ';

  const handleLogout = () => {
    logout(true);
    window.location.href = '/';
  };

  if (connectError) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#e6ebf1] rounded-2xl p-6 shadow-sm space-y-3 text-xs">
          <h2 className="text-base font-semibold text-[#1e293b]">Không thể kết nối máy chủ</h2>
          <p className="text-[#334155] leading-relaxed">{connectError}</p>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setAuthChecking(true);
                setConnectError(null);
                setVerifyNonce((n) => n + 1);
              }}
              className="flex-1 h-9 rounded-lg bg-[#047857] hover:bg-[#065f46] text-white font-semibold"
            >
              Thử lại
            </button>
            <a
              href="/"
              className="h-9 px-3 rounded-lg border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-[#1e293b] font-medium flex items-center"
            >
              ← Bản đồ WebGIS
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (authChecking || !authUser || !isPortalRole(authUser.vai_tro)) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center text-sm text-[#334155]">
        Đang xác thực phiên làm việc...
      </div>
    );
  }

  const roleMeta = PORTAL_ROLE_META[authUser.vai_tro];

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full">
      <div className="px-3 py-3 border-b border-[#e6ebf1] flex items-center justify-between gap-2">
        {(!sidebarCollapsed || isMobile) && (
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#059669] truncate">
              {portalEyebrow}
            </p>
            <p className="text-xs font-semibold text-[#1e293b] truncate mt-0.5">
              WebGIS Thái Nguyên
            </p>
          </div>
        )}
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-1.5 rounded-lg hover:bg-[#f1f5f9] text-[#334155]"
            aria-label="Đóng menu"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            className="p-1.5 rounded-lg hover:bg-[#f1f5f9] text-[#334155] mx-auto"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        )}
      </div>

      <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                if (isMobile) setMobileMenuOpen(false);
              }}
              title={sidebarCollapsed && !isMobile ? item.label : undefined}
              className={clsx(
                'w-full h-10 px-2.5 rounded-xl flex items-center gap-2.5 text-xs font-medium transition-[background-color,color,transform] duration-200 ease-out active:scale-[0.98]',
                sidebarCollapsed && !isMobile && 'justify-center px-0',
                active
                  ? 'bg-[#047857] text-white shadow-xs'
                  : 'text-[#1e293b] hover:bg-[#f1f5f9]'
              )}
            >
              <Icon className={clsx('w-4 h-4 shrink-0', active ? 'text-white' : 'text-[#059669]')} />
              {(!sidebarCollapsed || isMobile) && (
                <>
                  <span className="truncate flex-1 text-left">{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      className={clsx(
                        'px-1.5 py-0.5 rounded-full text-[11px] font-medium tabular-nums shrink-0',
                        active
                          ? 'bg-white/20 text-white'
                          : item.badgeTone === 'red'
                            ? 'bg-red-100 text-red-700'
                            : item.badgeTone === 'amber'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-sky-100 text-sky-800'
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </button>
          );
        })}
      </nav>

      {/* Thông tin tài khoản gọn ở đáy sidebar */}
      <div className="p-2.5 border-t border-[#e6ebf1] space-y-2">
        {(!sidebarCollapsed || isMobile) && (
          <div className="px-2.5 py-2 rounded-xl bg-[#f8fafc] border border-[#f1f5f9]">
            <p className="text-xs font-semibold text-[#1e293b] truncate">{authUser.ho_ten}</p>
            <div className="flex items-center justify-between gap-1 mt-1">
              <span className="font-sans text-[11px] text-[#475569] truncate">@{authUser.username}</span>
              <span className={clsx('px-1.5 py-0.5 rounded border text-[11px] font-medium shrink-0', roleMeta.badgeCls)}>
                {roleMeta.label}
              </span>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setChangePwdOpen(true)}
          title="Đổi mật khẩu tài khoản"
          className={clsx(
            'w-full h-9 px-2.5 rounded-xl border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-xs font-medium text-[#1e293b] flex items-center gap-2 transition-colors',
            sidebarCollapsed && !isMobile && 'justify-center px-0'
          )}
        >
          <KeyRound className="w-4 h-4 text-[#059669] shrink-0" />
          {(!sidebarCollapsed || isMobile) && <span className="truncate">Đổi mật khẩu</span>}
        </button>
        <a
          href="/"
          className={clsx(
            'w-full h-9 px-2.5 rounded-xl border border-[#e6ebf1] bg-white hover:bg-[#f1f5f9] text-xs font-medium text-[#1e293b] flex items-center gap-2 transition-colors',
            sidebarCollapsed && !isMobile && 'justify-center px-0'
          )}
          title="Quay lại Bản đồ WebGIS"
        >
          <MapIcon className="w-4 h-4 text-[#059669] shrink-0" />
          {(!sidebarCollapsed || isMobile) && <span className="truncate">Về bản đồ chính</span>}
        </a>
      </div>
    </div>
  );

  return (
    <div className="w-screen h-screen flex flex-col bg-[#f8fafc] overflow-hidden">
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Sidebar Desktop */}
        <aside
          className={clsx(
            'hidden md:flex flex-col bg-white border-r border-[#e6ebf1] transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shrink-0 overflow-hidden',
            sidebarCollapsed ? 'w-16' : 'w-60'
          )}
        >
          {renderSidebarContent(false)}
        </aside>

        {/* Sidebar Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="ui-fade-in fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="ui-drawer-left relative w-64 max-w-[82vw] bg-white h-full shadow-2xl border-r border-[#e6ebf1] flex flex-col">
              {renderSidebarContent(true)}
            </aside>
          </div>
        )}

        {/* Cột nội dung chính */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <header className="h-14 bg-white border-b border-[#e6ebf1] px-4 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Mở menu điều hướng"
                className="md:hidden h-9 w-9 rounded-lg border border-[#e6ebf1] hover:bg-[#f1f5f9] flex items-center justify-center text-[#1e293b]"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-semibold text-[#1e293b] truncate">
                  {activeNavMeta?.label || portalEyebrow}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void loadAll()}
                className="h-8 px-2.5 rounded-lg border border-[#e6ebf1] bg-[#f8fafc] hover:bg-[#f1f5f9] text-xs font-medium text-[#1e293b] inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={clsx('w-3.5 h-3.5 text-[#059669]', isRefreshing && 'animate-spin')} />
                <span className="hidden sm:inline">Làm mới</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="h-8 px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-medium text-red-700 inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Đăng xuất</span>
              </button>
            </div>
          </header>

          <main className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Cảnh báo lô bị Quản lý từ chối (chỉ bien_tap) */}
            {rejectedLatestBatches.length > 0 && (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                    Cần xử lý lại — Lô bị Quản lý từ chối:
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {rejectedLatestBatches.map((b) => {
                      const accepted = countAcceptedProposals(b.source_table);
                      const tblLabel = PORTAL_TABLE_LABELS[b.source_table] || b.source_table;
                      return (
                        <li key={b.id}>
                          <strong>
                            Lô #{b.id} ({tblLabel})
                          </strong>
                          : {b.ly_do_tu_choi ? `"${b.ly_do_tu_choi}"` : 'Không có lý do'} — giữ{' '}
                          <strong>{accepted}</strong> đề xuất Đã tiếp thu, hãy sửa và nộp lại lô mới.
                        </li>
                      );
                    })}
                  </ul>
                </div>
                {activeTab !== 'import' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('import')}
                    className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold shrink-0 self-start sm:self-center"
                  >
                    Nộp lại lô
                  </button>
                )}
              </div>
            )}

            <div key={activeTab} className="ui-tab-fade space-y-4">
            {activeTab === 'overview' && isAdmin && (
              <OverviewTab
                dataStatus={dataStatus}
                pendingBatchesCount={pendingBatchesCount}
                openProposalsCount={openProposalsCount}
                usersCount={users.length}
                onlineUsersCount={onlineUsersCount}
                onNavigateTab={setActiveTab}
              />
            )}
            {activeTab === 'monitor' && isAdmin && <MonitorTab snapshot={monitorSnapshot} />}
            {activeTab === 'users' && isAdmin && (
              <UsersTab
                users={users}
                currentUserId={authUser.id}
                apiFetch={apiFetch}
                onRefresh={loadAll}
                onUpdateSelfName={(fullName) => {
                  if (authToken) {
                    setAuthSession(authToken, { ...authUser, ho_ten: fullName });
                  }
                }}
                openDialog={openDialog}
              />
            )}
            {activeTab === 'import' && !isManager && (
              <GeoJsonImportTab
                isAdmin={isAdmin}
                countAcceptedProposals={countAcceptedProposals}
                apiFetch={apiFetch}
                onRefresh={loadAll}
                openDialog={openDialog}
              />
            )}
            {activeTab === 'batches' && (
              <BatchesTab
                batches={batches}
                isManager={isManager}
                countAcceptedProposals={countAcceptedProposals}
                apiFetch={apiFetch}
                onRefresh={loadAll}
                openDialog={openDialog}
              />
            )}
            {activeTab === 'proposals' && (
              <ProposalsTab
                points={points}
                lines={lines}
                history={history}
                isEditor={isEditor}
                authToken={authToken}
                apiFetch={apiFetch}
                onRefresh={loadAll}
                onSessionExpired={handleSessionExpired}
                openDialog={openDialog}
              />
            )}
            </div>
          </main>
        </div>
      </div>

      <PortalDialog dialog={dialog} onClose={() => setDialog(null)} />
      <ChangePasswordModal
        open={changePwdOpen}
        authToken={authToken}
        username={authUser?.username}
        onClose={() => setChangePwdOpen(false)}
        onSessionExpired={handleSessionExpired}
      />
    </div>
  );
};
