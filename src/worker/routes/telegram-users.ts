import { recordAuditLog } from '../audit-log';
import { getSettings, updateSettings } from '../db';
import { telegramApiCall } from '../dispatcher';
import type { Env } from '../env';
import type { AuthUserProfile } from '../../shared/rbac';
import { revokeAdminRealtimeSockets } from '../realtime';
import {
  deleteTelegramUser,
  getTelegramUserById,
  listTelegramUsers,
  normalizeTelegramUserRole,
  updateTelegramUser,
  type TelegramUserPermissions,
} from '../telegram-users-db';

export async function handleTelegramUsersRoutes(ctx: {
  request: Request;
  env: Env;
  method: string;
  path: string;
  user: AuthUserProfile | null;
  json: (data: unknown, status?: number) => Response;
  readJsonBody: <T>(req: Request, maxBytes?: number) => Promise<T>;
}): Promise<Response | null> {
  const { request, env, method, path, user, json, readJsonBody } = ctx;

  if (path !== '/api/telegram-users' && !path.startsWith('/api/telegram-users/')) {
    return null;
  }

  const isCallerOwner = !user || Boolean(user.is_owner) || user.role === 'owner';

  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    null;

  // GET /api/telegram-users
  if (method === 'GET' && path === '/api/telegram-users') {
    const users = await listTelegramUsers(env.DB, 300);
    return json({ ok: true, data: users });
  }

  // PATCH /api/telegram-users/:id
  const idMatch = path.match(/^\/api\/telegram-users\/(\d+)$/);
  if (idMatch && method === 'PATCH') {
    const id = Number(idMatch[1]);
    const body = await readJsonBody<{
      role?: string;
      is_blocked_bot?: boolean;
      is_blocked_web?: boolean;
      linked_user_id?: number | null;
      note?: string;
      permissions?: TelegramUserPermissions;
      sync_allowed_list?: boolean;
    }>(request, 16 * 1024);

    const existing = await getTelegramUserById(env.DB, id);
    if (!existing) {
      return json({ error: 'Không tìm thấy người dùng Telegram.' }, 404);
    }

    const nextRole = body.role !== undefined ? normalizeTelegramUserRole(body.role) : undefined;
    if (!isCallerOwner) {
      if (existing.role === 'admin') {
        return json({ error: 'Chỉ Chủ sở hữu mới có quyền chỉnh sửa tài khoản Telegram cấp quản trị.' }, 403);
      }
      if (nextRole === 'admin') {
        return json({ error: 'Chỉ Chủ sở hữu mới có quyền cấp vai trò Admin trên Telegram.' }, 403);
      }
      const checkWebUserIds = new Set<number>();
      if (existing.linked_user_id) checkWebUserIds.add(existing.linked_user_id);
      if (body.linked_user_id && Number(body.linked_user_id) > 0) checkWebUserIds.add(Number(body.linked_user_id));
      for (const uid of checkWebUserIds) {
        const webUser = await env.DB
          .prepare('SELECT id, role, is_owner FROM users WHERE id = ? LIMIT 1')
          .bind(uid)
          .first<{ id: number; role: string; is_owner: number }>();
        if (webUser && (Number(webUser.is_owner) === 1 || webUser.role === 'owner' || webUser.role === 'admin')) {
          return json({ error: 'Không có quyền liên kết hoặc tác động đến tài khoản web cấp quản trị/Chủ sở hữu.' }, 403);
        }
      }
    }

    const updated = await updateTelegramUser(env.DB, id, {
      role: nextRole,
      is_blocked_bot: body.is_blocked_bot,
      is_blocked_web: body.is_blocked_web,
      linked_user_id: body.linked_user_id,
      note: body.note,
      permissions: body.permissions,
    });
    if (!updated) {
      return json({ error: 'Không thể cập nhật người dùng Telegram.' }, 500);
    }

    // Optional: keep legacy telegram_allowed_users in sync when admin grants/blocks bot access
    if (body.sync_allowed_list !== false) {
      const settings = await getSettings(env.DB, env);
      const currentAllowed = new Set((settings.telegram_allowed_users || []).map((x) => x.trim()).filter(Boolean));
      const tgId = updated.telegram_user_id;
      let changed = false;
      if (updated.is_blocked_bot || updated.role === 'blocked') {
        if (currentAllowed.delete(tgId)) changed = true;
      } else if (body.role !== undefined || body.is_blocked_bot === false) {
        if (!currentAllowed.has(tgId) && currentAllowed.size > 0) {
          currentAllowed.add(tgId);
          changed = true;
        }
      }
      if (changed) {
        await updateSettings(env.DB, { telegram_allowed_users: Array.from(currentAllowed) }, env);
      }
    }

    // If blocking web access on a linked web account, immediately kick active sessions & realtime sockets
    if (updated.is_blocked_web && updated.linked_user_id) {
      try {
        const sessRes = await env.DB
          .prepare('SELECT session_id FROM admin_sessions WHERE user_id = ?')
          .bind(updated.linked_user_id)
          .all<{ session_id: string }>();
        const sids = (sessRes.results || []).map((r) => r.session_id).filter(Boolean);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM admin_sessions WHERE user_id = ?').bind(updated.linked_user_id),
          env.DB.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').bind(updated.linked_user_id),
        ]);
        if (sids.length > 0) {
          await revokeAdminRealtimeSockets(env, { onlySessionIds: sids });
        }
      } catch (err) {
        console.warn('[telegram-users] Failed to revoke web sessions:', err instanceof Error ? err.message : String(err));
      }
    }

    // Update per-user Telegram menu button (hide "Mở Web" when blocked from web, miniapp disabled globally, or can_use_miniapp=false)
    if (body.is_blocked_web !== undefined || body.permissions?.can_use_miniapp !== undefined || body.role !== undefined) {
      try {
        const settings = await getSettings(env.DB, env);
        const botToken = settings.telegram_bot_token.trim();
        const tgChatId = Number(updated.telegram_user_id);
        if (botToken && Number.isFinite(tgChatId) && tgChatId > 0) {
          const origin = new URL(request.url).origin;
          const allowUserMiniApp = updated.permissions.can_use_miniapp !== false;
          const hideButton =
            updated.is_blocked_web ||
            updated.role === 'blocked' ||
            settings.telegram_miniapp_enabled === false ||
            !allowUserMiniApp;
          await telegramApiCall(botToken, 'setChatMenuButton', {
            chat_id: tgChatId,
            menu_button: hideButton
              ? { type: 'commands' }
              : { type: 'web_app', text: 'Mở Web', web_app: { url: origin } },
          });
        }
      } catch (err) {
        console.warn('[telegram-users] Failed to sync chat menu button:', err instanceof Error ? err.message : String(err));
      }
    }

    await recordAuditLog({
      db: env.DB,
      actor: user,
      action: 'telegram_user.update',
      targetType: 'telegram_user',
      targetId: updated.telegram_user_id,
      detail: {
        role: updated.role,
        is_blocked_bot: updated.is_blocked_bot,
        is_blocked_web: updated.is_blocked_web,
        linked_user_id: updated.linked_user_id,
      },
      ipAddress: clientIp,
    });

    return json({ ok: true, data: updated });
  }

  // DELETE /api/telegram-users/:id
  if (idMatch && method === 'DELETE') {
    const id = Number(idMatch[1]);
    const existing = await getTelegramUserById(env.DB, id);
    if (!existing) {
      return json({ error: 'Không tìm thấy người dùng Telegram.' }, 404);
    }
    if (!isCallerOwner && existing.role === 'admin') {
      return json({ error: 'Chỉ Chủ sở hữu mới có quyền xoá tài khoản Telegram cấp quản trị.' }, 403);
    }
    const deleted = await deleteTelegramUser(env.DB, id);
    if (!deleted) {
      return json({ error: 'Không thể xoá người dùng Telegram.' }, 500);
    }

    await recordAuditLog({
      db: env.DB,
      actor: user,
      action: 'telegram_user.delete',
      targetType: 'telegram_user',
      targetId: existing.telegram_user_id,
      detail: { username: existing.username },
      ipAddress: clientIp,
    });

    return json({ ok: true });
  }

  return json({ error: 'Endpoint không tồn tại.' }, 404);
}
