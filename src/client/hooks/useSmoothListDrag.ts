import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

interface ItemMetrics {
  top: number;
  height: number;
  centerY: number;
}

interface ActiveDragState {
  pointerId: number;
  fromIdx: number;
  currentIdx: number;
  startY: number;
  offsetY: number;
  stepPx: number;
  metrics: ItemMetrics[];
}

export interface SmoothListDragResult {
  draggingIdx: number | null;
  targetIdx: number | null;
  setItemRef: (idx: number) => (el: HTMLElement | null) => void;
  getHandleProps: (idx: number) => {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    style: React.CSSProperties;
  };
  getItemStyle: (idx: number) => React.CSSProperties;
}

/**
 * Silky-smooth 60fps vertical list reorder hook using Pointer Events.
 * Works identically on mobile touch (iOS/Android) and desktop mouse without HTML5 drag jitter.
 */
export function useSmoothListDrag(
  itemCount: number,
  onReorder: (fromIdx: number, toIdx: number) => void,
): SmoothListDragResult {
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  itemRefs.current.length = Math.max(0, itemCount);
  const [drag, setDrag] = useState<ActiveDragState | null>(null);
  const dragRef = useRef<ActiveDragState | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingStateRef = useRef<ActiveDragState | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const setItemRef = useCallback(
    (idx: number) => (el: HTMLElement | null) => {
      itemRefs.current[idx] = el;
    },
    [],
  );

  useEffect(() => {
    if (!drag) return;

    const handlePointerMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      e.preventDefault();

      const offsetY = e.clientY - cur.startY;
      const orig = cur.metrics[cur.fromIdx];
      if (!orig) return;
      const draggedCenterY = orig.centerY + offsetY;

      let nextIdx = cur.fromIdx;
      for (let i = 0; i < cur.metrics.length; i += 1) {
        if (i === cur.fromIdx) continue;
        const m = cur.metrics[i];
        if (!m) continue;
        if (i < cur.fromIdx && draggedCenterY < m.centerY) {
          nextIdx = Math.min(nextIdx, i);
        } else if (i > cur.fromIdx && draggedCenterY > m.centerY) {
          nextIdx = Math.max(nextIdx, i);
        }
      }

      const updated: ActiveDragState = {
        ...cur,
        offsetY,
        currentIdx: nextIdx,
      };
      dragRef.current = updated;
      pendingStateRef.current = updated;
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          if (pendingStateRef.current) {
            setDrag(pendingStateRef.current);
            pendingStateRef.current = null;
          }
        });
      }
    };

    const finishDrag = (e: PointerEvent) => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      pendingStateRef.current = null;
      const cur = dragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      dragRef.current = null;
      setDrag(null);
      if (cur.fromIdx !== cur.currentIdx) {
        onReorderRef.current(cur.fromIdx, cur.currentIdx);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      pendingStateRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [Boolean(drag)]);

  const getHandleProps = useCallback(
    (idx: number) => ({
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (itemCount < 2) return;

        const metrics: ItemMetrics[] = [];
        for (let i = 0; i < itemCount; i += 1) {
          const el = itemRefs.current[i];
          if (!el) return;
          const rect = el.getBoundingClientRect();
          metrics.push({
            top: rect.top,
            height: rect.height,
            centerY: rect.top + rect.height / 2,
          });
        }

        const gap =
          metrics.length >= 2
            ? Math.max(0, metrics[1].top - (metrics[0].top + metrics[0].height))
            : 8;
        const stepPx = (metrics[idx]?.height || 44) + gap;

        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if synthetic/unsupported
        }

        const initial: ActiveDragState = {
          pointerId: e.pointerId,
          fromIdx: idx,
          currentIdx: idx,
          startY: e.clientY,
          offsetY: 0,
          stepPx,
          metrics,
        };
        dragRef.current = initial;
        setDrag(initial);
      },
      style: {
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        cursor: drag?.fromIdx === idx ? 'grabbing' : 'grab',
      } as React.CSSProperties,
    }),
    [itemCount, drag?.fromIdx],
  );

  const getItemStyle = useCallback(
    (idx: number): React.CSSProperties => {
      if (!drag) {
        return { transition: 'transform 180ms cubic-bezier(0.2, 0, 0, 1)' };
      }
      if (idx === drag.fromIdx) {
        return {
          transform: `translate3d(0, ${drag.offsetY}px, 0) scale(1.015)`,
          zIndex: 30,
          position: 'relative',
          willChange: 'transform',
          transition: 'box-shadow 140ms ease',
          boxShadow: '0 10px 26px rgba(15, 23, 42, 0.16)',
          borderColor: 'var(--brand, var(--brand-border))',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        };
      }
      let shiftY = 0;
      if (drag.fromIdx < drag.currentIdx && idx > drag.fromIdx && idx <= drag.currentIdx) {
        shiftY = -drag.stepPx;
      } else if (drag.fromIdx > drag.currentIdx && idx >= drag.currentIdx && idx < drag.fromIdx) {
        shiftY = drag.stepPx;
      }
      return {
        transform: shiftY !== 0 ? `translate3d(0, ${shiftY}px, 0)` : 'translate3d(0, 0, 0)',
        willChange: 'transform',
        transition: 'transform 180ms cubic-bezier(0.2, 0, 0, 1)',
        position: 'relative',
        zIndex: 1,
        userSelect: 'none',
        WebkitUserSelect: 'none',
      };
    },
    [drag],
  );

  return {
    draggingIdx: drag ? drag.fromIdx : null,
    targetIdx: drag ? drag.currentIdx : null,
    setItemRef,
    getHandleProps,
    getItemStyle,
  };
}
