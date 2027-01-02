import React, { useMemo, useState } from 'react';
import { BarChart3, LineChart, TrendingDown, TrendingUp, Activity, ArrowUpRight } from 'lucide-react';
import { formatVND } from '../../../shared/vietqr';

export type CashflowChartMode = 'bars' | 'net_line' | 'cumulative';
export type CashflowRange = '7d' | '30d' | '90d' | 'month' | 'year';

export interface CashflowDayPoint {
  date: string;
  credit: number;
  debit: number;
  count: number;
}

export interface CashflowCounterparty {
  name: string;
  credit: number;
  debit: number;
  total: number;
  count: number;
}

interface DashboardCashflowChartProps {
  series: CashflowDayPoint[];
  loading: boolean;
  hasData: boolean;
  selectedDay: string | null;
  onSelectDay: (date: string) => void;
  compactVndLabel: (value: number) => string;
  range?: CashflowRange;
  onSelectRange?: (range: CashflowRange) => void;
  granularity?: 'day' | 'month';
  deltas?: { credit_pct: number | null; debit_pct: number | null; net_pct: number | null } | null;
  topCounterparties?: CashflowCounterparty[];
  onDrillDown?: (filter: { date_from?: string; date_to?: string; search?: string }) => void;
}

const RANGE_OPTIONS: Array<{ key: CashflowRange; label: string; title: string }> = [
  { key: '7d', label: '7N', title: '7 ngày gần nhất' },
  { key: '30d', label: '30N', title: '30 ngày gần nhất' },
  { key: 'month', label: 'Tháng', title: 'Tháng này' },
  { key: '90d', label: '90N', title: '90 ngày (gộp tháng)' },
  { key: 'year', label: 'Năm', title: 'Năm nay (gộp tháng)' },
];

function formatDayShort(dateStr: string): string {
  if (!dateStr) return '';
  if (dateStr.length === 7) {
    return `T${dateStr.slice(5, 7)}/${dateStr.slice(2, 4)}`;
  }
  if (dateStr.length < 10) return dateStr;
  return `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}`;
}

function formatDayFull(dateStr: string): string {
  if (!dateStr) return '';
  if (dateStr.length === 7) {
    return `Tháng ${dateStr.slice(5, 7)}/${dateStr.slice(0, 4)}`;
  }
  if (dateStr.length < 10) return dateStr;
  return dateStr.split('-').reverse().join('/');
}

