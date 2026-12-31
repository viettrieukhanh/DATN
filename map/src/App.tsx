import React, { Suspense, useEffect } from 'react';
import { AlertTriangle, PanelLeftClose, PanelLeftOpen, Trees, X } from 'lucide-react';
import { absApiUrl, apiUrl } from './services/api';
import { useAppStore } from './store/useAppStore';
import { TopNavbar } from './components/layout/TopNavbar';
import { MainMap } from './components/map/MainMap';

const PlacesSidebar = React.lazy(() =>
  import('./components/layout/PlacesSidebar').then((m) => ({ default: m.PlacesSidebar }))
);
const ForestSidebar = React.lazy(() =>
  import('./components/layout/ForestSidebar').then((m) => ({ default: m.ForestSidebar }))
);
const TerrainSidebar = React.lazy(() =>
  import('./components/layout/TerrainSidebar').then((m) => ({ default: m.TerrainSidebar }))
);
const PortalApp = React.lazy(() =>
  import('./components/portal/PortalApp').then((m) => ({ default: m.PortalApp }))
);
const ForestAnalyticsPage = React.lazy(() =>
  import('./components/forest/ForestAnalyticsPage').then((m) => ({ default: m.ForestAnalyticsPage }))
);

function isPortalPathname(): boolean {
  if (typeof window === 'undefined') return false;
  return /^\/(?:admin|xu-ly|phe-duyet)(?:\/|$)/.test(window.location.pathname || '');
}

function isForestPortalPathname(): boolean {
  if (typeof window === 'undefined') return false;
  return /^\/kiem-lam(?:\/|$)/.test(window.location.pathname || '');
}

