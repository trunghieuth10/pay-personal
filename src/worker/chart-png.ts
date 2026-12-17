import { parseHexRgb, type RgbColor } from '../shared/halftone';
import {
  CHART_BASE_HEIGHT,
  CHART_BASE_WIDTH,
  type DailyBarBucket,
  type PieSlice,
} from '../shared/report-charts';
import { encodeRgbPng } from './qr-png';

function clampRenderScale(raw?: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.min(4, Math.max(1, n)) * 100) / 100;
}

const BG_OUTER: RgbColor = [241, 245, 249];
const BG_CARD: RgbColor = [255, 255, 255];
const BORDER_CARD: RgbColor = [226, 232, 240];
const GRID_LINE: RgbColor = [226, 232, 240];
const INK_PRIMARY: RgbColor = [15, 23, 42];
const INK_SECONDARY: RgbColor = [71, 85, 105];
const INK_MUTED: RgbColor = [148, 163, 184];
const GREEN_BAR: RgbColor = [16, 185, 129];
const RED_BAR: RgbColor = [239, 68, 68];

// Compact 5x7 bitmap font (each row is 5 bits, MSB = left)
const FONT_5X7: Record<string, number[]> = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '%': [24, 25, 2, 4, 8, 19, 3],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '+': [0, 4, 4, 31, 4, 4, 0],
  ',': [0, 0, 0, 0, 0, 4, 8],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 0, 4],
  '/': [1, 2, 2, 4, 8, 8, 16],
  ':': [0, 4, 4, 0, 4, 4, 0],
  '|': [4, 4, 4, 4, 4, 4, 4],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [31, 2, 4, 6, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 17, 25, 21, 19, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  a: [0, 0, 14, 1, 15, 17, 15],
  b: [16, 16, 22, 25, 17, 17, 30],
  c: [0, 0, 14, 16, 16, 17, 14],
  d: [1, 1, 13, 19, 17, 17, 15],
  e: [0, 0, 14, 17, 31, 16, 14],
  f: [6, 9, 8, 28, 8, 8, 8],
  g: [0, 15, 17, 17, 15, 1, 14],
  h: [16, 16, 22, 25, 17, 17, 17],
  i: [4, 0, 12, 4, 4, 4, 14],
  j: [2, 0, 6, 2, 2, 18, 12],
  k: [16, 16, 18, 20, 24, 20, 18],
  l: [12, 4, 4, 4, 4, 4, 14],
  m: [0, 0, 26, 21, 21, 21, 17],
  n: [0, 0, 22, 25, 17, 17, 17],
  o: [0, 0, 14, 17, 17, 17, 14],
  p: [0, 0, 30, 17, 30, 16, 16],
  q: [0, 0, 15, 17, 15, 1, 1],
  r: [0, 0, 22, 25, 16, 16, 16],
  s: [0, 0, 14, 16, 14, 1, 30],
  t: [8, 8, 28, 8, 8, 9, 6],
  u: [0, 0, 17, 17, 17, 19, 13],
  v: [0, 0, 17, 17, 17, 10, 4],
  w: [0, 0, 17, 17, 21, 21, 10],
  x: [0, 0, 17, 10, 4, 10, 17],
  y: [0, 0, 17, 17, 15, 1, 14],
  z: [0, 0, 31, 2, 4, 8, 31],
};

function foldToAscii(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/₫/g, 'd');
}

function truncateText(input: string, maxChars: number): string {
  const s = foldToAscii(input).trim();
  if (s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(1, maxChars - 2))}..`;
}

function formatVndAscii(amount: number): string {
  const abs = Math.round(Math.abs(amount));
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${formatted} d`;
}

