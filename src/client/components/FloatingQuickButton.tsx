import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, X, Zap } from 'lucide-react';
import {
  isQuickActionNavId,
  resolveMobileQuickNavLabel,
  type FloatingQuickNavLayout,
  type MobileQuickNavItem,
  type MobileQuickNavTabId,
} from '../../shared/mobile-quick-nav';

const STORAGE_POS_KEY = 'pp_floating_quick_pos';
const FAB_SIZE = 54;
const VIEWPORT_PAD = 12;

interface FloatingQuickButtonProps {
  items: MobileQuickNavItem[];
  layout: FloatingQuickNavLayout;
  showCustomize?: boolean;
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
  const bottomOffset = hasBottomBar && isNarrow ? 86 : 26;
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
      if (
        typeof parsed.x === 'number' &&
        typeof parsed.y === 'number' &&
        Number.isFinite(parsed.x) &&
        Number.isFinite(parsed.y)
      ) {
        return clampPos({ x: parsed.x, y: parsed.y });
      }
    }
  } catch {
    // ignore
  }
  return getDefaultPos(hasBottomBar);
}

/** Build a smooth SVG annular arc path (rounded ends via stroke-linecap="round") */
function describeArc(cx: number, cy: number, radius: number, startAngle: number, endAngle: number, sweepFlag: 0 | 1): string {
  const x1 = cx + Math.cos(startAngle) * radius;
  const y1 = cy + Math.sin(startAngle) * radius;
  const x2 = cx + Math.cos(endAngle) * radius;
  const y2 = cy + Math.sin(endAngle) * radius;
  const delta = Math.abs(endAngle - startAngle);
  const largeArc = delta > Math.PI ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${largeArc} ${sweepFlag} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

export function FloatingQuickButton({
  items,
  layout,
  showCustomize = false,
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
  const isNarrow = vw <= 768;
  const bottomSafe = hasBottomBar && isNarrow ? 92 : 24;
  const topSafe = 24;

  const centerX = pos.x + FAB_SIZE / 2;
  const centerY = pos.y + FAB_SIZE / 2;
  const openLeft = centerX >= vw / 2;
  const openUp = centerY > vh * 0.44;
  const isRadial = layout === 'arc' || layout === 'circle';

  const radialNodes: Array<{ kind: 'item'; item: MobileQuickNavItem } | { kind: 'config' }> = [
    ...items.map((item) => ({ kind: 'item' as const, item })),
    ...(showCustomize ? [{ kind: 'config' as const }] : []),
  ];
  const radialCount = radialNodes.length;

  // Connected wheel geometry: continuous translucent ring (circle) or rounded arc band (arc)
  const wheelInnerR = 40;
  const wheelBandW = layout === 'circle' ? 76 : 74;
  const wheelMidR =
    layout === 'circle'
      ? Math.max(78, Math.min(96, 70 + radialCount * 4))
      : Math.max(82, Math.min(106, 70 + radialCount * 5));
  const wheelOuterR = wheelMidR + wheelBandW / 2;
  const effectiveInnerR = Math.max(wheelInnerR, wheelMidR - wheelBandW / 2);

  // Compute safe radial anchor so the connected wheel & center orb stay completely inside viewport
  let displayX = pos.x;
  let displayY = pos.y;
  let anchorX = centerX;
  let anchorY = centerY;

  if (open && isRadial) {
    const safeEdge = wheelOuterR + 14;
    if (layout === 'circle') {
      const padX = Math.min(safeEdge, vw / 2 - 4);
      const padTop = safeEdge + topSafe;
      const padBot = safeEdge + bottomSafe;
      anchorX = Math.max(padX, Math.min(vw - padX, centerX));
      anchorY = Math.max(padTop, Math.min(vh - padBot, centerY));
    } else {
      const padTop = safeEdge + topSafe;
      const padBot = safeEdge + bottomSafe;
      anchorY = Math.max(padTop, Math.min(vh - padBot, centerY));
      if (openLeft) {
        anchorX = Math.max(safeEdge, Math.min(vw - 44, centerX));
      } else {
        anchorX = Math.min(vw - safeEdge, Math.max(44, centerX));
      }
    }
    displayX = anchorX - FAB_SIZE / 2;
    displayY = anchorY - FAB_SIZE / 2;
  }

  const renderRadialMenu = () => {
    const isCircle = layout === 'circle';
    const svgPad = 16;
    const svgSize = (wheelOuterR + svgPad) * 2;
    const cx = svgSize / 2;
    const cy = svgSize / 2;

    // Arc sweep angles for 180° mode
    const arcStartAngle = openLeft ? -Math.PI / 2 : -Math.PI / 2;
    const arcEndAngle = openLeft ? -Math.PI * 1.5 : Math.PI / 2;
    const arcSweepFlag: 0 | 1 = openLeft ? 0 : 1;

    // Divider line angles between adjacent nodes so items sit cleanly inside joined sectors
    const dividerAngles: number[] = [];
    if (isCircle && radialCount >= 2) {
      const step = (Math.PI * 2) / radialCount;
      for (let i = 0; i < radialCount; i++) {
        dividerAngles.push(-Math.PI / 2 + (i + 0.5) * step);
      }
    } else if (!isCircle && radialCount >= 2) {
      const step = Math.PI / (radialCount - 1);
      for (let i = 0; i < radialCount - 1; i++) {
        const a = openLeft
          ? -Math.PI / 2 - (i + 0.5) * step
          : -Math.PI / 2 + (i + 0.5) * step;
        dividerAngles.push(a);
      }
    }

    const nodeW = radialCount >= 7 ? 62 : 68;
    const nodeH = 54;

    return (
      <>
        <div
          className="pp-fab-scrim"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />

        {/* Connected frosted-glass ring or arc track */}
        <svg
          className="pp-fab-wheel-svg"
          aria-hidden="true"
          width={svgSize}
          height={svgSize}
          viewBox={`0 0 ${svgSize} ${svgSize}`}
          style={{
            left: anchorX - cx,
            top: anchorY - cy,
            zIndex: 1149,
          }}
        >
          {isCircle ? (
            <>
              <circle
                className="pp-fab-wheel-track"
                cx={cx}
                cy={cy}
                r={wheelMidR}
                strokeWidth={wheelBandW}
                fill="none"
              />
              <circle
                className="pp-fab-wheel-rim"
                cx={cx}
                cy={cy}
                r={wheelOuterR}
                fill="none"
              />
              <circle
                className="pp-fab-wheel-rim"
                cx={cx}
                cy={cy}
                r={effectiveInnerR}
                fill="none"
              />
            </>
          ) : (
            <path
              className="pp-fab-wheel-track"
              d={
                radialCount === 1
                  ? describeArc(
                      cx,
                      cy,
                      wheelMidR,
                      openLeft ? Math.PI - 0.35 : -0.35,
                      openLeft ? Math.PI + 0.35 : 0.35,
                      1,
                    )
                  : describeArc(cx, cy, wheelMidR, arcStartAngle, arcEndAngle, arcSweepFlag)
              }
              strokeWidth={wheelBandW}
              strokeLinecap="round"
              fill="none"
            />
          )}

          {dividerAngles.map((a, idx) => {
            const r1 = effectiveInnerR + 8;
            const r2 = wheelOuterR - 8;
            return (
              <line
                key={idx}
                className="pp-fab-wheel-divider"
                x1={cx + Math.cos(a) * r1}
                y1={cy + Math.sin(a) * r1}
                x2={cx + Math.cos(a) * r2}
                y2={cy + Math.sin(a) * r2}
              />
            );
          })}
        </svg>

        <div
          role="menu"
          aria-label="Chức năng truy cập nhanh"
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 1150,
          }}
        >
          {radialNodes.map((node, idx) => {
            const angle = isCircle
              ? -Math.PI / 2 + (idx / radialCount) * Math.PI * 2
              : radialCount === 1
                ? openLeft
                  ? Math.PI
                  : 0
                : openLeft
                  ? -Math.PI / 2 - (idx / (radialCount - 1)) * Math.PI
                  : -Math.PI / 2 + (idx / (radialCount - 1)) * Math.PI;

            const nx = anchorX + Math.cos(angle) * wheelMidR;
            const ny = anchorY + Math.sin(angle) * wheelMidR;

            if (node.kind === 'config') {
              return (
                <button
                  key="__config"
                  type="button"
                  role="menuitem"
                  className="pp-fab-wheel-item is-muted"
                  style={{
                    position: 'fixed',
                    left: nx - nodeW / 2,
                    top: ny - nodeH / 2,
                    width: nodeW,
                    height: nodeH,
                    pointerEvents: 'auto',
                    animationDelay: `${idx * 22}ms`,
                  }}
                  onClick={() => {
                    setOpen(false);
                    onConfigure();
                  }}
                  title="Tuỳ chỉnh nút nổi"
                >
                  <span className="pp-fab-wheel-icon">
                    <SlidersHorizontal size={18} aria-hidden="true" />
                  </span>
                  <span className="pp-fab-wheel-label">Tuỳ chỉnh</span>
                </button>
              );
            }

            const { item } = node;
            const isAction = isQuickActionNavId(item.id);
            const isActive = !isAction && item.id !== 'menu' && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className={`pp-fab-wheel-item${isAction || isActive ? ' is-accent' : ''}`}
                style={{
                  position: 'fixed',
                  left: nx - nodeW / 2,
                  top: ny - nodeH / 2,
                  width: nodeW,
                  height: nodeH,
                  pointerEvents: 'auto',
                  animationDelay: `${idx * 22}ms`,
                }}
                onClick={() => {
                  setOpen(false);
                  onSelect(item.id);
                }}
              >
                <span className="pp-fab-wheel-icon">
                  {iconMap[item.id]}
                </span>
                <span className="pp-fab-wheel-label">{resolveMobileQuickNavLabel(item)}</span>
              </button>
            );
          })}
        </div>
      </>
    );
  };

  // Horizontal pill strip opening left or right
  const renderHorizontalMenu = () => {
    const maxW = Math.max(180, openLeft ? pos.x - 16 : vw - (pos.x + FAB_SIZE) - 16);
    const useStackedHoriz = maxW < 190;
    return (
      <div
        role="menu"
        aria-label="Chức năng truy cập nhanh"
        className="pp-fab-glass"
        style={{
          position: 'absolute',
          ...(useStackedHoriz
            ? {
                [openLeft ? 'right' : 'left']: 0,
                [openUp ? 'bottom' : 'top']: FAB_SIZE + 10,
                maxWidth: Math.min(vw - 24, 340),
              }
            : {
                [openLeft ? 'right' : 'left']: FAB_SIZE + 10,
                top: '50%',
                transform: 'translateY(-50%)',
                maxWidth: Math.min(maxW, 460),
              }),
          borderRadius: 16,
          padding: 6,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          overflowX: 'auto',
          scrollbarWidth: 'none',
        }}
      >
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
                display: 'inline-flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                minWidth: 58,
                padding: '7px 8px',
                border: 'none',
                borderRadius: 11,
                cursor: 'pointer',
                flexShrink: 0,
                fontSize: '11px',
                fontWeight: isAction || isActive ? 700 : 600,
                background: isActive
                  ? 'var(--brand-soft)'
                  : isAction
                    ? 'var(--bg-well, var(--surface-2))'
                    : 'transparent',
                color: isActive || isAction ? 'var(--brand-ink, var(--brand))' : 'var(--ink-primary)',
              }}
            >
              {iconMap[item.id]}
              <span style={{ whiteSpace: 'nowrap', maxWidth: 68, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {resolveMobileQuickNavLabel(item)}
              </span>
            </button>
          );
        })}
        {showCustomize && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onConfigure();
            }}
            title="Tuỳ chỉnh nút nổi"
            style={{
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              minWidth: 52,
              padding: '7px 6px',
              border: 'none',
              borderLeft: '1px solid var(--border)',
              borderRadius: '0 10px 10px 0',
              cursor: 'pointer',
              flexShrink: 0,
              fontSize: '11px',
              fontWeight: 600,
              background: 'transparent',
              color: 'var(--ink-secondary)',
            }}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>Tuỳ chỉnh</span>
          </button>
        )}
      </div>
    );
  };

  // Vertical glassmorphic list opening up or down
  const renderVerticalMenu = () => (
    <div
      role="menu"
      aria-label="Chức năng truy cập nhanh"
      className="pp-fab-glass"
      style={{
        position: 'absolute',
        [openLeft ? 'right' : 'left']: 0,
        [openUp ? 'bottom' : 'top']: FAB_SIZE + 12,
        width: 218,
        maxHeight: 'min(65vh, 420px)',
        overflowY: 'auto',
        borderRadius: 16,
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
        {showCustomize && (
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
        )}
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
              borderRadius: 11,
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
  );

  return (
    <div
      ref={rootRef}
      className="no-print"
      style={{
        position: 'fixed',
        left: displayX,
        top: displayY,
        zIndex: 1151,
        touchAction: 'none',
        userSelect: 'none',
        transition: dragging
          ? 'none'
          : 'left 220ms cubic-bezier(0.22, 1, 0.36, 1), top 220ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {open &&
        (isRadial
          ? renderRadialMenu()
          : layout === 'horizontal'
            ? renderHorizontalMenu()
            : renderVerticalMenu())}

      <button
        type="button"
        className={`pp-fab-orb${dragging ? ' is-dragging' : ''}${open ? ' is-open' : ''}`}
        aria-label={open ? 'Đóng menu truy cập nhanh' : 'Mở menu truy cập nhanh'}
        aria-expanded={open}
        title="Bấm để mở chức năng nhanh · Kéo để đặt vị trí"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ cursor: dragging ? 'grabbing' : 'grab', zIndex: 1152 }}
      >
        <span
          style={{
            display: 'inline-flex',
            transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
          }}
        >
          {open ? <X size={22} strokeWidth={2.3} aria-hidden="true" /> : <Zap size={22} strokeWidth={2.1} aria-hidden="true" />}
        </span>
      </button>
    </div>
  );
}
