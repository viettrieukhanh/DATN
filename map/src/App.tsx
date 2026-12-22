import React, { Suspense, useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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

  useEffect(() => {
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 240);
    return () => clearTimeout(timer);
  }, [isSidebarCollapsed]);

  return (
    <div className="w-screen h-screen flex flex-col overflow-hidden bg-background relative">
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
