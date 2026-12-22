import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useSmoothListDrag } from '../hooks/useSmoothListDrag';
import type { AppSettings } from '../../shared/types';
import {
  buildExpressionPreview,
  buildMacroDroidExcludeRegex,
  compileFilterExpression,
  DEFAULT_INBOUND_FILTER_CONFIG,
  evaluateInboundFilter,
  isBroadFilterRule,
  MAX_INBOUND_FILTER_VALUE_LEN,
  operatorNeedsValue,
  operatorUsesList,
  operatorUsesRegex,
  parseInboundFilterConfig,
  serializeInboundFilterConfig,
  splitKeywordList,
  validateFilterConditionRegex,
  type InboundFilterAction,
  type InboundFilterCondition,
  type InboundFilterConfig,
  type InboundFilterField,
  type InboundFilterOperator,
  type InboundFilterRule,
  type InboundFilterRuleMode,
} from '../../shared/inbound-filter';
import { CopyButton, useToast } from './Toast';

interface Props {
  settings: AppSettings | null;
  onSettingsUpdated?: (next: AppSettings) => void;
  prefillDraft?: { sender: string; subject: string; body: string; channel: string } | null;
  onPrefillConsumed?: () => void;
}

const FIELD_LABELS: Record<InboundFilterField, string> = {
  sender: 'Người gửi',
  subject: 'Tiêu đề',
  body: 'Nội dung',
  channel: 'Kênh nhận',
  raw: 'Toàn văn',
};

const OP_LABELS: Record<InboundFilterOperator, string> = {
  equals: 'Bằng',
  not_equals: 'Không bằng',
  contains: 'Chứa',
  not_contains: 'Không chứa',
  regex: 'Khớp regex',
  not_regex: 'Không khớp regex',
  contains_any: 'Thuộc danh sách',
  not_contains_any: 'Không thuộc danh sách',
  starts_with: 'Bắt đầu bằng',
  ends_with: 'Kết thúc bằng',
  not_starts_with: 'Không bắt đầu bằng',
  not_ends_with: 'Không kết thúc bằng',
  exists: 'Có dữ liệu',
  not_exists: 'Trống',
};

const ACTION_META: Record<
  InboundFilterAction,
  { label: string; badgeClass: string; desc: string }
> = {
  skip: {
    label: 'Bỏ qua',
    badgeClass: 'badge badge-danger',
    desc: 'Chặn ngay trước bộ phân tích và AI, không tạo giao dịch.',
  },
  skip_ai: {
    label: 'Chỉ dùng quy tắc',
    badgeClass: 'badge badge-warning',
    desc: 'Vẫn chạy bộ phân tích mặc định, không chuyển sang AI.',
  },
  allow: {
    label: 'Cho qua',
    badgeClass: 'badge badge-success',
    desc: 'Miễn trừ các quy tắc chặn nằm phía dưới.',
  },
  log: {
    label: 'Chạy thử',
    badgeClass: 'badge badge-info',
    desc: 'Chỉ ghi nhận kiểm thử, không chặn tin nhắn thật.',
  },
};

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function summarizeConditions(rule: InboundFilterRule): string {
  if (rule.mode === 'expression' && rule.expression?.trim()) {
    return rule.expression.trim();
  }
  if (rule.conditions.length === 0) return 'Chưa có điều kiện';
  const joiner = rule.match_mode === 'all' ? ' và ' : ' hoặc ';
  return rule.conditions
    .map((c) => {
      if (!operatorNeedsValue(c.operator)) {
        return `${FIELD_LABELS[c.field]} ${OP_LABELS[c.operator].toLowerCase()}`;
      }
      if (operatorUsesList(c.operator)) {
        const kws = splitKeywordList(c.value);
        const preview = kws.slice(0, 4).join(', ');
        const more = kws.length > 4 ? ` và ${kws.length - 4} từ khác` : '';
        return `${FIELD_LABELS[c.field]} ${OP_LABELS[c.operator].toLowerCase()}: ${preview}${more}`;
      }
      const val = c.value.length > 44 ? `${c.value.slice(0, 44)}…` : c.value;
      return `${FIELD_LABELS[c.field]} ${OP_LABELS[c.operator].toLowerCase()} "${val}"`;
    })
    .join(joiner);
}

function KeywordChipInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState('');
  const chips = useMemo(() => splitKeywordList(value), [value]);

  const addDraftTokens = (raw: string) => {
    const incoming = splitKeywordList(raw);
    if (incoming.length === 0) return;
    const seen = new Set(chips.map((c) => c.toLowerCase()));
    const merged = [...chips];
    for (const item of incoming) {
      if (!seen.has(item.toLowerCase())) {
        seen.add(item.toLowerCase());
        merged.push(item);
      }
    }
    onChange(merged.join('\n'));
    setDraft('');
  };

  const removeChip = (idx: number) => {
    onChange(chips.filter((_, i) => i !== idx).join('\n'));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 6,
          minHeight: 42,
          padding: '6px 10px',
          borderRadius: 10,
          border: '1px solid var(--border)',
          background: 'var(--surface)',
        }}
      >
        {chips.map((chip, idx) => (
          <span
            key={`${chip}-${idx}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '3px 8px',
              borderRadius: 6,
              fontSize: 12.5,
              background: 'var(--surface-subtle)',
              border: '1px solid var(--border)',
              color: 'var(--ink-primary)',
            }}
          >
            <span>{chip}</span>
            <button
              type="button"
              onClick={() => removeChip(idx)}
              aria-label={`Xóa ${chip}`}
              style={{
                border: 'none',
                background: 'transparent',
                padding: 0,
                cursor: 'pointer',
                display: 'inline-flex',
                color: 'var(--text-muted)',
              }}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addDraftTokens(draft);
            } else if (e.key === 'Backspace' && !draft && chips.length > 0) {
              removeChip(chips.length - 1);
            }
          }}
          onBlur={() => {
            if (draft.trim()) addDraftTokens(draft);
          }}
          placeholder={chips.length === 0 ? placeholder || 'Nhập từ khóa rồi bấm Enter...' : 'Thêm từ khóa...'}
          style={{
            flex: 1,
            minWidth: 140,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            color: 'var(--ink-primary)',
            fontSize: 13,
            padding: '2px 4px',
          }}
        />
      </div>
      <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
        Nhập xong bấm Enter hoặc dấu phẩy để tạo thẻ. Hiện có <strong>{chips.length}</strong> thẻ.
      </span>
    </div>
  );
}

export function InboundFilterRulesPanel({
  settings,
  onSettingsUpdated,
  prefillDraft,
  onPrefillConsumed,
}: Props) {
  const { notify } = useToast();
  const initialConfig = useMemo(
    () => parseInboundFilterConfig(settings?.inbound_filter_rules_json),
    [settings?.inbound_filter_rules_json],
  );
  const [config, setConfig] = useState<InboundFilterConfig>(initialConfig);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stats, setStats] = useState<{
    days: number;
    total_filtered: number;
    counts: Record<string, number>;
    last_matched: Record<string, string>;
  } | null>(null);

  const [editingRule, setEditingRule] = useState<InboundFilterRule | null>(null);
  const [isNewRule, setIsNewRule] = useState(false);

  // Simulator local state
  const [simSender, setSimSender] = useState('TPBank Mobile');
  const [simSubject, setSimSubject] = useState('Đừng bỏ lỡ cơ hội rinh Vé VIEZONE');
  const [simBody, setSimBody] = useState('Nhận tối đa 07 vé trải nghiệm VIEZONE Say Hi 2027.');
  const [simChannel, setSimChannel] = useState('webhook');

  useEffect(() => {
    if (!dirty) setConfig(initialConfig);
  }, [initialConfig, dirty]);

  useEffect(() => {
    let alive = true;
    api
      .getInboundFilterStats(30)
      .then((res) => {
        if (alive) setStats(res);
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      alive = false;
    };
  }, []);

  // Lock body scroll & Escape key when modal popup is open
  useEffect(() => {
    if (!editingRule) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingRule(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editingRule]);

  useEffect(() => {
    if (!prefillDraft) return;
    const conds: InboundFilterCondition[] = [];
    if (prefillDraft.sender.trim()) {
      conds.push({
        id: uid('c'),
        field: 'sender',
        operator: 'contains',
        value: prefillDraft.sender.trim().slice(0, 80),
      });
    }
    if (prefillDraft.subject.trim()) {
      conds.push({
        id: uid('c'),
        field: 'subject',
        operator: 'contains_any',
        value: prefillDraft.subject.trim().slice(0, 120),
      });
    } else if (prefillDraft.body.trim()) {
      conds.push({
        id: uid('c'),
        field: 'body',
        operator: 'contains_any',
        value: prefillDraft.body.trim().slice(0, 120),
      });
    }
    setEditingRule({
      id: uid('rule'),
      name: prefillDraft.sender ? `Lọc tin từ ${prefillDraft.sender.slice(0, 28)}` : 'Quy tắc lọc mới',
      enabled: true,
      action: 'skip',
      drop_event: false,
      match_mode: conds.length > 1 ? 'all' : 'any',
      mode: 'builder',
      expression: '',
      case_insensitive: true,
      fold_vi: true,
      conditions: conds.length > 0 ? conds : [{ id: uid('c'), field: 'raw', operator: 'contains_any', value: '' }],
    });
    setIsNewRule(true);
    setSimSender(prefillDraft.sender || '');
    setSimSubject(prefillDraft.subject || '');
    setSimBody(prefillDraft.body || '');
    setSimChannel(prefillDraft.channel || 'webhook');
    onPrefillConsumed?.();
  }, [prefillDraft, onPrefillConsumed]);

  const handleReorder = useCallback((fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    setConfig((prev) => {
      if (fromIdx < 0 || fromIdx >= prev.rules.length || toIdx < 0 || toIdx >= prev.rules.length) {
        return prev;
      }
      const nextRules = [...prev.rules];
      const [moved] = nextRules.splice(fromIdx, 1);
      nextRules.splice(toIdx, 0, moved);
      return { ...prev, rules: nextRules };
    });
    setDirty(true);
  }, []);

  const drag = useSmoothListDrag(config.rules.length, handleReorder);

  const simResult = useMemo(
    () =>
      evaluateInboundFilter(config, {
        sender: simSender,
        subject: simSubject,
        body: simBody,
        channel: simChannel,
        raw: [simSender, simSubject, simBody].filter(Boolean).join('\n'),
      }),
    [config, simSender, simSubject, simBody, simChannel],
  );

  const macroExcludeRegex = useMemo(() => buildMacroDroidExcludeRegex(config), [config]);
  const enabledCount = config.rules.filter((r) => r.enabled).length;

  const markDirty = (next: InboundFilterConfig) => {
    setConfig(next);
    setDirty(true);
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const jsonStr = serializeInboundFilterConfig(config);
      const res = await api.updateSettings({ inbound_filter_rules_json: jsonStr });
      onSettingsUpdated?.(res.data);
      setDirty(false);
      notify('Đã lưu quy tắc lọc tin.', 'ok');
    } catch (e: unknown) {
      notify(e instanceof Error ? e.message : 'Không thể lưu quy tắc lọc tin', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    markDirty({
      enabled: DEFAULT_INBOUND_FILTER_CONFIG.enabled,
      rules: DEFAULT_INBOUND_FILTER_CONFIG.rules.map((r) => ({
        ...r,
        conditions: r.conditions.map((c) => ({ ...c })),
      })),
    });
    notify('Đã nạp lại bộ quy tắc mặc định. Bấm Lưu thay đổi để áp dụng.', 'info');
  };

  const handleToggleRule = (id: string) => {
    markDirty({
      ...config,
      rules: config.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
    });
  };

  const handleDeleteRule = (id: string) => {
    const target = config.rules.find((r) => r.id === id);
    const label = target ? `"${target.name}"` : 'quy tắc này';
    if (!window.confirm(`Xóa ${label}?`)) return;
    markDirty({ ...config, rules: config.rules.filter((r) => r.id !== id) });
  };

  const handleOpenNew = () => {
    setEditingRule({
      id: uid('rule'),
      name: '',
      enabled: true,
      action: 'skip',
      drop_event: false,
      match_mode: 'any',
      mode: 'builder',
      expression: '',
      case_insensitive: true,
      fold_vi: true,
      conditions: [{ id: uid('c'), field: 'raw', operator: 'contains_any', value: '' }],
    });
    setIsNewRule(true);
  };

  const handleCommitRule = () => {
    if (!editingRule) return;
    const cleanName = editingRule.name.trim();
    if (!cleanName) {
      notify('Vui lòng nhập tên quy tắc', 'error');
      return;
    }
    const mode: InboundFilterRuleMode = editingRule.mode === 'expression' ? 'expression' : 'builder';
    let finalized: InboundFilterRule;
    if (mode === 'expression') {
      const expr = (editingRule.expression || '').trim();
      const check = compileFilterExpression(expr);
      if (!check.ok) {
        notify(`Biểu thức không hợp lệ: ${check.error}`, 'error');
        return;
      }
      finalized = {
        ...editingRule,
        name: cleanName,
        mode: 'expression',
        expression: expr,
        drop_event: editingRule.action === 'skip' ? Boolean(editingRule.drop_event) : false,
      };
    } else {
      const cleanConds = editingRule.conditions.filter(
        (c) => !operatorNeedsValue(c.operator) || c.value.trim().length > 0,
      );
      if (cleanConds.length === 0) {
        notify('Vui lòng thêm ít nhất một điều kiện hợp lệ', 'error');
        return;
      }
      for (const c of cleanConds) {
        if (operatorUsesRegex(c.operator)) {
          const check = validateFilterConditionRegex(c.value);
          if (!check.ok) {
            notify(`Biểu thức chính quy không hợp lệ: ${check.error}`, 'error');
            return;
          }
        }
      }
      finalized = {
        ...editingRule,
        name: cleanName,
        mode: 'builder',
        expression: '',
        conditions: cleanConds.map((c) => ({
          ...c,
          value: operatorNeedsValue(c.operator) ? c.value.trim() : '',
        })),
        drop_event: editingRule.action === 'skip' ? Boolean(editingRule.drop_event) : false,
      };
    }

    if (isNewRule) {
      markDirty({ ...config, rules: [finalized, ...config.rules] });
    } else {
      markDirty({
        ...config,
        rules: config.rules.map((r) => (r.id === finalized.id ? finalized : r)),
      });
    }
    setEditingRule(null);
  };

  const editorPreview = useMemo(
    () => (editingRule ? buildExpressionPreview(editingRule) : ''),
    [editingRule],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header */}
      <div className="panel" style={{ padding: '14px 16px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <ShieldCheck size={18} style={{ color: 'var(--primary)' }} aria-hidden="true" />
              <strong style={{ fontSize: 15 }}>Quy tắc lọc tin nhận</strong>
              <span className={config.enabled ? 'badge badge-success' : 'badge badge-warning'}>
                {config.enabled ? `Đang bật ${enabledCount} trên ${config.rules.length}` : 'Đang tắt'}
              </span>
              {dirty && <span className="badge badge-warning">Chưa lưu</span>}
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              Kéo thả biểu tượng 6 chấm để sắp xếp thứ tự ưu tiên. Chỉnh sửa xong bấm Lưu thay đổi để ghi một lần vào cơ sở dữ liệu.
              {stats ? ` Trong 30 ngày qua đã chặn ${stats.total_filtered} tin.` : ''}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => markDirty({ ...config, enabled: e.target.checked })}
              />
              Bật bộ lọc
            </label>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleResetDefaults}>
              <RotateCcw size={13} aria-hidden="true" /> Khôi phục mặc định
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleOpenNew}>
              <Plus size={13} aria-hidden="true" /> Thêm quy tắc
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!dirty || saving}
              onClick={handleSaveAll}
            >
              <Save size={13} aria-hidden="true" /> {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </div>
      </div>

      {/* Draggable Rules List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {config.rules.map((rule, idx) => {
          const meta = ACTION_META[rule.action];
          const hits = stats?.counts[rule.id] ?? 0;
          const handleProps = drag.getHandleProps(idx);
          return (
            <div
              key={rule.id}
              ref={drag.setItemRef(idx)}
              className="panel"
              style={{
                padding: '10px 12px',
                opacity: rule.enabled ? 1 : 0.6,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                ...drag.getItemStyle(idx),
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <button
                  type="button"
                  className="icon-btn"
                  title="Kéo thả để sắp xếp"
                  aria-label={`Kéo thả quy tắc ${rule.name}`}
                  onPointerDown={handleProps.onPointerDown}
                  style={{
                    ...handleProps.style,
                    cursor: 'grab',
                    touchAction: 'none',
                    color: 'var(--text-muted)',
                    flexShrink: 0,
                  }}
                >
                  <GripVertical size={16} />
                </button>
                <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', paddingTop: 6, flexShrink: 0 }}>
                  #{idx + 1}
                </span>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 13.5, wordBreak: 'break-word' }}>{rule.name}</strong>
                    <span className={meta.badgeClass}>{meta.label}</span>
                    {rule.action === 'skip' && rule.drop_event && (
                      <span className="badge badge-info">Không lưu nhật ký</span>
                    )}
                    {rule.mode === 'expression' && <span className="tag-chip">Biểu thức</span>}
                    {rule.is_default && <span className="tag-chip">Mặc định</span>}
                    {hits > 0 && (
                      <span className="pill is-ok" style={{ fontSize: 11 }}>
                        {hits} lượt trong 30 ngày
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', wordBreak: 'break-word' }}>
                    {summarizeConditions(rule)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', margin: '0 4px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => handleToggleRule(rule.id)}
                      aria-label={`Bật hoặc tắt ${rule.name}`}
                    />
                  </label>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Chỉnh sửa"
                    aria-label="Chỉnh sửa"
                    onClick={() => {
                      setEditingRule({ ...rule, conditions: rule.conditions.map((c) => ({ ...c })) });
                      setIsNewRule(false);
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Xóa"
                    aria-label="Xóa"
                    onClick={() => handleDeleteRule(rule.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {config.rules.length === 0 && (
          <div className="panel" style={{ padding: 20, textAlign: 'center', color: 'var(--ink-secondary)', fontSize: 13 }}>
            Chưa có quy tắc nào. Bấm Thêm quy tắc hoặc Khôi phục mặc định.
          </div>
        )}
      </div>

      {/* Local Simulator */}
      <div className="panel" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FlaskConical size={16} style={{ color: 'var(--primary)' }} aria-hidden="true" />
          <strong style={{ fontSize: 13.5 }}>Kiểm thử trực tiếp trên trình duyệt</strong>
        </div>
        <div className="grid-2" style={{ gap: 8 }}>
          <input
            className="input"
            value={simSender}
            onChange={(e) => setSimSender(e.target.value)}
            placeholder="Người gửi"
          />
          <select className="input" value={simChannel} onChange={(e) => setSimChannel(e.target.value)}>
            <option value="webhook">Thông báo đẩy</option>
            <option value="email">Thư điện tử</option>
            <option value="telegram">Telegram</option>
          </select>
        </div>
        <input
          className="input"
          value={simSubject}
          onChange={(e) => setSimSubject(e.target.value)}
          placeholder="Tiêu đề thông báo"
        />
        <textarea
          className="input"
          rows={2}
          value={simBody}
          onChange={(e) => setSimBody(e.target.value)}
          placeholder="Nội dung tin nhắn mẫu"
        />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            fontSize: 12.5,
            padding: '8px 10px',
            borderRadius: 8,
            background: 'var(--surface-subtle)',
            border: '1px solid var(--border)',
          }}
        >
          {simResult.matched && simResult.rule ? (
            <>
              <span className={ACTION_META[simResult.rule.action].badgeClass}>
                {ACTION_META[simResult.rule.action].label}
              </span>
              <span>
                Khớp quy tắc: <strong>{simResult.rule.name}</strong>
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 size={14} style={{ color: 'var(--success)' }} />
              <span>Không bị chặn, tin nhắn sẽ đi tiếp vào bộ phân tích.</span>
            </>
          )}
          {simResult.log_rules.length > 0 && (
            <span className="badge badge-info">
              Chạy thử: {simResult.log_rules.map((r) => r.name).join(', ')}
            </span>
          )}
        </div>
      </div>

      {/* Synced MacroDroid Regex */}
      {macroExcludeRegex && (
        <div className="panel" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>Biểu thức MacroDroid đồng bộ tự động</strong>
            <CopyButton value={macroExcludeRegex} label="Biểu thức MacroDroid" text="Sao chép" size="sm" />
          </div>
          <pre
            className="code-block"
            style={{ margin: 0, padding: '8px 10px', fontSize: 11.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}
          >
            {macroExcludeRegex}
          </pre>
        </div>
      )}

      {dirty && !editingRule && (
        <div
          className="panel"
          style={{
            position: 'sticky',
            bottom: 12,
            zIndex: 40,
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            border: '1px solid var(--primary)',
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.16)',
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600 }}>Có thay đổi chưa lưu</span>
          <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={handleSaveAll}>
            <Save size={13} aria-hidden="true" /> {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
          </button>
        </div>
      )}

      {/* Modal Popup Rule Editor (mobile-friendly scrollable) */}
      {editingRule && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={isNewRule ? 'Thêm quy tắc lọc mới' : 'Chỉnh sửa quy tắc lọc'}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingRule(null);
          }}
          style={{ padding: 12 }}
        >
          <div
            className="panel"
            style={{
              width: '100%',
              maxWidth: 600,
              maxHeight: '92dvh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              padding: 0,
            }}
          >
            {/* Sticky Header */}
            <div
              style={{
                padding: '14px 16px',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexShrink: 0,
              }}
            >
              <strong style={{ fontSize: 15 }}>
                {isNewRule ? 'Thêm quy tắc lọc mới' : 'Chỉnh sửa quy tắc lọc'}
              </strong>
              <button type="button" className="icon-btn" aria-label="Đóng" onClick={() => setEditingRule(null)}>
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div
              style={{
                padding: '14px 16px',
                overflowY: 'auto',
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 600 }}>
                Tên quy tắc
                <input
                  className="input"
                  style={{ fontWeight: 400 }}
                  value={editingRule.name}
                  onChange={(e) => setEditingRule({ ...editingRule, name: e.target.value })}
                  placeholder="Ví dụ: Quảng cáo trả góp thẻ tín dụng"
                />
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>Khi tin nhắn đến khớp</div>

                {editingRule.mode === 'expression' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <textarea
                      className="input mono"
                      rows={5}
                      value={editingRule.expression || ''}
                      onChange={(e) => setEditingRule({ ...editingRule, expression: e.target.value })}
                      placeholder={'(body contains "trả góp" or body contains "vay") and body not contains "số dư mới"'}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {(editingRule.expression || '').length} trên {MAX_INBOUND_FILTER_VALUE_LEN} ký tự
                      </span>
                      <button
                        type="button"
                        className="btn-link"
                        style={{ fontSize: 12.5 }}
                        onClick={() =>
                          setEditingRule({
                            ...editingRule,
                            mode: 'builder',
                            conditions:
                              editingRule.conditions.length > 0
                                ? editingRule.conditions
                                : [{ id: uid('c'), field: 'raw', operator: 'contains_any', value: '' }],
                          })
                        }
                      >
                        Quay lại dạng thẻ
                      </button>
                    </div>
                    {editingRule.expression?.trim() && (() => {
                      const check = compileFilterExpression(editingRule.expression);
                      return check.ok ? (
                        <span style={{ fontSize: 12, color: 'var(--success)' }}>Biểu thức hợp lệ.</span>
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--danger-ink)' }}>Lỗi cú pháp: {check.error}</span>
                      );
                    })()}
                  </div>
                ) : (
                  <>
                    {editingRule.conditions.map((cond, idx) => {
                      const needsVal = operatorNeedsValue(cond.operator);
                      const isList = operatorUsesList(cond.operator);
                      const isRx = operatorUsesRegex(cond.operator);
                      const regexErr =
                        isRx && cond.value.trim() ? validateFilterConditionRegex(cond.value).error : null;

                      return (
                        <React.Fragment key={cond.id}>
                          {idx > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'center' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ minWidth: 88, fontWeight: 600 }}
                                onClick={() =>
                                  setEditingRule({
                                    ...editingRule,
                                    match_mode: editingRule.match_mode === 'all' ? 'any' : 'all',
                                  })
                                }
                              >
                                {editingRule.match_mode === 'all' ? 'Và' : 'Hoặc'}
                              </button>
                            </div>
                          )}
                          <div
                            style={{
                              padding: '12px 14px',
                              borderRadius: 12,
                              background: 'var(--surface-subtle)',
                              border: '1px solid var(--border)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 10,
                              position: 'relative',
                            }}
                          >
                            {editingRule.conditions.length > 1 && (
                              <button
                                type="button"
                                className="icon-btn"
                                aria-label="Xóa điều kiện"
                                style={{ position: 'absolute', top: 8, right: 8 }}
                                onClick={() =>
                                  setEditingRule({
                                    ...editingRule,
                                    conditions: editingRule.conditions.filter((_, i) => i !== idx),
                                  })
                                }
                              >
                                <X size={15} />
                              </button>
                            )}
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 600 }}>
                              Trường
                              <select
                                className="input"
                                style={{ fontWeight: 400 }}
                                value={cond.field}
                                onChange={(e) => {
                                  const next = [...editingRule.conditions];
                                  next[idx] = { ...cond, field: e.target.value as InboundFilterField };
                                  setEditingRule({ ...editingRule, conditions: next });
                                }}
                              >
                                {(Object.keys(FIELD_LABELS) as InboundFilterField[]).map((f) => (
                                  <option key={f} value={f}>
                                    {FIELD_LABELS[f]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 600 }}>
                              Toán tử
                              <select
                                className="input"
                                style={{ fontWeight: 400 }}
                                value={cond.operator}
                                onChange={(e) => {
                                  const next = [...editingRule.conditions];
                                  next[idx] = { ...cond, operator: e.target.value as InboundFilterOperator };
                                  setEditingRule({ ...editingRule, conditions: next });
                                }}
                              >
                                {(Object.keys(OP_LABELS) as InboundFilterOperator[]).map((op) => (
                                  <option key={op} value={op}>
                                    {OP_LABELS[op]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {needsVal && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                <span style={{ fontSize: 12.5, fontWeight: 600 }}>Giá trị</span>
                                {isList ? (
                                  <KeywordChipInput
                                    value={cond.value}
                                    onChange={(val) => {
                                      const next = [...editingRule.conditions];
                                      next[idx] = { ...cond, value: val };
                                      setEditingRule({ ...editingRule, conditions: next });
                                    }}
                                    placeholder="Ví dụ: trả góp dư nợ, vốn sẵn có"
                                  />
                                ) : (
                                  <input
                                    className="input mono"
                                    value={cond.value}
                                    placeholder={isRx ? 'Ví dụ: otp|mã xác thực' : 'Nhập giá trị'}
                                    onChange={(e) => {
                                      const next = [...editingRule.conditions];
                                      next[idx] = { ...cond, value: e.target.value };
                                      setEditingRule({ ...editingRule, conditions: next });
                                    }}
                                  />
                                )}
                                {regexErr && (
                                  <span style={{ fontSize: 11.5, color: 'var(--danger-ink)' }}>
                                    Biểu thức không an toàn: {regexErr}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })}

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          setEditingRule({
                            ...editingRule,
                            match_mode: 'all',
                            conditions: [
                              ...editingRule.conditions,
                              { id: uid('c'), field: 'body', operator: 'contains_any', value: '' },
                            ],
                          })
                        }
                      >
                        Thêm điều kiện Và
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          setEditingRule({
                            ...editingRule,
                            match_mode: 'any',
                            conditions: [
                              ...editingRule.conditions,
                              { id: uid('c'), field: 'body', operator: 'contains_any', value: '' },
                            ],
                          })
                        }
                      >
                        Thêm điều kiện Hoặc
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 600 }}>Xem trước biểu thức</span>
                        <button
                          type="button"
                          className="btn-link"
                          style={{ fontSize: 12.5 }}
                          onClick={() =>
                            setEditingRule({
                              ...editingRule,
                              mode: 'expression',
                              expression: editorPreview || '',
                            })
                          }
                        >
                          Sửa biểu thức
                        </button>
                      </div>
                      <pre
                        className="code-block"
                        style={{
                          margin: 0,
                          padding: '10px 12px',
                          fontSize: 12,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {editorPreview || 'Chưa có điều kiện'}
                      </pre>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)', textAlign: 'right' }}>
                        {editorPreview.length} trên {MAX_INBOUND_FILTER_VALUE_LEN} ký tự
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editingRule.case_insensitive}
                    onChange={(e) => setEditingRule({ ...editingRule, case_insensitive: e.target.checked })}
                  />
                  Không phân biệt chữ hoa chữ thường
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editingRule.fold_vi}
                    onChange={(e) => setEditingRule({ ...editingRule, fold_vi: e.target.checked })}
                  />
                  Bỏ dấu tiếng Việt
                </label>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: 'var(--surface-subtle)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>Hành động thực hiện</span>
                <select
                  className="input"
                  value={editingRule.action}
                  onChange={(e) =>
                    setEditingRule({ ...editingRule, action: e.target.value as InboundFilterAction })
                  }
                >
                  {(Object.keys(ACTION_META) as InboundFilterAction[]).map((act) => (
                    <option key={act} value={act}>
                      {ACTION_META[act].label}
                    </option>
                  ))}
                </select>
                <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {ACTION_META[editingRule.action].desc}
                </span>
                {editingRule.action === 'skip' && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(editingRule.drop_event)}
                      onChange={(e) => setEditingRule({ ...editingRule, drop_event: e.target.checked })}
                    />
                    Không lưu tin bị chặn vào nhật ký
                  </label>
                )}
              </div>

              {isBroadFilterRule(editingRule) && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--warning-bg)',
                    fontSize: 12,
                  }}
                >
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>
                    Quy tắc này khá rộng, nên thêm điều kiện loại trừ hoặc chọn Chạy thử trước khi chặn thật.
                  </span>
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div
              style={{
                padding: '12px 16px',
                borderTop: '1px solid var(--border)',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 8,
                flexShrink: 0,
              }}
            >
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingRule(null)}>
                Đóng
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleCommitRule}>
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
