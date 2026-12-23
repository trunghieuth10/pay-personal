import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Menu,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  DEFAULT_FLOATING_QUICK_NAV,
  DEFAULT_MOBILE_QUICK_NAV,
  FLOATING_QUICK_NAV_LAYOUT_OPTIONS,
  isQuickActionNavId,
  MAX_FLOATING_QUICK_NAV_ITEMS,
  MAX_MOBILE_QUICK_NAV_ALIAS_LEN,
  MAX_MOBILE_QUICK_NAV_ITEMS,
  MOBILE_QUICK_NAV_OPTIONS,
  moveMobileQuickNavItem,
  normalizeFloatingQuickNav,
  normalizeFloatingQuickNavLayout,
  normalizeMobileQuickNav,
  resolveMobileQuickNavLabel,
  type FloatingQuickNavLayout,
  type MobileQuickNavItem,
} from '../../shared/mobile-quick-nav';
import { isModuleEnabled, type ToggleableModuleId } from '../../shared/modules';
import { api } from '../api';
import { useSmoothListDrag } from '../hooks/useSmoothListDrag';
import { useToast } from './Toast';

export interface MobileQuickNavEditorProps {
  items: MobileQuickNavItem[];
  hidden: boolean;
  layout?: FloatingQuickNavLayout;
  showCustomize?: boolean;
  variant?: 'bottom' | 'floating';
  enabledModules?: readonly ToggleableModuleId[];
  onSaved: (
    next: MobileQuickNavItem[],
    hidden: boolean,
    layout?: FloatingQuickNavLayout,
    showCustomize?: boolean,
  ) => void;
  onCancel?: () => void;
  savingExternal?: boolean;
}

