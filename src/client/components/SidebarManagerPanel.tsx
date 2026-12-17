import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  FolderPlus,
  GripVertical,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  ALL_MODULE_IDS,
  TOGGLEABLE_MODULES,
  type ToggleableModuleId,
} from '../../shared/modules';
import {
  cloneDefaultSidebarLayout,
  reorderArray,
  SIDEBAR_ITEM_MAP,
  type SidebarGroupConfig,
  type SidebarItemId,
} from '../../shared/sidebar-layout';
import { useSmoothListDrag } from '../hooks/useSmoothListDrag';

const MODULE_DESC_MAP = new Map<string, string>(
  TOGGLEABLE_MODULES.map((m) => [m.id, m.description]),
);

interface SidebarManagerPanelProps {
  layout: SidebarGroupConfig[];
  enabledModules: ToggleableModuleId[];
  onChangeLayout: (next: SidebarGroupConfig[]) => void;
  onChangeEnabledModules: (next: ToggleableModuleId[]) => void;
}

interface SidebarGroupCardProps {
  group: SidebarGroupConfig;
  groupIdx: number;
  totalGroups: number;
  allGroups: SidebarGroupConfig[];
  enabledModules: ToggleableModuleId[];
  groupDragHandleProps: ReturnType<typeof useSmoothListDrag>['getHandleProps'];
  groupItemStyle: React.CSSProperties;
  setGroupRef: (el: HTMLElement | null) => void;
  onRenameGroup: (groupId: string, label: string) => void;
  onMoveGroup: (fromIdx: number, toIdx: number) => void;
  onDeleteGroup: (groupId: string) => void;
  onReorderItems: (groupId: string, fromIdx: number, toIdx: number) => void;
  onMoveItemToGroup: (itemId: SidebarItemId, fromGroupId: string, toGroupId: string) => void;
  onToggleModule: (modId: ToggleableModuleId, enabled: boolean) => void;
}

