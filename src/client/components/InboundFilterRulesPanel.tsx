import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FlaskConical,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../api';
import type { AppSettings } from '../../shared/types';
import {
  buildMacroDroidExcludeRegex,
  compileFilterExpression,
  splitKeywordList,
  DEFAULT_INBOUND_FILTER_CONFIG,
  evaluateInboundFilter,
  isBroadFilterRule,
  parseInboundFilterConfig,
  serializeInboundFilterConfig,
  validateFilterConditionRegex,
  type InboundFilterAction,
  type InboundFilterCondition,
  type InboundFilterConfig,
  type InboundFilterField,
  type InboundFilterOperator,
  type InboundFilterRuleMode,
  type InboundFilterRule,
} from '../../shared/inbound-filter';
import { CopyButton, useToast } from './Toast';

interface Props {
  settings: AppSettings | null;
  onSettingsUpdated?: (next: AppSettings) => void;
  prefillDraft?: { sender: string; subject: string; body: string; channel: string } | null;
  onPrefillConsumed?: () => void;
}

const FIELD_LABELS: Record<InboundFilterField, string> = {
  sender: 'Người gửi / App',
  subject: 'Tiêu đề',
  body: 'Nội dung',
  channel: 'Kênh (webhook/email)',
  raw: 'Toàn văn (Sender + Title + Body)',
};

const OP_LABELS: Record<InboundFilterOperator, string> = {
  contains: 'Chứa',
  contains_any: 'Chứa 1 trong các từ',
  not_contains: 'Không chứa',
  equals: 'Bằng chính xác',
  starts_with: 'Bắt đầu bằng',
  regex: 'Khớp Regex',
};

const ACTION_META: Record<
  InboundFilterAction,
  { label: string; badgeClass: string; desc: string }
