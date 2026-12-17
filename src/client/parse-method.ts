import type { CSSProperties } from 'react';
import type { ParseMethod } from '../shared/types';

export interface ParseMethodBadgeMeta {
  label: string;
  title: string;
  style: CSSProperties;
}

export function getParseMethodBadge(
  method: ParseMethod | string | null | undefined,
  options?: { includeManual?: boolean },
): ParseMethodBadgeMeta | null {
  switch (method) {
    case 'ai':
      return {
        label: '✨ AI',
        title: 'Phân loại & tách dữ liệu bằng AI',
        style: {
          borderColor: 'rgba(124, 58, 237, 0.35)',
          color: '#7c3aed',
          background: 'rgba(124, 58, 237, 0.08)',
        },
      };
    case 'rule':
      return {
        label: '🧩 Rule/Filter',
        title: 'Phân loại bằng bộ lọc / quy tắc trích xuất tự tạo',
        style: {
          borderColor: 'rgba(13, 148, 136, 0.35)',
          color: '#0f766e',
          background: 'rgba(20, 184, 166, 0.09)',
        },
      };
    case 'json':
      return {
        label: '🔗 Webhook JSON',
        title: 'Nhận diện trực tiếp từ JSON chuẩn của Webhook',
        style: {
          borderColor: 'rgba(37, 99, 235, 0.32)',
          color: '#1d4ed8',
          background: 'rgba(59, 130, 246, 0.08)',
        },
      };
    case 'regex':
      return {
        label: '⚡ Regex',
        title: 'Phân loại bằng bộ Regex ngân hàng tích hợp',
        style: {
          borderColor: 'rgba(5, 150, 105, 0.32)',
          color: '#047857',
          background: 'rgba(16, 185, 129, 0.08)',
        },
      };
    case 'filter':
      return {
        label: '🛡️ Bộ lọc',
        title: 'Được phân loại / chặn bởi bộ lọc tin không phải giao dịch',
        style: {
          borderColor: 'rgba(180, 83, 9, 0.32)',
          color: '#b45309',
          background: 'rgba(245, 158, 11, 0.09)',
        },
      };
    case 'manual':
      if (!options?.includeManual) return null;
      return {
        label: '✍️ Nhập tay',
        title: 'Giao dịch được nhập thủ công',
        style: {
          borderColor: 'var(--border-subtle)',
          color: 'var(--ink-muted)',
          background: 'var(--bg-well)',
        },
      };
    default:
      return null;
  }
}
