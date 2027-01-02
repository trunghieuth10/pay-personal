import {
  clearExternalIcsUrl,
  convertTransactionToSocialGift,
  createBatchSocialGifts,
  createEventContact,
  createPersonalEvent,
  createSocialGift,
  deleteEventContact,
  deletePersonalEvent,
  deleteSocialGift,
  exportEventContactsCsv,
  exportEventsBundle,
  exportEventsIcs,
  exportSocialGiftsCsv,
  getEventsOverview,
  getSocialGiftByTransactionId,
  importEventsBundle,
  importEventsFromIcs,
  rotateEventsIcalToken,
  sendTestEventReminderTelegram,
  suggestAutoMatchesForUnlinkedGifts,
  suggestTransactionsForSocialGift,
  syncExternalIcsUrl,
  updateEventContact,
  updatePersonalEvent,
  updateSocialGift,
} from '../events-db';
import { canViewBankAccount, hasPermission, type AuthUserProfile } from '../../shared/rbac';
import { getTransactionDetail } from '../db';
import type { Env } from '../env';

export async function handleEventsRoutes(ctx: {
  request: Request;
  env: Env;
  method: string;
  path: string;
  user?: AuthUserProfile | null;
  json: (data: unknown, status?: number) => Response;
  readJsonBody: <T>(req: Request, maxBytes?: number) => Promise<T>;
}): Promise<Response | null> {
  const { request, env, method, path, user, json, readJsonBody } = ctx;

  // Transaction ↔ Social Gift link routes
  const txGiftGetMatch = path.match(/^\/api\/transactions\/(\d+)\/social-gift$/);
  if (txGiftGetMatch && method === 'GET') {
    if (user && !hasPermission(user, 'finance.view')) {
      return json({ error: 'Bạn không có quyền xem dữ liệu Sổ Hiếu Hỉ' }, 403);
    }
    const txId = Number(txGiftGetMatch[1]);
    if (user?.allowed_banks?.length) {
      const existingTx = await getTransactionDetail(env.DB, txId);
      if (!existingTx) return json({ error: 'Không tìm thấy giao dịch' }, 404);
      if (!canViewBankAccount(user, existingTx.bank_code, existingTx.account_number)) {
        return json({ error: 'Bạn không có quyền truy cập giao dịch của tài khoản ngân hàng này' }, 403);
      }
    }
    const gift = await getSocialGiftByTransactionId(env.DB, txId);
    return json({ data: gift });
  }
  const txGiftConvertMatch = path.match(/^\/api\/transactions\/(\d+)\/to-social-gift$/);
  if (txGiftConvertMatch && method === 'POST') {
    if (user && !hasPermission(user, 'finance.manage')) {
      return json({ error: 'Bạn không có quyền quản lý Sổ Hiếu Hỉ' }, 403);
    }
    const txId = Number(txGiftConvertMatch[1]);
    if (user?.allowed_banks?.length) {
      const existingTx = await getTransactionDetail(env.DB, txId);
      if (!existingTx) return json({ error: 'Không tìm thấy giao dịch' }, 404);
      if (!canViewBankAccount(user, existingTx.bank_code, existingTx.account_number)) {
        return json({ error: 'Bạn không có quyền chuyển đổi giao dịch của tài khoản ngân hàng này' }, 403);
      }
    }
    try {
      const body = await readJsonBody<Record<string, unknown>>(request, 32 * 1024);
      const out = await convertTransactionToSocialGift(env.DB, txId, body as never);
      return json({ data: out }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không thể liên kết giao dịch sang Sổ Hiếu Hỉ' }, 400);
    }
  }

  if (!path.startsWith('/api/events')) return null;

  if (path === '/api/events/overview' && method === 'GET') {
    return json({ data: await getEventsOverview(env.DB, env) });
  }

  if (path === '/api/events/export' && method === 'GET') {
    const bundle = await exportEventsBundle(env.DB);
    return new Response(`${JSON.stringify(bundle, null, 2)}\n`, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="finmark-hieu-hi.json"',
        'Cache-Control': 'no-store',
      },
    });
  }

  if (path === '/api/events/contacts/export.csv' && method === 'GET') {
    const csv = await exportEventContactsCsv(env.DB, env);
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="danh-ba-hieu-hi-finmark.csv"',
        'Cache-Control': 'no-store',
      },
    });
  }

  if (path === '/api/events/import' && method === 'POST') {
    try {
      const body = await readJsonBody<{
        format?: 'json' | 'contacts_csv' | 'gifts_csv';
        content?: string;
        payload?: Record<string, unknown>;
        mode?: 'merge' | 'replace';
        include_contacts?: boolean;
        include_events?: boolean;
        include_gifts?: boolean;
        default_event_title?: string;
        default_event_date?: string;
        default_event_type?: string;
        default_direction?: 'given' | 'received';
      }>(request, 2 * 1024 * 1024);
      const fmt =
        body?.format === 'contacts_csv'
          ? 'contacts_csv'
          : body?.format === 'gifts_csv'
            ? 'gifts_csv'
            : 'json';
      const out = await importEventsBundle(env.DB, {
        format: fmt,
        content: typeof body?.content === 'string' ? body.content : undefined,
        payload: body?.payload as never,
        mode: body?.mode === 'replace' ? 'replace' : 'merge',
        include_contacts: body?.include_contacts !== false,
        include_events: body?.include_events !== false,
        include_gifts: body?.include_gifts !== false,
        default_event_title: typeof body?.default_event_title === 'string' ? body.default_event_title : undefined,
        default_event_date: typeof body?.default_event_date === 'string' ? body.default_event_date : undefined,
        default_event_type: typeof body?.default_event_type === 'string' ? (body.default_event_type as never) : undefined,
        default_direction: body?.default_direction === 'given' ? 'given' : 'received',
      });
      return json({ ok: true, data: out });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Nhập dữ liệu Hiếu Hỉ thất bại' }, 400);
    }
  }

  if (path === '/api/events/calendar.ics' && method === 'GET') {
    const reqUrl = new URL(request.url);
    const incParam = reqUrl.searchParams.get('include_imported');
    const includeImported = incParam === '1' || incParam === 'true' ? true : incParam === '0' || incParam === 'false' ? false : undefined;
    const ics = await exportEventsIcs(env.DB, env, { includeImported });
    return new Response(ics, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'attachment; filename="finmark-lich-su-kien.ics"',
        'Cache-Control': 'private, max-age=300',
      },
    });
  }

  if (path === '/api/events/calendar-token/rotate' && method === 'POST') {
    const token = await rotateEventsIcalToken(env.DB, env);
    return json({ data: { token } });
  }

  if (path === '/api/events/import-ics' && method === 'POST') {
    try {
      const body = await readJsonBody<{ ics_text?: string; remind_enabled?: boolean }>(request, 2 * 1024 * 1024);
      const out = await importEventsFromIcs(env.DB, {
        icsText: String(body?.ics_text || ''),
        source: 'ics_import',
        remindEnabled: body?.remind_enabled !== false,
      });
      return json({ data: out });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Nhập file lịch .ics thất bại' }, 400);
    }
  }

  if (path === '/api/events/sync-ics' && method === 'POST') {
    try {
      const body = await readJsonBody<{ url?: string }>(request, 16 * 1024).catch(() => ({ url: undefined }));
      const out = await syncExternalIcsUrl(env.DB, env, body?.url);
      return json({ data: out });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Đồng bộ lịch từ URL .ics thất bại' }, 400);
    }
  }

  if (path === '/api/events/sync-ics' && method === 'DELETE') {
    await clearExternalIcsUrl(env.DB, env);
    return json({ ok: true });
  }

  if (path === '/api/events/reminders/test' && method === 'POST') {
    try {
      const out = await sendTestEventReminderTelegram(env.DB, env);
      return json({ data: out });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Gửi nhắc thử thất bại' }, 400);
    }
  }

  // Contacts
  if (path === '/api/events/contacts' && method === 'POST') {
    try {
      const body = await readJsonBody<Record<string, unknown>>(request, 32 * 1024);
      const created = await createEventContact(env.DB, body as never);
      return json({ data: created }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không thể tạo hồ sơ liên hệ' }, 400);
    }
  }
  const contactIdMatch = path.match(/^\/api\/events\/contacts\/(\d+)$/);
  if (contactIdMatch) {
    const id = Number(contactIdMatch[1]);
    if (method === 'PUT') {
      try {
        const body = await readJsonBody<Record<string, unknown>>(request, 32 * 1024);
        const updated = await updateEventContact(env.DB, id, body as never);
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể cập nhật liên hệ' }, 400);
      }
    }
    if (method === 'DELETE') {
      await deleteEventContact(env.DB, id);
      return json({ ok: true });
    }
  }

  // Personal Events
  if (path === '/api/events/items' && method === 'POST') {
    try {
      const body = await readJsonBody<Record<string, unknown>>(request, 32 * 1024);
      const created = await createPersonalEvent(env.DB, body as never);
      return json({ data: created }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không thể tạo sự kiện' }, 400);
    }
  }
  const eventIdMatch = path.match(/^\/api\/events\/items\/(\d+)$/);
  if (eventIdMatch) {
    const id = Number(eventIdMatch[1]);
    if (method === 'PUT') {
      try {
        const body = await readJsonBody<Record<string, unknown>>(request, 32 * 1024);
        const updated = await updatePersonalEvent(env.DB, id, body as never);
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể cập nhật sự kiện' }, 400);
      }
    }
    if (method === 'DELETE') {
      await deletePersonalEvent(env.DB, id);
      return json({ ok: true });
    }
  }

  // Social Gifts
  if (path === '/api/events/gifts/tx-candidates' && method === 'GET') {
    const reqUrl = new URL(request.url);
    const dirParam = reqUrl.searchParams.get('direction');
    const direction = dirParam === 'given' || dirParam === 'received' ? dirParam : undefined;
    const amountRaw = Number(reqUrl.searchParams.get('amount') || 0);
    const giftDate = reqUrl.searchParams.get('date') || undefined;
    const contactName = reqUrl.searchParams.get('contact') || undefined;
    const query = reqUrl.searchParams.get('q') || undefined;
    const excludeGiftIdRaw = Number(reqUrl.searchParams.get('exclude_gift_id') || 0);
    const limitRaw = Number(reqUrl.searchParams.get('limit') || 20);
    const filterBank = user?.allowed_banks?.length
      ? (bankCode: string, accNum: string | null) => canViewBankAccount(user, bankCode, accNum)
      : undefined;
    const items = await suggestTransactionsForSocialGift(env.DB, {
      direction,
      amountVnd: Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : undefined,
      giftDate,
      contactName,
      query,
      excludeGiftId: excludeGiftIdRaw > 0 ? excludeGiftIdRaw : null,
      limit: Number.isFinite(limitRaw) ? limitRaw : 20,
      filterBank,
    });
    return json({ data: items });
  }
  if (path === '/api/events/gifts/auto-match' && method === 'GET') {
    const filterBank = user?.allowed_banks?.length
      ? (bankCode: string, accNum: string | null) => canViewBankAccount(user, bankCode, accNum)
      : undefined;
    const items = await suggestAutoMatchesForUnlinkedGifts(env.DB, env, filterBank);
    return json({ data: items });
  }
  if (path === '/api/events/gifts/export.csv' && method === 'GET') {
    const csv = await exportSocialGiftsCsv(env.DB, env);
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="so-hieu-hi-finmark.csv"',
        'Cache-Control': 'no-store',
      },
    });
  }
  if (path === '/api/events/gifts/batch' && method === 'POST') {
    try {
      const body = await readJsonBody<Record<string, unknown>>(request, 256 * 1024);
      const out = await createBatchSocialGifts(env.DB, body as never);
      return json({ data: out }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Nhập nhanh phong bì thất bại' }, 400);
    }
  }
  if (path === '/api/events/gifts' && method === 'POST') {
    try {
      const body = await readJsonBody<Record<string, unknown>>(request, 32 * 1024);
      const created = await createSocialGift(env.DB, body as never);
      return json({ data: created }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không thể lưu mục hiếu hỉ' }, 400);
    }
  }
  const giftIdMatch = path.match(/^\/api\/events\/gifts\/(\d+)$/);
  if (giftIdMatch) {
    const id = Number(giftIdMatch[1]);
    if (method === 'PUT') {
      try {
        const body = await readJsonBody<Record<string, unknown>>(request, 32 * 1024);
        const updated = await updateSocialGift(env.DB, id, body as never);
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể cập nhật mục hiếu hỉ' }, 400);
      }
    }
    if (method === 'DELETE') {
      const reqUrl = new URL(request.url);
      const deleteTx = reqUrl.searchParams.get('delete_transaction') === '1';
      await deleteSocialGift(env.DB, id, { deleteLinkedManualTx: deleteTx });
      return json({ ok: true });
    }
  }

  return json({ error: 'Không tìm thấy endpoint sự kiện / hiếu hỉ' }, 404);
}
