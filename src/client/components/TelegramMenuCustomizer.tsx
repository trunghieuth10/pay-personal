import React, { useState } from 'react';
import { GripVertical, ArrowUp, ArrowDown, Plus, X, LayoutGrid, RotateCcw } from 'lucide-react';
import {
  DEFAULT_TELEGRAM_MENU_BUTTONS,
  TELEGRAM_MENU_ITEM_MAP,
  TELEGRAM_MENU_ITEMS,
  TELEGRAM_MENU_PRESETS,
  type TelegramMenuButtonId,
} from '../../shared/telegram-menu';

interface TelegramMenuCustomizerProps {
  buttons: TelegramMenuButtonId[];
  columns: 2 | 3;
  onChangeButtons: (next: TelegramMenuButtonId[]) => void;
  onChangeColumns: (next: 2 | 3) => void;
}

export function TelegramMenuCustomizer({
  buttons,
  columns,
  onChangeButtons,
  onChangeColumns,
}: TelegramMenuCustomizerProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const activeSet = new Set<TelegramMenuButtonId>(buttons);
  const hiddenItems = TELEGRAM_MENU_ITEMS.filter((item) => !activeSet.has(item.id));

  const moveItem = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= buttons.length || toIdx >= buttons.length) {
      return;
    }
    const next = [...buttons];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onChangeButtons(next);
  };

  const removeButton = (id: TelegramMenuButtonId) => {
    onChangeButtons(buttons.filter((b) => b !== id));
  };

  const addButton = (id: TelegramMenuButtonId) => {
    if (activeSet.has(id)) return;
    onChangeButtons([...buttons, id]);
  };

  const previewRows: TelegramMenuButtonId[][] = [];
  for (let i = 0; i < buttons.length; i += columns) {
    previewRows.push(buttons.slice(i, i + columns));
  }

  return (
    <div
      style={{
        border: '1px solid var(--line)',
        borderRadius: 12,
        padding: 14,
        background: 'var(--surface)',
        display: 'grid',
        gap: 14,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
            <LayoutGrid size={15} aria-hidden="true" />
            <span>Tùy chỉnh bàn phím Menu nhanh trên Telegram</span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
            Kéo thả để sắp xếp thứ tự nút hiển thị (hoặc bấm mũi tên trên điện thoại). Lưu cài đặt xong gõ <code>/start</code> hoặc vào <code>/caidat → Tùy chỉnh Menu → Áp dụng</code> trên Telegram.
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              onChangeButtons([...TELEGRAM_MENU_PRESETS.compact.buttons]);
              onChangeColumns(TELEGRAM_MENU_PRESETS.compact.columns);
            }}
          >
            <RotateCcw size={12} aria-hidden="true" />
            <span>Gọn (6 nút)</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              onChangeButtons([...TELEGRAM_MENU_PRESETS.cashier.buttons]);
              onChangeColumns(TELEGRAM_MENU_PRESETS.cashier.columns);
            }}
          >
            <span>Thu ngân</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              onChangeButtons([...TELEGRAM_MENU_PRESETS.full.buttons]);
              onChangeColumns(TELEGRAM_MENU_PRESETS.full.columns);
            }}
          >
            <span>Đầy đủ</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onChangeButtons([])}
          >
            <span>Ẩn hết</span>
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 13 }}>
        <span style={{ color: 'var(--ink-muted)' }}>Số cột mỗi hàng:</span>
        <div className="segmented">
          <button
            type="button"
            className={columns === 2 ? 'is-active' : ''}
            onClick={() => onChangeColumns(2)}
          >
            2 cột
          </button>
          <button
            type="button"
            className={columns === 3 ? 'is-active' : ''}
            onClick={() => onChangeColumns(3)}
          >
            3 cột
          </button>
        </div>
        <span style={{ color: 'var(--ink-muted)', marginLeft: 'auto', fontSize: 12 }}>
          Đang bật: <b>{buttons.length}</b> / {TELEGRAM_MENU_ITEMS.length} nút
        </span>
      </div>

      {/* Active draggable items */}
      <div style={{ display: 'grid', gap: 6 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
          Các nút đang hiển thị (kéo thả để đổi vị trí)
        </div>
        {buttons.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', padding: '10px 12px', borderRadius: 8, border: '1px dashed var(--line)' }}>
            Đang ẩn toàn bộ bàn phím nhanh. Bấm vào các nút bên dưới để thêm lại hoặc chọn <b>Gọn (6 nút)</b>.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 6 }}>
            {buttons.map((id, idx) => {
              const item = TELEGRAM_MENU_ITEM_MAP[id];
              if (!item) return null;
              const isOver = dragOverIndex === idx && dragIndex !== idx;
              return (
                <div
                  key={id}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverIndex !== idx) setDragOverIndex(idx);
                  }}
                  onDragLeave={() => {
                    if (dragOverIndex === idx) setDragOverIndex(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null) moveItem(dragIndex, idx);
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 10,
                    border: isOver ? '1.5px dashed var(--accent, #7c3aed)' : '1px solid var(--line)',
                    background: dragIndex === idx ? 'rgba(124,58,237,0.08)' : 'var(--bg-subtle, rgba(148,163,184,0.05))',
                    cursor: 'grab',
                  }}
                >
                  <GripVertical size={15} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} aria-hidden="true" />
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)', minWidth: 20 }}>#{idx + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{item.label}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{item.description}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, idx - 1)}
                      title="Đưa lên trước"
                      style={{ padding: '4px 6px' }}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={idx === buttons.length - 1}
                      onClick={() => moveItem(idx, idx + 1)}
                      title="Đưa xuống sau"
                      style={{ padding: '4px 6px' }}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => removeButton(id)}
                      title="Ẩn nút này khỏi bàn phím"
                      style={{ padding: '4px 6px', color: 'var(--danger)' }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Available hidden items to add */}
      {hiddenItems.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
            Nút đang ẩn (bấm để thêm vào bàn phím)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {hiddenItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="filter-chip"
                onClick={() => addButton(item.id)}
                title={item.description}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <Plus size={12} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Live Preview */}
      {previewRows.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
            Xem trước bàn phím Telegram ({previewRows.length} hàng × {columns} cột)
          </div>
          <div
            style={{
              background: '#17212b',
              borderRadius: 12,
              padding: 8,
              display: 'grid',
              gap: 6,
            }}
          >
            {previewRows.map((row, rIdx) => (
              <div
                key={rIdx}
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))`,
                  gap: 6,
                }}
              >
                {row.map((id) => (
                  <div
                    key={id}
                    style={{
                      background: '#2b3947',
                      color: '#f1f5f9',
                      borderRadius: 8,
                      padding: '8px 6px',
                      fontSize: 12,
                      fontWeight: 500,
                      textAlign: 'center',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {TELEGRAM_MENU_ITEM_MAP[id]?.label}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
