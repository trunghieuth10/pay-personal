import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, ExternalLink, LayoutGrid, Link2, Pencil, Plus, Search, SlidersHorizontal, Table2, Trash2, Unlink, X, Zap } from 'lucide-react';
import { formatSolarVi, getTodayVnIso } from '../../../shared/lunar-calendar';
import { resolveUnbrandedGoldUnitPrice, UNBRANDED_GOLD_PRESETS } from '../../../shared/precious-assets';
import {
  formatGiftValueShort,
  getFuneralCulturalNote,
  GIFT_ATTENDANCE_LABELS,
  GIFT_DIRECTION_LABELS,
  GIFT_FORM_LABELS,
  GIFT_RECIPROCITY_LABELS,
  RELATION_GROUP_LABELS,
  RELATION_GROUP_OPTIONS,
  SOCIAL_EVENT_TYPE_COLORS,
  SOCIAL_EVENT_TYPE_LABELS,
  SOCIAL_EVENT_TYPE_OPTIONS,
} from '../../../shared/social-events';
import { matchesVietnameseSearch } from '../../../shared/text-search';
import { formatVND } from '../../../shared/vietqr';
import type {
  BankAccountRecord,
  BatchSocialGiftEnvelopeItem,
  EventContactRecord,
  EventContactSummary,
  EventRelationGroup,
  GiftAttendanceMode,
  GiftDirection,
  GiftFormKind,
  GiftReciprocityType,
  PersonalEventSummary,
  PreciousQuoteRecord,
  SocialEventType,
  SocialGiftAutoMatchItem,
  SocialGiftTxMatchCandidate,
  SocialGiftViewRecord,
  WalletSummary,
} from '../../../shared/types';
import { api } from '../../api';
import type { ToastTone } from '../Toast';

type SocialGiftSortMode = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc' | 'name_asc';

interface SocialGiftsPanelProps {
  contacts: EventContactSummary[];
  events: PersonalEventSummary[];
  gifts: SocialGiftViewRecord[];
  quotes: PreciousQuoteRecord[];
  wallets: WalletSummary[];
  bankAccounts: BankAccountRecord[];
  externalCreateDate?: string | null;
  externalPresetContact?: { contact: EventContactRecord; direction: GiftDirection } | null;
  externalBatchEvent?: PersonalEventSummary | null;
  onClearExternalTrigger?: () => void;
  onChanged: () => Promise<void> | void;
  onInspectTransaction?: (id: number) => void;
  notify: (msg: string, tone?: ToastTone) => void;
}

interface BatchRow {
  key: string;
  contact_name: string;
  relation_group: EventRelationGroup;
  gift_form: GiftFormKind;
  amount_vnd: string;
  asset_quantity: string;
  note: string;
}

function makeBatchRow(idx: number): BatchRow {
  return {
    key: `r-${Date.now()}-${idx}`,
    contact_name: '',
    relation_group: 'friend',
    gift_form: 'cash',
    amount_vnd: '',
    asset_quantity: '',
    note: '',
  };
}

