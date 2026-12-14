import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, X, Zap } from 'lucide-react';
import {
  isQuickActionNavId,
  resolveMobileQuickNavLabel,
  type MobileQuickNavItem,
  type MobileQuickNavTabId,
} from '../../shared/mobile-quick-nav';

const STORAGE_POS_KEY = 'pp_floating_quick_pos';
const FAB_SIZE = 52;
const VIEWPORT_PAD = 12;

interface FloatingQuickButtonProps {
  items: MobileQuickNavItem[];
  activeTab: string;
  hasBottomBar: boolean;
  iconMap: Record<MobileQuickNavTabId, React.ReactNode>;
  onSelect: (id: MobileQuickNavTabId) => void;
  onConfigure: () => void;
}

interface Pos {
  x: number;
  y: number;
}

function clampPos(pos: Pos): Pos {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  return {
    x: Math.max(VIEWPORT_PAD, Math.min(vw - FAB_SIZE - VIEWPORT_PAD, pos.x)),
    y: Math.max(VIEWPORT_PAD, Math.min(vh - FAB_SIZE - VIEWPORT_PAD, pos.y)),
  };
}

function getDefaultPos(hasBottomBar: boolean): Pos {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const isNarrow = vw <= 768;
  const bottomOffset = hasBottomBar && isNarrow ? 84 : 24;
  return clampPos({
    x: vw - FAB_SIZE - 16,
    y: vh - FAB_SIZE - bottomOffset,
  });
}

function loadInitialPos(hasBottomBar: boolean): Pos {
  try {
    const raw = window.localStorage.getItem(STORAGE_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number' && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
        return clampPos({ x: parsed.x, y: parsed.y });
      }
    }
  } catch {
    // ignore
  }
  return getDefaultPos(hasBottomBar);
}

export function FloatingQuickButton({
  items,
  activeTab,
  hasBottomBar,
  iconMap,
  onSelect,
  onConfigure,
}: FloatingQuickButtonProps) {
  const [pos, setPos] = useState<Pos>(() => loadInitialPos(hasBottomBar));
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const handleResize = () => {
      setPos((prev) => clampPos(prev));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startX: pos.x,
        startY: pos.y,
        moved: false,
      };
    },
    [pos.x, pos.y],
  );

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true;
      setDragging(true);
      setOpen(false);
    }
    if (drag.moved) {
      const next = clampPos({ x: drag.startX + dx, y: drag.startY + dy });
      setPos(next);
    }
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (drag.moved) {
      setDragging(false);
      setPos((curr) => {
        try {
          window.localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(curr));
        } catch {
          // ignore
        }
        return curr;
      });
    } else {
      setOpen((prev) => !prev);
    }
  }, []);

  if (items.length === 0) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const openLeft = pos.x + FAB_SIZE / 2 > vw / 2;
  const openUp = pos.y + FAB_SIZE / 2 > vh * 0.42;

  return (
    <div
      ref={rootRef}
      className="no-print"
      style={{
        position: 'fixed',
        left: pos.x,
        top: pos.y,
        zIndex: 1150,
        touchAction: 'none',
        userSelect: 'none',
      }}
    >
      {open && (
        <div
          role="menu"
          aria-label="Chức năng truy cập nhanh"
          style={{
            position: 'absolute',
            [openLeft ? 'right' : 'left']: 0,
            [openUp ? 'bottom' : 'top']: FAB_SIZE + 10,
            width: 214,
            maxHeight: 'min(65vh, 420px)',
            overflowY: 'auto',
            background: 'var(--bg-surface, #ffffff)',
            border: '1px solid var(--border-strong, var(--border))',
            borderRadius: 14,
            boxShadow: '0 14px 36px rgba(15, 23, 42, 0.22)',
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '4px 8px 6px',
              borderBottom: '1px solid var(--border)',
              marginBottom: 2,
            }}
          >
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--ink-secondary)', letterSpacing: '0.02em' }}>
              TRUY CẬP NHANH
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onConfigure();
              }}
              title="Tuỳ chỉnh nút truy cập nhanh"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                border: 'none',
                background: 'transparent',
                color: 'var(--brand-ink, var(--brand))',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer',
                padding: '2px 4px',
                borderRadius: 6,
              }}
            >
              <SlidersHorizontal size={12} aria-hidden="true" />
              <span>Tuỳ chỉnh</span>
            </button>
          </div>

          {items.map((item) => {
            const isAction = isQuickActionNavId(item.id);
            const isActive = !isAction && item.id !== 'menu' && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onSelect(item.id);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  width: '100%',
                  padding: '9px 10px',
                  border: 'none',
                  borderRadius: 10,
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: '13px',
                  fontWeight: isAction || isActive ? 700 : 600,
                  background: isActive
                    ? 'var(--brand-soft)'
                    : isAction
                      ? 'var(--bg-well, var(--surface-2))'
                      : 'transparent',
                  color: isActive || isAction ? 'var(--brand-ink, var(--brand))' : 'var(--ink-primary)',
                }}
              >
                <span style={{ display: 'inline-flex', flexShrink: 0 }}>{iconMap[item.id]}</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {resolveMobileQuickNavLabel(item)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <button
        type="button"
        aria-label={open ? 'Đóng menu truy cập nhanh' : 'Mở menu truy cập nhanh (kéo để di chuyển)'}
        aria-expanded={open}
        title="Bấm để mở chức năng nhanh · Kéo để di chuyển"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          width: FAB_SIZE,
          height: FAB_SIZE,
          borderRadius: '50%',
          border: '2px solid rgba(255, 255, 255, 0.28)',
          background: 'var(--brand, #6d28d9)',
          color: '#ffffff',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: dragging
            ? '0 14px 32px rgba(15, 23, 42, 0.34)'
            : '0 8px 22px rgba(15, 23, 42, 0.26)',
          cursor: dragging ? 'grabbing' : 'grab',
          transform: dragging ? 'scale(1.06)' : 'scale(1)',
          transition: dragging ? 'none' : 'transform 140ms ease, box-shadow 140ms ease',
          touchAction: 'none',
        }}
      >
        {open ? <X size={22} strokeWidth={2.2} aria-hidden="true" /> : <Zap size={21} strokeWidth={2.1} aria-hidden="true" />}
      </button>
    </div>
  );
}
