import React, { useMemo, useState } from 'react';
import { BarChart3, LineChart, TrendingDown, TrendingUp, Activity } from 'lucide-react';
import { formatVND } from '../../../shared/vietqr';

export type CashflowChartMode = 'bars' | 'net_line' | 'cumulative';

export interface CashflowDayPoint {
  date: string;
  credit: number;
  debit: number;
  count: number;
}

interface DashboardCashflowChartProps {
  series: CashflowDayPoint[];
  loading: boolean;
  hasData: boolean;
  selectedDay: string | null;
  onSelectDay: (date: string) => void;
  compactVndLabel: (value: number) => string;
}

function formatDayShort(dateStr: string): string {
  if (!dateStr || dateStr.length < 10) return dateStr;
  return `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}`;
}

function formatDayFull(dateStr: string): string {
  if (!dateStr || dateStr.length < 10) return dateStr;
  return dateStr.split('-').reverse().join('/');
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
  const count = Math.max(stats.enriched.length, 7);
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
                Thu 7 ngày
              </span>
              <strong className="dash-cf-kpi-val mono amount-credit">
                +{compactVndLabel(stats.weekCredit)}
              </strong>
            </div>
            <div className="dash-cf-kpi">
              <span className="dash-cf-kpi-label">
                <span className="legend-dot" style={{ background: 'var(--danger)' }} />
                Chi 7 ngày
              </span>
              <strong className="dash-cf-kpi-val mono" style={{ color: 'var(--danger)' }}>
                -{compactVndLabel(stats.weekDebit)}
              </strong>
            </div>
            <div className="dash-cf-kpi">
              <span className="dash-cf-kpi-label">
                {stats.netTotal >= 0 ? (
                  <TrendingUp size={12} style={{ color: 'var(--emerald-ink)' }} aria-hidden="true" />
                ) : (
                  <TrendingDown size={12} style={{ color: 'var(--danger)' }} aria-hidden="true" />
                )}
                Ròng 7 ngày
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
              </strong>
            </div>
          </div>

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
              title="Đường Thu − Chi theo ngày"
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
              title="Dòng tiền ròng tích luỹ 7 ngày"
              onClick={() => selectMode('cumulative')}
            >
              <LineChart size={13} aria-hidden="true" />
              <span>Tích luỹ</span>
            </button>
          </div>
        </div>

        {/* Active day floating readout bar */}
        {activeItem && (
          <div className="dash-cf-active-bar">
            <span className="dash-cf-active-date mono">
              Ngày {formatDayFull(activeItem.date)}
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
                aria-label="Biểu đồ thu chi trong 7 ngày gần nhất"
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

            <div className="cashflow-day-strip" role="list" aria-label="Số lượng giao dịch theo từng ngày">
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
          </>
        )}
      </div>
    </div>
  );
}