function bucketToDateRange(dateStr: string): { date_from: string; date_to: string } {
  if (dateStr.length === 7) {
    const y = Number(dateStr.slice(0, 4));
    const m = Number(dateStr.slice(5, 7));
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      date_from: `${dateStr}-01`,
      date_to: `${dateStr}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  return { date_from: dateStr, date_to: dateStr };
}

function renderDeltaBadge(pct: number | null | undefined, invertColor = false) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  const isUp = pct > 0;
  const isGood = invertColor ? !isUp : isUp;
  return (
    <span
      className="mono"
      title="So với kỳ trước tương đương"
      style={{
        fontSize: '10.5px',
        fontWeight: 600,
        padding: '1px 5px',
        borderRadius: 999,
        marginLeft: 4,
        background: pct === 0 ? 'var(--bg-well)' : isGood ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
        color: pct === 0 ? 'var(--ink-muted)' : isGood ? 'var(--emerald-ink, #059669)' : 'var(--danger, #dc2626)',
      }}
    >
      {isUp ? '+' : ''}
      {pct}%
    </span>
  );
}

/** Build a smooth monotone-ish cubic Bezier SVG path through points */
function buildSmoothPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function DashboardCashflowChart({
  series,
  loading,
  hasData,
  selectedDay,
  onSelectDay,
  compactVndLabel,
  range = '7d',
  onSelectRange,
  granularity = 'day',
  deltas = null,
  topCounterparties = [],
  onDrillDown,
}: DashboardCashflowChartProps) {
  const [chartMode, setChartMode] = useState<CashflowChartMode>(() => {
    try {
      const saved = window.localStorage.getItem('finmark.dash.cf_mode');
      if (saved === 'bars' || saved === 'net_line' || saved === 'cumulative') return saved;
    } catch {
      // ignore
    }
    return 'bars';
  });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const selectMode = (m: CashflowChartMode) => {
    setChartMode(m);
    try {
      window.localStorage.setItem('finmark.dash.cf_mode', m);
    } catch {
      // ignore
    }
  };

  const rangeLabel =
    range === '30d'
      ? '30 ngày'
      : range === '90d'
        ? '90 ngày'
        : range === 'month'
          ? 'Tháng này'
          : range === 'year'
            ? 'Năm nay'
            : '7 ngày';

  const stats = useMemo(() => {
    let weekCredit = 0;
    let weekDebit = 0;
    let weekCount = 0;
    let maxBarVal = 100000;
    let cum = 0;
    const enriched = series.map((d) => {
      const net = (d.credit || 0) - (d.debit || 0);
      weekCredit += d.credit || 0;
      weekDebit += d.debit || 0;
      weekCount += d.count || 0;
      cum += net;
      maxBarVal = Math.max(maxBarVal, d.credit || 0, d.debit || 0);
      return { ...d, net, cum };
    });
    const days = Math.max(1, enriched.length);
    const avgDebit = Math.round(weekDebit / days);
    const avgCredit = Math.round(weekCredit / days);
    const netTotal = weekCredit - weekDebit;
    const netValues = enriched.map((e) => e.net);
    const cumValues = enriched.map((e) => e.cum);
    const maxAbsNet = Math.max(100000, ...netValues.map((v) => Math.abs(v)));
    const maxAbsCum = Math.max(100000, ...cumValues.map((v) => Math.abs(v)));
    return {
      enriched,
      weekCredit,
      weekDebit,
      weekCount,
      netTotal,
      avgDebit,
      avgCredit,
      maxBarVal,
      maxAbsNet,
      maxAbsCum,
    };
  }, [series]);

  const activeIdx = useMemo(() => {
    if (hoveredIdx !== null && stats.enriched[hoveredIdx]) return hoveredIdx;
    if (selectedDay) {
      const found = stats.enriched.findIndex((d) => d.date === selectedDay);
      if (found >= 0) return found;
    }
    return stats.enriched.length > 0 ? stats.enriched.length - 1 : -1;
  }, [hoveredIdx, selectedDay, stats.enriched]);

  const activeItem = activeIdx >= 0 ? stats.enriched[activeIdx] : null;

  // Chart geometry constants
  const W = 680;
  const H = 216;
  const PAD_L = 58;
  const PAD_R = 16;
  const PAD_T = 20;
  const PAD_B = 34;
  const PLOT_W = W - PAD_L - PAD_R;
  const PLOT_H = H - PAD_T - PAD_B;
  const BASE_Y = PAD_T + PLOT_H;
  const ZERO_Y = PAD_T + PLOT_H / 2;
  const count = Math.max(stats.enriched.length, 3);
  const colW = PLOT_W / count;

  const linePoints = useMemo(() => {
    if (chartMode === 'bars' || stats.enriched.length === 0) return [];
    const maxAbs = chartMode === 'net_line' ? stats.maxAbsNet : stats.maxAbsCum;
    const halfH = PLOT_H / 2 - 8;
    return stats.enriched.map((d, idx) => {
      const val = chartMode === 'net_line' ? d.net : d.cum;
      const x = PAD_L + colW * idx + colW / 2;
      const y = ZERO_Y - (val / maxAbs) * halfH;
      return { x, y, val, d };
    });
  }, [chartMode, stats, colW]);

  const linePath = useMemo(() => buildSmoothPath(linePoints), [linePoints]);
  const areaPath = useMemo(() => {
    if (linePoints.length === 0) return '';
    const first = linePoints[0];
    const last = linePoints[linePoints.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${ZERO_Y} L ${first.x.toFixed(1)} ${ZERO_Y} Z`;
  }, [linePath, linePoints]);

  const avgDebitY =
    stats.avgDebit > 0
      ? Math.max(PAD_T + 4, Math.min(BASE_Y - 4, BASE_Y - (stats.avgDebit / stats.maxBarVal) * (PLOT_H - 6)))
      : null;

  return (
    <div className="panel dash-chart-panel">
      <div className="panel-header dash-chart-header">
        <div className="dash-chart-header-top">
          <div className="dash-cf-kpis">
            <div className="dash-cf-kpi">
              <span className="dash-cf-kpi-label">
                <span className="legend-dot" style={{ background: 'var(--emerald)' }} />
                Thu {rangeLabel}
              </span>
              <strong className="dash-cf-kpi-val mono amount-credit">
                +{compactVndLabel(stats.weekCredit)}
                {renderDeltaBadge(deltas?.credit_pct, false)}
              </strong>
            </div>
            <div className="dash-cf-kpi">
              <span className="dash-cf-kpi-label">
                <span className="legend-dot" style={{ background: 'var(--danger)' }} />
                Chi {rangeLabel}
              </span>
              <strong className="dash-cf-kpi-val mono" style={{ color: 'var(--danger)' }}>
                -{compactVndLabel(stats.weekDebit)}
                {renderDeltaBadge(deltas?.debit_pct, true)}
              </strong>
            </div>
            <div className="dash-cf-kpi">
              <span className="dash-cf-kpi-label">
                {stats.netTotal >= 0 ? (
                  <TrendingUp size={12} style={{ color: 'var(--emerald-ink)' }} aria-hidden="true" />
                ) : (
                  <TrendingDown size={12} style={{ color: 'var(--danger)' }} aria-hidden="true" />
                )}
                Ròng {rangeLabel}
              </span>
              <strong
                className="dash-cf-kpi-val mono"
                style={{
                  color:
                    stats.netTotal > 0
                      ? 'var(--emerald-ink)'
                      : stats.netTotal < 0
                        ? 'var(--danger)'
                        : 'var(--ink-primary)',
                }}
              >
                {stats.netTotal >= 0 ? '+' : '-'}
                {compactVndLabel(Math.abs(stats.netTotal))}
                {renderDeltaBadge(deltas?.net_pct, false)}
              </strong>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {onSelectRange && (
              <div className="segmented" role="tablist" aria-label="Khoảng thời gian biểu đồ thu chi">
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    role="tab"
                    aria-selected={range === opt.key}
                    className={range === opt.key ? 'is-active' : ''}
                    title={opt.title}
                    onClick={() => onSelectRange(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div className="segmented dash-chart-mode-tabs" role="tablist" aria-label="Chế độ biểu đồ thu chi">
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === 'bars'}
                className={chartMode === 'bars' ? 'is-active' : ''}
                title="Cột Thu / Chi"
                onClick={() => selectMode('bars')}
              >
                <BarChart3 size={13} aria-hidden="true" />
                <span>Cột</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === 'net_line'}
                className={chartMode === 'net_line' ? 'is-active' : ''}
                title="Đường Thu − Chi"
                onClick={() => selectMode('net_line')}
              >
                <Activity size={13} aria-hidden="true" />
                <span>Ròng</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === 'cumulative'}
                className={chartMode === 'cumulative' ? 'is-active' : ''}
                title="Dòng tiền ròng tích luỹ"
                onClick={() => selectMode('cumulative')}
              >
                <LineChart size={13} aria-hidden="true" />
                <span>Tích luỹ</span>
              </button>
            </div>
          </div>
        </div>

        {/* Active day/month floating readout bar */}
        {activeItem && (
          <div className="dash-cf-active-bar">
            <span className="dash-cf-active-date mono">
              {granularity === 'month' ? formatDayFull(activeItem.date) : `Ngày ${formatDayFull(activeItem.date)}`}
            </span>
            <span className="dash-cf-active-metrics">
              <span className="amount-credit mono">+{formatVND(activeItem.credit)}</span>
              <span className="dash-cf-sep">·</span>
              <span className="mono" style={{ color: 'var(--danger)', fontWeight: 600 }}>
                -{formatVND(activeItem.debit)}
              </span>
              <span className="dash-cf-sep">·</span>
              <span
                className="mono"
                style={{
                  fontWeight: 700,
                  color:
                    activeItem.net > 0
                      ? 'var(--emerald-ink)'
                      : activeItem.net < 0
                        ? 'var(--danger)'
                        : 'var(--ink-secondary)',
                }}
              >
                Ròng {activeItem.net >= 0 ? '+' : '-'}
                {formatVND(Math.abs(activeItem.net))}
              </span>
              <span className="badge badge-neutral" style={{ fontSize: 10.5, padding: '1px 6px' }}>
                {activeItem.count} GD
              </span>
              {onDrillDown && activeItem.count > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ height: 22, padding: '0 6px', fontSize: '11px', gap: 3 }}
                  onClick={() => onDrillDown(bucketToDateRange(activeItem.date))}
                  title="Mở lịch sử giao dịch của mốc thời gian này"
                >
                  <span>Xem GD</span>
                  <ArrowUpRight size={11} aria-hidden="true" />
                </button>
              )}
            </span>
          </div>
        )}
      </div>

      <div className="panel-body">
        {loading && !hasData ? (
          <div className="skeleton" style={{ height: 224, width: '100%' }} />
        ) : (
          <>
            <div className="cashflow-svg-wrap" onMouseLeave={() => setHoveredIdx(null)}>
              <svg
                className="cashflow-svg dash-cf-svg"
                viewBox={`0 0 ${W} ${H}`}
                role="img"
                aria-label={`Biểu đồ thu chi ${rangeLabel}`}
              >
                <defs>
                  <linearGradient id="dash-cf-credit-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--emerald)" stopOpacity="1" />
                    <stop offset="100%" stopColor="var(--emerald)" stopOpacity="0.62" />
                  </linearGradient>
                  <linearGradient id="dash-cf-debit-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--danger)" stopOpacity="0.98" />
                    <stop offset="100%" stopColor="var(--danger)" stopOpacity="0.58" />
                  </linearGradient>
                  <linearGradient id="dash-cf-area-pos" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.02" />
                  </linearGradient>
                  <filter id="dash-cf-dot-glow" x="-60%" y="-60%" width="220%" height="220%">
                    <feGaussianBlur stdDeviation="2.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {chartMode === 'bars' ? (
                  <>
                    {/* Subtle horizontal gridlines */}
                    {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                      const y = PAD_T + PLOT_H * (1 - t);
                      const isBase = t === 0;
                      const showLabel = t === 0 || t === 0.5 || t === 1;
                      return (
                        <g key={t}>
                          <line
                            x1={PAD_L}
                            y1={y}
                            x2={W - PAD_R}
                            y2={y}
                            stroke="var(--border-subtle)"
                            strokeWidth={isBase ? 1.4 : 1}
                            strokeDasharray={isBase ? undefined : '3 5'}
                            opacity={isBase ? 1 : 0.75}
                          />
                          {showLabel && (
                            <text
                              x={PAD_L - 8}
                              y={y + 4}
                              textAnchor="end"
                              fill="var(--ink-muted)"
                              fontSize="11"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {t === 0 ? '0' : compactVndLabel(Math.round(stats.maxBarVal * t))}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    {/* Average daily spend reference line */}
                    {avgDebitY !== null && stats.avgDebit < stats.maxBarVal * 0.92 && (
                      <g opacity="0.85">
                        <line
                          x1={PAD_L}
                          y1={avgDebitY}
                          x2={W - PAD_R}
                          y2={avgDebitY}
                          stroke="var(--danger)"
                          strokeWidth="1"
                          strokeDasharray="4 4"
                          opacity="0.55"
                        />
                        <text
                          x={W - PAD_R}
                          y={avgDebitY - 4}
                          textAnchor="end"
                          fill="var(--danger)"
                          fontSize="9.5"
                          fontWeight="600"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          TB chi {compactVndLabel(stats.avgDebit)}
                        </text>
                      </g>
                    )}

                    {/* Day columns */}
                    {stats.enriched.map((day, idx) => {
                      const cx = PAD_L + colW * idx + colW / 2;
                      const maxH = PLOT_H - 6;
                      const cH = day.credit > 0 ? Math.max(5, Math.round((day.credit / stats.maxBarVal) * maxH)) : 2;
                      const dH = day.debit > 0 ? Math.max(5, Math.round((day.debit / stats.maxBarVal) * maxH)) : 2;
                      const isActive = idx === activeIdx;
                      const barW = Math.min(20, Math.max(12, Math.floor(colW * 0.25)));
                      const barGap = 4;

                      return (
                        <g
                          key={day.date}
                          style={{ cursor: 'pointer' }}
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onClick={() => onSelectDay(day.date)}
                        >
                          {/* Full interactive hit area */}
                          <rect
                            x={PAD_L + colW * idx}
                            y={PAD_T - 6}
                            width={colW}
                            height={PLOT_H + PAD_B}
                            fill="transparent"
                          />
                          {isActive && (
                            <rect
                              x={cx - (barW + barGap + 10)}
                              y={PAD_T - 8}
                              width={(barW + barGap + 10) * 2}
                              height={PLOT_H + 34}
                              rx={10}
                              fill="var(--brand-soft)"
                              opacity="0.9"
                            />
                          )}
                          <rect
                            x={cx - barW - barGap / 2}
                            y={BASE_Y - cH}
                            width={barW}
                            height={cH}
                            rx={Math.min(5, Math.floor(cH / 2))}
                            fill={day.credit > 0 ? 'url(#dash-cf-credit-grad)' : 'var(--border-subtle)'}
                            opacity={activeIdx >= 0 && !isActive ? 0.7 : 1}
                            style={{ transition: 'opacity 150ms ease, height 220ms ease, y 220ms ease' }}
                          />
                          <rect
                            x={cx + barGap / 2}
                            y={BASE_Y - dH}
                            width={barW}
                            height={dH}
                            rx={Math.min(5, Math.floor(dH / 2))}
                            fill={day.debit > 0 ? 'url(#dash-cf-debit-grad)' : 'var(--border-subtle)'}
                            opacity={activeIdx >= 0 && !isActive ? 0.7 : 1}
                            style={{ transition: 'opacity 150ms ease, height 220ms ease, y 220ms ease' }}
                          />
                          <text
                            x={cx}
                            y={BASE_Y + 18}
                            textAnchor="middle"
                            fill={isActive ? 'var(--brand-ink)' : 'var(--ink-secondary)'}
                            fontWeight={isActive ? '700' : '500'}
                            fontSize="11"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {formatDayShort(day.date)}
                          </text>
                        </g>
                      );
                    })}
                  </>
                ) : (
                  <>
                    {/* Diverging zero-centered grid for net / cumulative */}
                    {[1, 0, -1].map((sign) => {
                      const y = sign === 0 ? ZERO_Y : sign === 1 ? PAD_T + 8 : BASE_Y - 8;
                      const maxAbs = chartMode === 'net_line' ? stats.maxAbsNet : stats.maxAbsCum;
                      return (
                        <g key={sign}>
                          <line
                            x1={PAD_L}
                            y1={y}
                            x2={W - PAD_R}
                            y2={y}
                            stroke={sign === 0 ? 'var(--border-strong, var(--border-subtle))' : 'var(--border-subtle)'}
                            strokeWidth={sign === 0 ? 1.4 : 1}
                            strokeDasharray={sign === 0 ? undefined : '3 5'}
                            opacity={sign === 0 ? 0.95 : 0.7}
                          />
                          <text
                            x={PAD_L - 8}
                            y={y + 4}
                            textAnchor="end"
                            fill="var(--ink-muted)"
                            fontSize="10.5"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {sign === 0 ? '0' : `${sign > 0 ? '+' : '-'}${compactVndLabel(maxAbs)}`}
                          </text>
                        </g>
                      );
                    })}

                    {/* Area fill + smooth curve */}
                    {areaPath && (
                      <path d={areaPath} fill="url(#dash-cf-area-pos)" />
                    )}
                    {linePath && (
                      <path
                        d={linePath}
                        fill="none"
                        stroke="var(--brand)"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Vertical guide + interactive points */}
                    {linePoints.map((pt, idx) => {
                      const isActive = idx === activeIdx;
                      const isPos = pt.val >= 0;
                      const dotColor = isPos ? 'var(--emerald)' : 'var(--danger)';
                      return (
                        <g
                          key={pt.d.date}
                          style={{ cursor: 'pointer' }}
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onClick={() => onSelectDay(pt.d.date)}
                        >
                          <rect
                            x={PAD_L + colW * idx}
                            y={PAD_T - 6}
                            width={colW}
                            height={PLOT_H + PAD_B}
                            fill="transparent"
                          />
                          {isActive && (
                            <line
                              x1={pt.x}
                              y1={PAD_T}
                              x2={pt.x}
                              y2={BASE_Y}
                              stroke="var(--brand)"
                              strokeWidth="1"
                              strokeDasharray="3 4"
                              opacity="0.55"
                            />
                          )}
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isActive ? 6.5 : 4}
                            fill="var(--bg-surface)"
                            stroke={dotColor}
                            strokeWidth={isActive ? 3 : 2.2}
                            filter={isActive ? 'url(#dash-cf-dot-glow)' : undefined}
                          />
                          <text
                            x={pt.x}
                            y={BASE_Y + 18}
                            textAnchor="middle"
                            fill={isActive ? 'var(--brand-ink)' : 'var(--ink-secondary)'}
                            fontWeight={isActive ? '700' : '500'}
                            fontSize="11"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {formatDayShort(pt.d.date)}
                          </text>
                        </g>
                      );
                    })}
                  </>
                )}
              </svg>
            </div>

            {stats.enriched.length <= 14 && (
              <div className="cashflow-day-strip" role="list" aria-label="Số lượng giao dịch theo từng mốc">
                {stats.enriched.map((day, idx) => {
                  const isSelected = idx === activeIdx;
                  const netRatio = Math.min(100, Math.round((Math.abs(day.net) / Math.max(stats.maxAbsNet, 1)) * 100));
                  return (
                    <button
                      key={day.date}
                      type="button"
                      className={`cashflow-day-pill${isSelected ? ' is-selected' : ''}`}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => onSelectDay(day.date)}
                    >
                      <div className="cashflow-day-date">{formatDayShort(day.date)}</div>
                      <div className="cashflow-day-count">{day.count} GD</div>
                      <div className="dash-cf-day-bar" aria-hidden="true">
                        <span
                          style={{
                            width: `${day.count > 0 ? Math.max(12, netRatio) : 0}%`,
                            background: day.net >= 0 ? 'var(--emerald)' : 'var(--danger)',
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {topCounterparties.length > 0 && (
              <div
                style={{
                  marginTop: 14,
                  paddingTop: 12,
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                    fontSize: '12px',
                    color: 'var(--ink-secondary)',
                    fontWeight: 600,
                  }}
                >
                  <span>Top đối tác / nội dung ({rangeLabel})</span>
                  {onDrillDown && <span style={{ fontWeight: 400, color: 'var(--ink-muted)' }}>Bấm để lọc GD</span>}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 6 }}>
                  {(() => {
                    const maxCp = Math.max(1, ...topCounterparties.map((c) => c.total));
                    return topCounterparties.map((cp) => {
                      const pct = Math.max(6, Math.round((cp.total / maxCp) * 100));
                      const isMostlyCredit = cp.credit >= cp.debit;
                      return (
                        <button
                          key={cp.name}
                          type="button"
                          onClick={() => onDrillDown?.({ search: cp.name })}
                          style={{
                            textAlign: 'left',
                            padding: '7px 9px',
                            borderRadius: 10,
                            border: '1px solid var(--border-subtle)',
                            background: 'var(--bg-subtle)',
                            cursor: onDrillDown ? 'pointer' : 'default',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                          title={`${cp.name} — ${cp.count} GD (Thu: ${formatVND(cp.credit)}, Chi: ${formatVND(cp.debit)})`}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <span
                              style={{
                                fontSize: '12px',
                                fontWeight: 600,
                                color: 'var(--ink-primary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {cp.name}
                            </span>
                            <span className="mono" style={{ fontSize: '11.5px', fontWeight: 700, flexShrink: 0, color: isMostlyCredit ? 'var(--emerald-ink)' : 'var(--danger)' }}>
                              {compactVndLabel(cp.total)}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <div style={{ flex: 1, height: 4, borderRadius: 99, background: 'var(--bg-well)', overflow: 'hidden' }}>
                              <div
                                style={{
                                  width: `${pct}%`,
                                  height: '100%',
                                  background: isMostlyCredit ? 'var(--emerald)' : 'var(--danger)',
                                  borderRadius: 99,
                                }}
                              />
                            </div>
                            <span className="mono" style={{ fontSize: '10.5px', color: 'var(--ink-muted)' }}>
                              {cp.count} GD
                            </span>
                          </div>
                        </button>
                      );
                    });
                  })()}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
