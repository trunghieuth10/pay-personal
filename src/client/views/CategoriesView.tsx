import { CategoryReportCard } from '../components/CategoryReportCard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Download,
  Eye,
  EyeOff,
  FolderTree,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
  Wand2,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import type {
  CategoryBudgetSummary,
  CategoryDirection,
  CategoryRecord,
  CategoryRuleMatchMode,
  CategoryRuleRecord,
} from '../../shared/types';
import { formatVND } from '../../shared/vietqr';
import { api } from '../api';
import type { ToastTone } from '../components/Toast';
import {
  CATEGORY_ICON_OPTIONS,
  CategoryIcon,
  resolveCategoryIconId,
} from '../components/CategoryIcon';

type SubTab = 'categories' | 'rules' | 'budgets' | 'report';

const COLOR_PRESETS = [
  '#16a34a',
  '#ea580c',
  '#2563eb',
  '#eab308',
  '#ec4899',
  '#ef4444',
  '#8b5cf6',
  '#0d9488',
  '#6366f1',
  '#64748b',
];

function currentVnMonthKey(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
}

interface CategoriesViewProps {
  refreshTrigger: number;
  notify: (msg: string, type?: ToastTone) => void;
}

export default function CategoriesView({ refreshTrigger, notify }: CategoriesViewProps) {
  const [tab, setTab] = useState<SubTab>('categories');
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [rules, setRules] = useState<CategoryRuleRecord[]>([]);
  const [budgetMonth, setBudgetMonth] = useState(currentVnMonthKey);
  const [budgetSummary, setBudgetSummary] = useState<CategoryBudgetSummary | null>(null);
  const [loading, setLoading] = useState(false);

  // Category form state
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [catName, setCatName] = useState('');
  const [catParentId, setCatParentId] = useState('');
  const [catDirection, setCatDirection] = useState<CategoryDirection>('debit');
  const [catColor, setCatColor] = useState('#16a34a');
  const [catIcon, setCatIcon] = useState('tag');
  const [catHidden, setCatHidden] = useState(false);
  const [catBusy, setCatBusy] = useState(false);

  // Rule form state
  const [ruleKeyword, setRuleKeyword] = useState('');
  const [ruleCatId, setRuleCatId] = useState('');
  const [ruleMode, setRuleMode] = useState<CategoryRuleMatchMode>('priority');
  const [ruleDir, setRuleDir] = useState<CategoryDirection>('both');
  const [ruleBusy, setRuleBusy] = useState(false);
  const [applyingRules, setApplyingRules] = useState(false);

  // Budget form state
  const [totalBudgetInput, setTotalBudgetInput] = useState('');
  const [catBudgetId, setCatBudgetId] = useState('');
  const [catBudgetInput, setCatBudgetInput] = useState('');
  const [budgetBusy, setBudgetBusy] = useState(false);

  // Import/Export state
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importIncludeRules, setImportIncludeRules] = useState(true);
  const [importIncludeBudgets, setImportIncludeBudgets] = useState(true);
  const [importing, setImporting] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const loadCore = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, rRes] = await Promise.all([api.listCategories(true), api.listCategoryRules()]);
      const cats = cRes.data || [];
      setCategories(cats);
      setRules(rRes.data || []);
      if (cats.length > 0) {
        const firstChild = cats.find((c) => c.parent_id !== null) || cats[0];
        setRuleCatId((prev) => prev || String(firstChild.id));
        const firstExpense =
          cats.find((c) => c.direction !== 'credit' && c.parent_id !== null) ||
          cats.find((c) => c.direction !== 'credit');
        if (firstExpense) {
          setCatBudgetId((prev) => prev || String(firstExpense.id));
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được danh mục', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  const loadBudgets = useCallback(async () => {
    try {
      const res = await api.getCategoryBudgets(budgetMonth);
      setBudgetSummary(res.data);
      setTotalBudgetInput(res.data.total_budget != null ? String(res.data.total_budget) : '');
    } catch {
      // ignore
    }
  }, [budgetMonth]);

  useEffect(() => {
    void loadCore();
  }, [loadCore, refreshTrigger]);

  useEffect(() => {
    if (tab === 'budgets') void loadBudgets();
  }, [tab, loadBudgets, refreshTrigger]);

  const parents = useMemo(
    () => categories.filter((c) => c.parent_id === null).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
    [categories],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<number, CategoryRecord[]>();
    for (const c of categories) {
      if (c.parent_id !== null) {
        const arr = map.get(c.parent_id) || [];
        arr.push(c);
        map.set(c.parent_id, arr);
      }
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    }
    return map;
  }, [categories]);

  const resetCatForm = () => {
    setEditingCatId(null);
    setCatName('');
    setCatParentId('');
    setCatDirection('debit');
    setCatColor('#16a34a');
    setCatIcon('tag');
    setCatHidden(false);
  };

  const handleSeedDefaults = async () => {
    setCatBusy(true);
    try {
      const res = await api.seedDefaultCategories();
      notify(`Đã khởi tạo ${res.created} danh mục mẫu`);
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không khởi tạo được danh mục mẫu', 'error');
    } finally {
      setCatBusy(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setCatBusy(true);
    try {
      const payload = {
        name: catName.trim(),
        parent_id: catParentId ? Number(catParentId) : null,
        direction: catDirection,
        icon: catIcon,
        color: catColor,
        is_hidden: catHidden,
      };
      if (editingCatId) {
        await api.updateCategory(editingCatId, payload);
        notify('Đã cập nhật danh mục');
      } else {
        await api.createCategory(payload);
        notify('Đã tạo danh mục mới');
      }
      resetCatForm();
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi lưu danh mục', 'error');
    } finally {
      setCatBusy(false);
    }
  };

  const handleMoveSibling = async (siblings: CategoryRecord[], index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= siblings.length) return;
    const reordered = [...siblings];
    const [item] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, item);
    try {
      await api.reorderCategories(reordered.map((c, idx) => ({ id: c.id, sort_order: (idx + 1) * 10 })));
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không sắp xếp được thứ tự', 'error');
    }
  };

  const handleToggleHidden = async (cat: CategoryRecord) => {
    try {
      await api.updateCategory(cat.id, { is_hidden: !cat.is_hidden });
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái ẩn', 'error');
    }
  };

  const handleDeleteCategory = async (cat: CategoryRecord) => {
    try {
      await api.deleteCategory(cat.id);
      notify(`Đã xóa danh mục "${cat.name}"`);
      if (editingCatId === cat.id) resetCatForm();
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không xóa được danh mục', 'error');
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleKeyword.trim() || !ruleCatId) return;
    setRuleBusy(true);
    try {
      await api.createCategoryRule({
        keyword: ruleKeyword.trim(),
        category_id: Number(ruleCatId),
        direction: ruleDir,
        match_mode: ruleMode,
      });
      setRuleKeyword('');
      notify('Đã thêm quy tắc phân loại tự động');
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tạo được quy tắc', 'error');
    } finally {
      setRuleBusy(false);
    }
  };

  const handleApplyRules = async () => {
    setApplyingRules(true);
    try {
      const res = await api.applyCategoryRules();
      notify(`Đã quét ${res.data.scanned} GD chưa phân loại, tự gắn danh mục cho ${res.data.updated} GD`);
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không áp dụng được quy tắc', 'error');
    } finally {
      setApplyingRules(false);
    }
  };

  const handleSaveTotalBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setBudgetBusy(true);
    try {
      const raw = Number(totalBudgetInput);
      const amount = Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
      const res = await api.upsertCategoryBudget({ month_key: budgetMonth, category_id: null, amount });
      setBudgetSummary(res.data);
      notify(amount > 0 ? 'Đã lưu tổng ngân sách tháng' : 'Đã gỡ tổng ngân sách tháng');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không lưu được ngân sách', 'error');
    } finally {
      setBudgetBusy(false);
    }
  };

  const handleSaveCatBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catBudgetId) return;
    setBudgetBusy(true);
    try {
      const raw = Number(catBudgetInput);
      const amount = Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
      const res = await api.upsertCategoryBudget({ month_key: budgetMonth, category_id: Number(catBudgetId), amount });
      setBudgetSummary(res.data);
      setCatBudgetInput('');
      notify(amount > 0 ? 'Đã lưu hạn mức danh mục' : 'Đã gỡ hạn mức danh mục');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không lưu được hạn mức danh mục', 'error');
    } finally {
      setBudgetBusy(false);
    }
  };

  const handleImportCategoriesFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      notify('File danh mục vượt quá 2 MB', 'error');
      return;
    }
    if (
      importMode === 'replace' &&
      !window.confirm('Thay thế toàn bộ danh mục, quy tắc và ngân sách hiện có? Các giao dịch cũ sẽ tạm bỏ gắn danh mục.')
    ) {
      return;
    }
    const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type.includes('csv');
    setImporting(true);
    try {
      const content = await file.text();
      const res = await api.importCategories({
        format: isCsv ? 'csv' : 'json',
        content,
        mode: importMode,
        include_rules: importIncludeRules,
        include_budgets: importIncludeBudgets,
      });
      const d = res.data;
      notify(
        `Đã nhập: +${d.categories_created} danh mục mới, cập nhật ${d.categories_updated}, +${d.rules_created} quy tắc, ${d.budgets_upserted} ngân sách`,
      );
      setImportOpen(false);
      await loadCore();
      if (tab === 'budgets') await loadBudgets();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Nhập danh mục thất bại', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="panel" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, display: 'flex', alignItems: 'center', gap: 8 }}>
              <FolderTree size={18} />
              <span>Danh mục, Quy tắc &amp; Ngân sách</span>
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
              Phân cấp nhóm thu chi, tự động gắn danh mục theo từ khóa và theo dõi hạn mức chi tiêu theo tháng.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {categories.length === 0 && !loading && (
              <button type="button" className="btn btn-primary btn-sm" disabled={catBusy} onClick={() => void handleSeedDefaults()}>
                <Sparkles size={14} />
                <span>Khởi tạo mẫu</span>
              </button>
            )}
            <a
              href={api.exportCategoriesUrl('json')}
              className="btn btn-secondary btn-sm"
              title="Xuất đầy đủ danh mục, quy tắc & ngân sách (.json)"
            >
              <Download size={13} />
              <span>JSON</span>
            </a>
            <a
              href={api.exportCategoriesUrl('csv')}
              className="btn btn-secondary btn-sm"
              title="Xuất danh sách danh mục mở bằng Excel / Google Sheets (.csv)"
            >
              <Download size={13} />
              <span>CSV</span>
            </a>
            <button
              type="button"
              className={`btn btn-sm ${importOpen ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setImportOpen((v) => !v)}
            >
              <Upload size={13} />
              <span>Nhập</span>
            </button>
          </div>
        </div>

        {importOpen && (
          <div
            style={{
              marginTop: 12,
              padding: 12,
              borderRadius: 10,
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Nhập danh mục từ file JSON / CSV</strong>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Cũng được tự động sao lưu đầy đủ trong <em>Cài đặt → Sao lưu &amp; Khôi phục</em>.
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span>Chế độ:</span>
                <select
                  className="select"
                  style={{ padding: '4px 8px', fontSize: 12.5 }}
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value === 'replace' ? 'replace' : 'merge')}
                >
                  <option value="merge">Gộp (giữ dữ liệu cũ, chống trùng)</option>
                  <option value="replace">Thay thế toàn bộ</option>
                </select>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input type="checkbox" checked={importIncludeRules} onChange={(e) => setImportIncludeRules(e.target.checked)} />
                <span>Kèm quy tắc (JSON)</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                <input type="checkbox" checked={importIncludeBudgets} onChange={(e) => setImportIncludeBudgets(e.target.checked)} />
                <span>Kèm ngân sách (JSON)</span>
              </label>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                ref={importFileRef}
                type="file"
                accept=".json,.csv,application/json,text/csv"
                style={{ display: 'none' }}
                onChange={(e) => void handleImportCategoriesFile(e)}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={importing}
                onClick={() => importFileRef.current?.click()}
              >
                <Upload size={13} />
                <span>{importing ? 'Đang nhập...' : 'Chọn file .json hoặc .csv'}</span>
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setImportOpen(false)}>
                Đóng
              </button>
            </div>
          </div>
        )}

        <div className="finance-hub-tabs" style={{ marginTop: 14 }} role="tablist" aria-label="Quản lý danh mục">
          <button type="button" role="tab" aria-selected={tab === 'categories'} className={tab === 'categories' ? 'is-active' : ''} onClick={() => setTab('categories')}>
            <FolderTree size={14} />
            <span>Danh mục ({categories.length})</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'rules'} className={tab === 'rules' ? 'is-active' : ''} onClick={() => setTab('rules')}>
            <Wand2 size={14} />
            <span>Quy tắc ({rules.length})</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'budgets'} className={tab === 'budgets' ? 'is-active' : ''} onClick={() => setTab('budgets')}>
            <Wallet size={14} />
            <span>Ngân sách</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'report'} className={tab === 'report' ? 'is-active' : ''} onClick={() => setTab('report')}>
            <BarChart3 size={14} />
            <span>Báo cáo</span>
          </button>
        </div>
      </div>

      {tab === 'categories' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <form className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }} onSubmit={(e) => void handleSaveCategory(e)}>
            <div style={{ fontWeight: 600, fontSize: 13.5 }}>
              {editingCatId ? 'Sửa danh mục' : 'Tạo nhóm hoặc danh mục con'}
            </div>
            <div className="form-grid">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ color: 'var(--text-muted)' }}>Tên danh mục</span>
                <input className="input" placeholder="VD: Ăn uống, Chợ & siêu thị..." value={catName} onChange={(e) => setCatName(e.target.value)} required />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ color: 'var(--text-muted)' }}>Nhóm cha</span>
                <select
                  className="select"
                  value={catParentId}
                  disabled={editingCatId != null && (childrenByParent.get(editingCatId)?.length || 0) > 0}
                  onChange={(e) => setCatParentId(e.target.value)}
                >
                  <option value="">— Là nhóm cha (cấp 1) —</option>
                  {parents.filter((p) => p.id !== editingCatId).map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ color: 'var(--text-muted)' }}>Loại dòng tiền</span>
                <select className="select" value={catDirection} onChange={(e) => setCatDirection(e.target.value as CategoryDirection)}>
                  <option value="debit">Chi tiêu (Tiền ra)</option>
                  <option value="credit">Thu nhập (Tiền vào)</option>
                  <option value="both">Cả hai chiều</option>
                </select>
              </label>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Màu:</span>
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Chọn màu ${c}`}
                    onClick={() => setCatColor(c)}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      border: catColor === c ? '2px solid var(--ink-primary, #0f172a)' : '1px solid rgba(148,163,184,0.4)',
                      background: c,
                      cursor: 'pointer',
                    }}
                  />
                ))}
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 8, fontSize: 12, cursor: 'pointer' }}>
                  <input type="checkbox" checked={catHidden} onChange={(e) => setCatHidden(e.target.checked)} />
                  <span>Ẩn khi chọn danh mục mới</span>
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {editingCatId && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={resetCatForm}>
                    <X size={14} /> Hủy
                  </button>
                )}
                <button type="submit" className="btn btn-primary btn-sm" disabled={catBusy}>
                  {editingCatId ? <Check size={14} /> : <Plus size={14} />}
                  <span>{editingCatId ? 'Lưu thay đổi' : 'Thêm danh mục'}</span>
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Biểu tượng (Icon):{' '}
                <strong style={{ color: 'var(--ink-primary)' }}>
                  {CATEGORY_ICON_OPTIONS.find((opt) => opt.id === catIcon)?.label || 'Nhãn chung'}
                </strong>
              </span>
              <div
                role="radiogroup"
                aria-label="Chọn biểu tượng danh mục"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(36px, 1fr))',
                  gap: 6,
                }}
              >
                {CATEGORY_ICON_OPTIONS.map((opt) => {
                  const active = catIcon === opt.id;
                  const OptIcon = opt.Icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={opt.label}
                      title={opt.label}
                      onClick={() => setCatIcon(opt.id)}
                      style={{
                        height: 36,
                        borderRadius: 9,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        border: active ? `2px solid ${catColor}` : '1px solid var(--border, rgba(148,163,184,0.35))',
                        background: active ? `${catColor}1f` : 'var(--bg-subtle, rgba(148,163,184,0.06))',
                        color: active ? catColor : 'var(--ink-secondary, #475569)',
                        transition: 'border-color 0.12s, background 0.12s',
                      }}
                    >
                      <OptIcon size={16} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          </form>

          {parents.map((parent, pIdx) => {
            const kids = childrenByParent.get(parent.id) || [];
            return (
              <div key={parent.id} className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 8,
                        background: `${parent.color}1f`,
                        border: `1px solid ${parent.color}40`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <CategoryIcon name={parent.icon} categoryName={parent.name} size={15} color={parent.color} />
                    </span>
                    <strong style={{ fontSize: 14 }}>{parent.name}</strong>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {parent.direction === 'credit' ? 'Thu' : parent.direction === 'both' ? 'Thu/Chi' : 'Chi'} · {parent.tx_count || 0} GD
                    </span>
                    {parent.is_hidden && <span style={{ fontSize: 11, color: '#ea580c' }}>(Đang ẩn)</span>}
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={pIdx === 0} title="Lên" onClick={() => void handleMoveSibling(parents, pIdx, -1)}><ArrowUp size={13} /></button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={pIdx === parents.length - 1} title="Xuống" onClick={() => void handleMoveSibling(parents, pIdx, 1)}><ArrowDown size={13} /></button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="Sửa"
                      onClick={() => {
                        setEditingCatId(parent.id);
                        setCatName(parent.name);
                        setCatParentId('');
                        setCatDirection(parent.direction);
                        setCatColor(parent.color);
                        setCatIcon(resolveCategoryIconId(parent.icon, parent.name));
                        setCatHidden(parent.is_hidden);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" title="Ẩn/hiện" onClick={() => void handleToggleHidden(parent)}>
                      {parent.is_hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" title="Xóa" onClick={() => void handleDeleteCategory(parent)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                {kids.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 14, borderLeft: `2px solid ${parent.color}40` }}>
                    {kids.map((ch, cIdx) => (
                      <div key={ch.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '6px 8px', borderRadius: 8, background: 'var(--bg-subtle, rgba(148,163,184,0.08))' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: 7,
                              background: `${ch.color}1a`,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <CategoryIcon name={ch.icon} categoryName={ch.name} size={13} color={ch.color} />
                          </span>
                          <span style={{ fontSize: 13 }}>{ch.name}</span>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{ch.tx_count || 0} GD</span>
                          {ch.is_hidden && <span style={{ fontSize: 11, color: '#ea580c' }}>(Ẩn)</span>}
                        </div>
                        <div style={{ display: 'flex', gap: 2 }}>
                          <button type="button" className="btn btn-ghost btn-sm" title="Lên" aria-label="Di chuyển lên" disabled={cIdx === 0} onClick={() => void handleMoveSibling(kids, cIdx, -1)}><ArrowUp size={12} /></button>
                          <button type="button" className="btn btn-ghost btn-sm" title="Xuống" aria-label="Di chuyển xuống" disabled={cIdx === kids.length - 1} onClick={() => void handleMoveSibling(kids, cIdx, 1)}><ArrowDown size={12} /></button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            title="Sửa"
                            aria-label="Sửa danh mục"
                            onClick={() => {
                              setEditingCatId(ch.id);
                              setCatName(ch.name);
                              setCatParentId(String(parent.id));
                              setCatDirection(ch.direction);
                              setCatColor(ch.color);
                              setCatIcon(resolveCategoryIconId(ch.icon, ch.name));
                              setCatHidden(ch.is_hidden);
                            }}
                          >
                            <Pencil size={12} />
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" title="Ẩn/hiện" aria-label={ch.is_hidden ? 'Hiện danh mục' : 'Ẩn danh mục'} onClick={() => void handleToggleHidden(ch)}>
                            {ch.is_hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" title="Xóa" aria-label="Xóa danh mục" onClick={() => void handleDeleteCategory(ch)}>
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'rules' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <form className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }} onSubmit={(e) => void handleCreateRule(e)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 13.5 }}>Thêm quy tắc phân loại tự động</strong>
              <button type="button" className="btn btn-secondary btn-sm" disabled={applyingRules || rules.length === 0} onClick={() => void handleApplyRules()}>
                <Wand2 size={13} />
                <span>{applyingRules ? 'Đang áp dụng...' : 'Áp dụng cho GD chưa phân loại'}</span>
              </button>
            </div>
            <div className="form-grid">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ color: 'var(--text-muted)' }}>Cụm từ khớp</span>
                <input className="input" placeholder="VD: Highlands, Grab, Shopee..." value={ruleKeyword} onChange={(e) => setRuleKeyword(e.target.value)} required />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ color: 'var(--text-muted)' }}>Chế độ</span>
                <select className="select" value={ruleMode} onChange={(e) => setRuleMode(e.target.value as CategoryRuleMatchMode)}>
                  <option value="priority">Quy tắc ưu tiên</option>
                  <option value="fallback">Dự phòng</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ color: 'var(--text-muted)' }}>Chiều giao dịch</span>
                <select className="select" value={ruleDir} onChange={(e) => setRuleDir(e.target.value as CategoryDirection)}>
                  <option value="both">Cả hai</option>
                  <option value="debit">Tiền ra</option>
                  <option value="credit">Tiền vào</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                <span style={{ color: 'var(--text-muted)' }}>Danh mục đích</span>
                <select className="select" value={ruleCatId} onChange={(e) => setRuleCatId(e.target.value)} required>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parent_id ? `↳ ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary btn-sm" disabled={ruleBusy || !ruleCatId}>
                <Plus size={14} /> Lưu quy tắc
              </button>
            </div>
          </form>

          <div className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rules.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Chưa có quy tắc nào. Hãy tạo từ khóa để tự động gắn danh mục khi có giao dịch mới.</div>
            ) : (
              rules.map((r) => (
                <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 8, background: 'var(--bg-subtle, rgba(148,163,184,0.08))' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontWeight: 600, fontSize: 12.5 }}>"{r.keyword}"</span>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>→</span>
                    <span style={{ fontSize: 12.5, color: r.category_color || 'inherit', fontWeight: 600 }}>{r.category_name}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>({r.match_mode === 'priority' ? 'Ưu tiên' : 'Dự phòng'} · {r.direction === 'debit' ? 'Chi' : r.direction === 'credit' ? 'Thu' : 'Thu/Chi'})</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    title="Xóa quy tắc"
                    aria-label="Xóa quy tắc"
                    onClick={() =>
                      void api
                        .deleteCategoryRule(r.id)
                        .then(() => {
                          notify('Đã xóa quy tắc');
                          return loadCore();
                        })
                        .catch((err) => notify(err instanceof Error ? err.message : 'Không xóa được quy tắc', 'error'))
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'budgets' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <span style={{ color: 'var(--text-muted)' }}>Tháng áp dụng</span>
                <input className="input" type="month" value={budgetMonth} onChange={(e) => setBudgetMonth(e.target.value)} />
              </label>
            </div>
            {budgetSummary && (
              <div className="form-grid">
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-subtle, rgba(148,163,184,0.08))' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Đã đặt</div>
                  <div className="mono" style={{ fontSize: 15, fontWeight: 700 }}>{budgetSummary.total_budget != null ? formatVND(budgetSummary.total_budget) : '—'}</div>
                </div>
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-subtle, rgba(148,163,184,0.08))' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Đã chi</div>
                  <div className="mono" style={{ fontSize: 15, fontWeight: 700 }}>{formatVND(budgetSummary.total_spent)}</div>
                </div>
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-subtle, rgba(148,163,184,0.08))' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Còn lại</div>
                  <div className="mono" style={{ fontSize: 15, fontWeight: 700 }}>{budgetSummary.remaining_amount != null ? formatVND(budgetSummary.remaining_amount) : '—'}</div>
                </div>
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-subtle, rgba(148,163,184,0.08))' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Vượt hạn mức</div>
                  <div className="mono" style={{ fontSize: 15, fontWeight: 700, color: (budgetSummary.over_amount || 0) > 0 ? '#dc2626' : undefined }}>
                    {budgetSummary.over_amount != null ? formatVND(budgetSummary.over_amount) : '—'}
                  </div>
                </div>
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-subtle, rgba(148,163,184,0.08))' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Còn lại trong tháng</div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{budgetSummary.days_remaining} ngày</div>
                </div>
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-subtle, rgba(148,163,184,0.08))' }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Có thể dùng mỗi ngày</div>
                  <div className="mono" style={{ fontSize: 15, fontWeight: 700 }}>
                    {budgetSummary.daily_allowance != null ? formatVND(budgetSummary.daily_allowance) : '—'}
                  </div>
                </div>
              </div>
            )}
            <form style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={(e) => void handleSaveTotalBudget(e)}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, flex: 1, minWidth: 180 }}>
                <span style={{ color: 'var(--text-muted)' }}>Thiết lập tổng ngân sách tháng (VNĐ, nhập 0 để gỡ)</span>
                <input className="input mono" type="number" min="0" step="100000" value={totalBudgetInput} onChange={(e) => setTotalBudgetInput(e.target.value)} />
              </label>
              <button type="submit" className="btn btn-primary btn-sm" disabled={budgetBusy}>Lưu tổng ngân sách</button>
            </form>
          </div>

          <form className="panel" style={{ padding: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={(e) => void handleSaveCatBudget(e)}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, flex: 1, minWidth: 160 }}>
              <span style={{ color: 'var(--text-muted)' }}>Danh mục chi</span>
              <select
                className="select"
                value={catBudgetId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setCatBudgetId(nextId);
                  const existing = budgetSummary?.items.find((it) => String(it.category_id) === nextId);
                  setCatBudgetInput(existing && existing.budget_amount > 0 ? String(existing.budget_amount) : '');
                }}
              >
                {categories.filter((c) => c.direction !== 'credit').map((c) => (
                  <option key={c.id} value={c.id}>{c.parent_id ? `↳ ${c.name}` : c.name}</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, flex: 1, minWidth: 160 }}>
              <span style={{ color: 'var(--text-muted)' }}>Hạn mức tháng (VNĐ)</span>
              <input className="input mono" type="number" min="0" step="50000" value={catBudgetInput} onChange={(e) => setCatBudgetInput(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-secondary btn-sm" disabled={budgetBusy || !catBudgetId}>Lưu hạn mức</button>
          </form>

          <div className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 13.5 }}>Theo danh mục</strong>
            {!budgetSummary || budgetSummary.items.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Tháng này chưa có chi tiêu hoặc hạn mức theo danh mục.</div>
            ) : (
              budgetSummary.items.map((it) => {
                const pct = it.budget_amount > 0 ? Math.min(100, it.usage_pct) : 0;
                const over = it.over_amount > 0;
                return (
                  <div key={it.category_id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, gap: 8 }}>
                      <span>
                        <strong style={{ color: it.color }}>{it.category_name}</strong>
                        {it.parent_name ? <span style={{ color: 'var(--text-muted)' }}> ({it.parent_name})</span> : null}
                      </span>
                      <span className="mono">
                        {formatVND(it.spent_amount)}
                        {it.budget_amount > 0 ? ` / ${formatVND(it.budget_amount)} (${it.usage_pct}%)` : ''}
                      </span>
                    </div>
                    {it.budget_amount > 0 && (
                      <div style={{ height: 6, borderRadius: 99, background: 'rgba(148,163,184,0.2)', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${pct}%`, background: over ? '#dc2626' : it.color }} />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === 'report' && (
        <CategoryReportCard refreshTrigger={refreshTrigger} />
      )}
    </div>
  );
}