export function MobileQuickNavEditor({
  items,
  hidden,
  layout = 'vertical',
  showCustomize = false,
  variant = 'bottom',
  enabledModules,
  onSaved,
  onCancel,
}: MobileQuickNavEditorProps) {
  const isFloating = variant === 'floating';
  const maxItems = isFloating ? MAX_FLOATING_QUICK_NAV_ITEMS : MAX_MOBILE_QUICK_NAV_ITEMS;
  const normalizeList = isFloating ? normalizeFloatingQuickNav : normalizeMobileQuickNav;
  const defaultItems = isFloating ? DEFAULT_FLOATING_QUICK_NAV : DEFAULT_MOBILE_QUICK_NAV;

  const { notify } = useToast();
  const [draft, setDraft] = useState<MobileQuickNavItem[]>(() => normalizeList(items));
  const [draftHidden, setDraftHidden] = useState<boolean>(hidden);
  const [draftLayout, setDraftLayout] = useState<FloatingQuickNavLayout>(() => normalizeFloatingQuickNavLayout(layout));
  const [draftShowCustomize, setDraftShowCustomize] = useState<boolean>(Boolean(showCustomize));
  const [saving, setSaving] = useState(false);

  const listDrag = useSmoothListDrag(draft.length, (fromIdx, toIdx) => {
    setDraft((prev) => moveMobileQuickNavItem(prev, fromIdx, toIdx));
  });

  useEffect(() => {
    setDraft(normalizeList(items));
    setDraftHidden(hidden);
    setDraftLayout(normalizeFloatingQuickNavLayout(layout));
    setDraftShowCustomize(Boolean(showCustomize));
  }, [items, hidden, layout, showCustomize, isFloating]);

  const selectedIds = new Set(draft.map((i) => i.id));
  const availableOptions = MOBILE_QUICK_NAV_OPTIONS.filter(
    (o) =>
      !selectedIds.has(o.id) &&
      (o.id === 'menu' || isQuickActionNavId(o.id) || isModuleEnabled(enabledModules, o.id)),
  );
  const canAddMore = draft.length < maxItems;

  const handleSave = async () => {
    const clean = normalizeList(draft);
    setSaving(true);
    try {
      if (isFloating) {
        await api.updateSettings({
          floating_quick_nav: clean,
          floating_quick_nav_hidden: draftHidden,
          floating_quick_nav_layout: draftLayout,
          floating_quick_nav_show_customize: draftShowCustomize,
        });
      } else {
        await api.updateSettings({ mobile_quick_nav: clean, mobile_quick_nav_hidden: draftHidden });
      }
      try {
        if (isFloating) {
          window.localStorage.setItem('pp_floating_quick_nav', JSON.stringify(clean));
          window.localStorage.setItem('pp_floating_quick_nav_hidden', draftHidden ? '1' : '0');
          window.localStorage.setItem('pp_floating_quick_nav_layout', draftLayout);
          window.localStorage.setItem('pp_floating_quick_nav_show_customize', draftShowCustomize ? '1' : '0');
        } else {
          window.localStorage.setItem('pp_mobile_quick_nav', JSON.stringify(clean));
          window.localStorage.setItem('pp_mobile_quick_nav_hidden', draftHidden ? '1' : '0');
        }
      } catch {
        // ignore
      }
      onSaved(
        clean,
        draftHidden,
        isFloating ? draftLayout : undefined,
        isFloating ? draftShowCustomize : undefined,
      );
      onCancel?.();
      notify(
        isFloating
          ? draftHidden
            ? 'Đã ẩn nút nổi truy cập nhanh (đồng bộ đa thiết bị)'
            : 'Đã lưu nút nổi truy cập nhanh (đồng bộ đa thiết bị)'
          : draftHidden
            ? 'Đã ẩn thanh điều hướng nhanh (đồng bộ đa thiết bị)'
            : 'Đã lưu thanh điều hướng nhanh (đồng bộ đa thiết bị)',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể lưu cấu hình truy cập nhanh', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <label
        className="flat-well"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '10px 12px',
          cursor: 'pointer',
          borderColor: draftHidden ? 'var(--warning)' : undefined,
          background: draftHidden ? 'var(--warning-bg)' : undefined,
        }}
      >
        <div>
          <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ink-primary)' }}>
            {isFloating ? 'Ẩn nút nổi truy cập nhanh' : 'Ẩn thanh truy cập nhanh dưới đáy màn hình'}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', marginTop: 2 }}>
            {isFloating
              ? 'Tắt nút tròn nổi ở góc màn hình.'
              : 'Tắt thanh này để mở rộng không gian xem trên điện thoại (vẫn mở Menu bằng nút ≡ ở góc trên trái).'}
          </div>
        </div>
        <input
          type="checkbox"
          checked={draftHidden}
          onChange={(e) => setDraftHidden(e.target.checked)}
          style={{ width: 18, height: 18, flexShrink: 0, cursor: 'pointer', accentColor: 'var(--brand)' }}
        />
      </label>

      {isFloating && !draftHidden && (
        <>
          <label
            className="flat-well"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 12px',
              cursor: 'pointer',
            }}
          >
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ink-primary)' }}>
                Hiện nút "Tuỳ chỉnh" trong menu nút nổi
              </div>
              <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', marginTop: 2 }}>
                Mặc định tắt để menu gọn gàng hơn. Bạn luôn có thể chỉnh lại tại Cài đặt → Điều hướng.
              </div>
            </div>
            <input
              type="checkbox"
              checked={draftShowCustomize}
              onChange={(e) => setDraftShowCustomize(e.target.checked)}
              style={{ width: 18, height: 18, flexShrink: 0, cursor: 'pointer', accentColor: 'var(--brand)' }}
            />
          </label>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ink-primary)' }}>
              Kiểu mở menu khi bấm nút nổi
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 }}>
              {FLOATING_QUICK_NAV_LAYOUT_OPTIONS.map((opt) => {
                const active = draftLayout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDraftLayout(opt.id)}
                    className="flat-well"
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      cursor: 'pointer',
                      borderColor: active ? 'var(--brand)' : undefined,
                      background: active ? 'var(--brand-soft)' : undefined,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                    }}
                  >
                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: active ? 'var(--brand-ink, var(--brand))' : 'var(--ink-primary)' }}>
                      {opt.label}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
        Chọn tối đa <strong>{maxItems} chức năng</strong> hiển thị {isFloating ? 'khi bấm nút nổi' : 'ở thanh đáy điện thoại'}. Kéo giữ tay cầm <strong>⋮⋮</strong> để sắp xếp mượt mà.
      </div>

      {!draftHidden && (
        <div
          className="flat-well"
          style={{
            padding: '8px 10px',
            display: 'grid',
            gridTemplateColumns: `repeat(${Math.max(1, draft.length)}, minmax(0, 1fr))`,
            gap: 4,
            textAlign: 'center',
            background: 'var(--bg-surface)',
          }}
          aria-label="Xem trước thanh điều hướng nhanh"
        >
          {draft.map((item) => (
            <div
              key={item.id}
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: item.id === 'menu' ? 'var(--ink-secondary)' : 'var(--brand-ink)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                padding: '4px 2px',
                borderRadius: 6,
                background: item.id === 'menu' ? 'var(--bg-well)' : 'var(--brand-soft)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
              }}
            >
              {item.id === 'menu' && <Menu size={11} aria-hidden="true" />}
              <span>{resolveMobileQuickNavLabel(item)}</span>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ink-primary)' }}>
          Đang hiển thị ({draft.length}/{maxItems})
        </div>
        {draft.map((item, idx) => {
          const opt = MOBILE_QUICK_NAV_OPTIONS.find((o) => o.id === item.id);
          if (!opt) return null;
          const handleProps = listDrag.getHandleProps(idx);
          return (
            <div
              key={item.id}
              ref={listDrag.setItemRef(idx)}
              className="flat-well"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                flexWrap: 'wrap',
                ...listDrag.getItemStyle(idx),
              }}
            >
              <span
                className="drag-grip-handle"
                title="Kéo thả để đổi vị trí"
                aria-label={`Kéo thả ${opt.fullLabel}`}
                {...handleProps}
              >
                <GripVertical size={15} aria-hidden="true" />
              </span>
              <div style={{ flex: '1 1 120px', minWidth: 0 }}>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ink-primary)' }}>
                  {idx + 1}. {opt.fullLabel}
                </div>
              </div>
              <input
                type="text"
                className="input"
                maxLength={MAX_MOBILE_QUICK_NAV_ALIAS_LEN}
                placeholder={opt.defaultAlias}
                value={item.alias || ''}
                aria-label={`Tên rút gọn cho ${opt.fullLabel}`}
                style={{
                  width: 118,
                  padding: '4px 8px',
                  minHeight: 30,
                  fontSize: '13px',
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft((prev) =>
                    prev.map((x) => (x.id === item.id ? { ...x, alias: val } : x)),
                  );
                }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '4px 6px' }}
                  disabled={idx === 0}
                  title="Đưa lên"
                  onClick={() => setDraft((prev) => moveMobileQuickNavItem(prev, idx, idx - 1))}
                >
                  <ArrowUp size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '4px 6px' }}
                  disabled={idx === draft.length - 1}
                  title="Đưa xuống"
                  onClick={() => setDraft((prev) => moveMobileQuickNavItem(prev, idx, idx + 1))}
                >
                  <ArrowDown size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '4px 6px', color: 'var(--danger)' }}
                  disabled={draft.length <= 1}
                  title={draft.length <= 1 ? 'Cần giữ ít nhất 1 mục' : 'Bỏ khỏi thanh nhanh'}
                  onClick={() => setDraft((prev) => prev.filter((x) => x.id !== item.id))}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ink-primary)' }}>
          Thêm chức năng khác
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {availableOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="btn btn-sm"
              disabled={!canAddMore}
              onClick={() => {
                if (!canAddMore) return;
                setDraft((prev) => [...prev, { id: opt.id }]);
              }}
            >
              <Plus size={12} aria-hidden="true" />
              <span>{opt.fullLabel}</span>
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
        <button
          type="button"
          className="btn btn-sm"
          disabled={saving}
          onClick={() => setDraft(defaultItems.map((i) => ({ ...i })))}
        >
          <RotateCcw size={13} aria-hidden="true" />
          <span>Mặc định</span>
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          {onCancel && (
            <button type="button" className="btn btn-sm" disabled={saving} onClick={onCancel}>
              Huỷ
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={saving || draft.length === 0}
            onClick={() => void handleSave()}
          >
            <Check size={14} aria-hidden="true" />
            <span>{saving ? 'Đang lưu...' : isFloating ? 'Lưu nút nổi' : 'Lưu thanh nhanh'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface MobileQuickNavModalProps {
  open: boolean;
  items: MobileQuickNavItem[];
  hidden: boolean;
  layout?: FloatingQuickNavLayout;
  showCustomize?: boolean;
  variant?: 'bottom' | 'floating';
  enabledModules?: readonly ToggleableModuleId[];
  onClose: () => void;
  onSaved: (
    next: MobileQuickNavItem[],
    hidden: boolean,
    layout?: FloatingQuickNavLayout,
    showCustomize?: boolean,
  ) => void;
}

export function MobileQuickNavModal({
  open,
  items,
  hidden,
  layout,
  showCustomize = false,
  variant = 'bottom',
  enabledModules,
  onClose,
  onSaved,
}: MobileQuickNavModalProps) {
  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={variant === 'floating' ? 'Tuỳ chỉnh nút nổi truy cập nhanh' : 'Tuỳ chỉnh thanh nhanh bên dưới'}
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 540 }}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>{variant === 'floating' ? 'Tuỳ chỉnh nút nổi truy cập nhanh' : 'Tuỳ chỉnh thanh nhanh bên dưới'}</span>
          </h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          <MobileQuickNavEditor
            items={items}
            hidden={hidden}
            layout={layout}
            showCustomize={showCustomize}
            variant={variant}
            enabledModules={enabledModules}
            onSaved={onSaved}
            onCancel={onClose}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
