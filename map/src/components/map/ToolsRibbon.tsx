import React from 'react';
import clsx from 'clsx';
import {
  Activity,
  Crosshair,
  MousePointerClick,
  Pentagon,
  PlusCircle,
  RotateCcw,
  Ruler,
  Spline,
  Undo2
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { ROLE_META, type MeasureMode } from '../../types/domain';

interface ToolsRibbonProps {
  canUndo: boolean;
  canClear: boolean;
  undoTitle: string;
  clearTitle: string;
  onUndo: () => void;
  onClear: () => void;
  onClearEditDraft: () => void;
}

/**
 * Hộp công cụ nổi rộng đúng 320px thẳng cột với thẻ Lớp bản đồ bên dưới (không tạo bậc thang lệch).
 */
export const ToolsRibbon: React.FC<ToolsRibbonProps> = ({
  canUndo,
  canClear,
  undoTitle,
  clearTitle,
  onUndo,
  onClear,
  onClearEditDraft
}) => {
  const isToolsRibbonOpen = useAppStore((s) => s.isToolsRibbonOpen);
  const moduleMode = useAppStore((s) => s.moduleMode);
  const userRole = useAppStore((s) => s.userRole);
  const isPointInspectMode = useAppStore((s) => s.isPointInspectMode);
  const setIsPointInspectMode = useAppStore((s) => s.setIsPointInspectMode);
  const measureMode = useAppStore((s) => s.measureMode);
  const setMeasureMode = useAppStore((s) => s.setMeasureMode);
  const isPlaceEditMode = useAppStore((s) => s.isPlaceEditMode);
  const setIsPlaceEditMode = useAppStore((s) => s.setIsPlaceEditMode);
  const proposalMode = useAppStore((s) => s.proposalMode);
  const setProposalMode = useAppStore((s) => s.setProposalMode);
  const setSelectedPlaceFeature = useAppStore((s) => s.setSelectedPlaceFeature);

  if (!isToolsRibbonOpen) return null;

  const canEditPlaces = moduleMode === 'places' && ROLE_META[userRole].canEdit;
  const isSelectEditActive =
    isPlaceEditMode && proposalMode !== 'add_point' && proposalMode !== 'add_line';
  const isAddPointActive = isPlaceEditMode && proposalMode === 'add_point';
  const isAddLineActive = isPlaceEditMode && proposalMode === 'add_line';

  const toggleMeasureTool = (mode: Exclude<MeasureMode, 'none'>) => {
    setMeasureMode(measureMode === mode ? 'none' : mode);
  };

  const btnCls = (active: boolean, tone: 'emerald' | 'amber' = 'emerald') =>
    clsx(
      'h-9 px-2 rounded-lg border flex items-center justify-center gap-1.5 text-[11.5px] font-medium transition-[background-color,color,border-color,transform] duration-200 ease-out active:scale-[0.96] whitespace-nowrap',
      active
        ? tone === 'amber'
          ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
          : 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
        : 'bg-[#f8fafc] text-[#1e293b] border-slate-200/80 hover:bg-slate-100'
    );

  return (
    <div
      role="toolbar"
      aria-label="Thanh nhóm công cụ bản đồ"
      className="ui-slide-down pointer-events-auto w-[300px] sm:w-[320px] max-w-full bg-white border border-slate-200 rounded-2xl shadow-[0_8px_24px_rgba(15,23,42,0.09)] p-2 space-y-1.5"
      onMouseEnter={(e) => e.stopPropagation()}
      onMouseMove={(e) => e.stopPropagation()}
    >
      {/* Hàng 1: Tra cứu & Đo khoảng cách / diện tích */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          aria-pressed={isPointInspectMode}
          onClick={() => setIsPointInspectMode(!isPointInspectMode)}
          className={btnCls(isPointInspectMode)}
        >
          <Crosshair className="w-3.5 h-3.5 shrink-0" />
          <span>Tra cứu</span>
        </button>
        <button
          type="button"
          aria-pressed={measureMode === 'distance'}
          onClick={() => toggleMeasureTool('distance')}
          className={btnCls(measureMode === 'distance')}
        >
          <Ruler className="w-3.5 h-3.5 shrink-0" />
          <span>Khoảng cách</span>
        </button>
        <button
          type="button"
          aria-pressed={measureMode === 'area'}
          onClick={() => toggleMeasureTool('area')}
          className={btnCls(measureMode === 'area')}
        >
          <Pentagon className="w-3.5 h-3.5 shrink-0" />
          <span>Diện tích</span>
        </button>
      </div>

      {/* Hàng 2: Mặt cắt & Hoàn tác / Xóa */}
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          aria-pressed={measureMode === 'profile'}
          onClick={() => toggleMeasureTool('profile')}
          className={btnCls(measureMode === 'profile', 'amber')}
        >
          <Activity className="w-3.5 h-3.5 shrink-0" />
          <span>Mặt cắt</span>
        </button>
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title={undoTitle}
          className="h-9 px-2 rounded-lg border border-slate-200/80 bg-white hover:bg-slate-50 active:scale-[0.96] text-[#1e293b] flex items-center justify-center gap-1.5 text-[11.5px] font-medium transition-[background-color,transform] duration-200 whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none"
        >
          <Undo2 className="w-3.5 h-3.5 shrink-0" />
          <span>Hoàn tác</span>
        </button>
        <button
          type="button"
          disabled={!canClear}
          onClick={onClear}
          title={clearTitle}
          className="h-9 px-2 rounded-lg border border-slate-200/80 bg-white hover:border-red-200 hover:bg-red-50 active:scale-[0.96] text-[#334155] hover:text-red-700 flex items-center justify-center gap-1.5 text-[11.5px] font-medium transition-[background-color,color,border-color,transform] duration-200 whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          <span>Xóa</span>
        </button>
      </div>

      {/* Hàng 3 (chỉ hiện với vai trò có quyền biên tập ở phân hệ Địa danh) */}
      {canEditPlaces && (
        <div className="pt-1.5 border-t border-slate-100 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            aria-pressed={isSelectEditActive}
            onClick={() => {
              onClearEditDraft();
              if (isSelectEditActive) {
                setIsPlaceEditMode(false);
              } else {
                setIsPlaceEditMode(true);
                setProposalMode('none');
              }
            }}
            className={btnCls(isSelectEditActive, 'amber')}
          >
            <MousePointerClick className="w-3.5 h-3.5 shrink-0" />
            <span>Chọn</span>
          </button>
          <button
            type="button"
            aria-pressed={isAddPointActive}
            onClick={() => {
              onClearEditDraft();
              if (isAddPointActive) {
                setIsPlaceEditMode(false);
              } else {
                setIsPlaceEditMode(true);
                setSelectedPlaceFeature(null);
                setProposalMode('add_point');
              }
            }}
            className={btnCls(isAddPointActive, 'amber')}
          >
            <PlusCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Thêm điểm</span>
          </button>
          <button
            type="button"
            aria-pressed={isAddLineActive}
            onClick={() => {
              onClearEditDraft();
              if (isAddLineActive) {
                setIsPlaceEditMode(false);
              } else {
                setIsPlaceEditMode(true);
                setSelectedPlaceFeature(null);
                setProposalMode('add_line');
              }
            }}
            className={btnCls(isAddLineActive, 'amber')}
          >
            <Spline className="w-3.5 h-3.5 shrink-0" />
            <span>Thêm tuyến</span>
          </button>
        </div>
      )}
    </div>
  );
};
