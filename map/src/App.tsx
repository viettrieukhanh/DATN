import React, { Suspense, useEffect } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, X } from 'lucide-react';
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

const App: React.FC = () => {
  const moduleMode = useAppStore((state) => state.moduleMode);
  const isSidebarCollapsed = useAppStore((state) => state.isSidebarCollapsed);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const authToken = useAppStore((state) => state.authToken);
  const logout = useAppStore((state) => state.logout);
  const sessionNotice = useAppStore((state) => state.sessionNotice);
  const setSessionNotice = useAppStore((state) => state.setSessionNotice);

  useEffect(() => {
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 240);
    return () => clearTimeout(timer);
  }, [isSidebarCollapsed]);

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

  return (
    <div className="w-screen h-screen flex flex-col overflow-hidden bg-background relative">
      {sessionNotice && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,520px)] bg-amber-50 border-2 border-amber-400 text-amber-950 rounded-2xl shadow-2xl p-3.5 flex items-start gap-3 text-xs"
        >
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="font-bold text-[13px] text-amber-950">Phiên đăng nhập đã kết thúc</p>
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
      <TopNavbar />

      <div className="flex-1 flex flex-col md:flex-row w-full min-h-0 relative">
        <div
          className={`transition-all duration-200 overflow-hidden shrink-0 ${
            isSidebarCollapsed
              ? 'md:w-0 md:min-w-0 md:border-r-0 max-h-0 md:max-h-none'
              : 'w-full md:w-[360px] lg:w-[380px] max-h-[45vh] md:max-h-none md:h-full'
          }`}
        >
          <Suspense
            fallback={
              <div className="w-full h-48 md:h-full bg-surface border-b md:border-b-0 md:border-r border-surfaceHighlight flex items-center justify-center text-sm text-textSecondary">
                Đang tải...
              </div>
            }
          >
            {moduleMode === 'places' && <PlacesSidebar />}
            {moduleMode === 'forest' && <ForestSidebar />}
            {moduleMode === 'terrain' && <TerrainSidebar />}
          </Suspense>
        </div>

        <button
          type="button"
          onClick={toggleSidebar}
          aria-expanded={!isSidebarCollapsed}
          aria-label={isSidebarCollapsed ? 'Mở sidebar' : 'Thu gọn sidebar'}
          title={isSidebarCollapsed ? 'Mở sidebar' : 'Thu gọn sidebar'}
          className={`hidden md:flex items-center justify-center absolute top-1/2 -translate-y-1/2 z-30 w-5 h-12 rounded-r-lg bg-white hover:bg-[#edf4f2] border border-l-0 border-[#d8e4e0] text-[#475e58] hover:text-[#0f766e] shadow-md transition-all duration-200 ${
            isSidebarCollapsed ? 'left-0' : 'md:left-[360px] lg:left-[380px]'
          }`}
        >
          {isSidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        <MainMap />
      </div>
    </div>
  );
};

export default App;