export function SocialGiftsPanel({
  contacts,
  events,
  gifts,
  quotes,
  wallets,
  bankAccounts,
  externalCreateDate,
  externalPresetContact,
  externalBatchEvent,
  onClearExternalTrigger,
  onChanged,
  onInspectTransaction,
  notify,
}: SocialGiftsPanelProps) {
  const todayIso = useMemo(() => getTodayVnIso(), []);
  const [search, setSearch] = useState('');
  const [showGiftFilters, setShowGiftFilters] = useState(false);
  const [dirFilter, setDirFilter] = useState<'all' | GiftDirection>('all');
  const [recFilter, setRecFilter] = useState<'all' | GiftReciprocityType>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | SocialEventType>('all');
  const [formFilter, setFormFilter] = useState<'all' | GiftFormKind>('all');
  const [linkFilter, setLinkFilter] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [sortMode, setSortMode] = useState<SocialGiftSortMode>('date_desc');
  const [invitedByFilter, setInvitedByFilter] = useState<string>('all');
  const [groupByType, setGroupByType] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>(() => {
    try {
      const saved = window.localStorage.getItem('pp_social_gifts_view_mode');
      return saved === 'table' || saved === 'cards' ? saved : 'cards';
    } catch {
      return 'cards';
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('pp_social_gifts_view_mode', viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);
  const [visibleCount, setVisibleCount] = useState(40);

  const [modalOpen, setModalOpen] = useState(Boolean(externalCreateDate || externalPresetContact));
  const [editing, setEditing] = useState<SocialGiftViewRecord | null>(null);
  const [busy, setBusy] = useState(false);

  // Batch modal
  const [batchOpen, setBatchOpen] = useState(Boolean(externalBatchEvent));
  const [batchEventId, setBatchEventId] = useState<string>(externalBatchEvent ? String(externalBatchEvent.id) : '');
  const [batchEventType, setBatchEventType] = useState<SocialEventType>(externalBatchEvent?.event_type || 'wedding');
  const [batchEventTitle, setBatchEventTitle] = useState(externalBatchEvent?.title || '');
  const [batchDate, setBatchDate] = useState(externalBatchEvent?.next_solar_date || todayIso);
  const [batchCreateTx, setBatchCreateTx] = useState(true);
  const [batchExcludeReport, setBatchExcludeReport] = useState(true);
  const [batchEndpoint, setBatchEndpoint] = useState<string>(() => {
    const defCash = wallets.find((w) => !w.wallet.is_archived && w.wallet.wallet_type === 'cash');
    return defCash ? `wallet:${defCash.wallet.id}` : '';
  });
  const [batchRows, setBatchRows] = useState<BatchRow[]>([makeBatchRow(1), makeBatchRow(2), makeBatchRow(3)]);
  const [batchBusy, setBatchBusy] = useState(false);

  // Transaction link & auto-match states
  const [txLinkMode, setTxLinkMode] = useState<'none' | 'link_existing' | 'create_new'>('create_new');
  const [linkedTxId, setLinkedTxId] = useState<number | null>(null);
  const [syncLinkedTx, setSyncLinkedTx] = useState(false);
  const [txSearchQuery, setTxSearchQuery] = useState('');
  const [txCandidates, setTxCandidates] = useState<SocialGiftTxMatchCandidate[]>([]);
  const [txCandidatesLoading, setTxCandidatesLoading] = useState(false);
  const [autoMatchOpen, setAutoMatchOpen] = useState(false);
  const [autoMatchLoading, setAutoMatchLoading] = useState(false);
  const [autoMatchItems, setAutoMatchItems] = useState<SocialGiftAutoMatchItem[]>([]);
  const [autoMatchBusyId, setAutoMatchBusyId] = useState<number | null>(null);
  const [autoMatchAllBusy, setAutoMatchAllBusy] = useState(false);

  // Gift form state
  const [direction, setDirection] = useState<GiftDirection>(externalPresetContact?.direction || 'given');
  const [contactId, setContactId] = useState<string>(externalPresetContact ? String(externalPresetContact.contact.id) : '');
  const [newContactName, setNewContactName] = useState('');
  const [newContactGroup, setNewContactGroup] = useState<EventRelationGroup>('friend');
  const [newContactHouse, setNewContactHouse] = useState('');
  const [eventId, setEventId] = useState('');
  const [eventType, setEventType] = useState<SocialEventType>('wedding');
  const [eventTitle, setEventTitle] = useState('');
  const [invitedBy, setInvitedBy] = useState('');
  const [reciprocity, setReciprocity] = useState<GiftReciprocityType>('initial');
  const [replyToGiftId, setReplyToGiftId] = useState<string>('');
  const [giftForm, setGiftForm] = useState<GiftFormKind>('cash');
  const [amountVnd, setAmountVnd] = useState('');
  const [assetQty, setAssetQty] = useState('1');
  const [assetUnit, setAssetUnit] = useState('chỉ');
  const [assetQuoteCode, setAssetQuoteCode] = useState('UNBRANDED:GOLD_9999');
  const [assetLabel, setAssetLabel] = useState('Vàng nhẫn trơn 9999');
  const [inKindDesc, setInKindDesc] = useState('');
  const [attendance, setAttendance] = useState<GiftAttendanceMode>('attended');
  const [proxyPerson, setProxyPerson] = useState('');
  const [giftDate, setGiftDate] = useState(externalCreateDate || todayIso);
  const [note, setNote] = useState('');
  const [createTx, setCreateTx] = useState(true);
  const [txEndpoint, setTxEndpoint] = useState<string>(() => {
    const defCash = wallets.find((w) => !w.wallet.is_archived && w.wallet.wallet_type === 'cash');
    return defCash ? `wallet:${defCash.wallet.id}` : '';
  });
  const [excludeReport, setExcludeReport] = useState(false);
  const [syncPrecious, setSyncPrecious] = useState(true);

  const activeWallets = useMemo(() => wallets.filter((w) => !w.wallet.is_archived), [wallets]);
  const goldQuotes = useMemo(() => quotes.filter((q) => q.asset_type === 'gold'), [quotes]);
  const silverQuotes = useMemo(() => quotes.filter((q) => q.asset_type === 'silver'), [quotes]);
  const fxQuotes = useMemo(() => quotes.filter((q) => q.asset_type === 'fx'), [quotes]);

  const selectedContactSummary = useMemo(
    () => (contactId ? contacts.find((c) => c.contact.id === Number(contactId)) || null : null),
    [contactId, contacts],
  );

  const openPriorGifts = useMemo(() => {
    if (!selectedContactSummary) return [];
    return direction === 'given'
      ? selectedContactSummary.open_received_initial_gifts
      : selectedContactSummary.open_given_initial_gifts;
  }, [selectedContactSummary, direction]);

  const selectedPriorGift = useMemo(
    () => (replyToGiftId ? openPriorGifts.find((g) => g.id === Number(replyToGiftId)) || null : null),
    [replyToGiftId, openPriorGifts],
  );

  const invitedByOptions = useMemo(() => {
    const stats = new Map<string, { label: string; count: number; totalVnd: number; assetCount: number }>();
    for (const g of gifts) {
      const label = (g.invited_by || '').trim();
      if (!label) continue;
      if (typeFilter !== 'all' && g.event_type !== typeFilter) continue;
      if (dirFilter !== 'all' && g.direction !== dirFilter) continue;
      const cur = stats.get(label) || { label, count: 0, totalVnd: 0, assetCount: 0 };
      cur.count += 1;
      if (g.gift_form === 'cash' || g.gift_form === 'transfer') {
        cur.totalVnd += g.amount_vnd;
      } else {
        cur.assetCount += 1;
        cur.totalVnd += g.current_estimated_vnd || g.amount_vnd;
      }
      stats.set(label, cur);
    }
    return Array.from(stats.values()).sort((a, b) => b.count - a.count);
  }, [gifts, typeFilter, dirFilter]);

  const effectiveInvitedByFilter = useMemo(
    () =>
      invitedByFilter !== 'all' && invitedByOptions.some((o) => o.label === invitedByFilter)
        ? invitedByFilter
        : 'all',
    [invitedByFilter, invitedByOptions],
  );

  const minAmountNum = Number(minAmount.replace(/[^\d]/g, '')) || 0;

  const filtered = useMemo(() => {
    const list = gifts.filter((g) => {
      if (dirFilter !== 'all' && g.direction !== dirFilter) return false;
      if (recFilter !== 'all' && g.reciprocity_type !== recFilter) return false;
      if (typeFilter !== 'all' && g.event_type !== typeFilter) return false;
      if (formFilter !== 'all' && g.gift_form !== formFilter) return false;
      if (linkFilter === 'linked' && !g.linked_transaction_id) return false;
      if (linkFilter === 'unlinked' && g.linked_transaction_id) return false;
      if (dateFrom && g.gift_date < dateFrom) return false;
      if (dateTo && g.gift_date > dateTo) return false;
      if (minAmountNum > 0 && (g.current_estimated_vnd || g.amount_vnd) < minAmountNum) return false;
      if (effectiveInvitedByFilter !== 'all' && (g.invited_by || '').trim() !== effectiveInvitedByFilter) return false;
      if (
        search.trim() &&
        !matchesVietnameseSearch(
          [
            g.contact_name,
            g.contact_household_note,
            g.invited_by,
            g.event_title,
            g.in_kind_description,
            g.asset_label,
            g.proxy_person,
            g.note,
          ],
          search,
        )
      ) {
        return false;
      }
      return true;
    });
    return list.slice().sort((a, b) => {
      switch (sortMode) {
        case 'date_asc': {
          const cmp = a.gift_date.localeCompare(b.gift_date);
          return cmp !== 0 ? cmp : a.id - b.id;
        }
        case 'amount_desc':
          return (b.current_estimated_vnd || b.amount_vnd) - (a.current_estimated_vnd || a.amount_vnd);
        case 'amount_asc':
          return (a.current_estimated_vnd || a.amount_vnd) - (b.current_estimated_vnd || b.amount_vnd);
        case 'name_asc':
          return a.contact_name.localeCompare(b.contact_name, 'vi');
        case 'date_desc':
        default: {
          const cmp = b.gift_date.localeCompare(a.gift_date);
          return cmp !== 0 ? cmp : b.id - a.id;
        }
      }
    });
  }, [
    gifts,
    dirFilter,
    recFilter,
    typeFilter,
    formFilter,
    linkFilter,
    dateFrom,
    dateTo,
    minAmountNum,
    effectiveInvitedByFilter,
    search,
    sortMode,
  ]);

  useEffect(() => {
    setVisibleCount(40);
  }, [dirFilter, recFilter, typeFilter, formFilter, linkFilter, dateFrom, dateTo, minAmount, effectiveInvitedByFilter, search, sortMode]);

  const filteredStats = useMemo(() => {
    let givenVnd = 0;
    let receivedVnd = 0;
    let linkedCount = 0;
    for (const g of filtered) {
      const val = g.current_estimated_vnd || g.amount_vnd;
      if (g.direction === 'given') givenVnd += val;
      else receivedVnd += val;
      if (g.linked_transaction_id) linkedCount += 1;
    }
    return { count: filtered.length, givenVnd, receivedVnd, netVnd: receivedVnd - givenVnd, linkedCount };
  }, [filtered]);

  const hasGiftFilters = Boolean(
    search.trim() ||
      dirFilter !== 'all' ||
      recFilter !== 'all' ||
      typeFilter !== 'all' ||
      formFilter !== 'all' ||
      linkFilter !== 'all' ||
      dateFrom ||
      dateTo ||
      minAmount.trim() ||
      invitedByFilter !== 'all' ||
      sortMode !== 'date_desc',
  );

  const resetGiftFilters = () => {
    setSearch('');
    setDirFilter('all');
    setRecFilter('all');
    setTypeFilter('all');
    setFormFilter('all');
    setLinkFilter('all');
    setDateFrom('');
    setDateTo('');
    setMinAmount('');
    setInvitedByFilter('all');
    setSortMode('date_desc');
  };

  const canLinkMoneyTx = giftForm === 'cash' || giftForm === 'transfer' || direction === 'given';

  useEffect(() => {
    if (!modalOpen || txLinkMode !== 'link_existing' || !canLinkMoneyTx) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setTxCandidatesLoading(true);
      const selectedContact = contactId ? contacts.find((c) => String(c.contact.id) === contactId)?.contact.name : newContactName.trim();
      const parsedAmt = Math.max(0, Number(String(amountVnd).replace(/[^\d]/g, '')) || 0);
      void api
        .suggestTransactionsForGift({
          direction,
          amount: parsedAmt > 0 ? parsedAmt : undefined,
          date: giftDate,
          contact: selectedContact || undefined,
          q: txSearchQuery.trim() || undefined,
          exclude_gift_id: editing?.id,
          limit: 15,
        })
        .then((res) => {
          if (!cancelled) setTxCandidates(res.data || []);
        })
        .catch(() => {
          if (!cancelled) setTxCandidates([]);
        })
        .finally(() => {
          if (!cancelled) setTxCandidatesLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [modalOpen, txLinkMode, canLinkMoneyTx, direction, amountVnd, giftDate, contactId, newContactName, txSearchQuery, editing?.id, contacts]);

  const openAutoMatchModal = async () => {
    setAutoMatchOpen(true);
    setAutoMatchLoading(true);
    try {
      const res = await api.suggestAutoMatchSocialGifts();
      setAutoMatchItems(res.data || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tải được gợi ý khớp giao dịch', 'error');
      setAutoMatchItems([]);
    } finally {
      setAutoMatchLoading(false);
    }
  };

  const handleApplySingleAutoMatch = async (giftId: number, txId: number) => {
    setAutoMatchBusyId(giftId);
    try {
      await api.updateSocialGift(giftId, { linked_transaction_id: txId });
      setAutoMatchItems((prev) => prev.filter((item) => item.gift.id !== giftId));
      notify(`Đã gắn GD #${txId} vào mục Hiếu Hỉ`);
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không gắn được giao dịch', 'error');
    } finally {
      setAutoMatchBusyId(null);
    }
  };

  const handleApplyAllAutoMatches = async () => {
    const usedTxIds = new Set<number>();
    const pairs: Array<{ giftId: number; txId: number }> = [];
    for (const item of autoMatchItems) {
      const chosen = [item.best_tx, ...item.alternatives].find((c) => !usedTxIds.has(c.id));
      if (chosen) {
        usedTxIds.add(chosen.id);
        pairs.push({ giftId: item.gift.id, txId: chosen.id });
      }
    }
    if (pairs.length === 0) return;
    setAutoMatchAllBusy(true);
    let okCount = 0;
    try {
      for (const p of pairs) {
        await api.updateSocialGift(p.giftId, { linked_transaction_id: p.txId });
        okCount += 1;
      }
      notify(`Đã khớp thành công ${okCount} mục Hiếu Hỉ với giao dịch ngân hàng`);
      setAutoMatchOpen(false);
      setAutoMatchItems([]);
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : `Đã khớp ${okCount} mục, gặp lỗi ở mục tiếp theo`, 'error');
      await onChanged();
    } finally {
      setAutoMatchAllBusy(false);
    }
  };

  const openCreate = (presetDir: GiftDirection = 'given') => {
    setEditing(null);
    setDirection(presetDir);
    setContactId('');
    setNewContactName('');
    setNewContactGroup('friend');
    setNewContactHouse('');
    setEventId('');
    setEventType('wedding');
    setEventTitle('');
    setInvitedBy('');
    setReciprocity('initial');
    setReplyToGiftId('');
    setGiftForm('cash');
    setAmountVnd('');
    setAssetQty('1');
    setAssetUnit('chỉ');
    setAssetQuoteCode('UNBRANDED:GOLD_9999');
    setAssetLabel('Vàng nhẫn trơn 9999');
    setInKindDesc('');
    setAttendance('attended');
    setProxyPerson('');
    setGiftDate(todayIso);
    setNote('');
    setCreateTx(true);
    setTxLinkMode('create_new');
    setLinkedTxId(null);
    setSyncLinkedTx(false);
    setTxSearchQuery('');
    setExcludeReport(presetDir === 'received');
    const defCash = activeWallets.find((w) => w.wallet.wallet_type === 'cash' && w.wallet.is_default) || activeWallets[0];
    setTxEndpoint(defCash ? `wallet:${defCash.wallet.id}` : '');
    setSyncPrecious(true);
    setModalOpen(true);
  };

  const openEdit = (g: SocialGiftViewRecord) => {
    setEditing(g);
    setDirection(g.direction);
    setContactId(g.contact_id ? String(g.contact_id) : '');
    setNewContactName('');
    setEventId(g.event_id ? String(g.event_id) : '');
    setEventType(g.event_type);
    setEventTitle(g.event_title);
    setInvitedBy(g.invited_by || '');
    setReciprocity(g.reciprocity_type);
    setReplyToGiftId(g.reply_to_gift_id ? String(g.reply_to_gift_id) : '');
    setGiftForm(g.gift_form);
    setAmountVnd(String(g.amount_vnd || ''));
    setAssetQty(String(g.asset_quantity || 1));
    setAssetUnit(g.asset_unit || 'chỉ');
    setAssetQuoteCode(g.asset_quote_code || 'UNBRANDED:GOLD_9999');
    setAssetLabel(g.asset_label || '');
    setInKindDesc(g.in_kind_description || '');
    setAttendance(g.attendance_mode);
    setProxyPerson(g.proxy_person || '');
    setGiftDate(g.gift_date);
    setNote(g.note || '');
    setCreateTx(false);
    setTxLinkMode(g.linked_transaction_id ? 'link_existing' : 'none');
    setLinkedTxId(g.linked_transaction_id || null);
    setSyncLinkedTx(false);
    setTxSearchQuery('');
    setSyncPrecious(false);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    onClearExternalTrigger?.();
  };

  const closeBatch = () => {
    setBatchOpen(false);
    onClearExternalTrigger?.();
  };

  const applyUnbrandedOrQuotePrice = (code: string, unit: string, qtyStr: string) => {
    const qty = Number(qtyStr) || 1;
    if (code.startsWith('UNBRANDED:GOLD_')) {
      const r = resolveUnbrandedGoldUnitPrice(code, unit, quotes);
      if (r && r.unitPrice > 0) setAmountVnd(String(Math.round(r.unitPrice * qty)));
      return;
    }
    const q = quotes.find((x) => x.code === code);
    if (q) {
      const p = q.buy_price > 0 ? q.buy_price : q.sell_price;
      if (p > 0) setAmountVnd(String(Math.round(p * qty)));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedVnd = Math.max(0, Number(String(amountVnd).replace(/[^\d]/g, '')) || 0);
    const isPrecious = giftForm === 'gold' || giftForm === 'silver' || giftForm === 'fx';
    if (!isPrecious && giftForm !== 'in_kind' && parsedVnd <= 0) {
      notify('Vui lòng nhập số tiền lớn hơn 0', 'error');
      return;
    }
    setBusy(true);
    try {
      const walletId = txEndpoint.startsWith('wallet:') ? Number(txEndpoint.slice(7)) : null;
      const bankAccountId = txEndpoint.startsWith('bank:') ? Number(txEndpoint.slice(5)) : null;
      const shouldCreateNewTx = !editing && canLinkMoneyTx && txLinkMode === 'create_new' && createTx && parsedVnd > 0;
      const effectiveLinkedTxId = canLinkMoneyTx && txLinkMode === 'link_existing' ? linkedTxId : null;
      const payload = {
        contact_id: contactId ? Number(contactId) : null,
        new_contact_name: !contactId ? newContactName.trim() : undefined,
        new_contact_relation_group: !contactId ? newContactGroup : undefined,
        new_contact_household_note: !contactId ? newContactHouse.trim() : undefined,
        event_id: eventId ? Number(eventId) : null,
        event_type: eventType,
        event_title: eventTitle.trim() || SOCIAL_EVENT_TYPE_LABELS[eventType],
        invited_by: invitedBy.trim(),
        direction,
        reciprocity_type: reciprocity,
        reply_to_gift_id: replyToGiftId ? Number(replyToGiftId) : null,
        gift_form: giftForm,
        amount_vnd: parsedVnd,
        asset_quantity: isPrecious ? Number(assetQty) || 0 : null,
        asset_unit: isPrecious ? assetUnit.trim() || 'chỉ' : null,
        asset_quote_code: isPrecious ? assetQuoteCode : null,
        asset_label: isPrecious ? assetLabel.trim() : null,
        in_kind_description: giftForm === 'in_kind' ? inKindDesc.trim() : '',
        attendance_mode: attendance,
        proxy_person: attendance === 'proxy' ? proxyPerson.trim() : '',
        gift_date: giftDate,
        note: note.trim(),
        create_transaction: shouldCreateNewTx,
        linked_transaction_id: editing ? effectiveLinkedTxId : effectiveLinkedTxId || undefined,
        sync_linked_transaction: Boolean(editing && effectiveLinkedTxId && syncLinkedTx),
        wallet_id: walletId,
        bank_account_id: bankAccountId,
        exclude_from_report: excludeReport,
        sync_precious_holding: !editing && syncPrecious && isPrecious,
      };
      if (editing) {
        await api.updateSocialGift(editing.id, payload);
        notify('Đã cập nhật sổ Hiếu Hỉ');
      } else {
        await api.createSocialGift(payload);
        notify('Đã ghi sổ Hiếu Hỉ');
      }
      closeModal();
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu thất bại', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (g: SocialGiftViewRecord) => {
    if (!window.confirm(`Xoá mục "${g.contact_name} - ${formatGiftValueShort(g)}"?`)) return;
    try {
      await api.deleteSocialGift(g.id);
      notify('Đã xoá mục ghi sổ');
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá thất bại', 'error');
    }
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const items: BatchSocialGiftEnvelopeItem[] = batchRows
      .filter((r) => r.contact_name.trim())
      .map((r) => ({
        contact_name: r.contact_name.trim(),
        relation_group: r.relation_group,
        gift_form: r.gift_form,
        amount_vnd: Math.max(0, Number(r.amount_vnd.replace(/[^\d]/g, '')) || 0),
        asset_quantity:
          r.gift_form === 'gold' || r.gift_form === 'silver' || r.gift_form === 'fx'
            ? Number(r.asset_quantity) || 0
            : null,
        asset_unit: r.gift_form === 'gold' ? 'chỉ' : r.gift_form === 'silver' ? 'lượng' : r.gift_form === 'fx' ? 'USD' : null,
        asset_quote_code: r.gift_form === 'gold' ? 'UNBRANDED:GOLD_9999' : null,
        note: r.note.trim(),
      }));
    if (items.length === 0) {
      notify('Vui lòng nhập ít nhất 1 phong bì', 'error');
      return;
    }
    setBatchBusy(true);
    try {
      const walletId = batchEndpoint.startsWith('wallet:') ? Number(batchEndpoint.slice(7)) : null;
      const bankAccountId = batchEndpoint.startsWith('bank:') ? Number(batchEndpoint.slice(5)) : null;
      const res = await api.createBatchSocialGifts({
        event_id: batchEventId ? Number(batchEventId) : null,
        event_type: batchEventType,
        event_title: batchEventTitle.trim() || SOCIAL_EVENT_TYPE_LABELS[batchEventType],
        direction: 'received',
        gift_date: batchDate,
        items,
        create_summary_transaction: batchCreateTx,
        wallet_id: walletId,
        bank_account_id: bankAccountId,
        exclude_from_report: batchExcludeReport,
        sync_precious_holdings: true,
      });
      notify(`Đã lưu ${res.data.created_count} phong bì (${formatVND(res.data.total_amount_vnd)})`);
      setBatchRows([makeBatchRow(1), makeBatchRow(2), makeBatchRow(3)]);
      closeBatch();
      await onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lưu lô phong bì thất bại', 'error');
    } finally {
      setBatchBusy(false);
    }
  };

  const batchTotal = batchRows.reduce((s, r) => s + (Number(r.amount_vnd.replace(/[^\d]/g, '')) || 0), 0);
  const funeralNote = getFuneralCulturalNote(eventType);
  const enteredVndNum = Number(String(amountVnd).replace(/[^\d]/g, '')) || 0;

  const eventTypeCounts = useMemo(() => {
    const map = new Map<SocialEventType, { count: number; givenVnd: number; receivedVnd: number }>();
    for (const g of gifts) {
      const cur = map.get(g.event_type) || { count: 0, givenVnd: 0, receivedVnd: 0 };
      cur.count += 1;
      if (g.direction === 'given') cur.givenVnd += g.current_estimated_vnd;
      else cur.receivedVnd += g.current_estimated_vnd;
      map.set(g.event_type, cur);
    }
    return map;
  }, [gifts]);

  const groupedFiltered = useMemo(() => {
    const map = new Map<SocialEventType, { items: SocialGiftViewRecord[]; givenVnd: number; receivedVnd: number }>();
    for (const g of filtered) {
      const bucket = map.get(g.event_type) || { items: [], givenVnd: 0, receivedVnd: 0 };
      bucket.items.push(g);
      if (g.direction === 'given') bucket.givenVnd += g.current_estimated_vnd;
      else bucket.receivedVnd += g.current_estimated_vnd;
      map.set(g.event_type, bucket);
    }
    return Array.from(map.entries()).map(([eventTypeKey, data]) => ({
      eventType: eventTypeKey,
      ...data,
    }));
  }, [filtered]);

  const renderGiftRow = (g: SocialGiftViewRecord) => (
    <div
      key={g.id}
      className="card"
      style={{
        padding: '12px 14px',
        borderLeft: `4px solid ${SOCIAL_EVENT_TYPE_COLORS[g.event_type]}`,
        display: 'flex',
        flexWrap: 'wrap',
        gap: 10,
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <div style={{ minWidth: 200, flex: '1 1 260px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '14.5px' }}>{g.contact_name}</strong>
          {g.contact_relation_group && (
            <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
              ({RELATION_GROUP_LABELS[g.contact_relation_group]})
            </span>
          )}
          <span className={`badge ${g.direction === 'received' ? 'badge-success' : 'badge-warn'}`}>
            {GIFT_DIRECTION_LABELS[g.direction]}
          </span>
          <span className="badge">{GIFT_RECIPROCITY_LABELS[g.reciprocity_type]}</span>
        </div>
        <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', marginTop: 3 }}>
          {g.invited_by ? `${g.invited_by} · ` : ''}{g.event_title || SOCIAL_EVENT_TYPE_LABELS[g.event_type]} · {formatSolarVi(g.gift_date)} ({g.lunar_date_label}) · {GIFT_FORM_LABELS[g.gift_form]}
          {g.attendance_mode === 'proxy' && g.proxy_person ? ` · Gửi qua ${g.proxy_person}` : ''}
        </div>
        {g.reply_to_summary && (
          <div style={{ fontSize: '12px', color: 'var(--accent, #0f766e)', marginTop: 2 }}>
            ↪ Đáp lại: {g.reply_to_summary}
            {g.base_return_vnd !== null && g.extra_topup_vnd !== null && (
              <> — <strong>Đáp gốc {formatVND(g.base_return_vnd)}</strong> + <strong>Đi thêm {formatVND(g.extra_topup_vnd)}</strong></>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ textAlign: 'right' }}>
          <div className="mono" style={{ fontWeight: 700, fontSize: '14.5px', color: g.direction === 'received' ? '#059669' : 'var(--ink-primary)' }}>
            {g.direction === 'received' ? '+' : '-'}{formatGiftValueShort(g)}
          </div>
          {g.asset_revalued && (
            <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
              ≈ {formatVND(g.current_estimated_vnd)} hôm nay
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          {g.linked_transaction_id && onInspectTransaction && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title={`Xem GD #${g.linked_transaction_id}`}
              onClick={() => onInspectTransaction(g.linked_transaction_id!)}
            >
              <ExternalLink size={14} />
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(g)}>
            <Pencil size={14} />
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleDelete(g)}>
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Event-type category pills */}
      <div
        style={{
          display: 'flex',
          gap: 6,
          overflowX: 'auto',
          paddingBottom: 2,
        }}
      >
        <button
          type="button"
          className={`btn btn-sm ${typeFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
          style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
          onClick={() => setTypeFilter('all')}
        >
          Tất cả ({gifts.length})
        </button>
        {SOCIAL_EVENT_TYPE_OPTIONS.filter((o) => {
          const stat = eventTypeCounts.get(o.value);
          return Boolean(stat && stat.count > 0) || ['wedding', 'funeral', 'baby', 'death_anniversary', 'tet', 'housewarming', 'birthday'].includes(o.value);
        }).map((o) => {
          const stat = eventTypeCounts.get(o.value);
          const count = stat?.count || 0;
          const active = typeFilter === o.value;
          return (
            <button
              key={o.value}
              type="button"
              className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
              style={{
                whiteSpace: 'nowrap',
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                borderRadius: 999,
              }}
              onClick={() => setTypeFilter(o.value)}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: active ? '#ffffff' : o.color,
                  display: 'inline-block',
                  flexShrink: 0,
                }}
              />
              <span>{o.label}</span>
              {count > 0 && (
                <span className="mono" style={{ opacity: active ? 0.9 : 0.7, fontSize: '11.5px' }}>
                  ({count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Dynamic Filtered Summary Strip */}
      {gifts.length > 0 && (
        <div
          className="card"
          style={{
            padding: '10px 14px',
            borderLeft: `4px solid ${typeFilter !== 'all' ? SOCIAL_EVENT_TYPE_COLORS[typeFilter] : 'var(--brand, #2563eb)'}`,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 14,
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '12.5px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong>{typeFilter !== 'all' ? SOCIAL_EVENT_TYPE_LABELS[typeFilter] : 'Tổng hợp khớp bộ lọc'}</strong>
            <span className="badge">{filteredStats.count} lượt</span>
            <span className="badge badge-neutral" title="Số mục đã gắn với giao dịch ngân hàng/ví">
              Đã khớp GD: {filteredStats.linkedCount}/{filteredStats.count}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            <span>Đã đi: <strong className="mono">{formatVND(filteredStats.givenVnd)}</strong></span>
            <span>Đã nhận: <strong className="mono" style={{ color: '#059669' }}>{formatVND(filteredStats.receivedVnd)}</strong></span>
            <span>
              Chênh lệch:{' '}
              <strong className="mono" style={{ color: filteredStats.netVnd >= 0 ? '#059669' : '#b45309' }}>
                {filteredStats.netVnd >= 0 ? '+' : ''}{formatVND(filteredStats.netVnd)}
              </strong>
            </span>
          </div>
        </div>
      )}

      {/* Compact Mobile-First Search & Actions Bar */}
      {(() => {
        const advancedGiftFilterCount = [
          dirFilter !== 'all' ? '1' : '',
          recFilter !== 'all' ? '1' : '',
          formFilter !== 'all' ? '1' : '',
          linkFilter !== 'all' ? '1' : '',
          dateFrom || dateTo ? '1' : '',
          minAmount.trim() ? '1' : '',
          sortMode !== 'date_desc' ? '1' : '',
        ].filter(Boolean).length;

        return (
          <div className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* Row 1: Search + Filter toggle + Primary Create */}
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <div className="input-with-action" style={{ flex: 1, minWidth: 0 }}>
                <Search size={14} className="input-leading-icon" aria-hidden="true" />
                <input
                  type="search"
                  className="input"
                  style={{ paddingLeft: 32, height: 36, fontSize: '13.5px' }}
                  placeholder="Tìm tên, sự kiện, ghi chú..."
                  aria-label="Tìm kiếm sổ Hiếu Hỉ"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button
                type="button"
                className={`btn btn-sm ${showGiftFilters || advancedGiftFilterCount > 0 ? 'btn-primary' : 'btn-secondary'}`}
                style={{ height: 36, flexShrink: 0, padding: '0 10px' }}
                aria-expanded={showGiftFilters}
                onClick={() => setShowGiftFilters((v) => !v)}
                title="Mở/đóng bộ lọc và sắp xếp"
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                <span>Lọc{advancedGiftFilterCount > 0 ? ` (${advancedGiftFilterCount})` : ''}</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ height: 36, flexShrink: 0, padding: '0 10px' }}
                onClick={() => openCreate('given')}
              >
                <Plus size={14} aria-hidden="true" />
                <span>Ghi mới</span>
              </button>
            </div>

            {/* Row 2: Compact horizontal-scroll quick actions */}
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', overflowX: 'auto', paddingBottom: 2 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                onClick={() => void openAutoMatchModal()}
                title="Tự động gợi ý khớp các mục Hiếu Hỉ chưa liên kết với giao dịch ngân hàng"
              >
                <Link2 size={13} />
                <span>Khớp GD</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                onClick={() => setBatchOpen(true)}
              >
                <Zap size={13} />
                <span>Kiểm phong bì</span>
              </button>
              <a
                href={api.exportSocialGiftsCsvUrl()}
                className="btn btn-secondary btn-sm"
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                <Download size={13} />
                <span>CSV</span>
              </a>
              <div className="segmented" role="group" aria-label="Chế độ hiển thị" style={{ height: 28, flexShrink: 0 }}>
                <button
                  type="button"
                  className={viewMode === 'cards' ? 'is-active' : ''}
                  onClick={() => setViewMode('cards')}
                  title="Xem dạng thẻ"
                >
                  <LayoutGrid size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={viewMode === 'table' ? 'is-active' : ''}
                  onClick={() => setViewMode('table')}
                  title="Xem dạng bảng"
                >
                  <Table2 size={13} aria-hidden="true" />
                </button>
              </div>
              {viewMode === 'cards' && (
                <button
                  type="button"
                  className={`btn btn-sm ${groupByType ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={() => setGroupByType((v) => !v)}
                  title="Chuyển giữa xem gom theo từng loại sự kiện và danh sách phẳng"
                >
                  {groupByType ? 'Đang gom nhóm' : 'Gom nhóm'}
                </button>
              )}
              {hasGiftFilters && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={resetGiftFilters}
                >
                  <X size={13} aria-hidden="true" />
                  <span>Xoá lọc</span>
                </button>
              )}
            </div>

            {/* Collapsible 2-Column Advanced Filter Drawer */}
            {showGiftFilters && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))',
                  gap: 8,
                  paddingTop: 8,
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <select className="select" value={dirFilter} onChange={(e) => setDirFilter(e.target.value as 'all' | GiftDirection)}>
                  <option value="all">Đi &amp; Nhận</option>
                  <option value="given">Mình đi</option>
                  <option value="received">Mình nhận</option>
                </select>
                <select className="select" value={recFilter} onChange={(e) => setRecFilter(e.target.value as 'all' | GiftReciprocityType)}>
                  <option value="all">Mọi tính chất</option>
                  {(Object.keys(GIFT_RECIPROCITY_LABELS) as GiftReciprocityType[]).map((k) => (
                    <option key={k} value={k}>{GIFT_RECIPROCITY_LABELS[k]}</option>
                  ))}
                </select>
                <select className="select" value={formFilter} onChange={(e) => setFormFilter(e.target.value as 'all' | GiftFormKind)}>
                  <option value="all">Mọi hình thức</option>
                  {(Object.keys(GIFT_FORM_LABELS) as GiftFormKind[]).map((k) => (
                    <option key={k} value={k}>{GIFT_FORM_LABELS[k]}</option>
                  ))}
                </select>
                <select
                  className="select"
                  aria-label="Lọc liên kết giao dịch"
                  value={linkFilter}
                  onChange={(e) => setLinkFilter(e.target.value as 'all' | 'linked' | 'unlinked')}
                >
                  <option value="all">Mọi liên kết GD</option>
                  <option value="linked">Đã gắn GD</option>
                  <option value="unlinked">Chưa gắn GD</option>
                </select>
                <select
                  className="select"
                  aria-label="Sắp xếp sổ Hiếu Hỉ"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SocialGiftSortMode)}
                >
                  <option value="date_desc">Mới nhất trước</option>
                  <option value="date_asc">Cũ nhất trước</option>
                  <option value="amount_desc">Giá trị cao → thấp</option>
                  <option value="amount_asc">Giá trị thấp → cao</option>
                  <option value="name_asc">Tên A → Z</option>
                </select>
                <input
                  type="text"
                  inputMode="numeric"
                  className="input mono"
                  placeholder="Từ số tiền (đ)..."
                  aria-label="Giá trị tối thiểu (VNĐ)"
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value.replace(/[^\d]/g, ''))}
                />
                <input
                  type="date"
                  className="input mono"
                  aria-label="Từ ngày"
                  title="Từ ngày"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
                <input
                  type="date"
                  className="input mono"
                  aria-label="Đến ngày"
                  title="Đến ngày"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
            )}
          </div>
        );
      })()}

      {invitedByOptions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'nowrap', overflowX: 'auto', gap: 6, paddingBottom: 2 }}>
          <button
            type="button"
            className={`btn btn-sm ${invitedByFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            onClick={() => setInvitedByFilter('all')}
          >
            Tất cả ({gifts.length})
          </button>
          {invitedByOptions.map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={`btn btn-sm ${invitedByFilter === opt.label ? 'btn-primary' : 'btn-secondary'}`}
              style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={() => setInvitedByFilter((prev) => (prev === opt.label ? 'all' : opt.label))}
              title={`Lọc theo ${opt.label}`}
            >
              <span>{opt.label}:</span>
              <strong className="mono">{opt.count}</strong>
              <span style={{ opacity: 0.85 }}>
                · {formatVND(opt.totalVnd)}
                {opt.assetCount > 0 ? ` +${opt.assetCount} TS` : ''}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* List / Table / Grouped Sections */}
      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--ink-secondary)', fontSize: '13.5px' }}>
          Chưa có mục nào trong sổ Hiếu Hỉ phù hợp bộ lọc.
        </div>
      ) : viewMode === 'table' ? (
        <div className="panel" style={{ margin: 0 }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Người mừng / Sự kiện</th>
                  <th>Chiều &amp; Tính chất</th>
                  <th>Hình thức</th>
                  <th className="align-right">Giá trị</th>
                  <th>GD liên kết</th>
                  <th className="align-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, visibleCount).map((g) => (
                  <tr key={g.id}>
                    <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: '12px' }}>
                      <div>{formatSolarVi(g.gift_date)}</div>
                      <div style={{ color: 'var(--ink-muted)', fontSize: '11px' }}>{g.lunar_date_label}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{g.contact_name}</div>
                      <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: SOCIAL_EVENT_TYPE_COLORS[g.event_type],
                            marginRight: 5,
                          }}
                        />
                        {g.invited_by ? `${g.invited_by} · ` : ''}
                        {g.event_title || SOCIAL_EVENT_TYPE_LABELS[g.event_type]}
                      </div>
                      {g.note && <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>{g.note}</div>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <span className={`badge ${g.direction === 'received' ? 'badge-success' : 'badge-warn'}`}>
                          {GIFT_DIRECTION_LABELS[g.direction]}
                        </span>
                        <span className="badge">{GIFT_RECIPROCITY_LABELS[g.reciprocity_type]}</span>
                      </div>
                    </td>
                    <td style={{ fontSize: '12.5px' }}>{GIFT_FORM_LABELS[g.gift_form]}</td>
                    <td className="align-right mono">
                      <div style={{ fontWeight: 700, color: g.direction === 'received' ? '#059669' : 'var(--ink-primary)' }}>
                        {g.direction === 'received' ? '+' : '-'}{formatGiftValueShort(g)}
                      </div>
                      {g.asset_revalued && (
                        <div style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
                          ≈ {formatVND(g.current_estimated_vnd)}
                        </div>
                      )}
                    </td>
                    <td>
                      {g.linked_transaction_id ? (
                        onInspectTransaction ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm mono"
                            onClick={() => onInspectTransaction(g.linked_transaction_id!)}
                          >
                            <ExternalLink size={12} />
                            <span>#{g.linked_transaction_id}</span>
                          </button>
                        ) : (
                          <span className="badge badge-success mono">#{g.linked_transaction_id}</span>
                        )
                      ) : (
                        <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>—</span>
                      )}
                    </td>
                    <td className="align-right">
                      <div style={{ display: 'inline-flex', gap: 4 }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(g)} aria-label="Sửa">
                          <Pencil size={13} />
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleDelete(g)} aria-label="Xoá">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length > visibleCount && (
            <div style={{ padding: 12, textAlign: 'center', borderTop: '1px solid var(--border-subtle)' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setVisibleCount((c) => c + 40)}
              >
                Xem thêm ({filtered.length - visibleCount} mục còn lại)
              </button>
            </div>
          )}
        </div>
      ) : groupByType && typeFilter === 'all' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {groupedFiltered.map((group) => (
            <div key={group.eventType} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                  padding: '8px 12px',
                  borderRadius: 12,
                  background: 'var(--surface-elevated)',
                  border: '1px solid var(--border-subtle)',
                  borderLeft: `4px solid ${SOCIAL_EVENT_TYPE_COLORS[group.eventType]}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: '13.5px' }}>{SOCIAL_EVENT_TYPE_LABELS[group.eventType]}</strong>
                  <span className="badge">{group.items.length} lượt</span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>Đi: <strong className="mono">{formatVND(group.givenVnd)}</strong></span>
                  <span>Nhận: <strong className="mono" style={{ color: '#059669' }}>{formatVND(group.receivedVnd)}</strong></span>
                </div>
              </div>
              {group.items.slice(0, visibleCount).map(renderGiftRow)}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filtered.slice(0, visibleCount).map(renderGiftRow)}
          {filtered.length > visibleCount && (
            <div style={{ textAlign: 'center', paddingTop: 4 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setVisibleCount((c) => c + 40)}
              >
                Xem thêm ({filtered.length - visibleCount} mục còn lại)
              </button>
            </div>
          )}
        </div>
      )}

      {/* Smart Gift Modal */}
      {modalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !busy && closeModal()}>
          <div className="modal-card" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>{editing ? 'Chỉnh sửa mục Hiếu Hỉ' : 'Ghi sổ Hiếu Hỉ / Tiền mừng'}</strong>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeModal}>Đóng</button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className={`btn btn-sm ${direction === 'given' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setDirection('given'); setExcludeReport(false); }}>
                  Mình đi mừng / viếng
                </button>
                <button type="button" className={`btn btn-sm ${direction === 'received' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setDirection('received'); setExcludeReport(true); }}>
                  Mình nhận mừng / viếng
                </button>
              </div>

              <label className="field">
                <span className="field-label">Chọn người / hộ gia đình đã có</span>
                <select className="select" value={contactId} onChange={(e) => {
                  setContactId(e.target.value);
                  const found = contacts.find((c) => c.contact.id === Number(e.target.value));
                  if (found) {
                    const opp = direction === 'given' ? found.open_received_initial_gifts : found.open_given_initial_gifts;
                    if (opp.length > 0) {
                      setReciprocity('return');
                      setReplyToGiftId(String(opp[0].id));
                    }
                  }
                }}>
                  <option value="">— Tạo nhanh người mới bên dưới —</option>
                  {contacts.map((cs) => (
                    <option key={cs.contact.id} value={cs.contact.id}>
                      {cs.contact.name} ({RELATION_GROUP_LABELS[cs.contact.relation_group]}){cs.contact.household_note ? ` · ${cs.contact.household_note}` : ''}
                    </option>
                  ))}
                </select>
              </label>

              {!contactId && (
                <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 8 }}>
                  <input className="input" required placeholder="Tên người / hộ gia đình *" value={newContactName} onChange={(e) => setNewContactName(e.target.value)} />
                  <select className="select" value={newContactGroup} onChange={(e) => setNewContactGroup(e.target.value as EventRelationGroup)}>
                    {RELATION_GROUP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <input className="input" style={{ gridColumn: '1 / -1' }} placeholder="Ghi chú nhận diện hộ gia đình (tuỳ chọn)" value={newContactHouse} onChange={(e) => setNewContactHouse(e.target.value)} />
                </div>
              )}

              {/* Cultural Reciprocity Assistant */}
              {selectedContactSummary && openPriorGifts.length > 0 && (
                <div style={{ padding: 10, borderRadius: 10, background: 'rgba(15, 118, 110, 0.08)', border: '1px solid rgba(15, 118, 110, 0.25)', fontSize: '12.5px' }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>Trợ lý đối ứng phong tục</div>
                  <div>
                    Phát hiện <strong>{openPriorGifts.length}</strong> lần đi trước chưa đáp lễ:
                  </div>
                  <select
                    className="select"
                    style={{ marginTop: 6, width: '100%' }}
                    value={replyToGiftId}
                    onChange={(e) => {
                      setReplyToGiftId(e.target.value);
                      if (e.target.value) setReciprocity('return');
                    }}
                  >
                    <option value="">— Không ghép đáp lễ —</option>
                    {openPriorGifts.map((pg) => (
                      <option key={pg.id} value={pg.id}>
                        {pg.event_title || SOCIAL_EVENT_TYPE_LABELS[pg.event_type]} · {formatGiftValueShort(pg)} ({formatSolarVi(pg.gift_date)})
                        {pg.asset_revalued ? ` ≈ ${formatVND(pg.current_estimated_vnd)} nay` : ''}
                      </option>
                    ))}
                  </select>
                  {selectedPriorGift && enteredVndNum > 0 && (
                    <div style={{ marginTop: 6, color: 'var(--accent, #0f766e)' }}>
                      Tách nghĩa tình: <strong>Đáp lễ gốc {formatVND(Math.min(enteredVndNum, selectedPriorGift.current_estimated_vnd))}</strong>
                      {' · '}<strong>Đi thêm {formatVND(Math.max(0, enteredVndNum - selectedPriorGift.current_estimated_vnd))}</strong>
                    </div>
                  )}
                </div>
              )}

              {funeralNote && (
                <div style={{ padding: 8, borderRadius: 8, background: 'var(--surface-elevated)', fontSize: '12px', color: 'var(--ink-secondary)' }}>
                  🕊 {funeralNote}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className="field">
                  <span className="field-label">Loại dịp</span>
                  <select className="select" value={eventType} onChange={(e) => setEventType(e.target.value as SocialEventType)}>
                    {SOCIAL_EVENT_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Tính chất đối ứng</span>
                  <select className="select" value={reciprocity} onChange={(e) => setReciprocity(e.target.value as GiftReciprocityType)}>
                    {(Object.keys(GIFT_RECIPROCITY_LABELS) as GiftReciprocityType[]).map((k) => (
                      <option key={k} value={k}>{GIFT_RECIPROCITY_LABELS[k]}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Gắn vào sự kiện (tuỳ chọn)</span>
                  <select className="select" value={eventId} onChange={(e) => {
                    setEventId(e.target.value);
                    const ev = events.find((x) => x.id === Number(e.target.value));
                    if (ev) {
                      setEventType(ev.event_type);
                      if (!eventTitle) setEventTitle(ev.title);
                    }
                  }}>
                    <option value="">— Không gắn —</option>
                    {events.filter((x) => !x.is_archived).map((ev) => (
                      <option key={ev.id} value={ev.id}>{ev.title}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Ngày ghi nhận</span>
                  <input type="date" className="input" value={giftDate} onChange={(e) => setGiftDate(e.target.value)} />
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className="field">
                  <span className="field-label">Tên sự kiện / Dịp cụ thể</span>
                  <input className="input" value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} placeholder="VD: Đám cưới anh Nam, Đầy tháng bé Bống..." />
                </label>
                <label className="field">
                  <span className="field-label">Khách của (chủ tiệc)</span>
                  <input className="input" value={invitedBy} onChange={(e) => setInvitedBy(e.target.value)} placeholder="VD: Nhà trai, Nhà gái, Bạn bè..." />
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className="field">
                  <span className="field-label">Hình thức mừng / viếng</span>
                  <select className="select" value={giftForm} onChange={(e) => {
                    const next = e.target.value as GiftFormKind;
                    setGiftForm(next);
                    if (next === 'gold') {
                      setAssetUnit('chỉ');
                      setAssetQuoteCode('UNBRANDED:GOLD_9999');
                      setAssetLabel('Vàng nhẫn trơn 9999');
                    } else if (next === 'silver') {
                      setAssetUnit('lượng');
                      setAssetQuoteCode(silverQuotes[0]?.code || 'MANUAL:SILVER');
                      setAssetLabel(silverQuotes[0]?.name || 'Bạc tích lũy');
                    } else if (next === 'fx') {
                      setAssetUnit('USD');
                      setAssetQuoteCode(fxQuotes[0]?.code || 'FX:USD');
                      setAssetLabel('Ngoại tệ');
                    }
                  }}>
                    {(Object.keys(GIFT_FORM_LABELS) as GiftFormKind[]).map((k) => (
                      <option key={k} value={k}>{GIFT_FORM_LABELS[k]}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Cách đi</span>
                  <select className="select" value={attendance} onChange={(e) => setAttendance(e.target.value as GiftAttendanceMode)}>
                    {(Object.keys(GIFT_ATTENDANCE_LABELS) as GiftAttendanceMode[]).map((k) => (
                      <option key={k} value={k}>{GIFT_ATTENDANCE_LABELS[k]}</option>
                    ))}
                  </select>
                </label>
              </div>

              {attendance === 'proxy' && (
                <input className="input" placeholder="Gửi nhờ qua ai? (VD: Anh Hùng cầm hộ)" value={proxyPerson} onChange={(e) => setProxyPerson(e.target.value)} />
              )}

              {(giftForm === 'gold' || giftForm === 'silver' || giftForm === 'fx') && (
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-elevated)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label className="field">
                    <span className="field-label">Loại tài sản / Đối chiếu giá (hỗ trợ vàng không thương hiệu)</span>
                    <select
                      className="select"
                      value={assetQuoteCode}
                      onChange={(e) => {
                        const code = e.target.value;
                        setAssetQuoteCode(code);
                        let nextUnit = assetUnit;
                        const unbranded = UNBRANDED_GOLD_PRESETS.find((p) => p.code === code);
                        if (unbranded) {
                          setAssetLabel(unbranded.name);
                          nextUnit = unbranded.defaultUnit;
                          setAssetUnit(nextUnit);
                        } else {
                          const q = quotes.find((x) => x.code === code);
                          if (q) {
                            setAssetLabel(q.name);
                            nextUnit = q.unit === 'VND' ? q.code.replace('FX:', '') : q.unit;
                            setAssetUnit(nextUnit);
                          }
                        }
                        applyUnbrandedOrQuotePrice(code, nextUnit, assetQty);
                      }}
                    >
                      {giftForm === 'gold' && (
                        <optgroup label="Vàng không thương hiệu / Vàng tiệm">
                          {UNBRANDED_GOLD_PRESETS.map((p) => (
                            <option key={p.code} value={p.code}>{p.name}</option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Theo bảng giá thị trường">
                        {(giftForm === 'gold' ? goldQuotes : giftForm === 'silver' ? silverQuotes : fxQuotes).map((q) => (
                          <option key={q.code} value={q.code}>{q.name}</option>
                        ))}
                      </optgroup>
                    </select>
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <input type="number" step="any" min="0.0001" className="input mono" placeholder="Số lượng" value={assetQty} onChange={(e) => {
                      setAssetQty(e.target.value);
                      applyUnbrandedOrQuotePrice(assetQuoteCode, assetUnit, e.target.value);
                    }} />
                    <input className="input" placeholder="Đơn vị (chỉ, lượng, USD...)" value={assetUnit} onChange={(e) => setAssetUnit(e.target.value)} />
                  </div>
                  {!editing && (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12.5px' }}>
                      <input type="checkbox" checked={syncPrecious} onChange={(e) => setSyncPrecious(e.target.checked)} />
                      <span>Đồng bộ cộng/trừ vào Sổ Vàng, Bạc &amp; Ngoại tệ</span>
                    </label>
                  )}
                </div>
              )}

              {giftForm === 'in_kind' && (
                <input className="input" placeholder="Mô tả quà (VD: Tranh gỗ, rượu vang, bộ ấm chén...)" value={inKindDesc} onChange={(e) => setInKindDesc(e.target.value)} />
              )}

              <label className="field">
                <span className="field-label">
                  {giftForm === 'in_kind' ? 'Giá trị quy đổi ước tính (VNĐ)' : 'Số tiền ghi nhận (VNĐ)'}
                </span>
                <input type="number" min={0} className="input mono" placeholder="VD: 500000" value={amountVnd} onChange={(e) => setAmountVnd(e.target.value)} />
              </label>

              {canLinkMoneyTx && (
                <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-elevated)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: '12.5px', fontWeight: 600 }}>
                    Liên kết Sổ Giao dịch{' '}
                    {giftForm !== 'cash' && giftForm !== 'transfer' && (
                      <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>
                        (nếu bạn mua {GIFT_FORM_LABELS[giftForm].toLowerCase()} mới bằng tiền/CK)
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${txLinkMode === 'none' ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => {
                        setTxLinkMode('none');
                        setCreateTx(false);
                        setLinkedTxId(null);
                        if (!editing && (giftForm === 'gold' || giftForm === 'silver' || giftForm === 'fx')) {
                          setSyncPrecious(true);
                        }
                      }}
                    >
                      Không gắn GD
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${txLinkMode === 'link_existing' ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => {
                        setTxLinkMode('link_existing');
                        setCreateTx(false);
                        if (!editing && direction === 'given' && (giftForm === 'gold' || giftForm === 'silver' || giftForm === 'fx')) {
                          setSyncPrecious(false);
                        }
                      }}
                    >
                      <Link2 size={13} />
                      <span>Gắn GD có sẵn</span>
                    </button>
                    {!editing && (
                      <button
                        type="button"
                        className={`btn btn-sm ${txLinkMode === 'create_new' ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={() => {
                          setTxLinkMode('create_new');
                          setCreateTx(true);
                          setLinkedTxId(null);
                          if (direction === 'given' && (giftForm === 'gold' || giftForm === 'silver' || giftForm === 'fx')) {
                            setSyncPrecious(false);
                          }
                        }}
                      >
                        <Plus size={13} />
                        <span>Tạo GD mới</span>
                      </button>
                    )}
                  </div>

                  {txLinkMode === 'link_existing' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {linkedTxId && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '6px 9px',
                            borderRadius: 8,
                            background: 'rgba(16,185,129,0.1)',
                            border: '1px solid rgba(16,185,129,0.3)',
                            fontSize: '12px',
                          }}
                        >
                          <span>
                            Đã gắn giao dịch <strong className="mono">#{linkedTxId}</strong>
                          </span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {onInspectTransaction && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => onInspectTransaction(linkedTxId)}
                              >
                                <ExternalLink size={12} /> Xem
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setLinkedTxId(null)}
                            >
                              <Unlink size={12} /> Gỡ
                            </button>
                          </div>
                        </div>
                      )}
                      {editing && linkedTxId && (
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12px' }}>
                          <input
                            type="checkbox"
                            checked={syncLinkedTx}
                            onChange={(e) => setSyncLinkedTx(e.target.checked)}
                          />
                          <span>Đồng bộ số tiền &amp; ngày sang GD thủ công (chỉ áp dụng nếu là GD tự tạo)</span>
                        </label>
                      )}
                      <input
                        className="input"
                        placeholder="Tìm GD theo tên người chuyển, nội dung hoặc số tiền..."
                        value={txSearchQuery}
                        onChange={(e) => setTxSearchQuery(e.target.value)}
                      />
                      <div
                        style={{
                          maxHeight: 165,
                          overflowY: 'auto',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 8,
                          padding: 4,
                        }}
                      >
                        {txCandidatesLoading ? (
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: 8, textAlign: 'center' }}>
                            Đang tìm giao dịch khớp...
                          </div>
                        ) : txCandidates.length === 0 ? (
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: 8, textAlign: 'center' }}>
                            Không có giao dịch chưa liên kết phù hợp.
                          </div>
                        ) : (
                          txCandidates.map((cand) => {
                            const selected = linkedTxId === cand.id;
                            return (
                              <button
                                key={cand.id}
                                type="button"
                                onClick={() => setLinkedTxId(selected ? null : cand.id)}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 8,
                                  padding: '6px 8px',
                                  borderRadius: 7,
                                  border: selected ? '1.5px solid var(--brand)' : '1px solid transparent',
                                  background: selected ? 'rgba(16,185,129,0.1)' : 'transparent',
                                  textAlign: 'left',
                                  cursor: 'pointer',
                                  color: 'inherit',
                                  width: '100%',
                                }}
                              >
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div style={{ fontSize: '12px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    #{cand.id} · {cand.bank_name} · {cand.transaction_date.slice(0, 10)}
                                    {cand.sender_name ? ` · ${cand.sender_name}` : ''}
                                  </div>
                                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {cand.description || '(Không có nội dung)'}
                                  </div>
                                  {cand.reasons.length > 0 && (
                                    <div style={{ fontSize: '11px', color: '#059669' }}>
                                      {cand.reasons.join(' · ')}
                                    </div>
                                  )}
                                </div>
                                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                  <div className="mono" style={{ fontSize: '12px', fontWeight: 700, color: cand.transaction_type === 'debit' ? 'var(--danger)' : '#059669' }}>
                                    {cand.transaction_type === 'debit' ? '-' : '+'}
                                    {formatVND(cand.amount)}
                                  </div>
                                  {selected && (
                                    <span style={{ fontSize: '11px', color: '#059669', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                                      <Check size={11} /> Đang chọn
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {!editing && txLinkMode === 'create_new' && (
                    <>
                      <select className="select" value={txEndpoint} onChange={(e) => setTxEndpoint(e.target.value)}>
                        <option value="">Ví tiền mặt mặc định</option>
                        {activeWallets.length > 0 && (
                          <optgroup label="Ví &amp; Quỹ">
                            {activeWallets.map((w) => (
                              <option key={`wallet:${w.wallet.id}`} value={`wallet:${w.wallet.id}`}>
                                {w.wallet.name} ({formatVND(w.current_balance)})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {bankAccounts.length > 0 && (
                          <optgroup label="Tài khoản ngân hàng">
                            {bankAccounts.map((a) => (
                              <option key={`bank:${a.id}`} value={`bank:${a.id}`}>
                                {a.bank_name} · {a.account_number}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12px' }}>
                        <input type="checkbox" checked={excludeReport} onChange={(e) => setExcludeReport(e.target.checked)} />
                        <span>Ẩn khỏi báo cáo thu chi thường kỳ (tránh phồng ảo thu nhập)</span>
                      </label>
                    </>
                  )}
                </div>
              )}

              <textarea className="input" rows={2} placeholder="Ghi chú thêm (tuỳ chọn)" value={note} onChange={(e) => setNote(e.target.value)} />

              <div className="modal-footer" style={{ padding: 0, marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={busy}>Huỷ</button>
                <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu ghi nhận'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Auto-Match Transactions Modal */}
      {autoMatchOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => !autoMatchAllBusy && setAutoMatchOpen(false)}
        >
          <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>🔗 Gợi ý khớp Hiếu Hỉ ↔ Giao dịch</strong>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAutoMatchOpen(false)}>Đóng</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                Tự động đối chiếu các mục Hiếu Hỉ chưa liên kết (tiền mặt, chuyển khoản, mua vàng/quà đi mừng) với các giao dịch chưa gắn trong sổ dựa trên số tiền, chiều thu/chi, ngày (±3 ngày) và tên khách.
              </div>
              {autoMatchLoading ? (
                <div style={{ padding: 20, textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                  Đang quét giao dịch phù hợp...
                </div>
              ) : autoMatchItems.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', fontSize: '13px', color: 'var(--text-muted)' }}>
                  Không tìm thấy cặp giao dịch nào khớp thêm. Bạn vẫn có thể mở <strong>Sửa</strong> từng mục để tìm và gắn thủ công.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {autoMatchItems.map((item) => {
                    const tx = item.best_tx;
                    return (
                      <div
                        key={item.gift.id}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: 'var(--surface-elevated)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <div style={{ fontSize: '13px', fontWeight: 600 }}>
                            {item.gift.contact_name} · {formatGiftValueShort(item.gift)}{' '}
                            <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '12px' }}>
                              ({item.gift.event_title} · {formatSolarVi(item.gift.gift_date)})
                            </span>
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                            ↳ <strong>GD #{tx.id}</strong> ({tx.bank_name} · {tx.transaction_date.slice(0, 10)}) ·{' '}
                            <span className="mono" style={{ fontWeight: 600 }}>
                              {tx.transaction_type === 'debit' ? '-' : '+'}
                              {formatVND(tx.amount)}
                            </span>
                            {tx.sender_name ? ` · ${tx.sender_name}` : ''}
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {tx.description || '(Không có nội dung)'}
                          </div>
                          <div style={{ fontSize: '11px', color: '#059669' }}>
                            {tx.reasons.join(' · ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={autoMatchBusyId === item.gift.id || autoMatchAllBusy}
                          onClick={() => void handleApplySingleAutoMatch(item.gift.id, tx.id)}
                        >
                          <Link2 size={13} />
                          <span>{autoMatchBusyId === item.gift.id ? 'Đang gắn...' : 'Gắn'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAutoMatchOpen(false)} disabled={autoMatchAllBusy}>
                Đóng
              </button>
              {autoMatchItems.length > 1 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={autoMatchAllBusy}
                  onClick={() => void handleApplyAllAutoMatches()}
                >
                  <Check size={13} />
                  <span>{autoMatchAllBusy ? 'Đang gắn tất cả...' : `Gắn tất cả (${autoMatchItems.length})`}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Batch Envelope Modal */}
      {batchOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => !batchBusy && closeBatch()}>
          <div className="modal-card" style={{ maxWidth: 740 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>⚡ Kiểm phong bì nhanh (nhập hàng loạt)</strong>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeBatch}>Đóng</button>
            </div>
            <form onSubmit={(e) => void handleSaveBatch(e)} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
                <select className="select" value={batchEventId} onChange={(e) => {
                  setBatchEventId(e.target.value);
                  const ev = events.find((x) => x.id === Number(e.target.value));
                  if (ev) {
                    setBatchEventType(ev.event_type);
                    setBatchEventTitle(ev.title);
                  }
                }}>
                  <option value="">— Không gắn sự kiện —</option>
                  {events.filter((x) => !x.is_archived).map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.title}</option>
                  ))}
                </select>
                <input className="input" placeholder="Tên dịp (VD: Đám cưới nhà mình)" value={batchEventTitle} onChange={(e) => setBatchEventTitle(e.target.value)} />
                <input type="date" className="input" value={batchDate} onChange={(e) => setBatchDate(e.target.value)} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto', overflowX: 'auto' }}>
                {batchRows.map((row, idx) => (
                  <div key={row.key} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 0.9fr 1fr auto', gap: 6, alignItems: 'center', minWidth: 500 }}>
                    <input
                      className="input"
                      placeholder={`Khách #${idx + 1}`}
                      value={row.contact_name}
                      onChange={(e) => setBatchRows((prev) => prev.map((x) => x.key === row.key ? { ...x, contact_name: e.target.value } : x))}
                    />
                    <select
                      className="select"
                      value={row.relation_group}
                      onChange={(e) => setBatchRows((prev) => prev.map((x) => x.key === row.key ? { ...x, relation_group: e.target.value as EventRelationGroup } : x))}
                    >
                      {RELATION_GROUP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    <select
                      className="select"
                      value={row.gift_form}
                      onChange={(e) => setBatchRows((prev) => prev.map((x) => x.key === row.key ? { ...x, gift_form: e.target.value as GiftFormKind } : x))}
                    >
                      <option value="cash">TM</option>
                      <option value="transfer">CK</option>
                      <option value="gold">Vàng</option>
                    </select>
                    <input
                      type="number"
                      className="input mono"
                      placeholder="Số tiền VNĐ"
                      value={row.amount_vnd}
                      onChange={(e) => setBatchRows((prev) => prev.map((x) => x.key === row.key ? { ...x, amount_vnd: e.target.value } : x))}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setBatchRows((prev) => prev.length > 1 ? prev.filter((x) => x.key !== row.key) : prev)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBatchRows((prev) => [...prev, makeBatchRow(prev.length + 1)])}>
                  + Thêm dòng
                </button>
                <div style={{ fontSize: '13.5px' }}>
                  Tổng tiền đang nhập: <strong className="mono">{formatVND(batchTotal)}</strong>
                </div>
              </div>

              <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-elevated)', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12.5px' }}>
                  <input type="checkbox" checked={batchCreateTx} onChange={(e) => setBatchCreateTx(e.target.checked)} />
                  <span>Ghi 1 giao dịch tổng vào ví / TK:</span>
                </label>
                <select className="select" value={batchEndpoint} onChange={(e) => setBatchEndpoint(e.target.value)}>
                  <option value="">Ví tiền mặt mặc định</option>
                  {activeWallets.map((w) => <option key={`w:${w.wallet.id}`} value={`wallet:${w.wallet.id}`}>{w.wallet.name}</option>)}
                  {bankAccounts.map((a) => <option key={`b:${a.id}`} value={`bank:${a.id}`}>{a.bank_name} · {a.account_number}</option>)}
                </select>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '12px' }}>
                  <input type="checkbox" checked={batchExcludeReport} onChange={(e) => setBatchExcludeReport(e.target.checked)} />
                  <span>Ẩn khỏi báo cáo thu nhập tháng</span>
                </label>
              </div>

              <div className="modal-footer" style={{ padding: 0, marginTop: 4 }}>
                <button type="button" className="btn btn-secondary" onClick={closeBatch} disabled={batchBusy}>Huỷ</button>
                <button type="submit" className="btn btn-primary" disabled={batchBusy}>{batchBusy ? 'Đang lưu...' : 'Lưu toàn bộ phong bì'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
