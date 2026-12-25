import { canViewBankAccount, type AuthUserProfile } from '../../shared/rbac';
import type { OrderLineItem } from '../../shared/types';
import { normalizeAccountNumber } from '../../shared/vietqr';
import { cancelPaymentLink, createPaymentLink, listPaymentLinks } from '../db';
import type { Env } from '../env';
import { broadcastRealtimePaymentLink, scheduleRealtimeWakeup } from '../realtime';

export interface PaymentLinksRouteContext {
  request: Request;
  env: Env;
  url: URL;
  method: string;
  path: string;
  user: AuthUserProfile | null;
  json: (data: unknown, status?: number, extraHeaders?: Record<string, string>) => Response;
  readJsonBody: <T = Record<string, unknown>>(request: Request) => Promise<T>;
}

/**
 * Handles `/api/payment-links`, `/api/payment-links/:id/cancel`, and `DELETE /api/payment-links/:id`.
 */
export async function handlePaymentLinksRoutes(ctx: PaymentLinksRouteContext): Promise<Response | null> {
  const { request, env, url, method, path, user, json, readJsonBody } = ctx;

  if (path === '/api/payment-links') {
    if (method === 'GET') {
      const status = url.searchParams.get('status') || undefined;
      const limit = Number(url.searchParams.get('limit') || 60);
      const links = await listPaymentLinks(env.DB, { status, limit });
      const filtered = user?.allowed_banks?.length
        ? links.filter((l) => canViewBankAccount(user, l.bank_code, l.account_number))
        : links;
      return json({ data: filtered });
    }
    if (method === 'POST') {
      const body = await readJsonBody<{
        title?: string;
        order_code?: string;
        customer_name?: string;
        expected_amount?: number;
        discount?: number;
        items?: OrderLineItem[];
        bank_code?: string;
        account_number?: string;
        account_holder?: string;
        expires_in_minutes?: number | null;
      }>(request);
      if (
        user?.allowed_banks?.length &&
        !canViewBankAccount(user, String(body.bank_code || ''), normalizeAccountNumber(body.account_number))
      ) {
        return json({ error: 'Bạn không có quyền tạo link thanh toán cho tài khoản ngân hàng này' }, 403);
      }
      try {
        const created = await createPaymentLink(env.DB, {
          title: String(body.title || ''),
          order_code: body.order_code,
          customer_name: body.customer_name,
          expected_amount: body.expected_amount,
          discount: body.discount,
          items: body.items,
          bank_code: String(body.bank_code || ''),
          account_number: normalizeAccountNumber(body.account_number),
          account_holder: String(body.account_holder || ''),
          expires_in_minutes: body.expires_in_minutes,
        });
        if (created.expires_at) {
          await scheduleRealtimeWakeup(env, Date.parse(created.expires_at));
        }
        return json({ data: created }, 201);
      } catch (err) {
        return json(
          { error: err instanceof Error ? err.message : 'Không thể tạo link thanh toán' },
          400,
        );
      }
    }
  }

  const payLinkMatch = path.match(/^\/api\/payment-links\/(\d+)(?:\/(cancel))?$/);
  if (payLinkMatch) {
    const linkId = Number(payLinkMatch[1]);
    const action = payLinkMatch[2];
    if (user?.allowed_banks?.length) {
      const existingLink = await env.DB
        .prepare('SELECT bank_code, account_number FROM payment_links WHERE id = ? LIMIT 1')
        .bind(linkId)
        .first<{ bank_code: string; account_number: string | null }>();
      if (!existingLink) return json({ error: 'Không tìm thấy link thanh toán' }, 404);
      if (!canViewBankAccount(user, existingLink.bank_code, existingLink.account_number)) {
        return json({ error: 'Bạn không có quyền thao tác link thanh toán của tài khoản ngân hàng này' }, 403);
      }
    }
    if (method === 'POST' && action === 'cancel') {
      const updated = await cancelPaymentLink(env.DB, linkId);
      if (!updated) return json({ error: 'Không tìm thấy link thanh toán' }, 404);
      await broadcastRealtimePaymentLink(env, updated);
      return json({ data: updated });
    }
    if (method === 'DELETE' && !action) {
      await env.DB.prepare('DELETE FROM payment_links WHERE id = ?').bind(linkId).run();
      return json({ ok: true });
    }
  }

  return null;
}
