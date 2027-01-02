import { canViewBankAccount, type AuthUserProfile } from '../../shared/rbac';
import {
  applyCategoryRulesToUncategorized,
  createCategory,
  createCategoryRule,
  deleteCategory,
  deleteCategoryRule,
  exportCategoriesBundle,
  exportCategoriesCsv,
  getCategoryBudgetSummary,
  getCategoryReport,
  importCategoriesBundle,
  listCategories,
  listCategoryRules,
  reorderCategories,
  seedDefaultCategoriesIfEmpty,
  setTransactionCategory,
  updateCategory,
  updateCategoryRule,
  upsertCategoryBudget,
} from '../categories-db';
import {
  createTransactionTag,
  deleteTransactionTag,
  getTransactionDetail,
  listTransactionTags,
} from '../db';
import type { Env } from '../env';

export interface CategoriesRouteContext {
  request: Request;
  env: Env;
  url: URL;
  method: string;
  path: string;
  user: AuthUserProfile | null;
  json: (data: unknown, status?: number, extraHeaders?: Record<string, string>) => Response;
  readJsonBody: <T = Record<string, unknown>>(request: Request) => Promise<T | null>;
}

/**
 * Handles `/api/categories*`, `/api/category-rules*`, `/api/category-budgets`,
 * `/api/category-report`, `/api/transactions/:id/category`, and `/api/transaction-tags*`.
 */