> = {
  skip: {
    label: 'Bỏ qua',
    badgeClass: 'badge badge-danger',
    desc: 'Chặn ngay trước Regex & AI, không tạo giao dịch (0 token AI).',
  },
  skip_ai: {
    label: 'Chỉ Regex',
    badgeClass: 'badge badge-warning',
    desc: 'Vẫn chạy Regex/Universal Parser, nhưng cấm gọi AI nếu không khớp.',
  },
  allow: {
    label: 'Cho qua',
    badgeClass: 'badge badge-success',
    desc: 'Ưu tiên miễn trừ các quy tắc chặn phía dưới.',
  },
  log: {
    label: 'Ghi log thử',
    badgeClass: 'badge badge-info',
    desc: 'Chạy thử nghiệm, không chặn tin nhắn thật.',
  },
};

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function summarizeConditions(rule: InboundFilterRule): string {
  if (rule.mode === 'expression' && rule.expression?.trim()) {
    return `Expression: ${rule.expression.trim()}`;
  }
  if (rule.conditions.length === 0) return 'Chưa có điều kiện';
  const joiner = rule.match_mode === 'all' ? ' VÀ ' : ' HOẶC ';
  return rule.conditions
    .map((c) => {
      if (c.operator === 'contains_any') {
        const kws = splitKeywordList(c.value);
        const preview = kws.slice(0, 5).join(', ');
        const more = kws.length > 5 ? ` (+${kws.length - 5} từ)` : '';
        return `${FIELD_LABELS[c.field]}: ${preview}${more}`;
      }
      const val = c.value.length > 48 ? `${c.value.slice(0, 48)}…` : c.value;
      return `${FIELD_LABELS[c.field]} ${OP_LABELS[c.operator].toLowerCase()} "${val}"`;
    })
    .join(joiner);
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

  // Simulator (100% local, 0 D1 calls)
  const [simSender, setSimSender] = useState('TPBank Mobile');
  const [simSubject, setSimSubject] = useState('Đừng bỏ lỡ cơ hội rinh Vé VIEZONE');
  const [simBody, setSimBody] = useState('Nhận tối đa 07 vé trải nghiệm VIEZONE Say Hi 2027.');
  const [simChannel, setSimChannel] = useState('webhook');

  useEffect(() => {
    if (!dirty) {
      setConfig(initialConfig);
    }
  }, [initialConfig, dirty]);

  useEffect(() => {
    let alive = true;
    api
      .getInboundFilterStats(30)
      .then((res) => {
        if (alive) setStats(res);
      })
      .catch(() => {
        /* ignore stats failure */
      });
    return () => {
      alive = false;
    };
  }, []);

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
        operator: 'contains',
        value: prefillDraft.subject.trim().slice(0, 120),
      });
    } else if (prefillDraft.body.trim()) {
      conds.push({
        id: uid('c'),
        field: 'body',
        operator: 'contains',
        value: prefillDraft.body.trim().slice(0, 120),
      });
    }
    setEditingRule({
      id: uid('rule'),
      name: prefillDraft.sender ? `Chặn ${prefillDraft.sender.slice(0, 32)}` : 'Quy tắc chặn mới',
      enabled: true,
      action: 'skip',
      drop_event: false,
      match_mode: conds.length > 1 ? 'all' : 'any',
      case_insensitive: true,
      fold_vi: true,
      conditions: conds.length > 0 ? conds : [{ id: uid('c'), field: 'raw', operator: 'contains', value: '' }],
    });
    setIsNewRule(true);
    setSimSender(prefillDraft.sender || '');
    setSimSubject(prefillDraft.subject || '');
    setSimBody(prefillDraft.body || '');
    setSimChannel(prefillDraft.channel || 'webhook');
    onPrefillConsumed?.();
  }, [prefillDraft, onPrefillConsumed]);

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
      notify('Đã lưu quy tắc lọc tin (1 request D1).', 'ok');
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
    notify('Đã nạp lại bộ quy tắc mặc định. Bấm "Lưu thay đổi" để áp dụng.', 'info');
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= config.rules.length) return;
    const nextRules = [...config.rules];
    const [item] = nextRules.splice(index, 1);
    nextRules.splice(nextIdx, 0, item);
    markDirty({ ...config, rules: nextRules });
  };

  const handleToggleRule = (id: string) => {
    markDirty({
      ...config,
      rules: config.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
    });
  };

  const handleDeleteRule = (id: string) => {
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
      case_insensitive: true,
      fold_vi: true,
      mode: 'builder',
      expression: '',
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
      const cleanConds = editingRule.conditions.filter((c) => c.value.trim().length > 0);
      if (cleanConds.length === 0) {
        notify('Vui lòng thêm ít nhất 1 điều kiện có giá trị', 'error');
        return;
      }
      for (const c of cleanConds) {
        if (c.operator === 'regex') {
          const check = validateFilterConditionRegex(c.value);
          if (!check.ok) {
            notify(`Regex không hợp lệ: ${check.error}`, 'error');
            return;
          }
        }
      }
      finalized = {
        ...editingRule,
        name: cleanName,
        mode: 'builder',
        expression: '',
        conditions: cleanConds.map((c) => ({ ...c, value: c.value.trim() })),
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header card */}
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
              <ShieldCheck size={18} style={{ color: 'var(--brand-primary)' }} aria-hidden="true" />
              <strong style={{ fontSize: 15 }}>Quy tắc lọc tin nhận (chạy trước AI)</strong>
              <span className={config.enabled ? 'badge badge-success' : 'badge badge-warning'}>
                {config.enabled ? `Đang bật (${enabledCount}/${config.rules.length})` : 'Đang tắt'}
              </span>
              {dirty && <span className="badge badge-warning">Chưa lưu</span>}
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              Lưu chung trong 1 key <code>app_settings</code> nên khi nhận tin mới tốn <strong>0 query D1 đọc thêm</strong>.
              Sửa nhiều quy tắc chỉ ghi <strong>1 lần duy nhất</strong> khi bấm <em>Lưu thay đổi</em>.
              {stats && (
                <>
                  {' '}
                  • 30 ngày qua đã chặn <strong>{stats.total_filtered}</strong> tin rác.
                </>
              )}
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

      {/* Inline Editor when creating/editing */}
      {editingRule && (
        <div
          className="panel"
          style={{
            padding: '14px 16px',
            border: '1px solid var(--brand-primary)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 14 }}>
              {isNewRule ? 'Thêm quy tắc lọc mới' : `Chỉnh sửa: ${editingRule.name}`}
            </strong>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingRule(null)}>
              Huỷ
            </button>
          </div>

          <div className="grid-2" style={{ gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
              Tên quy tắc
              <input
                className="input"
                value={editingRule.name}
                onChange={(e) => setEditingRule({ ...editingRule, name: e.target.value })}
                placeholder="VD: Chặn quảng cáo mở thẻ MB"
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
              Hành động khi khớp
              <select
                className="input"
                value={editingRule.action}
                onChange={(e) =>
                  setEditingRule({ ...editingRule, action: e.target.value as InboundFilterAction })
                }
              >
                {(Object.keys(ACTION_META) as InboundFilterAction[]).map((act) => (
                  <option key={act} value={act}>
                    {ACTION_META[act].label} — {ACTION_META[act].desc}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={editingRule.case_insensitive}
                onChange={(e) => setEditingRule({ ...editingRule, case_insensitive: e.target.checked })}
              />
              Không phân biệt hoa/thường
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={editingRule.fold_vi}
                onChange={(e) => setEditingRule({ ...editingRule, fold_vi: e.target.checked })}
              />
              Bỏ dấu tiếng Việt khi so khớp
            </label>
            {editingRule.action === 'skip' && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(editingRule.drop_event)}
                  onChange={(e) => setEditingRule({ ...editingRule, drop_event: e.target.checked })}
                />
                Không lưu tin bị chặn vào Hộp thư (0 write D1)
              </label>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div className="segmented" role="tablist" aria-label="Chế độ nhập điều kiện">
              <button
                type="button"
                role="tab"
                aria-selected={editingRule.mode !== 'expression'}
                className={editingRule.mode !== 'expression' ? 'is-active' : ''}
                onClick={() => setEditingRule({ ...editingRule, mode: 'builder' })}
              >
                Dạng điều kiện
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editingRule.mode === 'expression'}
                className={editingRule.mode === 'expression' ? 'is-active' : ''}
                onClick={() => setEditingRule({ ...editingRule, mode: 'expression' })}
              >
                Dạng Expression
              </button>
            </div>
            {editingRule.mode !== 'expression' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                <span>Khớp khi:</span>
                <select
                  className="input"
                  style={{ width: 'auto' }}
                  value={editingRule.match_mode}
                  onChange={(e) =>
                    setEditingRule({ ...editingRule, match_mode: e.target.value as 'all' | 'any' })
                  }
                >
                  <option value="any">Bất kỳ điều kiện nào (HOẶC)</option>
                  <option value="all">Tất cả điều kiện (VÀ)</option>
                </select>
              </div>
            )}
          </div>

          {editingRule.mode === 'expression' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <textarea
                className="input mono"
                rows={3}
                value={editingRule.expression || ''}
                onChange={(e) => setEditingRule({ ...editingRule, expression: e.target.value })}
                placeholder={'VD: (body contains "trả góp" or body contains "vay") and body not contains "số dư mới"'}
              />
              {editingRule.expression?.trim() && (() => {
                const check = compileFilterExpression(editingRule.expression);
                return check.ok ? (
                  <span style={{ fontSize: 11.5, color: 'var(--success)' }}>Biểu thức hợp lệ.</span>
                ) : (
                  <span style={{ fontSize: 11.5, color: 'var(--danger-ink)' }}>Lỗi cú pháp: {check.error}</span>
                );
              })()}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                <span>Trường: <code>sender</code>, <code>title</code>, <code>body</code>, <code>channel</code>, <code>raw</code></span>
                <span>• Toán tử: <code>contains</code>, <code>not contains</code>, <code>equals</code>, <code>starts_with</code>, <code>matches</code></span>
                <span>• Nối: <code>and</code>, <code>or</code>, <code>(...)</code></span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setEditingRule({
                      ...editingRule,
                      expression: 'body contains "trả góp" or body contains "vốn sẵn có"',
                    })
                  }
                >
                  Mẫu 1: Vay / trả góp
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setEditingRule({
                      ...editingRule,
                      expression: 'title contains "khuyến mãi" and body not contains "giao dịch thành công"',
                    })
                  }
                >
                  Mẫu 2: KM trừ GD thật
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {editingRule.conditions.map((cond, idx) => {
                const regexErr =
                  cond.operator === 'regex' && cond.value.trim()
                    ? validateFilterConditionRegex(cond.value).error
                    : null;
                return (
                  <div key={cond.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                      <select
                        className="input"
                        style={{ width: 170 }}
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
                      <select
                        className="input"
                        style={{ width: 175 }}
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
                      {cond.operator === 'contains_any' ? (
                        <textarea
                          className="input"
                          rows={3}
                          style={{ flex: 1, minWidth: 220 }}
                          value={cond.value}
                          placeholder="Mỗi từ khóa 1 dòng hoặc ngăn cách dấu phẩy — không cần gõ () hay |"
                          onChange={(e) => {
                            const next = [...editingRule.conditions];
                            next[idx] = { ...cond, value: e.target.value };
                            setEditingRule({ ...editingRule, conditions: next });
                          }}
                        />
                      ) : (
                        <input
                          className="input mono"
                          style={{ flex: 1, minWidth: 200 }}
                          value={cond.value}
                          placeholder={cond.operator === 'regex' ? 'VD: (tu khoa 1|tu khoa 2)' : 'Nhập từ khóa...'}
                          onChange={(e) => {
                            const next = [...editingRule.conditions];
                            next[idx] = { ...cond, value: e.target.value };
                            setEditingRule({ ...editingRule, conditions: next });
                          }}
                        />
                      )}
                      {editingRule.conditions.length > 1 && (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label="Xóa điều kiện"
                          onClick={() =>
                            setEditingRule({
                              ...editingRule,
                              conditions: editingRule.conditions.filter((_, i) => i !== idx),
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    {cond.operator === 'contains_any' && (
                      <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                        Đang nhận <strong>{splitKeywordList(cond.value).length}</strong> từ khóa (ngăn cách bằng xuống dòng hoặc dấu phẩy, không cần <code>()|</code>).
                      </span>
                    )}
                    {regexErr && (
                      <span style={{ fontSize: 11.5, color: 'var(--danger-ink)' }}>
                        Regex không an toàn: {regexErr}
                      </span>
                    )}
                  </div>
                );
              })}
              <div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setEditingRule({
                      ...editingRule,
                      conditions: [
                        ...editingRule.conditions,
                        { id: uid('c'), field: 'raw', operator: 'contains_any', value: '' },
                      ],
                    })
                  }
                >
                  <Plus size={12} /> Thêm điều kiện
                </button>
              </div>
            </div>
          )}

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
                Quy tắc này khá rộng — cân nhắc kết hợp thêm điều kiện <strong>Người gửi</strong> hoặc bật chế độ{' '}
                <strong>Ghi log thử</strong> trước khi chặn thật.
              </span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingRule(null)}>
              Đóng
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleCommitRule}>
              Áp dụng vào danh sách
            </button>
          </div>
        </div>
      )}

      {/* Rules List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {config.rules.map((rule, idx) => {
          const meta = ACTION_META[rule.action];
          const hits = stats?.counts[rule.id] ?? 0;
          return (
            <div
              key={rule.id}
              className="panel"
              style={{
                padding: '10px 14px',
                opacity: rule.enabled ? 1 : 0.62,
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 24 }}>
                #{idx + 1}
              </span>
              <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13.5 }}>{rule.name}</strong>
                  <span className={meta.badgeClass}>{meta.label}</span>
                  {rule.action === 'skip' && rule.drop_event && (
                    <span className="badge badge-info">Không lưu DB</span>
                  )}
                  {rule.is_default && <span className="tag-chip">Mặc định</span>}
                  {hits > 0 && (
                    <span className="pill is-ok" style={{ fontSize: 11 }}>
                      {hits} lượt/30 ngày
                    </span>
                  )}
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)', wordBreak: 'break-word' }}>
                  {summarizeConditions(rule)}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className="icon-btn"
                  title="Tăng ưu tiên"
                  aria-label="Tăng ưu tiên"
                  disabled={idx === 0}
                  onClick={() => handleMove(idx, -1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Giảm ưu tiên"
                  aria-label="Giảm ưu tiên"
                  disabled={idx === config.rules.length - 1}
                  onClick={() => handleMove(idx, 1)}
                >
                  <ArrowDown size={14} />
                </button>
                <label style={{ display: 'inline-flex', alignItems: 'center', margin: '0 4px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={() => handleToggleRule(rule.id)}
                    aria-label={`Bật/tắt ${rule.name}`}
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
          );
        })}
        {config.rules.length === 0 && (
          <div className="panel" style={{ padding: 20, textAlign: 'center', color: 'var(--ink-secondary)', fontSize: 13 }}>
            Chưa có quy tắc nào. Bấm <strong>Thêm quy tắc</strong> hoặc <strong>Khôi phục mặc định</strong>.
          </div>
        )}
      </div>

      {/* Local Simulator (0 D1 requests) */}
      <div className="panel" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FlaskConical size={16} style={{ color: 'var(--brand-primary)' }} aria-hidden="true" />
          <strong style={{ fontSize: 13.5 }}>Kiểm thử trực tiếp (chạy trên trình duyệt — 0 request D1)</strong>
        </div>
        <div className="grid-2" style={{ gap: 8 }}>
          <input
            className="input"
            value={simSender}
            onChange={(e) => setSimSender(e.target.value)}
            placeholder="Người gửi / App (vd: TPBank Mobile)"
          />
          <select className="input" value={simChannel} onChange={(e) => setSimChannel(e.target.value)}>
            <option value="webhook">webhook</option>
            <option value="email">email</option>
            <option value="telegram">telegram</option>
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
          placeholder="Nội dung tin nhắn mẫu..."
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
            background: 'var(--bg-subtle, var(--surface-subtle))',
            border: '1px solid var(--border-subtle, var(--border))',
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
              <span>Không bị chặn — tin này sẽ đi tiếp vào Regex / Universal Parser (và AI nếu cần).</span>
            </>
          )}
          {simResult.log_rules.length > 0 && (
            <span className="badge badge-info">
              Ghi log thử: {simResult.log_rules.map((r) => r.name).join(', ')}
            </span>
          )}
        </div>
      </div>

      {/* Auto-generated MacroDroid Regex */}
      {macroExcludeRegex && (
        <div className="panel" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>Regex MacroDroid đồng bộ tự động từ các quy tắc đang bật</strong>
            <CopyButton value={macroExcludeRegex} label="Regex lọc spam MacroDroid" text="Chép Regex MacroDroid" size="sm" />
          </div>
          <pre
            className="code-block"
            style={{ margin: 0, padding: '8px 10px', fontSize: 11.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}
          >
            {macroExcludeRegex}
          </pre>
        </div>
      )}
    </div>
  );
}