const App: React.FC = () => {
  const moduleMode = useAppStore((state) => state.moduleMode);
  const isSidebarCollapsed = useAppStore((state) => state.isSidebarCollapsed);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const authToken = useAppStore((state) => state.authToken);
  const logout = useAppStore((state) => state.logout);
  const sessionNotice = useAppStore((state) => state.sessionNotice);
  const setSessionNotice = useAppStore((state) => state.setSessionNotice);

  useEffect(() => {
    if (!authToken) return;
    let stopped = false;
    let pageHidden = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const handleEnded = (message?: string) => {
      if (stopped) return;
      stopped = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      try { ws?.close(); } catch { /* ignore */ }
      logout(false);
      setSessionNotice(
        message || 'Cảnh báo: Tài khoản của bạn vừa được đăng nhập từ thiết bị khác. Phiên làm việc tại đây đã kết thúc.'
      );
    };

    const connectWs = () => {
      if (stopped || pageHidden || ws) return;
      const wsUrl = absApiUrl('/ws/session').replace(/^http/i, 'ws');
      const socket = new WebSocket(wsUrl);
      ws = socket;

      socket.onopen = () => {
        if (stopped || pageHidden) {
          socket.close();
          return;
        }
        socket.send(JSON.stringify({ type: 'auth', token: authToken }));
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as { event?: string; message?: string };
          if (data?.event === 'session_ended') {
            handleEnded(data.message);
          }
        } catch {
          // Bỏ qua gói tin không hợp lệ
        }
      };

      socket.onclose = (event) => {
        if (ws === socket) ws = null;
        if (stopped || pageHidden || event.code === 4001) return;
        reconnectTimer = window.setTimeout(connectWs, 3000);
      };
    };

    const verifyOnResume = async () => {
      if (stopped || document.hidden) return;
      if (!ws && !pageHidden) connectWs();
      try {
        const res = await fetch(apiUrl('/api/auth/me'), {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (!stopped && res.status === 401) {
          const payload = (await res.json().catch(() => ({}))) as { error?: string };
          handleEnded(payload.error);
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời
      }
    };

    const closeSocket = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      try { ws?.close(); } catch { /* ignore */ }
      ws = null;
    };

    const handlePageHide = () => {
      pageHidden = true;
      closeSocket();
    };

    const handlePageShow = (ev: PageTransitionEvent) => {
      if (!ev.persisted || stopped) return;
      pageHidden = false;
      connectWs();
      void verifyOnResume();
    };

    connectWs();
    document.addEventListener('visibilitychange', verifyOnResume);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      stopped = true;
      closeSocket();
      document.removeEventListener('visibilitychange', verifyOnResume);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [authToken, logout, setSessionNotice]);

  const isPortalRoute = isPortalPathname();
  const isForestPortalRoute = isForestPortalPathname();

  if (isForestPortalRoute) {
    return (
      <Suspense
        fallback={
          <div className="w-screen h-screen bg-[#f4f6f8] flex items-center justify-center text-sm text-[#334155]">
            Đang tải trang phân tích Kiểm lâm...
          </div>
        }
      >
        <ForestAnalyticsPage />
      </Suspense>
    );
  }

  if (isPortalRoute) {
    return (
      <>
        {sessionNotice && (
          <div
            role="alert"
            className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <div className="w-full max-w-md bg-white border-2 border-amber-400 rounded-2xl shadow-2xl p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <span>Phiên đăng nhập đã kết thúc</span>
              </div>
              <p className="text-[#1e293b] leading-relaxed">{sessionNotice}</p>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSessionNotice(null);
                    window.location.href = '/';
                  }}
                  className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                >
                  Đã hiểu — Quay về Bản đồ
                </button>
              </div>
            </div>
          </div>
        )}
        <Suspense
          fallback={
            <div className="w-screen h-screen bg-[#f8fafc] flex items-center justify-center text-sm text-[#334155]">
              Đang tải phân hệ nội bộ...
            </div>
          }
        >
          <PortalApp />
        </Suspense>
      </>
    );
  }

  return (
    <div className="w-screen h-screen relative overflow-hidden bg-slate-200">
      {sessionNotice && (
        <div
          role="alert"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,520px)] bg-amber-50/95 backdrop-blur-md border border-amber-300 text-amber-950 rounded-2xl shadow-xl p-3.5 flex items-start gap-3 text-xs"
        >
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="font-semibold text-[13px] text-amber-950">
              {sessionNotice.toLowerCase().includes('không có quyền')
                ? 'Không đủ quyền truy cập'
                : 'Phiên đăng nhập đã kết thúc'}
            </p>
            <p className="leading-relaxed text-amber-900">{sessionNotice}</p>
          </div>
          <button
            type="button"
            onClick={() => setSessionNotice(null)}
            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold shrink-0 inline-flex items-center gap-1"
          >
            <X className="w-3.5 h-3.5" />
            Đã hiểu
          </button>
        </div>
      )}

      {/* Bản đồ tràn toàn màn hình (Felt / Apple Maps layout) */}
      <MainMap />

      {/* Thanh pill nổi trên cùng (Chuyển phân hệ, Công cụ, 2D/3D, Đăng nhập) */}
      <TopNavbar />

      {/* Cột nổi bên trái: ngăn kéo dưới trên Mobile/hẹp, thẻ trái trên Tablet/Desktop */}
      <div
        className={`pointer-events-none fixed md:absolute z-30 flex flex-col gap-2.5 transition-all duration-200 ${
          isSidebarCollapsed
            ? 'bottom-8 left-3 md:bottom-auto md:top-4 md:left-4 w-auto'
            : 'inset-x-3 bottom-3 max-h-[52vh] md:inset-x-auto md:bottom-auto md:top-4 md:left-4 md:w-[344px] md:max-h-[calc(100vh-2rem)]'
        }`}
      >
        {isSidebarCollapsed ? (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={false}
            aria-label="Mở bảng tra cứu"
            title="Mở bảng tra cứu"
            className="ui-pop-in pointer-events-auto h-[46px] pl-2 pr-3.5 rounded-full bg-white border border-slate-200 shadow-[0_8px_24px_rgba(15,23,42,0.08)] hover:bg-slate-50 active:scale-[0.97] flex items-center gap-2.5 transition-[background-color,transform] duration-200"
          >
            <span className="w-7 h-7 rounded-full bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <Trees className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="text-[13px] font-semibold text-slate-900 whitespace-nowrap">Thái Nguyên</span>
            <PanelLeftOpen className="w-4 h-4 text-slate-600 shrink-0" />
          </button>
        ) : (
          <>
            <div className="ui-panel-left pointer-events-auto shrink-0 rounded-2xl bg-white border border-slate-200 shadow-[0_8px_24px_rgba(15,23,42,0.08)] px-3 py-2.5 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                  <Trees className="w-[17px] h-[17px]" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-[13.5px] font-semibold tracking-[-0.015em] text-slate-900 truncate leading-tight">
                    WebGIS Thái Nguyên
                  </h1>
                  <p className="text-[11px] font-medium text-slate-600 truncate leading-tight mt-0.5">
                    Địa danh · Phủ rừng · Địa hình
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleSidebar}
                aria-expanded={true}
                aria-label="Thu gọn bảng tra cứu"
                title="Thu gọn bảng tra cứu"
                className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center shrink-0 transition-colors"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </div>

            <div className="ui-panel-left pointer-events-auto min-h-0 flex flex-col rounded-2xl bg-white border border-slate-200 shadow-[0_10px_28px_rgba(15,23,42,0.09)] overflow-hidden">
              <Suspense
                fallback={
                  <div className="w-full h-48 md:h-full flex items-center justify-center text-sm text-slate-600">
                    Đang tải...
                  </div>
                }
              >
                {moduleMode === 'places' && <PlacesSidebar />}
                {moduleMode === 'forest' && <ForestSidebar />}
                {moduleMode === 'terrain' && <TerrainSidebar />}
              </Suspense>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default App;