function SidebarGroupCard({
  group,
  groupIdx,
  totalGroups,
  allGroups,
  enabledModules,
  groupDragHandleProps,
  groupItemStyle,
  setGroupRef,
  onRenameGroup,
  onMoveGroup,
  onDeleteGroup,
  onReorderItems,
  onMoveItemToGroup,
  onToggleModule,
}: SidebarGroupCardProps) {
  const itemDrag = useSmoothListDrag(group.items.length, (fromIdx, toIdx) => {
    onReorderItems(group.id, fromIdx, toIdx);
  });

  const handleProps = groupDragHandleProps(groupIdx);

  return (
    <div
      ref={setGroupRef}
      className="sidebar-mgr-group"
      style={groupItemStyle}
    >
      <div className="sidebar-mgr-group-head">
        <span
          className="drag-grip-handle"
          title="Kéo thả để đổi thứ tự nhóm"
          aria-label={`Kéo thả nhóm ${group.label}`}
          {...handleProps}
        >
          <GripVertical size={15} aria-hidden="true" />
        </span>

        <input
          type="text"
          className="input sidebar-mgr-group-input"
          value={group.label}
          maxLength={48}
          aria-label="Tên nhóm sidebar"
          onChange={(e) => onRenameGroup(group.id, e.target.value)}
        />

        <span className="badge badge-neutral" style={{ fontSize: 11, flexShrink: 0 }}>
          {group.items.length} mục
        </span>

        <div className="sidebar-mgr-group-actions">
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '4px 6px' }}
            disabled={groupIdx === 0}
            title="Đưa nhóm lên"
            onClick={() => onMoveGroup(groupIdx, groupIdx - 1)}
          >
            <ArrowUp size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '4px 6px' }}
            disabled={groupIdx === totalGroups - 1}
            title="Đưa nhóm xuống"
            onClick={() => onMoveGroup(groupIdx, groupIdx + 1)}
          >
            <ArrowDown size={13} aria-hidden="true" />
          </button>
          {totalGroups > 1 && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '4px 6px', color: 'var(--danger)' }}
              title="Xoá nhóm (các mục bên trong sẽ chuyển sang nhóm khác)"
              onClick={() => onDeleteGroup(group.id)}
            >
              <Trash2 size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="sidebar-mgr-items">
        {group.items.length === 0 ? (
          <div className="sidebar-mgr-empty">
            Nhóm chưa có mục nào — chọn nhóm này ở mục bất kỳ bên dưới để chuyển vào.
          </div>
        ) : (
          group.items.map((itemId, itemIdx) => {
            const meta = SIDEBAR_ITEM_MAP[itemId];
            if (!meta) return null;
            const modId = meta.toggleableModuleId;
            const isEnabled = !modId || enabledModules.includes(modId);
            const desc = modId ? MODULE_DESC_MAP.get(modId) : undefined;
            const itemHandleProps = itemDrag.getHandleProps(itemIdx);

            return (
              <div
                key={itemId}
                ref={itemDrag.setItemRef(itemIdx)}
                className={`sidebar-mgr-item${isEnabled ? '' : ' is-disabled'}`}
                style={itemDrag.getItemStyle(itemIdx)}
              >
                <span
                  className="drag-grip-handle"
                  title="Kéo thả để đổi thứ tự trong nhóm"
                  aria-label={`Kéo thả ${meta.label}`}
                  {...itemHandleProps}
                >
                  <GripVertical size={14} aria-hidden="true" />
                </span>

                <div className="sidebar-mgr-item-main">
                  <div className="sidebar-mgr-item-title-row">
                    <span className="sidebar-mgr-item-name">{meta.label}</span>
                    {!modId && (
                      <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                        Cố định
                      </span>
                    )}
                  </div>
                  {desc && <div className="sidebar-mgr-item-desc">{desc}</div>}
                </div>

                <div className="sidebar-mgr-item-controls">
                  {allGroups.length > 1 && (
                    <select
                      className="input sidebar-mgr-group-select"
                      value={group.id}
                      aria-label={`Chuyển nhóm cho ${meta.label}`}
                      title="Chuyển sang nhóm khác"
                      onChange={(e) => {
                        const targetGroupId = e.target.value;
                        if (targetGroupId && targetGroupId !== group.id) {
                          onMoveItemToGroup(itemId, group.id, targetGroupId);
                        }
                      }}
                    >
                      {allGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {modId ? (
                    <label
                      className="sidebar-mgr-toggle"
                      title={isEnabled ? 'Đang bật — bấm để ẩn khỏi sidebar' : 'Đang tắt — bấm để hiện lại'}
                    >
                      <input
                        type="checkbox"
                        checked={isEnabled}
                        onChange={(e) => onToggleModule(modId, e.target.checked)}
                      />
                      <span>{isEnabled ? 'Bật' : 'Tắt'}</span>
                    </label>
                  ) : (
                    <span style={{ width: 46, textAlign: 'center', fontSize: 11, color: 'var(--ink-muted)' }}>
                      Luôn bật
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function SidebarManagerPanel({
  layout,
  enabledModules,
  onChangeLayout,
  onChangeEnabledModules,
}: SidebarManagerPanelProps) {
  const groupDrag = useSmoothListDrag(layout.length, (fromIdx, toIdx) => {
    onChangeLayout(reorderArray(layout, fromIdx, toIdx));
  });

  const handleRenameGroup = (groupId: string, label: string) => {
    onChangeLayout(layout.map((g) => (g.id === groupId ? { ...g, label } : g)));
  };

  const handleMoveGroup = (fromIdx: number, toIdx: number) => {
    onChangeLayout(reorderArray(layout, fromIdx, toIdx));
  };

  const handleDeleteGroup = (groupId: string) => {
    if (layout.length <= 1) return;
    const removing = layout.find((g) => g.id === groupId);
    const remaining = layout.filter((g) => g.id !== groupId);
    if (!removing || remaining.length === 0) return;
    const next = remaining.map((g, idx) =>
      idx === 0 ? { ...g, items: [...g.items, ...removing.items] } : g,
    );
    onChangeLayout(next);
  };

  const handleAddGroup = () => {
    if (layout.length >= 12) return;
    const newId = `group_${Date.now().toString(36).slice(-5)}`;
    onChangeLayout([...layout, { id: newId, label: `Nhóm ${layout.length + 1}`, items: [] }]);
  };

  const handleReorderItems = (groupId: string, fromIdx: number, toIdx: number) => {
    onChangeLayout(
      layout.map((g) =>
        g.id === groupId ? { ...g, items: reorderArray(g.items, fromIdx, toIdx) } : g,
      ),
    );
  };

  const handleMoveItemToGroup = (itemId: SidebarItemId, fromGroupId: string, toGroupId: string) => {
    onChangeLayout(
      layout.map((g) => {
        if (g.id === fromGroupId) {
          return { ...g, items: g.items.filter((id) => id !== itemId) };
        }
        if (g.id === toGroupId) {
          return { ...g, items: g.items.includes(itemId) ? g.items : [...g.items, itemId] };
        }
        return g;
      }),
    );
  };

  const handleToggleModule = (modId: ToggleableModuleId, enabled: boolean) => {
    if (enabled) {
      if (!enabledModules.includes(modId)) {
        onChangeEnabledModules([...enabledModules, modId]);
      }
    } else {
      onChangeEnabledModules(enabledModules.filter((id) => id !== modId));
    }
  };

  return (
    <section className="panel" style={{ marginTop: 18 }}>
      <div className="panel-header">
        <div>
          <h2>Quản lý Sidebar (Phân nhóm, Thứ tự &amp; Bật / Tắt)</h2>
          <p className="panel-sub">
            Kéo thả tay cầm <strong>⋮⋮</strong> để sắp xếp thứ tự nhóm hoặc chức năng trong nhóm, chuyển mục giữa các nhóm và bật/tắt module chưa dùng. Dữ liệu đã lưu không bị xóa khi tắt.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={layout.length >= 12}
            onClick={handleAddGroup}
          >
            <FolderPlus size={13} aria-hidden="true" />
            <span>Thêm nhóm</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onChangeEnabledModules([...ALL_MODULE_IDS])}
          >
            Bật tất cả
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              onChangeLayout(cloneDefaultSidebarLayout());
              onChangeEnabledModules([...ALL_MODULE_IDS]);
            }}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Mặc định</span>
          </button>
        </div>
      </div>

      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {layout.map((group, idx) => (
          <SidebarGroupCard
            key={group.id}
            group={group}
            groupIdx={idx}
            totalGroups={layout.length}
            allGroups={layout}
            enabledModules={enabledModules}
            groupDragHandleProps={groupDrag.getHandleProps}
            groupItemStyle={groupDrag.getItemStyle(idx)}
            setGroupRef={groupDrag.setItemRef(idx)}
            onRenameGroup={handleRenameGroup}
            onMoveGroup={handleMoveGroup}
            onDeleteGroup={handleDeleteGroup}
            onReorderItems={handleReorderItems}
            onMoveItemToGroup={handleMoveItemToGroup}
            onToggleModule={handleToggleModule}
          />
        ))}
      </div>
    </section>
  );
}
