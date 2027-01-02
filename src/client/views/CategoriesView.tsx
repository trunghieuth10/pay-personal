import { CategoryReportCard } from '../components/CategoryReportCard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  Download,
  Eye,
  EyeOff,
  FolderPlus,
  FolderTree,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
  Wand2,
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
type DirectionFilter = 'all' | CategoryDirection;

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

function directionLabel(dir: CategoryDirection): string {
  if (dir === 'credit') return 'Thu nhập';
  if (dir === 'both') return 'Thu / Chi';
  return 'Chi tiêu';
}

function directionBadgeStyle(dir: CategoryDirection): React.CSSProperties {
  if (dir === 'credit') {
    return {
      background: 'rgba(22, 163, 74, 0.12)',
      color: '#15803d',
      border: '1px solid rgba(22, 163, 74, 0.25)',
    };
  }
  if (dir === 'both') {
    return {
      background: 'rgba(37, 99, 235, 0.12)',
      color: '#1d4ed8',
      border: '1px solid rgba(37, 99, 235, 0.25)',
    };
  }
  return {
    background: 'rgba(234, 88, 12, 0.12)',
    color: '#c2410c',
    border: '1px solid rgba(234, 88, 12, 0.25)',
  };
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

  // Filter / Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [dirFilter, setDirFilter] = useState<DirectionFilter>('all');
  const [showHidden, setShowHidden] = useState(true);

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [catLevel, setCatLevel] = useState<'parent' | 'child'>('parent');
  const [catName, setCatName] = useState('');
  const [catParentId, setCatParentId] = useState('');
  const [catDirection, setCatDirection] = useState<CategoryDirection>('debit');
  const [catColor, setCatColor] = useState('#16a34a');
  const [catIcon, setCatIcon] = useState('tag');
  const [catHidden, setCatHidden] = useState(false);
  const [catBusy, setCatBusy] = useState(false);
  const catNameInputRef = useRef<HTMLInputElement | null>(null);

  // Rule modal state
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null);
  const [ruleKeyword, setRuleKeyword] = useState('');
  const [ruleCatId, setRuleCatId] = useState('');
  const [ruleMode, setRuleMode] = useState<CategoryRuleMatchMode>('priority');
  const [ruleDir, setRuleDir] = useState<CategoryDirection>('both');
  const [ruleBusy, setRuleBusy] = useState(false);
  const [applyingRules, setApplyingRules] = useState(false);

  // Budget form state
  const [totalBudgetInput, setTotalBudgetInput] = useState('');
  const [catBudgetId, setCatBudgetId] = useState('');
  useEffect(() => {
    if (catBudgetId && !categories.some((c) => String(c.id) === catBudgetId)) {
      setCatBudgetId('');
    }
  }, [categories, catBudgetId]);
  const [catBudgetInput, setCatBudgetInput] = useState('');
  const [budgetBusy, setBudgetBusy] = useState(false);

  // Import modal state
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

  // Close active modal on Escape
  useEffect(() => {
    if (!catModalOpen && !ruleModalOpen && !importOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (catModalOpen && !catBusy) setCatModalOpen(false);
      else if (ruleModalOpen && !ruleBusy) setRuleModalOpen(false);
      else if (importOpen && !importing) setImportOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [catModalOpen, catBusy, ruleModalOpen, ruleBusy, importOpen, importing]);

  // Auto-focus category name input when popup opens
  useEffect(() => {
    if (catModalOpen) {
      const t = window.setTimeout(() => catNameInputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [catModalOpen]);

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

  const hiddenCount = useMemo(() => categories.filter((c) => c.is_hidden).length, [categories]);
  const totalChildrenCount = useMemo(() => categories.filter((c) => c.parent_id !== null).length, [categories]);

  const filteredTree = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return parents
      .map((parent) => {
        const allKids = childrenByParent.get(parent.id) || [];
        const visibleKids = allKids.filter((ch) => {
          if (!showHidden && ch.is_hidden) return false;
          if (dirFilter !== 'all' && ch.direction !== dirFilter) return false;
          if (q && !ch.name.toLowerCase().includes(q) && !parent.name.toLowerCase().includes(q)) return false;
          return true;
        });

        const parentMatchesHidden = showHidden || !parent.is_hidden;
        const parentMatchesDir = dirFilter === 'all' || parent.direction === dirFilter;
        const parentMatchesQuery = !q || parent.name.toLowerCase().includes(q);
        const parentDirectlyMatches = parentMatchesHidden && parentMatchesDir && parentMatchesQuery;

        if (!parentDirectlyMatches && visibleKids.length === 0) return null;
        return {
          parent,
          kids: visibleKids,
          totalKids: allKids.length,
        };
      })
      .filter((item): item is { parent: CategoryRecord; kids: CategoryRecord[]; totalKids: number } => item !== null);
  }, [parents, childrenByParent, searchQuery, dirFilter, showHidden]);

  const editingCatHasChildren = editingCatId != null && (childrenByParent.get(editingCatId)?.length || 0) > 0;
  const selectedParentObj = useMemo(
    () => (catParentId ? parents.find((p) => String(p.id) === catParentId) || null : null),
    [parents, catParentId],
  );

  // Open popups
  const openCreateCategoryModal = (presetParent?: CategoryRecord) => {
    setEditingCatId(null);
    setCatName('');
    if (presetParent) {
      setCatLevel('child');
      setCatParentId(String(presetParent.id));
      setCatDirection(presetParent.direction);
      setCatColor(presetParent.color || '#16a34a');
      setCatIcon('tag');
    } else {
      setCatLevel('parent');
      setCatParentId('');
      setCatDirection(dirFilter !== 'all' ? dirFilter : 'debit');
      setCatColor('#16a34a');
      setCatIcon('folder');
    }
    setCatHidden(false);
    setCatModalOpen(true);
  };

  const openEditCategoryModal = (cat: CategoryRecord) => {
    setEditingCatId(cat.id);
    setCatName(cat.name);
    if (cat.parent_id !== null) {
      setCatLevel('child');
      setCatParentId(String(cat.parent_id));
    } else {
      setCatLevel('parent');
      setCatParentId('');
    }
    setCatDirection(cat.direction);
    setCatColor(cat.color || '#16a34a');
    setCatIcon(resolveCategoryIconId(cat.icon, cat.name));
    setCatHidden(cat.is_hidden);
    setCatModalOpen(true);
  };

  const openCreateRuleModal = () => {
    setEditingRuleId(null);
    setRuleKeyword('');
    const firstChild = categories.find((c) => c.parent_id !== null) || categories[0];
    setRuleCatId(firstChild ? String(firstChild.id) : '');
    setRuleMode('priority');
    setRuleDir('both');
    setRuleModalOpen(true);
  };

  const openEditRuleModal = (r: CategoryRuleRecord) => {
    setEditingRuleId(r.id);
    setRuleKeyword(r.keyword);
    setRuleCatId(String(r.category_id));
    setRuleMode(r.match_mode);
    setRuleDir(r.direction);
    setRuleModalOpen(true);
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
    const trimmedName = catName.trim();
    if (!trimmedName) {
      notify('Vui lòng nhập tên danh mục', 'error');
      return;
    }
    if (catLevel === 'child' && !catParentId) {
      notify('Vui lòng chọn nhóm cha cho danh mục con', 'error');
      return;
    }
    setCatBusy(true);
    try {
      const payload = {
        name: trimmedName,
        parent_id: catLevel === 'child' && catParentId ? Number(catParentId) : null,
        direction: catDirection,
        icon: catIcon,
        color: catColor,
        is_hidden: catHidden,
      };
      if (editingCatId) {
        await api.updateCategory(editingCatId, payload);
        notify(`Đã cập nhật danh mục "${trimmedName}"`);
      } else {
        await api.createCategory(payload);
        notify(`Đã thêm danh mục "${trimmedName}"`);
      }
      setCatModalOpen(false);
      setEditingCatId(null);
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
      notify(cat.is_hidden ? `Đã hiện danh mục "${cat.name}"` : `Đã ẩn danh mục "${cat.name}"`);
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái ẩn', 'error');
    }
  };

  const handleDeleteCategory = async (cat: CategoryRecord) => {
    const childCount = childrenByParent.get(cat.id)?.length || 0;
    const txCount = cat.tx_count || 0;
    const extraParts: string[] = [];
    if (childCount > 0) extraParts.push(`${childCount} danh mục con sẽ tách thành nhóm cấp 1`);
    if (txCount > 0) extraParts.push(`${txCount} giao dịch đang gắn sẽ trở thành chưa phân loại`);
    const confirmMsg =
      extraParts.length > 0
        ? `Xóa danh mục "${cat.name}"?\nLưu ý: ${extraParts.join('; ')}.`
        : `Xóa danh mục "${cat.name}"?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      await api.deleteCategory(cat.id);
      notify(`Đã xóa danh mục "${cat.name}"`);
      if (editingCatId === cat.id) {
        setCatModalOpen(false);
        setEditingCatId(null);
      }
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không xóa được danh mục', 'error');
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleKeyword.trim() || !ruleCatId) {
      notify('Vui lòng nhập từ khóa và chọn danh mục đích', 'error');
      return;
    }
    setRuleBusy(true);
    try {
      const payload = {
        keyword: ruleKeyword.trim(),
        category_id: Number(ruleCatId),
        direction: ruleDir,
        match_mode: ruleMode,
      };
      if (editingRuleId) {
        await api.updateCategoryRule(editingRuleId, payload);
        notify('Đã cập nhật quy tắc phân loại');
      } else {
        await api.createCategoryRule(payload);
        notify('Đã thêm quy tắc phân loại tự động');
      }
      setRuleModalOpen(false);
      setEditingRuleId(null);
      setRuleKeyword('');
      await loadCore();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không lưu được quy tắc', 'error');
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

  const availableParentsForEdit = useMemo(
    () => parents.filter((p) => p.id !== editingCatId),
    [parents, editingCatId],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header & Tabs */}
      <div className="panel" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, display: 'flex', alignItems: 'center', gap: 8 }}>
              <FolderTree size={18} />
              <span>Danh mục, Quy tắc &amp; Ngân sách</span>
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
              Phân cấp nhóm thu chi 2 cấp, tự động gắn danh mục theo từ khóa và theo dõi hạn mức theo tháng.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {tab === 'categories' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openCreateCategoryModal()}
              >
                <Plus size={14} />
                <span>Thêm danh mục</span>
              </button>
            )}
            {tab === 'rules' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={categories.length === 0}
                onClick={openCreateRuleModal}
              >
                <Plus size={14} />
                <span>Thêm quy tắc</span>
              </button>
            )}
            {categories.length === 0 && !loading && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={catBusy} onClick={() => void handleSeedDefaults()}>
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
              className="btn btn-secondary btn-sm"
              onClick={() => setImportOpen(true)}
            >
              <Upload size={13} />
              <span>Nhập</span>
            </button>
          </div>
        </div>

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

      {/* TAB 1: CATEGORIES */}
      {tab === 'categories' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {categories.length > 0 && (
            <div
              className="panel"
              style={{
                padding: '10px 14px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 220px', minWidth: 180, position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)', pointerEvents: 'none' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 30, paddingRight: searchQuery ? 28 : 10, width: '100%' }}
                  placeholder="Tìm nhanh nhóm hoặc danh mục con..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => setSearchQuery('')}
                    style={{
                      position: 'absolute',
                      right: 6,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      padding: 4,
                      display: 'inline-flex',
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {(
                  [
                    ['all', 'Tất cả'],
                    ['debit', 'Chi tiêu'],
                    ['credit', 'Thu nhập'],
                    ['both', 'Thu/Chi'],
                  ] as Array<[DirectionFilter, string]>
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`btn btn-sm ${dirFilter === val ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setDirFilter(val)}
                  >
                    {label}
                  </button>
                ))}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    className={`btn btn-sm ${showHidden ? 'btn-secondary' : 'btn-ghost'}`}
                    onClick={() => setShowHidden((v) => !v)}
                    title="Ẩn/hiện các danh mục đang bị ẩn trong danh sách quản lý"
                  >
                    {showHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>Mục ẩn ({hiddenCount})</span>
                  </button>
                )}
              </div>

              <div style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                {parents.length} nhóm cha · {totalChildrenCount} mục con
              </div>
            </div>
          )}

          {categories.length === 0 && !loading && (
            <div
              className="panel"
              style={{
                padding: 28,
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <FolderTree size={32} style={{ color: 'var(--text-muted)', opacity: 0.7 }} />
              <div style={{ fontWeight: 600, fontSize: 14.5 }}>Chưa có danh mục thu chi nào</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', maxWidth: 420 }}>
                Bắt đầu nhanh bằng bộ danh mục mẫu (Ăn uống, Hóa đơn, Thu nhập...) hoặc tự tạo nhóm danh mục riêng của bạn.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => openCreateCategoryModal()}>
                  <Plus size={14} />
                  <span>Thêm danh mục đầu tiên</span>
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={catBusy} onClick={() => void handleSeedDefaults()}>
                  <Sparkles size={14} />
                  <span>Khởi tạo bộ danh mục mẫu</span>
                </button>
              </div>
            </div>
          )}

          {categories.length > 0 && filteredTree.length === 0 && (
            <div className="panel" style={{ padding: 20, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
              Không tìm thấy danh mục nào khớp với bộ lọc hiện tại.
            </div>
          )}

          {filteredTree.map(({ parent, kids }) => {
            const pIdx = parents.findIndex((p) => p.id === parent.id);
            const allKidsOfParent = childrenByParent.get(parent.id) || [];
            return (
              <div
                key={parent.id}
                className="panel"
                style={{
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  opacity: parent.is_hidden ? 0.72 : 1,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 9,
                        background: `${parent.color}1f`,
                        border: `1px solid ${parent.color}40`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <CategoryIcon name={parent.icon} categoryName={parent.name} size={16} color={parent.color} />
                    </span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14.5 }}>{parent.name}</strong>
                        <span
                          style={{
                            ...directionBadgeStyle(parent.direction),
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '1px 7px',
                            borderRadius: 99,
                          }}
                        >
                          {directionLabel(parent.direction)}
                        </span>
                        {parent.is_hidden && (
                          <span style={{ fontSize: 11, color: '#ea580c', fontWeight: 500 }}>(Đang ẩn)</span>
                        )}
                      </div>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {allKidsOfParent.length} danh mục con · {parent.tx_count || 0} giao dịch
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      title={`Thêm danh mục con vào "${parent.name}"`}
                      onClick={() => openCreateCategoryModal(parent)}
                    >
                      <FolderPlus size={13} />
                      <span>Thêm con</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={pIdx <= 0}
                      title="Di chuyển lên"
                      aria-label="Di chuyển nhóm lên"
                      onClick={() => void handleMoveSibling(parents, pIdx, -1)}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={pIdx < 0 || pIdx >= parents.length - 1}
                      title="Di chuyển xuống"
                      aria-label="Di chuyển nhóm xuống"
                      onClick={() => void handleMoveSibling(parents, pIdx, 1)}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="Sửa nhóm danh mục"
                      aria-label={`Sửa ${parent.name}`}
                      onClick={() => openEditCategoryModal(parent)}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title={parent.is_hidden ? 'Hiện lại danh mục' : 'Ẩn danh mục'}
                      aria-label={parent.is_hidden ? `Hiện ${parent.name}` : `Ẩn ${parent.name}`}
                      onClick={() => void handleToggleHidden(parent)}
                    >
                      {parent.is_hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="Xóa nhóm danh mục"
                      aria-label={`Xóa ${parent.name}`}
                      onClick={() => void handleDeleteCategory(parent)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {kids.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 14, borderLeft: `2px solid ${parent.color}40` }}>
                    {kids.map((ch) => {
                      const cIdx = allKidsOfParent.findIndex((item) => item.id === ch.id);
                      return (
                        <div
                          key={ch.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                            padding: '7px 10px',
                            borderRadius: 9,
                            background: 'var(--bg-subtle, rgba(148,163,184,0.08))',
                            opacity: ch.is_hidden ? 0.68 : 1,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <span
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: 7,
                                background: `${ch.color}1a`,
                                border: `1px solid ${ch.color}33`,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              <CategoryIcon name={ch.icon} categoryName={ch.name} size={14} color={ch.color} />
                            </span>
                            <span style={{ fontSize: 13.5, fontWeight: 500 }}>{ch.name}</span>
                            {ch.direction !== parent.direction && (
                              <span
                                style={{
                                  ...directionBadgeStyle(ch.direction),
                                  fontSize: 10.5,
                                  padding: '1px 6px',
                                  borderRadius: 99,
                                }}
                              >
                                {directionLabel(ch.direction)}
                              </span>
                            )}
                            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{ch.tx_count || 0} GD</span>
                            {ch.is_hidden && <span style={{ fontSize: 11, color: '#ea580c' }}>(Ẩn)</span>}
                          </div>
                          <div style={{ display: 'flex', gap: 2 }}>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="Di chuyển lên"
                              aria-label="Di chuyển lên"
                              disabled={cIdx <= 0}
                              onClick={() => void handleMoveSibling(allKidsOfParent, cIdx, -1)}
                            >
                              <ArrowUp size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="Di chuyển xuống"
                              aria-label="Di chuyển xuống"
                              disabled={cIdx < 0 || cIdx >= allKidsOfParent.length - 1}
                              onClick={() => void handleMoveSibling(allKidsOfParent, cIdx, 1)}
                            >
                              <ArrowDown size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="Sửa danh mục"
                              aria-label={`Sửa ${ch.name}`}
                              onClick={() => openEditCategoryModal(ch)}
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title={ch.is_hidden ? 'Hiện danh mục' : 'Ẩn danh mục'}
                              aria-label={ch.is_hidden ? 'Hiện danh mục' : 'Ẩn danh mục'}
                              onClick={() => void handleToggleHidden(ch)}
                            >
                              {ch.is_hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              title="Xóa danh mục"
                              aria-label={`Xóa ${ch.name}`}
                              onClick={() => void handleDeleteCategory(ch)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  !searchQuery &&
                  dirFilter === 'all' && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', paddingLeft: 14, borderLeft: `2px solid ${parent.color}25` }}>
                      Chưa có danh mục con — bấm <strong>Thêm con</strong> để phân loại chi tiết hơn.
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: RULES */}
      {tab === 'rules' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="panel" style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <strong style={{ fontSize: 13.5 }}>Quy tắc tự động phân loại giao dịch</strong>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Khi nội dung chuyển khoản chứa cụm từ khớp, hệ thống tự động gắn danh mục tương ứng.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={applyingRules || rules.length === 0}
                onClick={() => void handleApplyRules()}
              >
                <Wand2 size={13} />
                <span>{applyingRules ? 'Đang áp dụng...' : 'Áp dụng cho GD chưa phân loại'}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={categories.length === 0}
                onClick={openCreateRuleModal}
              >
                <Plus size={14} />
                <span>Thêm quy tắc</span>
              </button>
            </div>
          </div>

          <div className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rules.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center', padding: '12px 0' }}>
                Chưa có quy tắc nào. Bấm <strong>Thêm quy tắc</strong> để tự động gắn danh mục khi có giao dịch mới.
              </div>
            ) : (
              rules.map((r) => (
                <div
                  key={r.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-subtle, rgba(148,163,184,0.08))',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontWeight: 600, fontSize: 12.5 }}>"{r.keyword}"</span>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>→</span>
                    <span style={{ fontSize: 12.5, color: r.category_color || 'inherit', fontWeight: 600 }}>{r.category_name}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      ({r.match_mode === 'priority' ? 'Ưu tiên' : 'Dự phòng'} · {r.direction === 'debit' ? 'Chi' : r.direction === 'credit' ? 'Thu' : 'Thu/Chi'})
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="Sửa quy tắc"
                      aria-label="Sửa quy tắc"
                      onClick={() => openEditRuleModal(r)}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="Xóa quy tắc"
                      aria-label="Xóa quy tắc"
                      onClick={() => {
                        if (!window.confirm(`Xóa quy tắc "${r.keyword}"?`)) return;
                        void api
                          .deleteCategoryRule(r.id)
                          .then(() => {
                            notify('Đã xóa quy tắc');
                            return loadCore();
                          })
                          .catch((err) => notify(err instanceof Error ? err.message : 'Không xóa được quy tắc', 'error'));
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: BUDGETS */}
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

      {/* TAB 4: REPORT */}
      {tab === 'report' && (
        <CategoryReportCard refreshTrigger={refreshTrigger} />
      )}

      {/* POPUP 1: CREATE / EDIT CATEGORY */}
      {catModalOpen &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cat-modal-title"
            onClick={() => !catBusy && setCatModalOpen(false)}
          >
            <div
              className="modal-card"
              style={{ maxWidth: 540, width: '100%' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 id="cat-modal-title" style={{ margin: 0, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                  {editingCatId ? <Pencil size={16} /> : <FolderPlus size={16} />}
                  <span>
                    {editingCatId
                      ? 'Chỉnh sửa danh mục'
                      : catLevel === 'child' && selectedParentObj
                        ? `Thêm mục con trong "${selectedParentObj.name}"`
                        : 'Thêm danh mục mới'}
                  </span>
                </h3>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={catBusy}
                  onClick={() => setCatModalOpen(false)}
                  aria-label="Đóng"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveCategory(e)}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {/* Live preview */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'var(--bg-subtle, rgba(148,163,184,0.08))',
                      border: '1px solid var(--border-subtle, rgba(148,163,184,0.22))',
                    }}
                  >
                    <span
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        background: `${catColor}1f`,
                        border: `1.5px solid ${catColor}55`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <CategoryIcon name={catIcon} categoryName={catName || 'Danh mục'} size={18} color={catColor} />
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {catName.trim() || 'Tên danh mục xem trước'}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                        <span>
                          {catLevel === 'child'
                            ? selectedParentObj
                              ? `Mục con của "${selectedParentObj.name}"`
                              : 'Danh mục con (Cấp 2)'
                            : 'Nhóm cha (Cấp 1)'}
                        </span>
                        <span>·</span>
                        <span>{directionLabel(catDirection)}</span>
                        {catHidden && (
                          <>
                            <span>·</span>
                            <span style={{ color: '#ea580c' }}>Đang ẩn</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Level selector */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>Phân cấp danh mục</span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${catLevel === 'parent' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => {
                          setCatLevel('parent');
                          setCatParentId('');
                        }}
                      >
                        Nhóm cha (Cấp 1)
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${catLevel === 'child' ? 'btn-primary' : 'btn-secondary'}`}
                        disabled={editingCatHasChildren || availableParentsForEdit.length === 0}
                        onClick={() => {
                          setCatLevel('child');
                          if (!catParentId && availableParentsForEdit.length > 0) {
                            const first = availableParentsForEdit[0];
                            setCatParentId(String(first.id));
                            if (!editingCatId) {
                              setCatDirection(first.direction);
                              setCatColor(first.color);
                            }
                          }
                        }}
                      >
                        Danh mục con (Cấp 2)
                      </button>
                    </div>
                    {editingCatHasChildren && (
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        Nhóm này đang có danh mục con nên chỉ có thể giữ ở Cấp 1.
                      </span>
                    )}
                    {!editingCatHasChildren && availableParentsForEdit.length === 0 && (
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        Hãy tạo ít nhất 1 nhóm cha trước khi tạo danh mục con.
                      </span>
                    )}
                  </div>

                  {/* Parent selector when child */}
                  {catLevel === 'child' && (
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Thuộc nhóm cha *</span>
                      <select
                        className="select"
                        value={catParentId}
                        required
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setCatParentId(nextId);
                          if (!editingCatId) {
                            const p = parents.find((item) => String(item.id) === nextId);
                            if (p) {
                              setCatDirection(p.direction);
                              setCatColor(p.color);
                            }
                          }
                        }}
                      >
                        <option value="" disabled>— Chọn nhóm cha —</option>
                        {availableParentsForEdit.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({directionLabel(p.direction)})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {/* Name input */}
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                    <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Tên danh mục *</span>
                    <input
                      ref={catNameInputRef}
                      className="input"
                      placeholder={catLevel === 'parent' ? 'VD: Ăn uống, Hóa đơn, Thu nhập...' : 'VD: Cà phê, Siêu thị, Tiền điện...'}
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                      maxLength={80}
                      required
                    />
                  </label>

                  {/* Direction segmented buttons */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>Loại dòng tiền</span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                      {(
                        [
                          ['debit', 'Chi tiêu (Ra)'],
                          ['credit', 'Thu nhập (Vào)'],
                          ['both', 'Cả hai chiều'],
                        ] as Array<[CategoryDirection, string]>
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          className={`btn btn-sm ${catDirection === val ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setCatDirection(val)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Color picker */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>Màu nhận diện</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      {COLOR_PRESETS.map((c) => {
                        const active = catColor.toLowerCase() === c.toLowerCase();
                        return (
                          <button
                            key={c}
                            type="button"
                            aria-label={`Chọn màu ${c}`}
                            onClick={() => setCatColor(c)}
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: '50%',
                              border: active ? '2px solid var(--ink-primary, #0f172a)' : '1px solid rgba(148,163,184,0.4)',
                              background: c,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#fff',
                              padding: 0,
                            }}
                          >
                            {active && <Check size={13} strokeWidth={3} />}
                          </button>
                        );
                      })}
                      <label
                        title="Chọn màu tùy chỉnh"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 11.5,
                          color: 'var(--text-muted)',
                          marginLeft: 4,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="color"
                          value={catColor}
                          onChange={(e) => setCatColor(e.target.value)}
                          style={{ width: 26, height: 26, border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                        />
                        <span>Khác</span>
                      </label>
                    </div>
                  </div>

                  {/* Icon picker */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>
                      Biểu tượng:{' '}
                      <strong style={{ color: 'var(--ink-primary)' }}>
                        {CATEGORY_ICON_OPTIONS.find((opt) => opt.id === catIcon)?.label || 'Nhãn chung'}
                      </strong>
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Chọn biểu tượng danh mục"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(38px, 1fr))',
                        gap: 6,
                        maxHeight: 156,
                        overflowY: 'auto',
                        padding: 4,
                        borderRadius: 10,
                        border: '1px solid var(--border-subtle, rgba(148,163,184,0.25))',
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
                              borderRadius: 8,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                              border: active ? `2px solid ${catColor}` : '1px solid var(--border, rgba(148,163,184,0.3))',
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

                  {/* Hidden option */}
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, cursor: 'pointer' }}>
                    <input type="checkbox" checked={catHidden} onChange={(e) => setCatHidden(e.target.checked)} />
                    <span>Ẩn khỏi danh sách chọn khi gắn giao dịch mới</span>
                  </label>
                </div>

                <div className="modal-footer">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={catBusy}
                    onClick={() => setCatModalOpen(false)}
                  >
                    Hủy
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={catBusy}>
                    {editingCatId ? <Check size={14} /> : <Plus size={14} />}
                    <span>{catBusy ? 'Đang lưu...' : editingCatId ? 'Lưu thay đổi' : 'Thêm danh mục'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* POPUP 2: CREATE / EDIT RULE */}
      {ruleModalOpen &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rule-modal-title"
            onClick={() => !ruleBusy && setRuleModalOpen(false)}
          >
            <div
              className="modal-card"
              style={{ maxWidth: 480, width: '100%' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 id="rule-modal-title" style={{ margin: 0, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Wand2 size={16} />
                  <span>{editingRuleId ? 'Chỉnh sửa quy tắc tự động' : 'Thêm quy tắc phân loại tự động'}</span>
                </h3>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={ruleBusy}
                  onClick={() => setRuleModalOpen(false)}
                  aria-label="Đóng"
                >
                  <X size={16} />
                </button>
              </div>
              <form onSubmit={(e) => void handleSaveRule(e)}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                    <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Cụm từ khớp trong nội dung GD *</span>
                    <input
                      className="input"
                      autoFocus
                      placeholder="VD: Highlands, Grab, Shopee, EVN..."
                      value={ruleKeyword}
                      onChange={(e) => setRuleKeyword(e.target.value)}
                      required
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                    <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Danh mục đích *</span>
                    <select className="select" value={ruleCatId} onChange={(e) => setRuleCatId(e.target.value)} required>
                      {parents.map((p) => {
                        const kids = childrenByParent.get(p.id) || [];
                        return (
                          <optgroup key={p.id} label={p.name}>
                            <option value={p.id}>{p.name} (Nhóm cha)</option>
                            {kids.map((ch) => (
                              <option key={ch.id} value={ch.id}>
                                ↳ {ch.name}
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </select>
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Chế độ khớp</span>
                      <select className="select" value={ruleMode} onChange={(e) => setRuleMode(e.target.value as CategoryRuleMatchMode)}>
                        <option value="priority">Quy tắc ưu tiên</option>
                        <option value="fallback">Dự phòng</option>
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                      <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Chiều giao dịch</span>
                      <select className="select" value={ruleDir} onChange={(e) => setRuleDir(e.target.value as CategoryDirection)}>
                        <option value="both">Cả hai chiều</option>
                        <option value="debit">Chỉ tiền ra (Chi)</option>
                        <option value="credit">Chỉ tiền vào (Thu)</option>
                      </select>
                    </label>
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-ghost btn-sm" disabled={ruleBusy} onClick={() => setRuleModalOpen(false)}>
                    Hủy
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={ruleBusy || !ruleCatId}>
                    {editingRuleId ? <Check size={14} /> : <Plus size={14} />}
                    <span>{ruleBusy ? 'Đang lưu...' : editingRuleId ? 'Lưu thay đổi' : 'Lưu quy tắc'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* POPUP 3: IMPORT CATEGORIES */}
      {importOpen &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-cat-modal-title"
            onClick={() => !importing && setImportOpen(false)}
          >
            <div
              className="modal-card"
              style={{ maxWidth: 460, width: '100%' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h3 id="import-cat-modal-title" style={{ margin: 0, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Upload size={16} />
                  <span>Nhập danh mục từ JSON / CSV</span>
                </h3>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={importing}
                  onClick={() => setImportOpen(false)}
                  aria-label="Đóng"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Hỗ trợ file <strong>.json</strong> (kèm quy tắc &amp; ngân sách) hoặc <strong>.csv</strong> xuất từ Finmark / Excel.
                  Danh mục cũng tự động được sao lưu trong <em>Cài đặt → Sao lưu &amp; Khôi phục</em>.
                </div>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Chế độ nhập</span>
                  <select
                    className="select"
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value === 'replace' ? 'replace' : 'merge')}
                  >
                    <option value="merge">Gộp (giữ dữ liệu cũ, chống trùng)</option>
                    <option value="replace">Thay thế toàn bộ danh mục hiện có</option>
                  </select>
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input type="checkbox" checked={importIncludeRules} onChange={(e) => setImportIncludeRules(e.target.checked)} />
                    <span>Nhập kèm quy tắc tự động (với file JSON)</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input type="checkbox" checked={importIncludeBudgets} onChange={(e) => setImportIncludeBudgets(e.target.checked)} />
                    <span>Nhập kèm ngân sách tháng (với file JSON)</span>
                  </label>
                </div>
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleImportCategoriesFile(e)}
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-ghost btn-sm" disabled={importing} onClick={() => setImportOpen(false)}>
                  Đóng
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={importing}
                  onClick={() => importFileRef.current?.click()}
                >
                  <Upload size={13} />
                  <span>{importing ? 'Đang nhập...' : 'Chọn file .json hoặc .csv'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