function formatCompactAscii(amount: number): string {
  const abs = Math.abs(amount);
  if (abs <= 0) return '0';
  if (abs >= 1_000_000_000) return `${(abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1_000) return `${Math.round(abs / 1_000)}k`;
  return String(Math.round(abs));
}

function createCanvas(W: number, H: number, s: number): Uint8Array {
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const p = i * 3;
    rgb[p] = BG_OUTER[0];
    rgb[p + 1] = BG_OUTER[1];
    rgb[p + 2] = BG_OUTER[2];
  }
  const pad = Math.round(16 * s);
  const borderT = Math.max(1, Math.round(s));
  fillRoundedRect(rgb, W, H, pad, pad, W - pad * 2, H - pad * 2, Math.round(16 * s), BG_CARD);
  strokeRect(rgb, W, H, pad, pad, W - pad * 2, H - pad * 2, BORDER_CARD, borderT);
  return rgb;
}

function setPixel(rgb: Uint8Array, W: number, H: number, x: number, y: number, c: RgbColor): void {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const p = (y * W + x) * 3;
  rgb[p] = c[0];
  rgb[p + 1] = c[1];
  rgb[p + 2] = c[2];
}

function fillRect(
  rgb: Uint8Array,
  W: number,
  H: number,
  x: number,
  y: number,
  w: number,
  h: number,
  c: RgbColor,
): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w));
  const y1 = Math.min(H, Math.ceil(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const p = (py * W + px) * 3;
      rgb[p] = c[0];
      rgb[p + 1] = c[1];
      rgb[p + 2] = c[2];
    }
  }
}

function strokeRect(
  rgb: Uint8Array,
  W: number,
  H: number,
  x: number,
  y: number,
  w: number,
  h: number,
  c: RgbColor,
  thickness = 1,
): void {
  fillRect(rgb, W, H, x, y, w, thickness, c);
  fillRect(rgb, W, H, x, y + h - thickness, w, thickness, c);
  fillRect(rgb, W, H, x, y, thickness, h, c);
  fillRect(rgb, W, H, x + w - thickness, y, thickness, h, c);
}

function fillRoundedRect(
  rgb: Uint8Array,
  W: number,
  H: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  c: RgbColor,
): void {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.ceil(x + w);
  const y1 = Math.ceil(y + h);
  const r2 = r * r;
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      let dx = 0;
      let dy = 0;
      if (px < x0 + r && py < y0 + r) {
        dx = x0 + r - px;
        dy = y0 + r - py;
      } else if (px >= x1 - r && py < y0 + r) {
        dx = px - (x1 - r - 1);
        dy = y0 + r - py;
      } else if (px < x0 + r && py >= y1 - r) {
        dx = x0 + r - px;
        dy = py - (y1 - r - 1);
      } else if (px >= x1 - r && py >= y1 - r) {
        dx = px - (x1 - r - 1);
        dy = py - (y1 - r - 1);
      }
      if (dx * dx + dy * dy <= r2) {
        setPixel(rgb, W, H, px, py, c);
      }
    }
  }
}

function drawText(
  rgb: Uint8Array,
  W: number,
  H: number,
  renderScale: number,
  rawText: string,
  x: number,
  y: number,
  fontScale: number,
  color: RgbColor,
  align: 'left' | 'center' | 'right' = 'left',
): void {
  const text = foldToAscii(rawText);
  const pxSize = fontScale * renderScale;
  const charAdvance = 6 * pxSize;
  const totalW = Math.max(0, text.length * charAdvance - pxSize);
  let cursorX = x * renderScale;
  if (align === 'center') cursorX = x * renderScale - totalW / 2;
  else if (align === 'right') cursorX = x * renderScale - totalW;
  const startY = y * renderScale;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      const y0 = Math.round(startY + row * pxSize);
      const y1 = Math.round(startY + (row + 1) * pxSize);
      const rectH = Math.max(1, y1 - y0);
      for (let col = 0; col < 5; col++) {
        if ((bits & (1 << (4 - col))) !== 0) {
          const x0 = Math.round(cursorX + col * pxSize);
          const x1 = Math.round(cursorX + (col + 1) * pxSize);
          fillRect(rgb, W, H, x0, y0, Math.max(1, x1 - x0), rectH, color);
        }
      }
    }
    cursorX += charAdvance;
  }
}

export function renderPieChartPng(input: {
  title: string;
  subtitle: string;
  totalLabel: string;
  slices: PieSlice[];
  scale?: number;
}): Uint8Array {
  const s = clampRenderScale(input.scale);
  const W = Math.round(CHART_BASE_WIDTH * s);
  const H = Math.round(CHART_BASE_HEIGHT * s);
  const rgb = createCanvas(W, H, s);

  // Header
  drawText(rgb, W, H, s, truncateText(input.title, 34), 32, 28, 2, INK_PRIMARY, 'left');
  drawText(rgb, W, H, s, truncateText(input.subtitle, 52), 32, 50, 2, INK_SECONDARY, 'left');
  fillRect(rgb, W, H, Math.round(32 * s), Math.round(74 * s), W - Math.round(64 * s), Math.max(1, Math.round(s)), BORDER_CARD);

  if (input.slices.length === 0) {
    drawText(
      rgb,
      W,
      H,
      s,
      'Chua co du lieu giao dich trong ky nay',
      CHART_BASE_WIDTH / 2,
      CHART_BASE_HEIGHT / 2 - 8,
      2,
      INK_MUTED,
      'center',
    );
    return encodeRgbPng(rgb, W, H, 1);
  }

  const cx = Math.round(160 * s);
  const cy = Math.round(216 * s);
  const rOuter = 104 * s;
  const rInner = 52 * s;
  const rOuter2 = rOuter * rOuter;
  const rInner2 = rInner * rInner;
  const sepInner2 = (rInner + 2 * s) * (rInner + 2 * s);
  const sepThickness = 1.2 * s;

  const totalVal = input.slices.reduce((acc, sl) => acc + sl.value, 0) || 1;
  const segments: Array<{ start: number; end: number; color: RgbColor }> = [];
  let cursor = -Math.PI / 2;
  for (const slice of input.slices) {
    const sweep = (slice.value / totalVal) * Math.PI * 2;
    segments.push({
      start: cursor,
      end: cursor + sweep,
      color: parseHexRgb(slice.color) || [37, 99, 235],
    });
    cursor += sweep;
  }

  const pyMin = Math.max(0, Math.floor(cy - rOuter - 2 * s));
  const pyMax = Math.min(H - 1, Math.ceil(cy + rOuter + 2 * s));
  const pxMin = Math.max(0, Math.floor(cx - rOuter - 2 * s));
  const pxMax = Math.min(W - 1, Math.ceil(cx + rOuter + 2 * s));

  for (let py = pyMin; py <= pyMax; py++) {
    for (let px = pxMin; px <= pxMax; px++) {
      const dx = px - cx;
      const dy = py - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 > rOuter2 || d2 < rInner2) continue;

      let angle = Math.atan2(dy, dx);
      if (angle < -Math.PI / 2) angle += Math.PI * 2;

      for (const seg of segments) {
        if (angle >= seg.start && angle <= seg.end) {
          const p = (py * W + px) * 3;
          // Thin white separator between slices if >1 slice
          if (segments.length > 1 && d2 > sepInner2) {
            const dist = Math.sqrt(d2);
            const angDistStart = Math.abs(angle - seg.start) * dist;
            const angDistEnd = Math.abs(seg.end - angle) * dist;
            if (angDistStart < sepThickness || angDistEnd < sepThickness) {
              rgb[p] = BG_CARD[0];
              rgb[p + 1] = BG_CARD[1];
              rgb[p + 2] = BG_CARD[2];
              break;
            }
          }
          rgb[p] = seg.color[0];
          rgb[p + 1] = seg.color[1];
          rgb[p + 2] = seg.color[2];
          break;
        }
      }
    }
  }

  // Center total inside donut (logical coordinates)
  drawText(rgb, W, H, s, 'TONG', 160, 216 - 14, 1, INK_MUTED, 'center');
  drawText(rgb, W, H, s, truncateText(input.totalLabel, 12), 160, 216 + 2, 1, INK_PRIMARY, 'center');

  // Right-side legend
  const legendX = 296;
  let legendY = 92;
  const rowStep = 36;
  for (const slice of input.slices.slice(0, 7)) {
    const c = parseHexRgb(slice.color) || [37, 99, 235];
    fillRoundedRect(
      rgb,
      W,
      H,
      Math.round(legendX * s),
      Math.round((legendY + 2) * s),
      Math.round(12 * s),
      Math.round(12 * s),
      Math.max(1, Math.round(3 * s)),
      c,
    );
    drawText(rgb, W, H, s, truncateText(slice.label, 20), legendX + 18, legendY + 2, 2, INK_PRIMARY, 'left');
    const rightText = `${slice.percent.toFixed(1).replace(/\.0$/, '')}%`;
    drawText(rgb, W, H, s, rightText, CHART_BASE_WIDTH - 32, legendY + 2, 2, INK_PRIMARY, 'right');
    const subLine = `${formatVndAscii(slice.value)} (${slice.count} GD)`;
    drawText(rgb, W, H, s, subLine, legendX + 18, legendY + 19, 1, INK_SECONDARY, 'left');
    legendY += rowStep;
  }

  return encodeRgbPng(rgb, W, H, 1);
}

export function renderBarChartPng(input: {
  title: string;
  subtitle: string;
  creditTotal: number;
  debitTotal: number;
  bars: DailyBarBucket[];
  scale?: number;
}): Uint8Array {
  const s = clampRenderScale(input.scale);
  const W = Math.round(CHART_BASE_WIDTH * s);
  const H = Math.round(CHART_BASE_HEIGHT * s);
  const rgb = createCanvas(W, H, s);

  drawText(rgb, W, H, s, truncateText(input.title, 32), 32, 28, 2, INK_PRIMARY, 'left');
  drawText(rgb, W, H, s, truncateText(input.subtitle, 44), 32, 50, 2, INK_SECONDARY, 'left');

  // Summary pills top-right
  drawText(rgb, W, H, s, `Thu: +${formatCompactAscii(input.creditTotal)}`, CHART_BASE_WIDTH - 32, 28, 2, GREEN_BAR, 'right');
  drawText(rgb, W, H, s, `Chi: -${formatCompactAscii(input.debitTotal)}`, CHART_BASE_WIDTH - 32, 50, 2, RED_BAR, 'right');

  fillRect(rgb, W, H, Math.round(32 * s), Math.round(74 * s), W - Math.round(64 * s), Math.max(1, Math.round(s)), BORDER_CARD);

  if (input.bars.length === 0) {
    drawText(
      rgb,
      W,
      H,
      s,
      'Chua co du lieu giao dich trong ky nay',
      CHART_BASE_WIDTH / 2,
      CHART_BASE_HEIGHT / 2 - 8,
      2,
      INK_MUTED,
      'center',
    );
    return encodeRgbPng(rgb, W, H, 1);
  }

  const plotLeft = 78;
  const plotRight = CHART_BASE_WIDTH - 34;
  const plotTop = 94;
  const plotBottom = 304;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  const maxVal = Math.max(
    1000,
    ...input.bars.map((b) => Math.max(b.credit, b.debit)),
  );

  // Horizontal gridlines (0%, 50%, 100%)
  const lineH = Math.max(1, Math.round(s));
  for (const frac of [0, 0.5, 1]) {
    const gy = plotBottom - frac * plotH;
    fillRect(rgb, W, H, Math.round(plotLeft * s), Math.round(gy * s), Math.round(plotW * s), lineH, GRID_LINE);
    drawText(rgb, W, H, s, formatCompactAscii(maxVal * frac), plotLeft - 10, gy - 6, 2, INK_MUTED, 'right');
  }

  const n = input.bars.length;
  const colW = plotW / n;
  const barW = Math.max(3, Math.min(18, Math.floor((colW * 0.72) / 2)));
  const gap = Math.max(1, Math.min(4, Math.floor(barW * 0.25)));
  const labelStride = n <= 10 ? 1 : n <= 20 ? 2 : 4;

  for (let i = 0; i < n; i++) {
    const bar = input.bars[i];
    const cx = plotLeft + colW * i + colW / 2;
    const creditH = bar.credit > 0 ? Math.max(4, Math.round((bar.credit / maxVal) * plotH)) : 2;
    const debitH = bar.debit > 0 ? Math.max(4, Math.round((bar.debit / maxVal) * plotH)) : 2;

    fillRect(
      rgb,
      W,
      H,
      Math.round((cx - barW - gap / 2) * s),
      Math.round((plotBottom - creditH) * s),
      Math.max(1, Math.round(barW * s)),
      Math.max(1, Math.round(creditH * s)),
      bar.credit > 0 ? GREEN_BAR : BORDER_CARD,
    );
    fillRect(
      rgb,
      W,
      H,
      Math.round((cx + gap / 2) * s),
      Math.round((plotBottom - debitH) * s),
      Math.max(1, Math.round(barW * s)),
      Math.max(1, Math.round(debitH * s)),
      bar.debit > 0 ? RED_BAR : BORDER_CARD,
    );

    if (i % labelStride === 0 || i === n - 1) {
      drawText(rgb, W, H, s, bar.label, cx, plotBottom + 10, 1, INK_SECONDARY, 'center');
    }
  }

  // Bottom legend
  fillRoundedRect(
    rgb,
    W,
    H,
    Math.round(plotLeft * s),
    Math.round(330 * s),
    Math.round(10 * s),
    Math.round(10 * s),
    Math.max(1, Math.round(2 * s)),
    GREEN_BAR,
  );
  drawText(rgb, W, H, s, `Thu (+${formatVndAscii(input.creditTotal)})`, plotLeft + 16, 329, 2, INK_SECONDARY, 'left');
  fillRoundedRect(
    rgb,
    W,
    H,
    Math.round((plotLeft + 265) * s),
    Math.round(330 * s),
    Math.round(10 * s),
    Math.round(10 * s),
    Math.max(1, Math.round(2 * s)),
    RED_BAR,
  );
  drawText(rgb, W, H, s, `Chi (-${formatVndAscii(input.debitTotal)})`, plotLeft + 281, 329, 2, INK_SECONDARY, 'left');

  return encodeRgbPng(rgb, W, H, 1);
}
