import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, ChevronDown, ChevronRight, FolderTree } from 'lucide-react';
import type { CategoryBudgetSummary, CategoryReportResult } from '../../shared/types';
import { formatVND } from '../../shared/vietqr';
import { api } from '../api';

function currentVnMonthKey(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
}

interface CategoryReportCardProps {
  refreshTrigger?: number;
  title?: string;
  onManageCategories?: () => void;
}

export function CategoryReportCard({
  refreshTrigger = 0,
  title = 'Báo cáo thu chi theo danh mục',
  onManageCategories,
}: CategoryReportCardProps) {
  const [month, setMonth] = useState(currentVnMonthKey);
  const [direction, setDirection] = useState<'debit' | 'credit'>('debit');
  const [report, setReport] = useState<CategoryReportResult | null>(null);
  const [budget, setBudget] = useState<CategoryBudgetSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [repRes, budRes] = await Promise.all([
        api.getCategoryReport(month, direction),
        direction === 'debit' ? api.getCategoryBudgets(month).catch(() => null) : Promise.resolve(null),
      ]);
      setReport(repRes.data);
      setBudget(budRes?.data || null);
    } catch {
      setReport(null);
      setBudget(null);
    } finally {
      setLoading(false);
    }
  }, [month, direction]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section className="panel" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BarChart3 size={17} />
          <h3 style={{ margin: 0, fontSize: 15 }}>{title}</h3>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input"
            type="month"
            aria-label="Chọn tháng báo cáo danh mục"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            style={{ width: 'auto', minWidth: 138 }}
          />
          <div style={{ display: 'inline-flex', gap: 4 }}>
            <button
              type="button"
              className={direction === 'debit' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
              onClick={() => setDirection('debit')}
            >
              Chi tiêu
            </button>
            <button
              type="button"
              className={direction === 'credit' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
              onClick={() => setDirection('credit')}
            >
              Thu nhập
            </button>
          </div>
          {onManageCategories && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onManageCategories}>
              <FolderTree size={14} />
              <span>Quản lý</span>
            </button>
          )}
        </div>
      </div>

      {report && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            padding: '10px 12px',
            borderRadius: 10,
            background: 'var(--bg-subtle, rgba(148,163,184,0.08))',
          }}
        >
          <div style={{ fontSize: 13 }}>
            Tổng {direction === 'debit' ? 'chi tiêu' : 'thu nhập'} tháng <strong>{report.month_key}</strong>:{' '}
            <strong className="mono">{formatVND(report.grand_total)}</strong>
          </div>
          {direction === 'debit' && budget && budget.total_budget != null && (
            <div style={{ fontSize: 12.5, color: (budget.over_amount || 0) > 0 ? '#dc2626' : 'var(--text-muted)' }}>
              Ngân sách: <strong className="mono">{formatVND(budget.total_budget)}</strong>
              {(budget.over_amount || 0) > 0
                ? ` · Vượt ${formatVND(budget.over_amount || 0)}`
                : ` · Còn ${formatVND(budget.remaining_amount || 0)}`}
            </div>
          )}
        </div>
      )}

      {loading && !report ? (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Đang tải báo cáo danh mục...</div>
      ) : !report || report.groups.length === 0 ? (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          Chưa có giao dịch {direction === 'debit' ? 'chi tiêu' : 'thu nhập'} được tính vào báo cáo trong tháng {month}.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {report.groups.map((g) => {
            const key = String(g.parent_id ?? 'uncat');
            const isCollapsed = Boolean(collapsed[key]);
            const hasChildren = g.children.length > 0;
            return (
              <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div
                  role={hasChildren ? 'button' : undefined}
                  tabIndex={hasChildren ? 0 : undefined}
                  onClick={() => hasChildren && toggleGroup(key)}
                  onKeyDown={(e) => {
                    if (hasChildren && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      toggleGroup(key);
                    }
                  }}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    cursor: hasChildren ? 'pointer' : 'default',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    {hasChildren ? (
                      isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />
                    ) : (
                      <span style={{ width: 9, height: 9, borderRadius: '50%', background: g.color, display: 'inline-block', marginLeft: 2, marginRight: 3 }} />
                    )}
                    <strong style={{ color: g.color }}>{g.name}</strong>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>({g.tx_count} GD)</span>
                  </span>
                  <span className="mono" style={{ whiteSpace: 'nowrap' }}>
                    <strong>{formatVND(g.total_amount)}</strong> · {g.pct}%
                  </span>
                </div>
                <div style={{ height: 7, borderRadius: 99, background: 'rgba(148,163,184,0.2)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${Math.min(100, g.pct)}%`, background: g.color, transition: 'width 200ms ease' }} />
                </div>
                {hasChildren && !isCollapsed && (
                  <div style={{ paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
                    {g.children.map((ch) => (
                      <div key={ch.category_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, gap: 8 }}>
                        <span style={{ color: 'var(--text-muted)' }}>
                          • {ch.name} ({ch.tx_count} GD)
                        </span>
                        <span className="mono" style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {formatVND(ch.total_amount)} · {ch.pct}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
