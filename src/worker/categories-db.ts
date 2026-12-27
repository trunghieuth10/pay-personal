import type {
  CategoryBudgetItem,
  CategoryBudgetSummary,
  CategoryDirection,
  CategoryRecord,
  CategoryReportGroup,
  CategoryReportResult,
  CategoryRuleMatchMode,
  CategoryRuleRecord,
} from '../shared/types';
import { parseCsvTable } from '../shared/csv';
import { ensureSchema, invalidateTransactionCaches } from './db';

interface DefaultCategorySeed {
  name: string;
  direction: CategoryDirection;
  icon: string;
  color: string;
  children: Array<{ name: string; icon: string; color: string }>;
}

const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  {
    name: 'Chi tiêu - sinh hoạt',
    direction: 'debit',
    icon: 'receipt',
    color: '#ea580c',
    children: [
      { name: 'Chợ, siêu thị', icon: 'shopping-basket', color: '#f97316' },
      { name: 'Ăn uống', icon: 'utensils', color: '#fb923c' },
      { name: 'Di chuyển', icon: 'car', color: '#3b82f6' },
    ],
  },
  {
    name: 'Chi phí phát sinh',
    direction: 'debit',
    icon: 'layers',
    color: '#ca8a04',
    children: [
      { name: 'Mua sắm', icon: 'shopping-cart', color: '#eab308' },
      { name: 'Giải trí', icon: 'film', color: '#f43f5e' },
      { name: 'Làm đẹp', icon: 'sparkles', color: '#ec4899' },
      { name: 'Sức khỏe', icon: 'heart-pulse', color: '#ef4444' },
      { name: 'Từ thiện', icon: 'heart-handshake', color: '#db2777' },
    ],
  },
  {
    name: 'Chi phí cố định',
    direction: 'debit',
    icon: 'home',
    color: '#0284c7',
    children: [
      { name: 'Hóa đơn', icon: 'file-text', color: '#10b981' },
      { name: 'Nhà cửa', icon: 'home', color: '#6366f1' },
      { name: 'Người thân', icon: 'users', color: '#ec4899' },
    ],
  },
  {
    name: 'Đầu tư - tiết kiệm',
    direction: 'debit',
    icon: 'piggy-bank',
    color: '#059669',
    children: [
      { name: 'Đầu tư', icon: 'trending-up', color: '#10b981' },
      { name: 'Học tập', icon: 'graduation-cap', color: '#8b5cf6' },
    ],
  },
  {
    name: 'Thu nhập',
    direction: 'credit',
    icon: 'wallet',
    color: '#16a34a',
    children: [
      { name: 'Lương & thưởng', icon: 'banknote', color: '#16a34a' },
      { name: 'Kinh doanh', icon: 'briefcase', color: '#0d9488' },
      { name: 'Hoàn tiền / Lãi', icon: 'coins', color: '#22c55e' },
      { name: 'Thu nhập khác', icon: 'plus-circle', color: '#64748b' },
    ],
  },
];

function normalizeDirection(raw: unknown, fallback: CategoryDirection = 'debit'): CategoryDirection {
  const s = String(raw || '').toLowerCase();
  if (s === 'credit' || s === 'debit' || s === 'both') return s;
  return fallback;
}

function normalizeMatchMode(raw: unknown): CategoryRuleMatchMode {
  return String(raw || '').toLowerCase() === 'fallback' ? 'fallback' : 'priority';
}

function sanitizeColor(raw: unknown, fallback = '#16a34a'): string {
  const s = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fallback;
}

