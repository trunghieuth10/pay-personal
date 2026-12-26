import { findBank } from '../../shared/banks';
import type { AppSettings, PaymentLinkRecord, TransactionRecord } from '../../shared/types';
import { formatVND, generateVietQRPayload } from '../../shared/vietqr';
import { generateRandomSecret } from '../crypto';
import {
  createPaymentLink,
  ensureSchema,
  getSettings,
  listBankAccounts,
  updateSettings,
} from '../db';
import {
  escapeHtml,
  sendTelegramMessage,
  sendTelegramPhoto,
  telegramApiCall,
} from '../dispatcher';
import type { Env } from '../env';
import { renderVietQrPng } from '../qr-png';
import { TELEGRAM_BOT_COMMANDS } from './help-text';
import { parseShorthandAmount } from './natural-parser';

export interface TelegramWebhookStatusInfo {
  url: string;
  pending_update_count: number;
  last_error_date?: number;
  last_error_message?: string;
  max_connections?: number;
}

export async function setupTelegramBotWebhook(params: {
  db: D1Database;
  env: Env;
  origin: string;
}): Promise<{
  ok: boolean;
  webhook_url: string;
  description?: string;
  info?: TelegramWebhookStatusInfo | null;
}> {
  const { db, env, origin } = params;
  await ensureSchema(db);
  let settings = await getSettings(db, env ?? ({} as Env));
  const token = settings.telegram_bot_token.trim();
  if (!token) {
    throw new Error('Vui lòng nhập và lưu Telegram Bot Token trước');
  }

  let secret = (settings.telegram_webhook_secret || '').trim();
  if (!secret) {
    secret = generateRandomSecret('tgwh_', 20).replace(/[^A-Za-z0-9_-]/g, '');
    settings = await updateSettings(db, { telegram_webhook_secret: secret }, env);
  }

  const webhookUrl = `${origin}/api/telegram/webhook`;
  const whRes = await telegramApiCall(token, 'setWebhook', {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query', 'my_chat_member'],
  });
  if (!whRes.ok) {
    return { ok: false, webhook_url: webhookUrl, description: whRes.description };
  }

  await Promise.all([
    telegramApiCall(token, 'setMyCommands', {
      commands: TELEGRAM_BOT_COMMANDS,
    }),
    telegramApiCall(token, 'setChatMenuButton', {
      menu_button:
        settings.telegram_miniapp_enabled === false
          ? { type: 'commands' }
          : {
              type: 'web_app',
              text: 'Mở Web',
              web_app: { url: origin },
            },
    }),
  ]);

  const info = await getTelegramWebhookInfo(db, env);
  return { ok: true, webhook_url: webhookUrl, info };
}

export async function getTelegramWebhookInfo(
  db: D1Database,
  env: Env,
): Promise<TelegramWebhookStatusInfo | null> {
  await ensureSchema(db);
  const settings = await getSettings(db, env ?? ({} as Env));
  const token = settings.telegram_bot_token.trim();
  if (!token) return null;
  const res = await telegramApiCall<TelegramWebhookStatusInfo>(token, 'getWebhookInfo', {});
  return res.ok && res.result ? res.result : null;
}