export async function handleCategoriesRoutes(ctx: CategoriesRouteContext): Promise<Response | null> {
  const { request, env, url, method, path, user, json, readJsonBody } = ctx;

  if (path === '/api/categories') {
    if (method === 'GET') {
      const includeHidden = url.searchParams.get('include_hidden') !== '0';
      return json({ ok: true, data: await listCategories(env.DB, includeHidden) });
    }
    if (method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      try {
        const created = await createCategory(env.DB, {
          parent_id: body.parent_id != null && body.parent_id !== '' ? Number(body.parent_id) : null,
          name: String(body.name || ''),
          direction: body.direction as 'debit' | 'credit' | 'both' | undefined,
          icon: body.icon != null ? String(body.icon) : undefined,
          color: body.color != null ? String(body.color) : undefined,
          sort_order: body.sort_order != null ? Number(body.sort_order) : undefined,
          is_hidden: Boolean(body.is_hidden),
        });
        return json({ ok: true, data: created }, 201);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không tạo được danh mục' }, 400);
      }
    }
  }
  if (path === '/api/categories/seed' && method === 'POST') {
    const created = await seedDefaultCategoriesIfEmpty(env.DB);
    return json({ ok: true, created, data: await listCategories(env.DB, true) });
  }
  if (path === '/api/categories/reorder' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { items?: Array<{ id: number; sort_order: number; parent_id?: number | null }> };
    await reorderCategories(env.DB, Array.isArray(body.items) ? body.items : []);
    return json({ ok: true, data: await listCategories(env.DB, true) });
  }
  if (path === '/api/categories/export' && method === 'GET') {
    const fmt = (url.searchParams.get('format') || 'json').toLowerCase();
    if (fmt === 'csv') {
      const csv = await exportCategoriesCsv(env.DB);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="finmark-danh-muc.csv"',
          'Cache-Control': 'no-store',
        },
      });
    }
    const bundle = await exportCategoriesBundle(env.DB);
    return new Response(`${JSON.stringify(bundle, null, 2)}\n`, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="finmark-danh-muc.json"',
        'Cache-Control': 'no-store',
      },
    });
  }
  if (path === '/api/categories/import' && method === 'POST') {
    try {
      const body = (await readJsonBody<{
        format?: 'json' | 'csv';
        content?: string;
        payload?: Record<string, unknown>;
        mode?: 'merge' | 'replace';
        include_rules?: boolean;
        include_budgets?: boolean;
      }>(request)) || {};
      const result = await importCategoriesBundle(env.DB, {
        format: body.format === 'csv' ? 'csv' : 'json',
        content: typeof body.content === 'string' ? body.content : undefined,
        payload: body.payload as never,
        mode: body.mode === 'replace' ? 'replace' : 'merge',
        include_rules: body.include_rules !== false,
        include_budgets: body.include_budgets !== false,
      });
      return json({ ok: true, data: result, categories: await listCategories(env.DB, true) });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Nhập danh mục thất bại' }, 400);
    }
  }
  const catIdMatch = path.match(/^\/api\/categories\/(\d+)$/);
  if (catIdMatch) {
    const catId = Number(catIdMatch[1]);
    if (method === 'PATCH') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      try {
        const updated = await updateCategory(env.DB, catId, {
          parent_id: body.parent_id !== undefined ? (body.parent_id != null && body.parent_id !== '' ? Number(body.parent_id) : null) : undefined,
          name: body.name !== undefined ? String(body.name) : undefined,
          direction: body.direction as 'debit' | 'credit' | 'both' | undefined,
          icon: body.icon !== undefined ? String(body.icon) : undefined,
          color: body.color !== undefined ? String(body.color) : undefined,
          sort_order: body.sort_order !== undefined ? Number(body.sort_order) : undefined,
          is_hidden: body.is_hidden !== undefined ? Boolean(body.is_hidden) : undefined,
        });
        return json({ ok: true, data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không cập nhật được danh mục' }, 400);
      }
    }
    if (method === 'DELETE') {
      await deleteCategory(env.DB, catId);
      return json({ ok: true });
    }
  }
  if (path === '/api/category-rules') {
    if (method === 'GET') {
      return json({ ok: true, data: await listCategoryRules(env.DB) });
    }
    if (method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      try {
        const created = await createCategoryRule(env.DB, {
          category_id: Number(body.category_id),
          keyword: String(body.keyword || ''),
          direction: body.direction as 'debit' | 'credit' | 'both' | undefined,
          match_mode: body.match_mode as 'priority' | 'fallback' | undefined,
          priority: body.priority != null ? Number(body.priority) : 0,
          is_active: body.is_active !== false,
        });
        return json({ ok: true, data: created }, 201);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không tạo được quy tắc' }, 400);
      }
    }
  }
  if (path === '/api/category-rules/apply' && method === 'POST') {
    if (user?.allowed_banks?.length) {
      return json({ error: 'Tài khoản bị giới hạn ngân hàng không được chạy quy tắc phân loại toàn hệ thống' }, 403);
    }
    const res = await applyCategoryRulesToUncategorized(env.DB);
    return json({ ok: true, data: res });
  }
  const catRuleMatch = path.match(/^\/api\/category-rules\/(\d+)$/);
  if (catRuleMatch) {
    const ruleId = Number(catRuleMatch[1]);
    if (method === 'PATCH') {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      try {
        const updated = await updateCategoryRule(env.DB, ruleId, {
          category_id: body.category_id !== undefined ? Number(body.category_id) : undefined,
          keyword: body.keyword !== undefined ? String(body.keyword) : undefined,
          direction: body.direction as 'debit' | 'credit' | 'both' | undefined,
          match_mode: body.match_mode as 'priority' | 'fallback' | undefined,
          priority: body.priority !== undefined ? Number(body.priority) : undefined,
          is_active: body.is_active !== undefined ? Boolean(body.is_active) : undefined,
        });
        return json({ ok: true, data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không cập nhật được quy tắc' }, 400);
      }
    }
    if (method === 'DELETE') {
      await deleteCategoryRule(env.DB, ruleId);
      return json({ ok: true });
    }
  }
  if (path === '/api/category-budgets') {
    if (user?.allowed_banks?.length) {
      return json({ error: 'Ngân sách danh mục tổng hợp không khả dụng cho tài khoản bị giới hạn ngân hàng' }, 403);
    }
    if (method === 'GET') {
      const month = url.searchParams.get('month') || '';
      return json({ ok: true, data: await getCategoryBudgetSummary(env.DB, month) });
    }
    if (method === 'POST' || method === 'PUT') {
      const body = (await request.json().catch(() => ({}))) as { month_key?: string; category_id?: number | null; amount?: number };
      try {
        await upsertCategoryBudget(env.DB, {
          month_key: String(body.month_key || ''),
          category_id: body.category_id != null && Number(body.category_id) > 0 ? Number(body.category_id) : null,
          amount: Number(body.amount || 0),
        });
        return json({ ok: true, data: await getCategoryBudgetSummary(env.DB, String(body.month_key || '')) });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không lưu được ngân sách' }, 400);
      }
    }
  }
  if (path === '/api/category-report' && method === 'GET') {
    if (user?.allowed_banks?.length) {
      return json({ error: 'Báo cáo danh mục tổng hợp không khả dụng cho tài khoản bị giới hạn ngân hàng' }, 403);
    }
    const month = url.searchParams.get('month') || '';
    const direction = url.searchParams.get('direction') === 'credit' ? 'credit' : 'debit';
    return json({ ok: true, data: await getCategoryReport(env.DB, { month_key: month, direction }) });
  }
  const txCatMatch = path.match(/^\/api\/transactions\/(\d+)\/category$/);
  if (txCatMatch && (method === 'PUT' || method === 'PATCH')) {
    const txId = Number(txCatMatch[1]);
    if (user?.allowed_banks?.length) {
      const existingTx = await getTransactionDetail(env.DB, txId);
      if (!existingTx) return json({ error: 'Không tìm thấy giao dịch' }, 404);
      if (!canViewBankAccount(user, existingTx.bank_code, existingTx.account_number)) {
        return json({ error: 'Bạn không có quyền sửa danh mục giao dịch của tài khoản ngân hàng này' }, 403);
      }
    }
    const body = (await request.json().catch(() => ({}))) as { category_id?: number | null };
    try {
      const assigned = await setTransactionCategory(
        env.DB,
        txId,
        body.category_id != null && Number(body.category_id) > 0 ? Number(body.category_id) : null,
      );
      return json({ ok: true, data: { category_id: assigned } });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không cập nhật được danh mục' }, 400);
    }
  }

  if (path === '/api/transaction-tags') {
    if (method === 'GET') {
      return json({ data: await listTransactionTags(env.DB) });
    }
    if (method === 'POST') {
      const body = await readJsonBody<{ name?: string; color?: string }>(request);
      try {
        const tag = await createTransactionTag(env.DB, {
          name: body?.name || '',
          color: body?.color,
        });
        return json({ data: tag }, 201);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể tạo thẻ' }, 400);
      }
    }
  }

  const tagIdMatch = path.match(/^\/api\/transaction-tags\/(\d+)$/);
  if (method === 'DELETE' && tagIdMatch) {
    const deleted = await deleteTransactionTag(env.DB, Number(tagIdMatch[1]));
    if (!deleted) return json({ error: 'Không tìm thấy thẻ' }, 404);
    return json({ ok: true });
  }

  return null;
}
