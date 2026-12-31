import React, { useImperativeHandle, useRef } from 'react';

export interface CompassControlHandle {
  updateBearing: (bearing: number) => void;
}

interface CompassControlProps {
  getBearing: () => number;
  setBearing: (bearing: number) => void;
  resetNorth: () => void;
}

/**
 * La bàn tương tác 2 chức năng: kéo xoay đĩa la bàn để đổi hướng bản đồ (1:1 theo tay kéo),
 * hoặc bấm nhanh để xoay bản đồ về hướng Bắc chuẩn (0°). Cập nhật góc xoay trực tiếp qua DOM ref.
 */
export const CompassControl = React.forwardRef<CompassControlHandle, CompassControlProps>(
  ({ getBearing, setBearing, resetNorth }, ref) => {
    const dialRef = useRef<SVGGElement>(null);
    const angleBadgeRef = useRef<HTMLSpanElement>(null);
    const dragRef = useRef<{
      active: boolean;
      moved: boolean;
      cx: number;
      cy: number;
      startX: number;
      startY: number;
      startAngle: number;
      startBearing: number;
    }>({
      active: false,
      moved: false,
      cx: 0,
      cy: 0,
      startX: 0,
      startY: 0,
      startAngle: 0,
      startBearing: 0
    });

    const applyVisual = (bearing: number) => {
      if (dialRef.current) {
        dialRef.current.style.transform = `rotate(${-bearing}deg)`;
      }
      if (angleBadgeRef.current) {
        const norm = Math.round(((bearing % 360) + 360) % 360);
        if (norm === 0 || norm === 360) {
          angleBadgeRef.current.classList.add('hidden');
        } else {
          angleBadgeRef.current.textContent = `${norm}°`;
          angleBadgeRef.current.classList.remove('hidden');
        }
      }
    };

    useImperativeHandle(ref, () => ({
      updateBearing: applyVisual
    }));

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const startAngle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
      dragRef.current = {
        active: true,
        moved: false,
        cx,
        cy,
        startX: e.clientX,
        startY: e.clientY,
        startAngle,
        startBearing: getBearing()
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current;
      if (!d.active) return;
      e.stopPropagation();
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) {
        d.moved = true;
      }
      if (!d.moved) return;
      const curAngle = (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180) / Math.PI;
      const nextBearing = d.startBearing - (curAngle - d.startAngle);
      setBearing(nextBearing);
      applyVisual(nextBearing);
    };

    const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
      const d = dragRef.current;
      if (!d.active) return;
      e.stopPropagation();
      const wasMoved = d.moved;
      d.active = false;
      d.moved = false;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Bỏ qua nếu pointer capture đã tự nhả
      }
      if (!cancelled && !wasMoved) {
        resetNorth();
      }
    };

    return (
      <div
        role="button"
        tabIndex={0}
        title="Kéo xoay để đổi hướng bản đồ · Bấm để về hướng Bắc & thu phóng toàn tỉnh"
        aria-label="La bàn tương tác: kéo để xoay bản đồ, bấm để về hướng Bắc và thu phóng toàn tỉnh"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => handlePointerEnd(e, false)}
        onPointerCancel={(e) => handlePointerEnd(e, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            resetNorth();
          }
        }}
        className="relative w-[29px] h-[29px] rounded-[10px] bg-white border border-slate-200 hover:border-emerald-300 shadow-[0_6px_18px_rgba(15,23,42,0.10)] flex items-center justify-center cursor-grab active:cursor-grabbing select-none touch-none transition-colors active:scale-95"
      >
        <svg viewBox="0 0 32 32" className="w-[20px] h-[20px] block pointer-events-none" aria-hidden="true">
          <g ref={dialRef} style={{ transformOrigin: '16px 16px' }}>
            <circle cx={16} cy={16} r={13.5} fill="none" stroke="#e2e8f0" strokeWidth={1.1} />
            <polygon points="16,4.5 12.6,16 19.4,16" fill="#dc2626" />
            <polygon points="16,27.5 12.6,16 19.4,16" fill="#94a3b8" />
            <circle cx={16} cy={16} r={1.8} fill="#ffffff" stroke="#475569" strokeWidth={1} />
          </g>
        </svg>

        <span
          ref={angleBadgeRef}
          className="hidden pointer-events-none absolute -top-2 -left-3.5 px-1.5 py-0.5 rounded-full bg-[#1e293b] text-white text-[11px] font-sans font-semibold tabular-nums shadow-xs leading-none"
        />
      </div>
    );
  }
);

CompassControl.displayName = 'CompassControl';