export async function sendTelegramVietQr(
  env: Env,
  settings: AppSettings,
  token: string,
  chatId: string,
  arg: string,
): Promise<void> {
  const banks = await listBankAccounts(env.DB);
  const defaultBank = banks.find((b) => b.is_default) || banks[0];
  if (!defaultBank) {
    await sendTelegramMessage(
      token,
      chatId,
      '⚠️ Chưa có tài khoản ngân hàng nào. Vui lòng thêm ít nhất 1 tài khoản trong Cài đặt trên Web hoặc /caidat.',
    );
    return;
  }
  const cleanArg = arg === '/empty' ? '' : arg.trim();
  const tokens = cleanArg ? cleanArg.split(/\s+/) : [];
  const parsedAmt = tokens.length > 0 ? parseShorthandAmount(tokens[0]) : 0;
  const amount = parsedAmt > 0 ? parsedAmt : 0;
  const userNote = (parsedAmt > 0 ? tokens.slice(1).join(' ') : cleanArg).trim();
  const ttlMinutes = Math.min(1440, Math.max(1, settings.telegram_qr_ttl_minutes || 10));

  let paymentLinkId: number | null = null;
  let orderCode = `QR${Date.now().toString(36).toUpperCase().slice(-6)}`;
  if (amount > 0) {
    const link = await createPaymentLink(env.DB, {
      title: userNote || `VietQR Telegram ${formatVND(amount)}`,
      expected_amount: amount,
      bank_code: defaultBank.bank_code,
      account_number: defaultBank.account_number,
      account_holder: defaultBank.account_holder,
      expires_in_minutes: ttlMinutes,
    });
    paymentLinkId = link.id;
    orderCode = link.order_code;
  }

  const resolvedBank = findBank(defaultBank.bank_code);
  const resolvedBin = resolvedBank?.bin || defaultBank.bank_bin;
  const addInfo = userNote ? `${orderCode} ${userNote}`.slice(0, 60) : orderCode;
  const payload = generateVietQRPayload({
    bin: resolvedBin,
    accountNumber: defaultBank.account_number,
    amount: amount > 0 ? amount : undefined,
    addInfo,
  });
  const png = renderVietQrPng({
    payload,
    template: 'qronly',
    badge: 'none',
    bankCode: resolvedBank?.code || defaultBank.bank_code,
    bankShortName: resolvedBank?.shortName || defaultBank.bank_name,
    accountNumber: defaultBank.account_number,
    accountHolder: defaultBank.account_holder,
    amount: amount > 0 ? amount : undefined,
    addInfo,
  });
  const captionLines = [
    `📱 <b>MÃ VIETQR · ${escapeHtml(defaultBank.bank_name)}</b>`,
    `🏦 STK: <code>${escapeHtml(defaultBank.account_number)}</code> (${escapeHtml(defaultBank.account_holder)})`,
    amount > 0 ? `💰 Số tiền: <b>${formatVND(amount)}</b>` : '💰 Số tiền: <i>Khách tự nhập</i>',
    `📦 Mã đơn: <code>${escapeHtml(orderCode)}</code>`,
    `📝 Nội dung CK: <code>${escapeHtml(addInfo)}</code>`,
    `⏳ <i>Tự động xóa & báo khi nhận tiền hoặc hết hạn sau ${ttlMinutes} phút.</i>`,
  ].filter(Boolean);
  const sent = await sendTelegramPhoto(token, chatId, png, captionLines.join('\n'), {
    reply_markup: {
      inline_keyboard: [[{ text: '❌ Hủy QR này', callback_data: `qr:cancel:${orderCode}` }]],
    },
  });
  if (sent.ok && sent.message_id) {
    const nowMs = Date.now();
    const expiresIso = new Date(nowMs + ttlMinutes * 60_000).toISOString();
    await env.DB
      .prepare(
        `INSERT INTO telegram_qr_sessions (
          chat_id, message_id, payment_link_id, order_code, expected_amount, ttl_minutes, status, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .bind(
        chatId,
        sent.message_id,
        paymentLinkId,
        orderCode,
        amount,
        ttlMinutes,
        expiresIso,
        new Date(nowMs).toISOString(),
      )
      .run();
  }
}

export async function handlePaidTelegramQrSessions(
  db: D1Database,
  env: Env,
  tx: TransactionRecord,
  matchedLink: PaymentLinkRecord | null,
): Promise<number> {
  if (tx.transaction_type !== 'credit') return 0;
  await ensureSchema(db);
  const settings = await getSettings(db, env ?? ({} as Env));
  const token = settings.telegram_bot_token.trim();
  if (!token) return 0;

  const { results } = await db
    .prepare("SELECT * FROM telegram_qr_sessions WHERE status = 'pending' ORDER BY id DESC LIMIT 50")
    .all<{
      id: number;
      chat_id: string;
      message_id: number;
      payment_link_id: number | null;
      order_code: string;
      expected_amount: number;
      ttl_minutes: number;
    }>();

  if (!results || results.length === 0) return 0;

  const txOrder = (tx.order_id || '').trim().toUpperCase();
  const txDesc = (tx.description || '').toUpperCase();
  let handled = 0;

  for (const sess of results) {
    const codeUpper = (sess.order_code || '').trim().toUpperCase();
    const matchedByLink = Boolean(matchedLink && sess.payment_link_id && sess.payment_link_id === matchedLink.id);
    const matchedByCode =
      Boolean(codeUpper) &&
      (txOrder === codeUpper || txDesc.includes(codeUpper)) &&
      (sess.expected_amount <= 0 || tx.amount >= sess.expected_amount);

    if (!matchedByLink && !matchedByCode) continue;

    const upd = await db
      .prepare("UPDATE telegram_qr_sessions SET status = 'paid' WHERE id = ? AND status = 'pending'")
      .bind(sess.id)
      .run();
    if (Number(upd.meta.changes || 0) === 0) continue;

    await telegramApiCall(token, 'deleteMessage', {
      chat_id: sess.chat_id,
      message_id: sess.message_id,
    }).catch(() => {});

    await sendTelegramMessage(
      token,
      sess.chat_id,
      [
        '✅ <b>THANH TOÁN VIETQR THÀNH CÔNG!</b>',
        `💰 Đã nhận: <b>+${formatVND(tx.amount)}</b> · ${escapeHtml(tx.bank_name)}`,
        `📦 Mã đơn: <code>${escapeHtml(sess.order_code)}</code>`,
        `🧾 Giao dịch: <code>#${tx.id}</code>`,
      ].join('\n'),
      { reply_markup: { inline_keyboard: [[{ text: '❌ Đóng', callback_data: 'ui:close' }]] } },
    ).catch(() => {});
    handled++;
  }
  return handled;
}

