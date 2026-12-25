import React, { useEffect, useRef } from 'react';
import { Marker } from 'react-map-gl/maplibre';
import type { LngLat } from '../../utils/lineGeometry';

export interface ReshapeHandlePoint {
  pIdx: number;
  vIdx: number;
  pt: LngLat;
}

interface ReshapeMarkersProps {
  midpoints: ReshapeHandlePoint[];
  vertices: ReshapeHandlePoint[];
  onInsertMidpoint: (pIdx: number, vIdx: number, pt: LngLat) => void;
  onMoveVertex: (pIdx: number, vIdx: number, pt: LngLat, commit: boolean) => void;
  onRemoveVertex: (pIdx: number, vIdx: number) => void;
}

/**
 * Các điểm neo kéo thả nắn chỉnh đỉnh/trung điểm tuyến, tách riêng kèm React.memo
 * và gộp nhịp kéo (requestAnimationFrame) để tránh render lại toàn bộ MainMap mỗi frame.
 */
export const ReshapeMarkers: React.FC<ReshapeMarkersProps> = React.memo(
  ({ midpoints, vertices, onInsertMidpoint, onMoveVertex, onRemoveVertex }) => {
    const rafIdRef = useRef<number | null>(null);
    const pendingDragRef = useRef<{ pIdx: number; vIdx: number; pt: LngLat } | null>(null);

    const flushPendingDrag = () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      pendingDragRef.current = null;
    };

    useEffect(() => {
      return () => {
        flushPendingDrag();
      };
    }, []);

    const scheduleVertexDrag = (pIdx: number, vIdx: number, pt: LngLat) => {
      pendingDragRef.current = { pIdx, vIdx, pt };
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const pending = pendingDragRef.current;
        pendingDragRef.current = null;
        if (pending) {
          onMoveVertex(pending.pIdx, pending.vIdx, pending.pt, false);
        }
      });
    };

    return (
      <>
        {midpoints.map(({ pIdx, vIdx, pt }) => (
          <Marker
            key={`mid-${pIdx}-${vIdx}`}
            longitude={pt[0]}
            latitude={pt[1]}
            anchor="center"
            draggable
            onDragEnd={(e) => {
              const nextPt: LngLat = [Number(e.lngLat.lng.toFixed(7)), Number(e.lngLat.lat.toFixed(7))];
              onInsertMidpoint(pIdx, vIdx, nextPt);
            }}
          >
            <div
              title="Bấm hoặc kéo để chèn đỉnh mới"
              onClick={(e) => {
                e.stopPropagation();
                onInsertMidpoint(pIdx, vIdx, pt);
              }}
              className="w-2.5 h-2.5 rounded-full bg-amber-400/85 border border-white shadow cursor-pointer hover:scale-125 transition-transform"
            />
          </Marker>
        ))}
        {vertices.map(({ pIdx, vIdx, pt }) => (
          <Marker
            key={`v-${pIdx}-${vIdx}`}
            longitude={pt[0]}
            latitude={pt[1]}
            anchor="center"
            draggable
            onDrag={(e) => {
              const nextPt: LngLat = [Number(e.lngLat.lng.toFixed(7)), Number(e.lngLat.lat.toFixed(7))];
              scheduleVertexDrag(pIdx, vIdx, nextPt);
            }}
            onDragEnd={(e) => {
              flushPendingDrag();
              const nextPt: LngLat = [Number(e.lngLat.lng.toFixed(7)), Number(e.lngLat.lat.toFixed(7))];
              onMoveVertex(pIdx, vIdx, nextPt, true);
            }}
          >
            <div
              title="Kéo để nắn vị trí đỉnh · Chuột phải hoặc double-click để xóa đỉnh"
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onRemoveVertex(pIdx, vIdx);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onRemoveVertex(pIdx, vIdx);
              }}
              className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#0f766e] shadow-md cursor-move hover:scale-125 transition-transform"
            />
          </Marker>
        ))}
      </>
    );
  }
);

ReshapeMarkers.displayName = 'ReshapeMarkers';
