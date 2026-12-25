import {
  createWebhook,
  getWebhookById,
  listDeliveries,
  listWebhooks,
  updateWebhook,
} from '../db';
import { mapDeliveryRow, mapTransactionRow, TX_SUMMARY_COLUMNS } from '../db-mappers';
import {
  assertAllowedWebhookUrl,
  executeDeliveryById,
  normalizeWebhookMethod,
  recomputeTransactionWebhookStatus,
  sendTestWebhook,
} from '../dispatcher';
import { maskSecretPreview } from '../openai-compat';
import type { Env } from '../env';
import { broadcastRealtimeTransactionUpdate, syncRealtimeAlarmFromDb } from '../realtime';

export interface WebhooksRouteContext {
  request: Request;
  env: Env;
  url: URL;
  method: string;
  path: string;
  allowLocal: boolean;
  json: (data: unknown, status?: number, extraHeaders?: Record<string, string>) => Response;
  readJsonBody: <T = Record<string, unknown>>(request: Request) => Promise<T>;
}

/**
 * Handles `/api/webhooks`, `/api/webhooks/:id`, `/api/webhooks/:id/test`,
 * `/api/deliveries`, and `/api/deliveries/:id/retry`.
 */
export async function handleWebhooksRoutes(ctx: WebhooksRouteContext): Promise<Response | null> {
  const { request, env, url, method, path, allowLocal, json, readJsonBody } = ctx;

  if (path === '/api/webhooks') {
    if (method === 'GET') {
      const rules = (await listWebhooks(env.DB)).map((w) => ({
        ...w,
        secret_key: w.secret_key?.trim() ? maskSecretPreview(w.secret_key) : w.secret_key,
        api_key: w.api_key?.trim() ? maskSecretPreview(w.api_key) : w.api_key,
      }));
      return json({ data: rules });
    }
    if (method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      if (!body.name || !body.url) return json({ error: 'Tên và URL là bắt buộc' }, 400);
      try {
        assertAllowedWebhookUrl(String(body.url), allowLocal);
        body.http_method = normalizeWebhookMethod(body.http_method as string | undefined);
        const created = await createWebhook(env.DB, body);
        return json(
          {
            data: {
              ...created,
              secret_key: created.secret_key?.trim() ? maskSecretPreview(created.secret_key) : created.secret_key,
              api_key: created.api_key?.trim() ? maskSecretPreview(created.api_key) : created.api_key,
            },
          },
          201,
        );
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Cấu hình Webhook không hợp lệ' }, 400);
      }
    }
  }

  const whMatch = path.match(/^\/api\/webhooks\/(\d+)(?:\/(test))?$/);
  if (whMatch) {
    const whId = Number(whMatch[1]);
    const sub = whMatch[2];
    if (method === 'PUT' && !sub) {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        if (body.url !== undefined) assertAllowedWebhookUrl(String(body.url), allowLocal);
        if (body.http_method !== undefined) {
          body.http_method = normalizeWebhookMethod(body.http_method as string | undefined);
        }
        const updated = await updateWebhook(env.DB, whId, body, allowLocal);
        if (!updated) return json({ error: 'Webhook không tồn tại' }, 404);
        return json({
          data: {
            ...updated,
            secret_key: updated.secret_key?.trim() ? maskSecretPreview(updated.secret_key) : updated.secret_key,
            api_key: updated.api_key?.trim() ? maskSecretPreview(updated.api_key) : updated.api_key,
          },
        });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Cấu hình Webhook không hợp lệ' }, 400);
      }
    }
    if (method === 'DELETE' && !sub) {
      const affected = await env.DB.prepare(
        'SELECT DISTINCT transaction_id FROM webhook_deliveries WHERE webhook_id = ?',
      )
        .bind(whId)
        .all<{ transaction_id: number }>();
      await env.DB.batch([
        env.DB.prepare('DELETE FROM webhook_deliveries WHERE webhook_id = ?').bind(whId),
        env.DB.prepare('DELETE FROM webhooks WHERE id = ?').bind(whId),
      ]);
      for (const row of affected.results || []) {
        await recomputeTransactionWebhookStatus(env.DB, Number(row.transaction_id));
      }
      return json({ ok: true });
    }
    if (method === 'POST' && sub === 'test') {
      const rule = await getWebhookById(env.DB, whId);
      if (!rule) return json({ error: 'Webhook không tồn tại' }, 404);
      const overrides = await readJsonBody<Record<string, unknown>>(request);
      const result = await sendTestWebhook(rule, overrides, allowLocal);
      return json({ data: result });
    }
  }

  if (method === 'GET' && path === '/api/deliveries') {
    const data = await listDeliveries(
      env.DB,
      Number(url.searchParams.get('limit') || 60),
      url.searchParams.get('status') || undefined,
    );
    return json({ data });
  }

  const delivMatch = path.match(/^\/api\/deliveries\/(\d+)\/retry$/);
  if (method === 'POST' && delivMatch) {
    const delivId = Number(delivMatch[1]);
    const existingRow = await env.DB
      .prepare('SELECT * FROM webhook_deliveries WHERE id = ?')
      .bind(delivId)
      .first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Không tìm thấy bản ghi gửi Webhook' }, 404);
    const existingDelivery = mapDeliveryRow(existingRow);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (
      existingDelivery.status === 'pending' &&
      existingDelivery.attempt_number === 0 &&
      existingDelivery.next_attempt_at > nowIso
    ) {
      return json({ data: existingDelivery });
    }
    const leaseIso = new Date(nowMs + 30_000).toISOString();
    await env.DB
      .prepare("UPDATE webhook_deliveries SET status = 'pending', attempt_number = 0, next_attempt_at = ? WHERE id = ?")
      .bind(leaseIso, delivId)
      .run();
    const updated = await executeDeliveryById(env.DB, delivId, allowLocal);
    if (!updated) return json({ error: 'Không tìm thấy bản ghi gửi Webhook' }, 404);
    await syncRealtimeAlarmFromDb(env);
    if (updated.transaction_id) {
      const txRow = await env.DB
        .prepare(`SELECT ${TX_SUMMARY_COLUMNS} FROM transactions WHERE id = ?`)
        .bind(updated.transaction_id)
        .first<Record<string, unknown>>();
      if (txRow) {
        await broadcastRealtimeTransactionUpdate(env, { ...mapTransactionRow(txRow), deliveries: [] });
      }
    }
    return json({ data: updated });
  }

  return null;
}
