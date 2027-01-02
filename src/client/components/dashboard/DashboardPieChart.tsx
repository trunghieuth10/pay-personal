import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { PieBreakdownResult, PieSlice, ReportChartPeriod } from '../../../shared/report-charts';
import { isPortfolioPieMode } from '../../../shared/report-charts';
import { formatVND } from '../../../shared/vietqr';

type ReportPieMode =
  | 'pie_inout'
  | 'pie_debit_cat'
  | 'pie_credit_cat'
  | 'pie_debit_tag'
  | 'pie_credit_tag'
  | 'pie_bank'
  | 'pie_wallet'
  | 'pie_source'
  | 'pie_assets'
  | 'pie_liabilities'
  | 'pie_networth';

interface DashboardPieChartProps {
  pieMode: ReportPieMode;
  piePeriod: ReportChartPeriod;
  pieDirection: 'all' | 'debit' | 'credit';
  pieLoading: boolean;
  pieTxsLength: number;
  pieFlowTotals: { credit: number; debit: number; net: number };
  pieBreakdown: PieBreakdownResult;
  activeSliceIdx: number | null;
  onSetActiveSliceIdx: (idx: number | null) => void;
  onSwitchPieGroup: (group: 'cashflow' | 'portfolio') => void;
  onSelectPiePeriod: (period: 'today' | '7d' | 'month' | 'year') => void;
  onSelectPieDirection: (dir: 'all' | 'debit' | 'credit') => void;
  onSelectPieMode: (mode: ReportPieMode) => void;
  onDrillDownSlice?: (slice: PieSlice) => void;
  formatCompact: (val: number) => string;
  compactVndLabel: (val: number) => string;
}

