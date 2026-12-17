import { describe, expect, it } from 'vitest';
import {
  ALL_TELEGRAM_MENU_LABELS,
  buildTelegramQuickReplyMarkup,
  DEFAULT_TELEGRAM_MENU_BUTTONS,
  normalizeTelegramMenuButtons,
  normalizeTelegramMenuColumns,
} from '../src/shared/telegram-menu';

describe('telegram quick menu customization', () => {
  it('defaults to the compact 6-button 2x3 layout with Mailbox outside and Danh sách giao dịch label', () => {
    expect(DEFAULT_TELEGRAM_MENU_BUTTONS).toEqual([
      'portfolio',
      'report',
      'transactions',
      'vietqr',
      'mailbox',
      'settings',
    ]);
    const markup = buildTelegramQuickReplyMarkup(DEFAULT_TELEGRAM_MENU_BUTTONS, 3);
    expect('keyboard' in markup).toBe(true);
    if ('keyboard' in markup) {
      expect(markup.keyboard).toEqual([
        [{ text: '💼 Tài sản' }, { text: '📊 Báo cáo' }, { text: '🧾 DS giao dịch' }],
        [{ text: '📱 Tạo VietQR' }, { text: '📥 Hộp thư & Spam' }, { text: '⚙️ Cài đặt' }],
      ]);
    }
  });

  it('preserves custom drag-and-drop button order and 2-column layout', () => {
    const ordered = normalizeTelegramMenuButtons(['mailbox', 'vietqr', 'transactions', 'portfolio', 'invalid_id', 'vietqr']);
    expect(ordered).toEqual(['mailbox', 'vietqr', 'transactions', 'portfolio']);

    const markup = buildTelegramQuickReplyMarkup(ordered, normalizeTelegramMenuColumns(2));
    expect('keyboard' in markup).toBe(true);
    if ('keyboard' in markup) {
      expect(markup.keyboard).toEqual([
        [{ text: '📥 Hộp thư & Spam' }, { text: '📱 Tạo VietQR' }],
        [{ text: '🧾 DS giao dịch' }, { text: '💼 Tài sản' }],
      ]);
    }
  });

  it('returns remove_keyboard when all buttons are hidden', () => {
    expect(normalizeTelegramMenuButtons([])).toEqual([]);
    expect(buildTelegramQuickReplyMarkup([], 3)).toEqual({ remove_keyboard: true });
  });

  it('recognizes both new and legacy menu button labels', () => {
    expect(ALL_TELEGRAM_MENU_LABELS.has('🧾 DS giao dịch')).toBe(true);
    expect(ALL_TELEGRAM_MENU_LABELS.has('🧾 Danh sách giao dịch')).toBe(true);
    expect(ALL_TELEGRAM_MENU_LABELS.has('🧾 GD gần nhất')).toBe(true);
    expect(ALL_TELEGRAM_MENU_LABELS.has('💼 Tài sản')).toBe(true);
    expect(ALL_TELEGRAM_MENU_LABELS.has('💼 Tài sản ròng')).toBe(true);
    expect(ALL_TELEGRAM_MENU_LABELS.has('📊 Báo cáo')).toBe(true);
    expect(ALL_TELEGRAM_MENU_LABELS.has('📊 Báo cáo hôm nay')).toBe(true);
  });
});
