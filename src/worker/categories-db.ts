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
  const existingRows = await db
    .prepare('SELECT id, parent_id FROM categories')
    .all<{ id: number; parent_id: number | null }>();
  const currentParent = new Map<number, number | null>();
  const childrenCount = new Map<number, number>();
  for (const r of existingRows.results || []) {
    const cid = Number(r.id);
    const pid = r.parent_id != null ? Number(r.parent_id) : null;
    currentParent.set(cid, pid);
    if (pid !== null) childrenCount.set(pid, (childrenCount.get(pid) || 0) + 1);
  }

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const item of items.slice(0, 200)) {
    const id = Math.trunc(Number(item.id));
    if (!Number.isInteger(id) || id <= 0 || !currentParent.has(id)) continue;
    const rawSort = Number(item.sort_order ?? 0);
    const sortOrder = Number.isFinite(rawSort) ? Math.trunc(rawSort) : 0;
    if (item.parent_id !== undefined) {
      const parentId =
        item.parent_id != null && Number(item.parent_id) > 0 && Number(item.parent_id) !== id
          ? Math.trunc(Number(item.parent_id))
          : null;
      if (parentId !== null) {
        if (!currentParent.has(parentId)) {
          throw new Error('Không tìm thấy nhóm danh mục cha');
        }
        if (currentParent.get(parentId) !== null) {
          throw new Error('Chỉ hỗ trợ tối đa 2 cấp danh mục (Nhóm cha → Danh mục con)');
        }
        if ((childrenCount.get(id) || 0) > 0) {
          throw new Error('Không thể chuyển nhóm đang có danh mục con thành danh mục con');
        }
      }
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