export async function expireDueTelegramQrSessions(db: D1Database, env: Env): Promise<number> {
  await ensureSchema(db);
  const settings = await getSettings(db, env ?? ({} as Env));
  const token = settings.telegram_bot_token.trim();
  const nowIso = new Date().toISOString();

  const { results } = await db
    .prepare("SELECT * FROM telegram_qr_sessions WHERE status = 'pending' AND expires_at <= ? LIMIT 50")
    .bind(nowIso)
    .all<{
      id: number;
      chat_id: string;
      message_id: number;
      payment_link_id: number | null;
      order_code: string;
      ttl_minutes: number;
    }>();

  if (!results || results.length === 0) return 0;

  let expiredCount = 0;
  for (const sess of results) {
    const upd = await db
      .prepare("UPDATE telegram_qr_sessions SET status = 'expired' WHERE id = ? AND status = 'pending'")
      .bind(sess.id)
      .run();
    if (Number(upd.meta.changes || 0) === 0) continue;

    if (sess.payment_link_id) {
      await db
        .prepare("UPDATE payment_links SET status = 'expired' WHERE id = ? AND status = 'pending'")
        .bind(sess.payment_link_id)
        .run()
        .catch(() => {});
    }

    if (token) {
      await telegramApiCall(token, 'deleteMessage', {
        chat_id: sess.chat_id,
        message_id: sess.message_id,
      }).catch(() => {});

      await sendTelegramMessage(
        token,
        sess.chat_id,
        `⌛ Mã VietQR (<code>${escapeHtml(sess.order_code)}</code>) đã hết thời gian chờ (${sess.ttl_minutes} phút) và đã được tự động xóa.`,
        { reply_markup: { inline_keyboard: [[{ text: '❌ Đóng', callback_data: 'ui:close' }]] } },
      ).catch(() => {});
    }
    expiredCount++;
  }
  return expiredCount;
}