export function DashboardPieChart({
  pieMode,
  piePeriod,
  pieDirection,
  pieLoading,
  pieTxsLength,
  pieFlowTotals,
  pieBreakdown,
  activeSliceIdx,
  onSetActiveSliceIdx,
  onSwitchPieGroup,
  onSelectPiePeriod,
  onSelectPieDirection,
  onSelectPieMode,
  onDrillDownSlice,
  formatCompact,
  compactVndLabel,
}: DashboardPieChartProps) {
  const isPortfolio = isPortfolioPieMode(pieMode);
  const activeSlice =
    activeSliceIdx !== null && pieBreakdown.slices[activeSliceIdx]
      ? pieBreakdown.slices[activeSliceIdx]
      : null;

  const savingsRate =
    !isPortfolio && pieFlowTotals.credit > 0
      ? Math.round(((pieFlowTotals.credit - pieFlowTotals.debit) / pieFlowTotals.credit) * 100)
      : null;

  const topSlice = pieBreakdown.slices[0] || null;

  return (
    <div className="panel dash-chart-panel">
      <div className="panel-header" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
        <div className="pie-filter-row">
          <div className="segmented" role="tablist" aria-label="Nhóm cơ cấu tài chính">
            <button
              type="button"
              role="tab"
              aria-selected={!isPortfolio}
              className={!isPortfolio ? 'is-active' : ''}
              onClick={() => onSwitchPieGroup('cashflow')}
            >
              Dòng tiền
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isPortfolio}
              className={isPortfolio ? 'is-active' : ''}
              onClick={() => onSwitchPieGroup('portfolio')}
            >
              Tài sản &amp; Nợ
            </button>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {savingsRate !== null && !isPortfolio && (
              <span
                className={`badge ${savingsRate >= 0 ? 'badge-success' : 'badge-danger'}`}
                style={{ fontSize: 11 }}
                title="Tỷ lệ giữ lại = (Thu - Chi) / Thu"
              >
                {savingsRate >= 0 ? `Giữ lại ${savingsRate}%` : `Vượt thu ${Math.abs(savingsRate)}%`}
              </span>
            )}
            {isPortfolio ? (
              <span className="badge badge-info">Hiện tại</span>
            ) : (
              <select
                className="input pie-period-select"
                aria-label="Khoảng thời gian biểu đồ tròn"
                value={piePeriod}
                onChange={(e) => onSelectPiePeriod(e.target.value as 'today' | '7d' | 'month' | 'year')}
              >
                <option value="today">Hôm nay</option>
                <option value="7d">7 ngày</option>
                <option value="month">Tháng này</option>
                <option value="year">Năm nay</option>
              </select>
            )}
          </div>
        </div>

        {!isPortfolio && (
          <div className="pie-dir-grid" role="tablist" aria-label="Lọc chiều dòng tiền">
            <button
              type="button"
              role="tab"
              aria-selected={pieDirection === 'all'}
              className={`pie-dir-card is-all${pieDirection === 'all' ? ' is-active' : ''}`}
              onClick={() => onSelectPieDirection('all')}
            >
              <span className="pie-dir-label">Thu / Chi</span>
              <span
                className="pie-dir-value"
                style={{
                  color:
                    pieFlowTotals.net > 0
                      ? 'var(--emerald-ink)'
                      : pieFlowTotals.net < 0
                        ? 'var(--danger)'
                        : 'var(--ink-primary)',
                }}
              >
                {pieFlowTotals.net >= 0 ? '+' : ''}
                {formatCompact(pieFlowTotals.net)}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={pieDirection === 'debit'}
              className={`pie-dir-card is-debit${pieDirection === 'debit' ? ' is-active' : ''}`}
              onClick={() => onSelectPieDirection('debit')}
            >
              <span className="pie-dir-label">Chi</span>
              <span className="pie-dir-value" style={{ color: 'var(--danger)' }}>
                -{formatCompact(pieFlowTotals.debit)}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={pieDirection === 'credit'}
              className={`pie-dir-card is-credit${pieDirection === 'credit' ? ' is-active' : ''}`}
              onClick={() => onSelectPieDirection('credit')}
            >
              <span className="pie-dir-label">Thu</span>
              <span className="pie-dir-value" style={{ color: 'var(--emerald-ink)' }}>
                +{formatCompact(pieFlowTotals.credit)}
              </span>
            </button>
          </div>
        )}

        <div className="pie-chip-scroll" role="tablist" aria-label="Góc nhìn biểu đồ tròn">
          {(isPortfolio
            ? ([
                ['pie_assets', 'Cơ cấu tài sản'],
                ['pie_liabilities', 'Công nợ'],
                ['pie_networth', 'TS vs Nợ'],
              ] as const)
            : ([
                ['pie_inout', 'Tất cả'],
                [pieDirection === 'credit' ? 'pie_credit_cat' : 'pie_debit_cat', 'Danh mục'],
                [pieDirection === 'credit' ? 'pie_credit_tag' : 'pie_debit_tag', 'Thẻ'],
                ['pie_bank', 'Ngân hàng'],
                ['pie_wallet', 'Ví'],
                ['pie_source', 'Nguồn'],
              ] as const)
          ).map(([m, label]) => {
            const isActive =
              pieMode === m ||
              (label === 'Danh mục' && (pieMode === 'pie_debit_cat' || pieMode === 'pie_credit_cat')) ||
              (label === 'Thẻ' && (pieMode === 'pie_debit_tag' || pieMode === 'pie_credit_tag'));
            return (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`filter-chip${isActive ? ' is-active' : ''}`}
                onClick={() => onSelectPieMode(m)}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!isPortfolio && pieBreakdown.excludedCount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {topSlice ? (
              <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                Lớn nhất: <strong>{topSlice.label}</strong> ({topSlice.percent}%)
              </span>
            ) : <span />}
            <span className="badge badge-warning" title="Các giao dịch này đã bật Ẩn khỏi báo cáo">
              Đã ẩn {pieBreakdown.excludedCount} GD khỏi biểu đồ
            </span>
          </div>
        )}

        {!isPortfolio && pieLoading && pieTxsLength === 0 ? (
          <div className="skeleton" style={{ height: 224, width: '100%' }} />
        ) : pieBreakdown.slices.length === 0 ? (
          <div className="flat-well" style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--ink-muted)', fontSize: '13.5px' }}>
            {isPortfolio
              ? 'Chưa có dữ liệu tài sản hoặc công nợ để hiển thị.'
              : 'Chưa có giao dịch tính báo cáo phù hợp trong khoảng thời gian này.'}
          </div>
        ) : (
          <div className="dash-pie-grid">
            <div className="dash-pie-ring-wrap">
              <svg
                viewBox="0 0 220 220"
                className="dash-pie-svg"
                role="img"
                aria-label="Biểu đồ tròn cơ cấu tài chính"
              >
                <defs>
                  <filter id="dash-pie-active-glow" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="2" stdDeviation="4" floodColor="rgba(15, 23, 42, 0.22)" />
                  </filter>
                </defs>
                {/* Soft inner halo */}
                <circle cx="110" cy="110" r={58} fill="var(--bg-well)" opacity="0.5" />
                <circle
                  cx="110"
                  cy="110"
                  r={76}
                  fill="transparent"
                  stroke="var(--bg-well)"
                  strokeWidth={24}
                />
                {(() => {
                  const radius = 76;
                  const circumference = 2 * Math.PI * radius;
                  const hasMultiple = pieBreakdown.slices.length > 1;
                  const gap = hasMultiple ? 2.5 : 0;
                  let cumulative = 0;
                  return pieBreakdown.slices.map((slice, idx) => {
                    const frac = slice.value / (pieBreakdown.total || 1);
                    const dash = frac * circumference;
                    const offset = -cumulative * circumference;
                    cumulative += frac;
                    const isActive = activeSliceIdx === idx;
                    return (
                      <circle
                        key={slice.label}
                        cx="110"
                        cy="110"
                        r={radius}
                        fill="transparent"
                        stroke={slice.color}
                        strokeWidth={isActive ? 32 : 24}
                        strokeDasharray={`${Math.max(0, dash - gap)} ${circumference}`}
                        strokeDashoffset={offset}
                        transform="rotate(-90 110 110)"
                        filter={isActive ? 'url(#dash-pie-active-glow)' : undefined}
                        style={{
                          cursor: 'pointer',
                          transition: 'stroke-width 0.18s cubic-bezier(0.2,0.8,0.2,1), opacity 0.15s ease',
                          opacity: activeSliceIdx !== null && !isActive ? 0.38 : 1,
                        }}
                        onMouseEnter={() => onSetActiveSliceIdx(idx)}
                        onMouseLeave={() => onSetActiveSliceIdx(null)}
                        onClick={() => onSetActiveSliceIdx(isActive ? null : idx)}
                      >
                        <title>{`${slice.label}: ${formatVND(slice.value)} (${slice.percent}%)`}</title>
                      </circle>
                    );
                  });
                })()}
                <text
                  x="110"
                  y="96"
                  textAnchor="middle"
                  fill="var(--ink-muted)"
                  fontSize="10.5"
                  fontWeight="600"
                >
                  {activeSlice
                    ? activeSlice.label.slice(0, 18)
                    : `TỔNG · ${pieBreakdown.count} ${isPortfolio ? 'MỤC' : 'GD'}`}
                </text>
                <text
                  x="110"
                  y="120"
                  textAnchor="middle"
                  fill="var(--ink-primary)"
                  fontSize="18"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {compactVndLabel(activeSlice ? activeSlice.value : pieBreakdown.total)}
                </text>
                <text
                  x="110"
                  y="139"
                  textAnchor="middle"
                  fill={activeSlice ? activeSlice.color : 'var(--ink-muted)'}
                  fontSize="11.5"
                  fontWeight={activeSlice ? '700' : '500'}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {activeSlice ? `${activeSlice.percent}%` : `${pieBreakdown.slices.length} hạng mục`}
                </text>
              </svg>
            </div>

            <div className="dash-pie-legend">
              {pieBreakdown.slices.map((slice, idx) => {
                const isActive = activeSliceIdx === idx;
                const canDrill = Boolean(!isPortfolio && onDrillDownSlice && slice.filterKey);
                return (
                  <button
                    key={slice.label}
                    type="button"
                    className={`pie-legend-card${isActive ? ' is-active' : ''}`}
                    onMouseEnter={() => onSetActiveSliceIdx(idx)}
                    onMouseLeave={() => onSetActiveSliceIdx(null)}
                    onClick={() => {
                      if (canDrill) {
                        onDrillDownSlice!(slice);
                      } else {
                        onSetActiveSliceIdx(isActive ? null : idx);
                      }
                    }}
                    title={canDrill ? `Bấm để xem giao dịch thuộc "${slice.label}"` : slice.label}
                    style={{
                      borderColor: isActive ? slice.color : undefined,
                    }}
                  >
                    <div className="pie-legend-card-top">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                        <span
                          className="dash-pie-dot"
                          style={{ background: slice.color }}
                        />
                        <span style={{ fontWeight: 600, fontSize: '12.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {slice.label}
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--ink-muted)', flexShrink: 0 }}>({slice.count})</span>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }} className="mono">
                        <strong style={{ fontSize: '12px' }}>{formatVND(slice.value)}</strong>
                        <span
                          className="dash-pie-pct"
                          style={{
                            color: slice.color,
                            background: isActive ? 'var(--bg-well)' : 'transparent',
                          }}
                        >
                          {slice.percent}%
                        </span>
                        {canDrill && <ArrowUpRight size={12} style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />}
                      </span>
                    </div>
                    <div className="pie-legend-bar-track" aria-hidden="true">
                      <div
                        className="pie-legend-bar-fill"
                        style={{
                          width: `${Math.min(100, Math.max(2, slice.percent))}%`,
                          background: slice.color,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
