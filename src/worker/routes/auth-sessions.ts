import type { AuthUserProfile } from '../../shared/rbac';
import {
  listActiveAdminSessions,
  revokeAdminSessionByIdWithInfo,
  revokeOtherAdminSessions,
} from '../db';
import type { Env } from '../env';
import { revokeAdminRealtimeSockets } from '../realtime';
import {
  deleteAllOtherAdminPushSubscriptions,
  deletePushSubscriptionsForSessions,
} from '../web-push';

export interface AuthSessionsRouteContext {
  env: Env;
  method: string;
  path: string;
  user: AuthUserProfile | null;
  currentSessionId: string | null;
  json: (data: unknown, status?: number, extraHeaders?: Record<string, string>) => Response;
}

/**
 * Handles `/api/auth/sessions`, `/api/auth/sessions/revoke-others`, and
 * `DELETE /api/auth/sessions/:id` with strict per-user IDOR scoping.
 */
export async function handleAuthSessionsRoutes(ctx: AuthSessionsRouteContext): Promise<Response | null> {
  const { env, method, path, user, currentSessionId, json } = ctx;
  const scopeUserId = user && !user.is_owner ? user.id : null;

  if (method === 'GET' && path === '/api/auth/sessions') {
    return json({ data: await listActiveAdminSessions(env.DB, currentSessionId, scopeUserId) });
  }

  if (method === 'POST' && path === '/api/auth/sessions/revoke-others') {
    const otherSids = scopeUserId
      ? (
          await env.DB
            .prepare('SELECT session_id FROM admin_sessions WHERE user_id = ? AND revoked_at IS NULL AND session_id != ?')
            .bind(scopeUserId, currentSessionId || '')
            .all<{ session_id: string }>()
        ).results.map((r) => String(r.session_id)).filter(Boolean)
      : [];
    const revoked = await revokeOtherAdminSessions(env.DB, currentSessionId, scopeUserId);
    if (scopeUserId) {
      if (otherSids.length > 0) {
        await deletePushSubscriptionsForSessions(env.DB, otherSids);
        await revokeAdminRealtimeSockets(env, { onlySessionIds: otherSids });
      }
    } else {
      await deleteAllOtherAdminPushSubscriptions(env.DB, currentSessionId);
      await revokeAdminRealtimeSockets(env, { exceptSessionId: currentSessionId });
    }
    return json({ ok: true, revoked });
  }

  const adminSessionMatch = path.match(/^\/api\/auth\/sessions\/(\d+)$/);
  if (method === 'DELETE' && adminSessionMatch) {
    const { revoked, sessionId } = await revokeAdminSessionByIdWithInfo(env.DB, Number(adminSessionMatch[1]), scopeUserId);
    if (!revoked) {
      return json({ error: 'Không tìm thấy phiên đăng nhập hoặc đã bị thu hồi' }, 404);
    }
    if (sessionId) {
      await deletePushSubscriptionsForSessions(env.DB, [sessionId]);
      await revokeAdminRealtimeSockets(env, { onlySessionIds: [sessionId] });
    }
    return json({ ok: true, data: await listActiveAdminSessions(env.DB, currentSessionId, scopeUserId) });
  }

  return null;
}