function mapCategoryRow(row: Record<string, unknown>): CategoryRecord {
  return {
    id: Number(row.id),
    parent_id: row.parent_id != null ? Number(row.parent_id) : null,
    name: String(row.name || ''),
    direction: normalizeDirection(row.direction, 'debit'),
    icon: String(row.icon || 'folder'),
    color: sanitizeColor(row.color),
    sort_order: Number(row.sort_order || 0),
    is_hidden: Number(row.is_hidden || 0) === 1,
    tx_count: row.tx_count != null ? Number(row.tx_count) : undefined,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

function mapRuleRow(row: Record<string, unknown>): CategoryRuleRecord {
  return {
    id: Number(row.id),
    category_id: Number(row.category_id),
    category_name: row.category_name != null ? String(row.category_name) : undefined,
    category_color: row.category_color != null ? sanitizeColor(row.category_color) : undefined,
    category_icon: row.category_icon != null ? String(row.category_icon) : undefined,
    keyword: String(row.keyword || ''),
    direction: normalizeDirection(row.direction, 'both'),
    match_mode: normalizeMatchMode(row.match_mode),
    priority: Number(row.priority || 0),
    is_active: Number(row.is_active ?? 1) === 1,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export async function seedDefaultCategoriesIfEmpty(db: D1Database): Promise<number> {
  await ensureSchema(db);
  const existing = await db.prepare('SELECT COUNT(*) AS cnt FROM categories').first<{ cnt: number }>();
  if (Number(existing?.cnt || 0) > 0) return 0;

  let created = 0;
  const nowIso = new Date().toISOString();
  for (let gi = 0; gi < DEFAULT_CATEGORIES.length; gi += 1) {
    const grp = DEFAULT_CATEGORIES[gi];
    const parentRes = await db
      .prepare(
        `INSERT INTO categories (parent_id, name, direction, icon, color, sort_order, is_hidden, created_at, updated_at)
         VALUES (NULL, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(grp.name, grp.direction, grp.icon, grp.color, (gi + 1) * 10, nowIso, nowIso)
      .run();
    const parentId = Number(parentRes.meta.last_row_id);
    created += 1;
    if (parentId > 0 && grp.children.length > 0) {
      const childStmts = grp.children.map((ch, ci) =>
        db
          .prepare(
            `INSERT INTO categories (parent_id, name, direction, icon, color, sort_order, is_hidden, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          )
          .bind(parentId, ch.name, grp.direction, ch.icon, ch.color, (ci + 1) * 10, nowIso, nowIso),
      );
      await db.batch(childStmts);
      created += grp.children.length;
    }
  }
  return created;
}

export async function listCategories(db: D1Database, includeHidden = true): Promise<CategoryRecord[]> {
  await ensureSchema(db);
  const where = includeHidden ? '' : 'WHERE c.is_hidden = 0';
  const { results } = await db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS tx_count
       FROM categories c
       ${where}
       ORDER BY COALESCE(c.parent_id, c.id) ASC, c.parent_id IS NOT NULL ASC, c.sort_order ASC, c.id ASC`,
    )
    .all<Record<string, unknown>>();
  return (results || []).map(mapCategoryRow);
}

export async function createCategory(
  db: D1Database,
  input: {
    parent_id?: number | null;
    name: string;
    direction?: CategoryDirection;
    icon?: string;
    color?: string;
    sort_order?: number;
    is_hidden?: boolean;
  },
): Promise<CategoryRecord> {
  await ensureSchema(db);
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Tên danh mục không được để trống');

  let parentId: number | null =
    input.parent_id != null && Number(input.parent_id) > 0 ? Math.trunc(Number(input.parent_id)) : null;
  if (parentId !== null) {
    const parent = await db.prepare('SELECT id, parent_id FROM categories WHERE id = ?').bind(parentId).first<{ id: number; parent_id: number | null }>();
    if (!parent) throw new Error('Không tìm thấy nhóm danh mục cha');
    if (parent.parent_id !== null) throw new Error('Chỉ hỗ trợ tối đa 2 cấp danh mục (Nhóm cha → Danh mục con)');
  }

  const maxSortRow = await db
    .prepare(
      parentId === null
        ? 'SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories WHERE parent_id IS NULL'
        : 'SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories WHERE parent_id = ?',
    )
    .bind(...(parentId === null ? [] : [parentId]))
    .first<{ m: number }>();

  const sortOrder = input.sort_order != null && Number.isFinite(Number(input.sort_order))
    ? Math.trunc(Number(input.sort_order))
    : Number(maxSortRow?.m || 0) + 10;
  const nowIso = new Date().toISOString();

  const res = await db
    .prepare(
      `INSERT INTO categories (parent_id, name, direction, icon, color, sort_order, is_hidden, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      parentId,
      name.slice(0, 80),
      normalizeDirection(input.direction, 'debit'),
      String(input.icon || 'folder').trim().slice(0, 40) || 'folder',
      sanitizeColor(input.color),
      sortOrder,
      input.is_hidden ? 1 : 0,
      nowIso,
      nowIso,
    )
    .run();

  const row = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(Number(res.meta.last_row_id)).first<Record<string, unknown>>();
  if (!row) throw new Error('Không tạo được danh mục');
  return mapCategoryRow(row);
}

export async function updateCategory(
  db: D1Database,
  id: number,
  patch: {
    parent_id?: number | null;
    name?: string;
    direction?: CategoryDirection;
    icon?: string;
    color?: string;
    sort_order?: number;
    is_hidden?: boolean;
  },
): Promise<CategoryRecord> {
  await ensureSchema(db);
  const current = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!current) throw new Error('Không tìm thấy danh mục');

  const name = patch.name !== undefined ? String(patch.name).trim() : String(current.name || '');
  if (!name) throw new Error('Tên danh mục không được để trống');

  let parentId: number | null =
    patch.parent_id !== undefined
      ? patch.parent_id != null && Number(patch.parent_id) > 0
        ? Math.trunc(Number(patch.parent_id))
        : null
      : current.parent_id != null
        ? Number(current.parent_id)
        : null;

  if (parentId === id) throw new Error('Danh mục không thể tự làm nhóm cha của chính nó');
  if (parentId !== null) {
    const parent = await db.prepare('SELECT id, parent_id FROM categories WHERE id = ?').bind(parentId).first<{ id: number; parent_id: number | null }>();
    if (!parent) throw new Error('Không tìm thấy nhóm danh mục cha');
    if (parent.parent_id !== null) throw new Error('Chỉ hỗ trợ tối đa 2 cấp danh mục');
    const childCheck = await db.prepare('SELECT id FROM categories WHERE parent_id = ? LIMIT 1').bind(id).first<{ id: number }>();
    if (childCheck) throw new Error('Không thể chuyển nhóm đang có danh mục con thành danh mục con');
  }

  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE categories
       SET parent_id = ?, name = ?, direction = ?, icon = ?, color = ?, sort_order = ?, is_hidden = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      parentId,
      name.slice(0, 80),
      patch.direction !== undefined ? normalizeDirection(patch.direction, 'debit') : normalizeDirection(current.direction, 'debit'),
      patch.icon !== undefined ? String(patch.icon || 'folder').trim().slice(0, 40) || 'folder' : String(current.icon || 'folder'),
      patch.color !== undefined ? sanitizeColor(patch.color) : sanitizeColor(current.color),
      patch.sort_order !== undefined ? Math.trunc(Number(patch.sort_order || 0)) : Number(current.sort_order || 0),
      patch.is_hidden !== undefined ? (patch.is_hidden ? 1 : 0) : Number(current.is_hidden || 0),
      nowIso,
      id,
    )
    .run();

  const updated = await db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS tx_count
       FROM categories c WHERE c.id = ?`,
    )
    .bind(id)
    .first<Record<string, unknown>>();
  return mapCategoryRow(updated || current);
}

export async function reorderCategories(
  db: D1Database,
  items: Array<{ id: number; sort_order: number; parent_id?: number | null }>,
): Promise<void> {
  await ensureSchema(db);
  const existing = await listCategories(db, true);
  const byId = new Map(existing.map((c) => [c.id, c]));
  const nextParents = new Map<number, number | null>(existing.map((c) => [c.id, c.parent_id]));
  for (const item of items.slice(0, 200)) {
    const id = Math.trunc(Number(item.id));
    if (!byId.has(id)) continue;
    if (item.parent_id !== undefined) {
      const parentId =
        item.parent_id != null && Number(item.parent_id) > 0 && Number(item.parent_id) !== id
          ? Math.trunc(Number(item.parent_id))
          : null;
      nextParents.set(id, parentId);
    }
  }
  for (const [id, parentId] of nextParents.entries()) {
    if (parentId === null) continue;
    if (!byId.has(parentId) || parentId === id) {
      throw new Error('Không tìm thấy nhóm danh mục cha');
    }
    if (nextParents.get(parentId) !== null) {
      throw new Error('Chỉ hỗ trợ tối đa 2 cấp danh mục (Nhóm cha → Danh mục con)');
    }
    for (const [, p] of nextParents.entries()) {
      if (p === id) {
        throw new Error('Không thể chuyển nhóm đang có danh mục con thành danh mục con');
      }
    }
  }

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const item of items.slice(0, 200)) {
    const id = Math.trunc(Number(item.id));
    if (!byId.has(id)) continue;
    const rawSort = Number(item.sort_order ?? 0);
    const sortOrder = Number.isFinite(rawSort) ? Math.trunc(rawSort) : 0;
    if (item.parent_id !== undefined) {
      const parentId = nextParents.get(id) ?? null;
      stmts.push(
        db.prepare('UPDATE categories SET sort_order = ?, parent_id = ?, updated_at = ? WHERE id = ?').bind(sortOrder, parentId, nowIso, id),
      );
    } else {
      stmts.push(db.prepare('UPDATE categories SET sort_order = ?, updated_at = ? WHERE id = ?').bind(sortOrder, nowIso, id));
    }
  }
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
}

export async function deleteCategory(db: D1Database, id: number): Promise<void> {
  await ensureSchema(db);
  await db.batch([
    db.prepare('UPDATE categories SET parent_id = NULL WHERE parent_id = ?').bind(id),
    db.prepare('UPDATE transactions SET category_id = NULL WHERE category_id = ?').bind(id),
    db.prepare('DELETE FROM category_rules WHERE category_id = ?').bind(id),
    db.prepare('DELETE FROM category_budgets WHERE category_id = ?').bind(id),
    db.prepare('DELETE FROM categories WHERE id = ?').bind(id),
  ]);
  invalidateTransactionCaches(db);
}

export async function listCategoryRules(db: D1Database): Promise<CategoryRuleRecord[]> {
  await ensureSchema(db);
  const { results } = await db
    .prepare(
      `SELECT r.*, c.name AS category_name, c.color AS category_color, c.icon AS category_icon
       FROM category_rules r
       JOIN categories c ON c.id = r.category_id
       ORDER BY (CASE WHEN r.match_mode = 'priority' THEN 0 ELSE 1 END) ASC, r.priority DESC, r.id ASC`,
    )
    .all<Record<string, unknown>>();
  return (results || []).map(mapRuleRow);
}

export async function createCategoryRule(
  db: D1Database,
  input: {
    category_id: number;
    keyword: string;
    direction?: CategoryDirection;
    match_mode?: CategoryRuleMatchMode;
    priority?: number;
    is_active?: boolean;
  },
): Promise<CategoryRuleRecord> {
  await ensureSchema(db);
  const keyword = String(input.keyword || '').trim();
  if (!keyword) throw new Error('Cụm từ khớp không được để trống');
  const categoryId = Math.trunc(Number(input.category_id));
  const cat = await db.prepare('SELECT id FROM categories WHERE id = ?').bind(categoryId).first<{ id: number }>();
  if (!cat) throw new Error('Không tìm thấy danh mục đích');

  const nowIso = new Date().toISOString();
  const res = await db
    .prepare(
      `INSERT INTO category_rules (category_id, keyword, direction, match_mode, priority, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      categoryId,
      keyword.slice(0, 120),
      normalizeDirection(input.direction, 'both'),
      normalizeMatchMode(input.match_mode),
      Math.trunc(Number(input.priority || 0)),
      input.is_active === false ? 0 : 1,
      nowIso,
      nowIso,
    )
    .run();

  const row = await db
    .prepare(
      `SELECT r.*, c.name AS category_name, c.color AS category_color, c.icon AS category_icon
       FROM category_rules r
       JOIN categories c ON c.id = r.category_id
       WHERE r.id = ?`,
    )
    .bind(Number(res.meta.last_row_id))
    .first<Record<string, unknown>>();
  if (!row) throw new Error('Không tạo được quy tắc');
  return mapRuleRow(row);
}

export async function updateCategoryRule(
  db: D1Database,
  id: number,
  patch: {
    category_id?: number;
    keyword?: string;
    direction?: CategoryDirection;
    match_mode?: CategoryRuleMatchMode;
    priority?: number;
    is_active?: boolean;
  },
): Promise<CategoryRuleRecord> {
  await ensureSchema(db);
  const current = await db.prepare('SELECT * FROM category_rules WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!current) throw new Error('Không tìm thấy quy tắc');

  const keyword = patch.keyword !== undefined ? String(patch.keyword).trim() : String(current.keyword || '');
  if (!keyword) throw new Error('Cụm từ khớp không được để trống');

  const categoryId = patch.category_id !== undefined ? Math.trunc(Number(patch.category_id)) : Number(current.category_id);
  const cat = await db.prepare('SELECT id FROM categories WHERE id = ?').bind(categoryId).first<{ id: number }>();
  if (!cat) throw new Error('Không tìm thấy danh mục đích');

  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE category_rules
       SET category_id = ?, keyword = ?, direction = ?, match_mode = ?, priority = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      categoryId,
      keyword.slice(0, 120),
      patch.direction !== undefined ? normalizeDirection(patch.direction, 'both') : normalizeDirection(current.direction, 'both'),
      patch.match_mode !== undefined ? normalizeMatchMode(patch.match_mode) : normalizeMatchMode(current.match_mode),
      patch.priority !== undefined ? Math.trunc(Number(patch.priority || 0)) : Number(current.priority || 0),
      patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : Number(current.is_active ?? 1),
      nowIso,
      id,
    )
    .run();

  const updated = await db
    .prepare(
      `SELECT r.*, c.name AS category_name, c.color AS category_color, c.icon AS category_icon
       FROM category_rules r
       JOIN categories c ON c.id = r.category_id
       WHERE r.id = ?`,
    )
    .bind(id)
    .first<Record<string, unknown>>();
  return mapRuleRow(updated || current);
}

export async function deleteCategoryRule(db: D1Database, id: number): Promise<void> {
  await ensureSchema(db);
  await db.prepare('DELETE FROM category_rules WHERE id = ?').bind(id).run();
}

export async function matchCategoryIdForTransaction(
  db: D1Database,
  tx: {
    description?: string | null;
    note?: string | null;
    sender_name?: string | null;
    order_id?: string | null;
    reference_code?: string | null;
    bank_name?: string | null;
    bank_code?: string | null;
    tag_names?: string[];
    transaction_type: 'credit' | 'debit';
  },
): Promise<number | null> {
  await ensureSchema(db);
  const rules = await db
    .prepare(
      `SELECT category_id, keyword, direction, match_mode, priority
       FROM category_rules
       WHERE is_active = 1 AND (direction = 'both' OR direction = ?)
       ORDER BY (CASE WHEN match_mode = 'priority' THEN 0 ELSE 1 END) ASC, priority DESC, id ASC`,
    )
    .bind(tx.transaction_type)
    .all<{ category_id: number; keyword: string }>();

  const haystack = [
    tx.description || '',
    tx.note || '',
    tx.sender_name || '',
    tx.order_id || '',
    tx.reference_code || '',
    tx.bank_name || '',
    tx.bank_code || '',
    ...(tx.tag_names || []),
  ]
    .join(' ')
    .toLowerCase();
  if (!haystack.trim()) return null;

  for (const r of rules.results || []) {
    const kw = String(r.keyword || '').trim().toLowerCase();
    if (kw && haystack.includes(kw)) {
      return Number(r.category_id);
    }
  }
  return null;
}

export async function applyCategoryRulesToUncategorized(db: D1Database): Promise<{ scanned: number; updated: number }> {
  await ensureSchema(db);
  const { results: rules } = await db
    .prepare(
      `SELECT category_id, keyword, direction, match_mode, priority
       FROM category_rules
       WHERE is_active = 1
       ORDER BY (CASE WHEN match_mode = 'priority' THEN 0 ELSE 1 END) ASC, priority DESC, id ASC`,
    )
    .all<{ category_id: number; keyword: string; direction: string }>();
  if (!rules || rules.length === 0) return { scanned: 0, updated: 0 };

  const { results: txs } = await db
    .prepare(
      `SELECT t.id, t.description, t.note, t.sender_name, t.order_id, t.reference_code,
              t.bank_name, t.bank_code, t.transaction_type,
              GROUP_CONCAT(tg.name, ' ') AS tag_names
       FROM transactions t
       LEFT JOIN transaction_tag_links tl ON tl.transaction_id = t.id
       LEFT JOIN transaction_tags tg ON tg.id = tl.tag_id
       WHERE t.category_id IS NULL
       GROUP BY t.id
       ORDER BY t.id DESC
       LIMIT 2000`,
    )
    .all<{
      id: number;
      description: string | null;
      note: string | null;
      sender_name: string | null;
      order_id: string | null;
      reference_code: string | null;
      bank_name: string | null;
      bank_code: string | null;
      transaction_type: string;
      tag_names: string | null;
    }>();

  const stmts: D1PreparedStatement[] = [];
  for (const tx of txs || []) {
    const hay = [
      tx.description || '',
      tx.note || '',
      tx.sender_name || '',
      tx.order_id || '',
      tx.reference_code || '',
      tx.bank_name || '',
      tx.bank_code || '',
      tx.tag_names || '',
    ]
      .join(' ')
      .toLowerCase();
    if (!hay.trim()) continue;
    for (const r of rules) {
      if (r.direction !== 'both' && r.direction !== tx.transaction_type) continue;
      const kw = String(r.keyword || '').trim().toLowerCase();
      if (kw && hay.includes(kw)) {
        stmts.push(db.prepare('UPDATE transactions SET category_id = ? WHERE id = ? AND category_id IS NULL').bind(Number(r.category_id), Number(tx.id)));
        break;
      }
    }
  }

  for (let i = 0; i < stmts.length; i += 100) {
    await db.batch(stmts.slice(i, i + 100));
  }
  if (stmts.length > 0) invalidateTransactionCaches(db);
  return { scanned: (txs || []).length, updated: stmts.length };
}

export async function setTransactionCategory(
  db: D1Database,
  txId: number,
  categoryId: number | null,
): Promise<number | null> {
  await ensureSchema(db);
  const cleanCat = categoryId != null && Number(categoryId) > 0 ? Math.trunc(Number(categoryId)) : null;
  if (cleanCat !== null) {
    const cat = await db.prepare('SELECT id FROM categories WHERE id = ?').bind(cleanCat).first<{ id: number }>();
    if (!cat) throw new Error('Không tìm thấy danh mục');
  }
  await db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?').bind(cleanCat, txId).run();
  invalidateTransactionCaches(db);
  return cleanCat;
}

function resolveMonthBounds(monthKey: string): { monthKey: string; fromIso: string; toIso: string; daysRemaining: number } {
  const vnNow = new Date(Date.now() + 7 * 3600_000);
  const fallbackKey = vnNow.toISOString().slice(0, 7);
  const key = /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : fallbackKey;
  const [y, m] = key.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const fromIso = new Date(`${key}-01T00:00:00.000+07:00`).toISOString();
  const toIso = new Date(`${key}-${String(lastDay).padStart(2, '0')}T23:59:59.999+07:00`).toISOString();

  const todayKey = vnNow.toISOString().slice(0, 7);
  let daysRemaining = lastDay;
  if (key === todayKey) {
    daysRemaining = Math.max(1, lastDay - vnNow.getUTCDate() + 1);
  } else if (key < todayKey) {
    daysRemaining = 0;
  }
  return { monthKey: key, fromIso, toIso, daysRemaining };
}

export async function upsertCategoryBudget(
  db: D1Database,
  input: { month_key: string; category_id?: number | null; amount: number },
): Promise<void> {
  await ensureSchema(db);
  const { monthKey } = resolveMonthBounds(input.month_key);
  const categoryId = input.category_id != null && Number(input.category_id) > 0 ? Math.trunc(Number(input.category_id)) : 0;
  const rawAmount = Number(input.amount);
  const amount = Number.isFinite(rawAmount) ? Math.max(0, Math.round(rawAmount)) : 0;
  const nowIso = new Date().toISOString();

  if (amount === 0) {
    await db.prepare('DELETE FROM category_budgets WHERE month_key = ? AND category_id = ?').bind(monthKey, categoryId).run();
    return;
  }

  await db
    .prepare(
      `INSERT INTO category_budgets (month_key, category_id, amount, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(month_key, category_id) DO UPDATE SET amount = excluded.amount, updated_at = excluded.updated_at`,
    )
    .bind(monthKey, categoryId, amount, nowIso, nowIso)
    .run();
}

export async function getCategoryBudgetSummary(db: D1Database, monthKey: string): Promise<CategoryBudgetSummary> {
  await ensureSchema(db);
  const bounds = resolveMonthBounds(monthKey);
  const [catsRes, budgetsRes, spentTotalRes, spentByCatRes] = await Promise.all([
    listCategories(db, true),
    db
      .prepare('SELECT category_id, amount FROM category_budgets WHERE month_key = ?')
      .bind(bounds.monthKey)
      .all<{ category_id: number; amount: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total_spent
         FROM transactions
         WHERE transaction_type = 'debit'
           AND COALESCE(exclude_from_report, 0) = 0
           AND COALESCE(transaction_date, created_at) >= ?
           AND COALESCE(transaction_date, created_at) <= ?`,
      )
      .bind(bounds.fromIso, bounds.toIso)
      .first<{ total_spent: number }>(),
    db
      .prepare(
        `SELECT COALESCE(category_id, 0) AS category_id, COALESCE(SUM(amount), 0) AS spent
         FROM transactions
         WHERE transaction_type = 'debit'
           AND COALESCE(exclude_from_report, 0) = 0
           AND COALESCE(transaction_date, created_at) >= ?
           AND COALESCE(transaction_date, created_at) <= ?
         GROUP BY COALESCE(category_id, 0)`,
      )
      .bind(bounds.fromIso, bounds.toIso)
      .all<{ category_id: number; spent: number }>(),
  ]);

  const budgetMap = new Map<number, number>();
  for (const b of budgetsRes.results || []) {
    budgetMap.set(Number(b.category_id), Math.max(0, Number(b.amount || 0)));
  }

  const spentMap = new Map<number, number>();
  for (const s of spentByCatRes.results || []) {
    spentMap.set(Number(s.category_id), Math.max(0, Math.round(Number(s.spent || 0))));
  }

  const catMap = new Map(catsRes.map((c) => [c.id, c]));
  const totalBudget = budgetMap.get(0) ?? null;
  const totalSpent = Math.max(0, Math.round(Number(spentTotalRes?.total_spent || 0)));
  const remaining = totalBudget !== null ? Math.max(0, totalBudget - totalSpent) : null;
  const overAmount = totalBudget !== null ? Math.max(0, totalSpent - totalBudget) : null;
  const dailyAllowance =
    totalBudget !== null && bounds.daysRemaining > 0 ? Math.floor(Math.max(0, totalBudget - totalSpent) / bounds.daysRemaining) : null;

  const items: CategoryBudgetItem[] = [];
  for (const cat of catsRes) {
    if (cat.direction === 'credit') continue;
    const directSpent = spentMap.get(cat.id) || 0;
    const childSpent = catsRes
      .filter((ch) => ch.parent_id === cat.id)
      .reduce((acc, ch) => acc + (spentMap.get(ch.id) || 0), 0);
    const spent = cat.parent_id === null ? directSpent + childSpent : directSpent;
    const budget = budgetMap.get(cat.id) ?? 0;
    if (budget > 0 || spent > 0) {
      const parent = cat.parent_id != null ? catMap.get(cat.parent_id) : undefined;
      items.push({
        category_id: cat.id,
        category_name: cat.name,
        parent_id: cat.parent_id,
        parent_name: parent?.name || null,
        color: cat.color,
        icon: cat.icon,
        budget_amount: budget,
        spent_amount: spent,
        remaining_amount: budget > 0 ? Math.max(0, budget - spent) : 0,
        over_amount: budget > 0 ? Math.max(0, spent - budget) : 0,
        usage_pct: budget > 0 ? Math.round((spent / budget) * 1000) / 10 : 0,
      });
    }
  }

  return {
    month_key: bounds.monthKey,
    total_budget: totalBudget,
    total_spent: totalSpent,
    remaining_amount: remaining,
    over_amount: overAmount,
    days_remaining: bounds.daysRemaining,
    daily_allowance: dailyAllowance,
    items: items.sort((a, b) => b.spent_amount - a.spent_amount),
  };
}

export async function getCategoryReport(
  db: D1Database,
  params: { month_key?: string; direction?: 'debit' | 'credit' },
): Promise<CategoryReportResult> {
  await ensureSchema(db);
  const direction = params.direction === 'credit' ? 'credit' : 'debit';
  const bounds = resolveMonthBounds(params.month_key || '');

  const [cats, aggRes] = await Promise.all([
    listCategories(db, true),
    db
      .prepare(
        `SELECT COALESCE(category_id, 0) AS category_id, COUNT(*) AS tx_count, COALESCE(SUM(amount), 0) AS total_amount
         FROM transactions
         WHERE transaction_type = ?
           AND COALESCE(exclude_from_report, 0) = 0
           AND COALESCE(transaction_date, created_at) >= ?
           AND COALESCE(transaction_date, created_at) <= ?
         GROUP BY COALESCE(category_id, 0)`,
      )
      .bind(direction, bounds.fromIso, bounds.toIso)
      .all<{ category_id: number; tx_count: number; total_amount: number }>(),
  ]);

  const aggMap = new Map<number, { count: number; total: number }>();
  let grandTotal = 0;
  for (const r of aggRes.results || []) {
    const t = Math.max(0, Math.round(Number(r.total_amount || 0)));
    aggMap.set(Number(r.category_id), { count: Number(r.tx_count || 0), total: t });
    grandTotal += t;
  }

  const parents = cats.filter((c) => c.parent_id === null);
  const groups: CategoryReportGroup[] = [];

  for (const p of parents) {
    const pAgg = aggMap.get(p.id) || { count: 0, total: 0 };
    const children = cats
      .filter((c) => c.parent_id === p.id)
      .map((c) => {
        const ca = aggMap.get(c.id) || { count: 0, total: 0 };
        return {
          category_id: c.id,
          name: c.name,
          color: c.color,
          icon: c.icon,
          tx_count: ca.count,
          total_amount: ca.total,
          pct: grandTotal > 0 ? Math.round((ca.total / grandTotal) * 1000) / 10 : 0,
        };
      })
      .filter((ch) => ch.total_amount > 0)
      .sort((a, b) => b.total_amount - a.total_amount);

    const groupTotal = pAgg.total + children.reduce((s, ch) => s + ch.total_amount, 0);
    const groupCount = pAgg.count + children.reduce((s, ch) => s + ch.tx_count, 0);
    if (groupTotal > 0) {
      groups.push({
        parent_id: p.id,
        name: p.name,
        color: p.color,
        icon: p.icon,
        tx_count: groupCount,
        total_amount: groupTotal,
        pct: grandTotal > 0 ? Math.round((groupTotal / grandTotal) * 1000) / 10 : 0,
        children,
      });
    }
  }

  const knownCatIds = new Set(cats.map((c) => c.id));
  let uncatCount = aggMap.get(0)?.count || 0;
  let uncatTotal = aggMap.get(0)?.total || 0;
  for (const [cid, val] of aggMap.entries()) {
    if (cid !== 0 && !knownCatIds.has(cid)) {
      uncatCount += val.count;
      uncatTotal += val.total;
    }
  }
  if (uncatTotal > 0) {
    groups.push({
      parent_id: null,
      name: 'Chưa phân loại',
      color: '#94a3b8',
      icon: 'help-circle',
      tx_count: uncatCount,
      total_amount: uncatTotal,
      pct: grandTotal > 0 ? Math.round((uncatTotal / grandTotal) * 1000) / 10 : 0,
      children: [],
    });
  }

  groups.sort((a, b) => b.total_amount - a.total_amount);
  return {
    month_key: bounds.monthKey,
    direction,
    grand_total: grandTotal,
    groups,
  };
}

export interface ExportedCategoryItem {
  name: string;
  parent_name: string | null;
  direction: CategoryDirection;
  icon: string;
  color: string;
  sort_order: number;
  is_hidden: boolean;
}

export interface ExportedCategoryRuleItem {
  category_name: string;
  category_parent_name: string | null;
  keyword: string;
  direction: CategoryDirection;
  match_mode: CategoryRuleMatchMode;
  priority: number;
  is_active: boolean;
}

export interface ExportedCategoryBudgetItem {
  month_key: string;
  category_name: string | null;
  category_parent_name: string | null;
  amount: number;
}

export interface CategoriesExportBundle {
  schema: 'finmark-categories-v1';
  exported_at: string;
  categories: ExportedCategoryItem[];
  rules: ExportedCategoryRuleItem[];
  budgets: ExportedCategoryBudgetItem[];
}

export interface CategoriesImportResult {
  categories_created: number;
  categories_updated: number;
  rules_created: number;
  rules_skipped: number;
  budgets_upserted: number;
  total_categories: number;
}

function escapeCsvCell(val: unknown): string {
  const s = val == null ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

function normKey(parentName: string | null | undefined, name: string): string {
  return `${(parentName || '').trim().toLowerCase()}::${name.trim().toLowerCase()}`;
}

export async function exportCategoriesBundle(db: D1Database): Promise<CategoriesExportBundle> {
  await ensureSchema(db);
  const [cats, rules, budgetsRes] = await Promise.all([
    listCategories(db, true),
    listCategoryRules(db),
    db
      .prepare('SELECT month_key, category_id, amount FROM category_budgets ORDER BY month_key DESC, category_id ASC')
      .all<{ month_key: string; category_id: number; amount: number }>(),
  ]);

  const byId = new Map<number, CategoryRecord>();
  for (const c of cats) byId.set(c.id, c);

  const exportedCats: ExportedCategoryItem[] = cats
    .slice()
    .sort((a, b) => {
      const aRoot = a.parent_id === null ? 0 : 1;
      const bRoot = b.parent_id === null ? 0 : 1;
      return aRoot - bRoot || a.sort_order - b.sort_order || a.id - b.id;
    })
    .map((c) => ({
      name: c.name,
      parent_name: c.parent_id != null ? byId.get(c.parent_id)?.name ?? null : null,
      direction: c.direction,
      icon: c.icon,
      color: c.color,
      sort_order: c.sort_order,
      is_hidden: c.is_hidden,
    }));

  const exportedRules: ExportedCategoryRuleItem[] = [];
  for (const r of rules) {
    const cat = byId.get(r.category_id);
    if (!cat) continue;
    exportedRules.push({
      category_name: cat.name,
      category_parent_name: cat.parent_id != null ? byId.get(cat.parent_id)?.name ?? null : null,
      keyword: r.keyword,
      direction: r.direction,
      match_mode: r.match_mode,
      priority: r.priority,
      is_active: r.is_active,
    });
  }

  const exportedBudgets: ExportedCategoryBudgetItem[] = [];
  for (const b of budgetsRes.results || []) {
    if (Number(b.category_id) === 0) {
      exportedBudgets.push({
        month_key: String(b.month_key),
        category_name: null,
        category_parent_name: null,
        amount: Math.max(0, Math.round(Number(b.amount || 0))),
      });
      continue;
    }
    const cat = byId.get(Number(b.category_id));
    if (!cat) continue;
    exportedBudgets.push({
      month_key: String(b.month_key),
      category_name: cat.name,
      category_parent_name: cat.parent_id != null ? byId.get(cat.parent_id)?.name ?? null : null,
      amount: Math.max(0, Math.round(Number(b.amount || 0))),
    });
  }

  return {
    schema: 'finmark-categories-v1',
    exported_at: new Date().toISOString(),
    categories: exportedCats,
    rules: exportedRules,
    budgets: exportedBudgets,
  };
}

export async function exportCategoriesCsv(db: D1Database): Promise<string> {
  const bundle = await exportCategoriesBundle(db);
  const header = ['parent_name', 'name', 'direction', 'icon', 'color', 'sort_order', 'is_hidden'].join(',');
  const lines = [header];
  for (const c of bundle.categories) {
    lines.push(
      [
        escapeCsvCell(c.parent_name || ''),
        escapeCsvCell(c.name),
        escapeCsvCell(c.direction),
        escapeCsvCell(c.icon),
        escapeCsvCell(c.color),
        escapeCsvCell(c.sort_order),
        escapeCsvCell(c.is_hidden ? '1' : '0'),
      ].join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export async function importCategoriesBundle(
  db: D1Database,
  options: {
    format?: 'json' | 'csv';
    content?: string;
    payload?: Partial<CategoriesExportBundle>;
    mode?: 'merge' | 'replace';
    include_rules?: boolean;
    include_budgets?: boolean;
  },
): Promise<CategoriesImportResult> {
  await ensureSchema(db);
  const mode = options.mode === 'replace' ? 'replace' : 'merge';
  const includeRules = options.include_rules !== false;
  const includeBudgets = options.include_budgets !== false;

  let rawCats: ExportedCategoryItem[] = [];
  let rawRules: ExportedCategoryRuleItem[] = [];
  let rawBudgets: ExportedCategoryBudgetItem[] = [];

  const format = options.format === 'csv' ? 'csv' : 'json';
  if (format === 'csv') {
    const parsed = parseCsvTable(String(options.content || ''));
    if (parsed.rows.length === 0) {
      throw new Error('File CSV không có dữ liệu danh mục');
    }
    const headers = parsed.headers.map((h) => h.trim().toLowerCase());
    const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));
    const iParent = idx(['parent_name', 'parent', 'nhom_cha', 'nhóm cha']);
    const iName = idx(['name', 'ten', 'tên', 'ten_danh_muc', 'danh mục']);
    const iDir = idx(['direction', 'loai', 'loại', 'chieu']);
    const iIcon = idx(['icon', 'bieu_tuong']);
    const iColor = idx(['color', 'mau', 'màu']);
    const iOrder = idx(['sort_order', 'order', 'thu_tu']);
    const iHidden = idx(['is_hidden', 'hidden', 'an']);
    if (iName < 0) {
      throw new Error('File CSV thiếu cột "name" (tên danh mục)');
    }
    for (const row of parsed.rows) {
      const name = String(row[iName] || '').trim();
      if (!name) continue;
      const parentRaw = iParent >= 0 ? String(row[iParent] || '').trim() : '';
      rawCats.push({
        name,
        parent_name: parentRaw || null,
        direction: normalizeDirection(iDir >= 0 ? row[iDir] : 'debit'),
        icon: iIcon >= 0 && String(row[iIcon] || '').trim() ? String(row[iIcon]).trim() : 'tag',
        color: iColor >= 0 && /^#[0-9a-f]{3,8}$/i.test(String(row[iColor] || '').trim()) ? String(row[iColor]).trim() : '#16a34a',
        sort_order: iOrder >= 0 ? Math.max(0, Math.round(Number(row[iOrder]) || 0)) : 0,
        is_hidden: iHidden >= 0 ? /^(1|true|yes|co|có)$/i.test(String(row[iHidden] || '').trim()) : false,
      });
    }
  } else {
    let data: Partial<CategoriesExportBundle>;
    if (options.payload && typeof options.payload === 'object') {
      data = options.payload;
    } else {
      try {
        data = JSON.parse(String(options.content || '{}')) as Partial<CategoriesExportBundle>;
      } catch {
        throw new Error('Nội dung JSON không hợp lệ');
      }
    }
    if (!Array.isArray(data.categories)) {
      throw new Error('File JSON thiếu mảng "categories"');
    }
    rawCats = data.categories
      .filter((c) => c && String(c.name || '').trim())
      .map((c) => ({
        name: String(c.name).trim().slice(0, 80),
        parent_name: c.parent_name != null && String(c.parent_name).trim() ? String(c.parent_name).trim().slice(0, 80) : null,
        direction: normalizeDirection(c.direction),
        icon: c.icon && String(c.icon).trim() ? String(c.icon).trim().slice(0, 40) : 'tag',
        color: c.color && /^#[0-9a-f]{3,8}$/i.test(String(c.color).trim()) ? String(c.color).trim() : '#16a34a',
        sort_order: Number.isFinite(Number(c.sort_order)) ? Math.max(0, Math.round(Number(c.sort_order))) : 0,
        is_hidden: Boolean(c.is_hidden),
      }));
    rawRules = includeRules && Array.isArray(data.rules) ? data.rules : [];
    rawBudgets = includeBudgets && Array.isArray(data.budgets) ? data.budgets : [];
  }

  if (rawCats.length === 0) {
    throw new Error('Không tìm thấy danh mục hợp lệ nào để nhập');
  }

  if (mode === 'replace') {
    await db.batch([
      db.prepare('UPDATE transactions SET category_id = NULL WHERE category_id IS NOT NULL'),
      db.prepare('DELETE FROM category_rules'),
      db.prepare('DELETE FROM category_budgets'),
      db.prepare('DELETE FROM categories'),
    ]);
  }

  let existingCats = await listCategories(db, true);
  const byId = new Map<number, CategoryRecord>();
  const byKey = new Map<string, CategoryRecord>();
  const rootByName = new Map<string, CategoryRecord>();

  const indexCategories = (cats: CategoryRecord[]) => {
    byId.clear();
    byKey.clear();
    rootByName.clear();
    for (const c of cats) byId.set(c.id, c);
    for (const c of cats) {
      const pName = c.parent_id != null ? byId.get(c.parent_id)?.name ?? null : null;
      byKey.set(normKey(pName, c.name), c);
      if (c.parent_id === null) rootByName.set(c.name.trim().toLowerCase(), c);
    }
  };
  indexCategories(existingCats);

  let categoriesCreated = 0;
  let categoriesUpdated = 0;

  // Pass 1: Root categories
  const rootsToImport = rawCats.filter((c) => !c.parent_name);
  for (const item of rootsToImport) {
    const key = normKey(null, item.name);
    const hit = byKey.get(key);
    if (hit) {
      await updateCategory(db, hit.id, {
        name: item.name,
        parent_id: null,
        direction: item.direction,
        icon: item.icon,
        color: item.color,
        sort_order: item.sort_order,
        is_hidden: item.is_hidden,
      });
      categoriesUpdated += 1;
    } else {
      const created = await createCategory(db, {
        parent_id: null,
        name: item.name,
        direction: item.direction,
        icon: item.icon,
        color: item.color,
        sort_order: item.sort_order,
        is_hidden: item.is_hidden,
      });
      byId.set(created.id, created);
      byKey.set(key, created);
      rootByName.set(created.name.trim().toLowerCase(), created);
      categoriesCreated += 1;
    }
  }

  // Pass 2: Child categories (auto-create missing parent if needed)
  const childrenToImport = rawCats.filter((c) => Boolean(c.parent_name));
  for (const item of childrenToImport) {
    const pName = item.parent_name!.trim();
    let parent = rootByName.get(pName.toLowerCase());
    if (!parent) {
      parent = await createCategory(db, {
        parent_id: null,
        name: pName,
        direction: item.direction,
        icon: 'folder',
        color: item.color,
        sort_order: 0,
        is_hidden: false,
      });
      byId.set(parent.id, parent);
      byKey.set(normKey(null, parent.name), parent);
      rootByName.set(parent.name.trim().toLowerCase(), parent);
      categoriesCreated += 1;
    }

    const key = normKey(parent.name, item.name);
    const hit = byKey.get(key);
    if (hit) {
      await updateCategory(db, hit.id, {
        name: item.name,
        parent_id: parent.id,
        direction: item.direction,
        icon: item.icon,
        color: item.color,
        sort_order: item.sort_order,
        is_hidden: item.is_hidden,
      });
      categoriesUpdated += 1;
    } else {
      const created = await createCategory(db, {
        parent_id: parent.id,
        name: item.name,
        direction: item.direction,
        icon: item.icon,
        color: item.color,
        sort_order: item.sort_order,
        is_hidden: item.is_hidden,
      });
      byId.set(created.id, created);
      byKey.set(key, created);
      categoriesCreated += 1;
    }
  }

  // Refresh index for rules/budgets mapping
  existingCats = await listCategories(db, true);
  indexCategories(existingCats);

  const resolveCatId = (name: string | null | undefined, parentName: string | null | undefined): number | null => {
    if (!name || !name.trim()) return null;
    const exact = byKey.get(normKey(parentName, name));
    if (exact) return exact.id;
    // Fallback by name only
    const target = name.trim().toLowerCase();
    for (const c of existingCats) {
      if (c.name.trim().toLowerCase() === target) return c.id;
    }
    return null;
  };

  let rulesCreated = 0;
  let rulesSkipped = 0;
  if (includeRules && rawRules.length > 0) {
    const existingRules = await listCategoryRules(db);
    const ruleSet = new Set(
      existingRules.map((r) => `${r.category_id}::${r.keyword.trim().toLowerCase()}::${r.direction}`),
    );
    for (const r of rawRules) {
      const keyword = String(r.keyword || '').trim();
      const catId = resolveCatId(r.category_name, r.category_parent_name);
      if (!keyword || !catId) {
        rulesSkipped += 1;
        continue;
      }
      const dir = normalizeDirection(r.direction, 'both');
      const rKey = `${catId}::${keyword.toLowerCase()}::${dir}`;
      if (ruleSet.has(rKey)) {
        rulesSkipped += 1;
        continue;
      }
      await createCategoryRule(db, {
        category_id: catId,
        keyword,
        direction: dir,
        match_mode: normalizeMatchMode(r.match_mode),
        priority: Number.isFinite(Number(r.priority)) ? Math.round(Number(r.priority)) : 0,
        is_active: r.is_active !== false,
      });
      ruleSet.add(rKey);
      rulesCreated += 1;
    }
  }

  let budgetsUpserted = 0;
  if (includeBudgets && rawBudgets.length > 0) {
    for (const b of rawBudgets) {
      const monthKey = String(b.month_key || '').trim();
      if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;
      const amount = Math.max(0, Math.round(Number(b.amount || 0)));
      if (!b.category_name) {
        await upsertCategoryBudget(db, { month_key: monthKey, category_id: null, amount });
        budgetsUpserted += 1;
      } else {
        const catId = resolveCatId(b.category_name, b.category_parent_name);
        if (!catId) continue;
        await upsertCategoryBudget(db, { month_key: monthKey, category_id: catId, amount });
        budgetsUpserted += 1;
      }
    }
  }

  invalidateTransactionCaches(db);
  return {
    categories_created: categoriesCreated,
    categories_updated: categoriesUpdated,
    rules_created: rulesCreated,
    rules_skipped: rulesSkipped,
    budgets_upserted: budgetsUpserted,
    total_categories: existingCats.length,
  };
}

