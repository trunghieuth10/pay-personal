import {
  normalizeUserRole,
  sanitizeAllowedBanks,
  sanitizeAllowedModules,
  sanitizePermissions,
  type AuthUserProfile,
  type PermissionKey,
} from '../../shared/rbac';
import { recordAuditLog } from '../audit-log';
import type { Env } from '../env';
import { revokeAdminRealtimeSockets } from '../realtime';
import {
  createUser,
  deleteUser,
  getUserById,
  listUsers,
  revokeAllSessionsForUser,
  updateUser,
  updateUserPassword,
} from '../users-db';

export interface UsersRouteContext {
  request: Request;
  env: Env;
  method: string;
  path: string;
  user: AuthUserProfile | null;
  json: (data: unknown, status?: number, extraHeaders?: Record<string, string>) => Response;
  readJsonBody: <T>(req: Request) => Promise<T>;
}

/**
 * Handles `/api/users` and `/api/users/:id/*` RBAC management endpoints.
 * Returns `null` if the request path does not match this router.
 */
export async function handleUsersRoutes(ctx: UsersRouteContext): Promise<Response | null> {
  const { request, env, method, path, user, json, readJsonBody } = ctx;
  if (path !== '/api/users' && !path.startsWith('/api/users/')) {
    return null;
  }

  const listUserSessionIds = async (uid: number): Promise<string[]> => {
    const res = await env.DB
      .prepare('SELECT session_id FROM admin_sessions WHERE user_id = ? AND revoked_at IS NULL')
      .bind(uid)
      .all<{ session_id: string }>();
    return (res.results || []).map((r) => String(r.session_id)).filter(Boolean);
  };

  const enforceCallerCanGrant = (
    requestedPerms: PermissionKey[] | undefined,
    requestedModules: string[] | null | undefined,
    requestedBanks: string[] | undefined,
  ): string | null => {
    if (!user || user.is_owner || user.role === 'owner') return null;
    if (requestedPerms) {
      for (const p of requestedPerms) {
        if (!user.permissions.includes(p)) {
          return `Bạn không thể cấp quyền "${p}" vượt quá quyền của chính mình`;
        }
      }
    }
    if (user.allowed_modules !== null) {
      if (requestedModules === null) {
        return 'Bạn không thể cấp quyền truy cập tất cả module';
      }
      if (Array.isArray(requestedModules)) {
        for (const m of requestedModules) {
          if (!user.allowed_modules.includes(m as typeof user.allowed_modules[number])) {
            return `Bạn không thể cấp quyền module "${m}" vượt quá phạm vi của mình`;
          }
        }
      }
    }
    if (user.allowed_banks.length > 0) {
      if (!Array.isArray(requestedBanks) || requestedBanks.length === 0) {
        return 'Bạn không thể bỏ giới hạn tài khoản ngân hàng vượt quá phạm vi của mình';
      }
      for (const b of requestedBanks) {
        const cleanB = String(b || '').trim().toUpperCase();
        if (cleanB && !user.allowed_banks.includes(cleanB)) {
          return `Bạn không thể cấp quyền tài khoản ngân hàng "${cleanB}" ngoài phạm vi của mình`;
        }
      }
    }
    return null;
  };

  const enforceCallerCanManageTarget = async (targetId: number): Promise<Response | null> => {
    if (!user || user.is_owner || user.role === 'owner') return null;
    const target = await getUserById(env.DB, targetId);
    if (!target) return json({ error: 'Không tìm thấy tài khoản người dùng' }, 404);
    if (target.is_owner || target.role === 'owner') {
      return json({ error: 'Bạn không có quyền thao tác trên tài khoản Chủ sở hữu' }, 403);
    }
    const err = enforceCallerCanGrant(target.permissions, target.allowed_modules, target.allowed_banks);
    if (err) {
      return json({ error: 'Bạn không có quyền thao tác trên tài khoản có phạm vi quyền cao hơn mình' }, 403);
    }
    return null;
  };

  if (method === 'GET' && path === '/api/users') {
    const users = await listUsers(env.DB);
    return json({ data: users });
  }

  if (method === 'POST' && path === '/api/users') {
    try {
      const body = await readJsonBody<{
        username?: string;
        email?: string | null;
        display_name?: string;
        password?: string;
        role?: string;
        permissions?: PermissionKey[];
        allowed_modules?: string[] | null;
        allowed_banks?: string[];
        is_active?: boolean;
      }>(request);
      const role = normalizeUserRole(body.role);
      const safeRole = role === 'owner' ? 'admin' : role;
      const effectivePerms = sanitizePermissions(body.permissions, safeRole);
      const effectiveModules = sanitizeAllowedModules(body.allowed_modules);
      const effectiveBanks = sanitizeAllowedBanks(body.allowed_banks);
      const scopeErr = enforceCallerCanGrant(effectivePerms, effectiveModules, effectiveBanks);
      if (scopeErr) return json({ error: scopeErr }, 403);
      const created = await createUser(env.DB, {
        username: String(body.username || ''),
        email: body.email ?? null,
        display_name: body.display_name,
        password: String(body.password || ''),
        role: safeRole,
        permissions: effectivePerms,
        allowed_modules: effectiveModules,
        allowed_banks: effectiveBanks,
        is_active: body.is_active,
      });
      return json({ ok: true, data: created }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không thể tạo tài khoản người dùng' }, 400);
    }
  }

  const userMatch = path.match(/^\/api\/users\/(\d+)(?:\/(reset-password|revoke-sessions))?$/);
  if (userMatch) {
    const targetId = Number(userMatch[1]);
    const subAction = userMatch[2];
    if (subAction === 'reset-password' && method === 'POST') {
      const targetErr = await enforceCallerCanManageTarget(targetId);
      if (targetErr) return targetErr;
      try {
        const body = await readJsonBody<{ password?: string }>(request);
        const sids = await listUserSessionIds(targetId);
        await updateUserPassword(env.DB, targetId, String(body.password || ''), true);
        if (sids.length > 0) await revokeAdminRealtimeSockets(env, { onlySessionIds: sids });
        await recordAuditLog({
          db: env.DB,
          actor: user,
          action: 'user.reset_password',
          targetType: 'user',
          targetId,
          ipAddress: request.headers.get('CF-Connecting-IP'),
        });
        return json({ ok: true });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể đặt lại mật khẩu' }, 400);
      }
    }
    if (subAction === 'revoke-sessions' && method === 'POST') {
      const targetErr = await enforceCallerCanManageTarget(targetId);
      if (targetErr) return targetErr;
      const sids = await listUserSessionIds(targetId);
      await revokeAllSessionsForUser(env.DB, targetId);
      if (sids.length > 0) await revokeAdminRealtimeSockets(env, { onlySessionIds: sids });
      await recordAuditLog({
        db: env.DB,
        actor: user,
        action: 'user.revoke_sessions',
        targetType: 'user',
        targetId,
        detail: { revoked_count: sids.length },
        ipAddress: request.headers.get('CF-Connecting-IP'),
      });
      return json({ ok: true });
    }
    if (!subAction && (method === 'PATCH' || method === 'PUT')) {
      try {
        const body = await readJsonBody<Record<string, unknown>>(request);
        const isSelfNonOwner = user && !user.is_owner && user.id === targetId;
        if (
          isSelfNonOwner &&
          (body.role !== undefined ||
            body.permissions !== undefined ||
            body.allowed_modules !== undefined ||
            body.allowed_banks !== undefined ||
            body.is_active === false)
        ) {
          return json({ error: 'Không thể tự thay đổi vai trò, quyền hạn hoặc tự khoá tài khoản của chính mình' }, 403);
        }
        const targetErr = await enforceCallerCanManageTarget(targetId);
        if (targetErr) return targetErr;
        const scopeErr = enforceCallerCanGrant(
          Array.isArray(body.permissions) ? (body.permissions as PermissionKey[]) : undefined,
          body.allowed_modules === null || Array.isArray(body.allowed_modules) ? (body.allowed_modules as string[] | null) : undefined,
          Array.isArray(body.allowed_banks) ? (body.allowed_banks as string[]) : undefined,
        );
        if (scopeErr) return json({ error: scopeErr }, 403);
        const willDisable = body.is_active === false;
        const sids = willDisable ? await listUserSessionIds(targetId) : [];
        const updated = await updateUser(env.DB, targetId, {
          display_name: typeof body.display_name === 'string' ? body.display_name : undefined,
          email: body.email === null || typeof body.email === 'string' ? (body.email as string | null) : undefined,
          role: typeof body.role === 'string' ? normalizeUserRole(body.role) : undefined,
          permissions: Array.isArray(body.permissions) ? (body.permissions as PermissionKey[]) : undefined,
          allowed_modules: body.allowed_modules === null || Array.isArray(body.allowed_modules)
            ? (body.allowed_modules as Parameters<typeof updateUser>[2]['allowed_modules'])
            : undefined,
          allowed_banks: Array.isArray(body.allowed_banks) ? (body.allowed_banks as string[]) : undefined,
          is_active: typeof body.is_active === 'boolean' ? body.is_active : undefined,
        });
        if (willDisable && sids.length > 0) {
          await revokeAdminRealtimeSockets(env, { onlySessionIds: sids });
        }
        await recordAuditLog({
          db: env.DB,
          actor: user,
          action: 'user.update',
          targetType: 'user',
          targetId,
          detail: {
            fields: Object.keys(body || {}),
            disabled: willDisable || undefined,
          },
          ipAddress: request.headers.get('CF-Connecting-IP'),
        });
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể cập nhật tài khoản' }, 400);
      }
    }
    if (!subAction && method === 'DELETE') {
      if (user?.id === targetId) {
        return json({ error: 'Không thể tự xoá tài khoản đang đăng nhập' }, 400);
      }
      const targetErr = await enforceCallerCanManageTarget(targetId);
      if (targetErr) return targetErr;
      const sids = await listUserSessionIds(targetId);
      const deleted = await deleteUser(env.DB, targetId);
      if (!deleted) return json({ error: 'Không tìm thấy tài khoản người dùng' }, 404);
      if (sids.length > 0) await revokeAdminRealtimeSockets(env, { onlySessionIds: sids });
      await recordAuditLog({
        db: env.DB,
        actor: user,
        action: 'user.delete',
        targetType: 'user',
        targetId,
        ipAddress: request.headers.get('CF-Connecting-IP'),
      });
      return json({ ok: true });
    }
  }

  return null;
}
