import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, RotateCw, Trash2, Clock, FileCode2, Send, ArrowRight, ArrowLeftRight, Printer, Volume2, Pencil, Check, Tag, Plus, Eye, EyeOff, HandCoins, CreditCard, Coins, ChevronDown, Wallet, CalendarHeart } from 'lucide-react';
import { VIETQR_BANKS } from '../../shared/banks';
import type { CategoryRecord, CreditCardSummary, KnownAccountOption, DebtDirection, DebtRecord, EventContactSummary, EventRelationGroup, GiftFormKind, GiftReciprocityType, PersonalEventSummary, PreciousHoldingRecord, PreciousQuoteRecord, SocialEventType, SocialGiftRecord, SocialGiftViewRecord, TransactionDirection, TransactionRecord, TransactionTagRecord, WalletSummary } from '../../shared/types';
import { UNBRANDED_GOLD_PRESETS, resolveUnbrandedGoldUnitPrice } from '../../shared/precious-assets';
import { formatGiftValueShort, GIFT_FORM_LABELS, GIFT_RECIPROCITY_LABELS, RELATION_GROUP_OPTIONS, SOCIAL_EVENT_TYPE_LABELS, SOCIAL_EVENT_TYPE_OPTIONS } from '../../shared/social-events';
import { WALLET_TYPE_LABELS } from '../../shared/wallets';
import { formatVND } from '../../shared/vietqr';
import { buildTransactionTtsPrompt } from '../../shared/vn-speech';
import { api } from '../api';
import { speakVietnamese, unlockAudioEngine } from '../audio';
import { loadVoicePrefs } from '../realtime';
import { CopyButton, CopyChip, useToast } from './Toast';
import { getParseMethodBadge } from '../parse-method';
import { formatTransactionCode } from '../../shared/display-code';
import { BankBadge, formatShortDateTime, StatusBadge } from '../views/DashboardView';

interface TransactionDetailDrawerProps {
  transactionId: number | null;
  refreshTrigger?: number;
  onClose: () => void;
  onChanged: () => void;
  onNavigate?: (tab: string) => void;
  onPrintTransaction?: (tx: TransactionRecord) => void;
}

interface TransactionEditDraft {
  amount: string;
  transaction_type: TransactionDirection;
  bank_code: string;
  transaction_date: string;
  order_id: string;
  reference_code: string;
  account_number: string;
  balance_after: string;
  sender_name: string;
  description: string;
  note: string;
}

function isoToVnDatetimeLocal(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 7 * 3600 * 1000).toISOString().slice(0, 19);
}

function vnDatetimeLocalToIso(val: string): string {
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+07:00`;
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed.replace(' ', 'T')}+07:00`;
  }
  return trimmed;
}

function parseVndDigitsInput(raw: string): number | null {
  const cleaned = raw.replace(/[.,\s]/g, '').trim();
  if (!cleaned) return null;
  if (!/^\d+$/.test(cleaned)) return Number.NaN;
  const num = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(num) ? num : Number.NaN;
}

function formatPrettyPayload(raw: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return raw;
    }
  }
  return raw;
}

export function TransactionDetailDrawer({
  transactionId,
  refreshTrigger = 0,
  onClose,
  onChanged,
  onNavigate,
  onPrintTransaction,
}: TransactionDetailDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const prevTxIdRef = useRef<number | null>(null);
  const [tx, setTx] = useState<TransactionRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [quickNote, setQuickNote] = useState('');
  const [savingQuickNote, setSavingQuickNote] = useState(false);
  const [previewReceiptOpen, setPreviewReceiptOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resendWebhooks, setResendWebhooks] = useState(false);
  const [draft, setDraft] = useState<TransactionEditDraft | null>(null);
  const [allTags, setAllTags] = useState<TransactionTagRecord[]>([]);
  const [allCategories, setAllCategories] = useState<CategoryRecord[]>([]);
  const [savingCat, setSavingCat] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<KnownAccountOption[]>([]);
  const [wallets, setWallets] = useState<WalletSummary[]>([]);
  const [selectedWalletId, setSelectedWalletId] = useState<string>('');
  const [draftWalletId, setDraftWalletId] = useState<number | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [drawerTagOpen, setDrawerTagOpen] = useState(false);
  const [drawerTagSearch, setDrawerTagSearch] = useState('');
  const [debtPanelOpen, setDebtPanelOpen] = useState(false);
  const [debtMode, setDebtMode] = useState<'new' | 'attach'>('new');
  const [debtDirection, setDebtDirection] = useState<DebtDirection>('lend');
  const [debtCounterparty, setDebtCounterparty] = useState('');
  const [debtTitle, setDebtTitle] = useState('');
  const [activeDebts, setActiveDebts] = useState<DebtRecord[]>([]);
  const [selectedDebtId, setSelectedDebtId] = useState<string>('');
  const [debtBusy, setDebtBusy] = useState(false);
  const [ccPanelOpen, setCcPanelOpen] = useState(false);
  const [ccCards, setCcCards] = useState<CreditCardSummary[]>([]);
  const [instPanelOpen, setInstPanelOpen] = useState(false);
  const [instMode, setInstMode] = useState<'create' | 'link_period' | 'link_refund'>('create');
  const [instCardId, setInstCardId] = useState('');
  const [instPlanId, setInstPlanId] = useState('');
  const [instTitle, setInstTitle] = useState('');
  const [instMonths, setInstMonths] = useState('6');
  const [instRate, setInstRate] = useState('0');
  const [instFee, setInstFee] = useState('0');
  const [instConvertedDate, setInstConvertedDate] = useState(() => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10));
  const [instBusy, setInstBusy] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string>('');
  const [ccNote, setCcNote] = useState('');
  const [ccBusy, setCcBusy] = useState(false);

  useEffect(() => {
    setQuickNote(tx?.note || '');
  }, [tx?.id, tx?.note]);

  useEffect(() => {
    setDebtPanelOpen(false);
    setCcPanelOpen(false);
    setCcNote('');
  }, [transactionId]);
  const [tagBusy, setTagBusy] = useState(false);
  const [togglingReport, setTogglingReport] = useState(false);
  const [linkedPrecious, setLinkedPrecious] = useState<PreciousHoldingRecord | null>(null);
  const [preciousPanelOpen, setPreciousPanelOpen] = useState(false);
  const [preciousQuotes, setPreciousQuotes] = useState<PreciousQuoteRecord[]>([]);
  const [precAssetType, setPrecAssetType] = useState<'gold' | 'silver' | 'fx'>('gold');
  const [precQuoteCode, setPrecQuoteCode] = useState('');
  const [precQty, setPrecQty] = useState('1');
  const [precUnitPrice, setPrecUnitPrice] = useState('');
  const [precNote, setPrecNote] = useState('');
  const [precExcludeReport, setPrecExcludeReport] = useState(true);
  const [precBusy, setPrecBusy] = useState(false);
  const [linkedSocialGift, setLinkedSocialGift] = useState<SocialGiftRecord | null>(null);
  const [socialGiftPanelOpen, setSocialGiftPanelOpen] = useState(false);
  const [evContacts, setEvContacts] = useState<EventContactSummary[]>([]);
  const [evItems, setEvItems] = useState<PersonalEventSummary[]>([]);
  const [evUnlinkedGifts, setEvUnlinkedGifts] = useState<SocialGiftViewRecord[]>([]);
  const [sgMode, setSgMode] = useState<'create' | 'existing'>('create');
  const [sgExistingGiftId, setSgExistingGiftId] = useState('');
  const [sgGiftForm, setSgGiftForm] = useState<GiftFormKind>('transfer');
  const [sgAssetQty, setSgAssetQty] = useState('1');
  const [sgAssetUnit, setSgAssetUnit] = useState('chỉ');
  const [sgAssetLabel, setSgAssetLabel] = useState('');
  const [sgInKindDesc, setSgInKindDesc] = useState('');
  const [sgInvitedBy, setSgInvitedBy] = useState('');
  const [sgContactId, setSgContactId] = useState('');
  const [sgNewContactName, setSgNewContactName] = useState('');
  const [sgNewContactGroup, setSgNewContactGroup] = useState<EventRelationGroup>('friend');
  const [sgEventType, setSgEventType] = useState<SocialEventType>('wedding');
  const [sgEventId, setSgEventId] = useState('');
  const [sgEventTitle, setSgEventTitle] = useState('');
  const [sgReciprocity, setSgReciprocity] = useState<GiftReciprocityType>('initial');
  const [sgExcludeReport, setSgExcludeReport] = useState(false);
  const [sgNote, setSgNote] = useState('');
  const [sgBusy, setSgBusy] = useState(false);
  const { notify } = useToast();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (transactionId !== null) {
      if (!dlg.open) dlg.showModal();
      const isNewTx = prevTxIdRef.current !== transactionId;
      prevTxIdRef.current = transactionId;
      if (isNewTx) {
        setLoading(true);
        setConfirmDelete(false);
        setIsEditing(false);
        setResendWebhooks(false);
        setDraft(null);
      }
      let cancelled = false;
      void api
        .getTransactionPreciousHolding(transactionId)
        .then((res) => {
          if (!cancelled) setLinkedPrecious(res.data || null);
        })
        .catch(() => {
          if (!cancelled) setLinkedPrecious(null);
        });
      void api
        .getTransactionSocialGift(transactionId)
        .then((res) => {
          if (!cancelled) setLinkedSocialGift(res.data || null);
        })
        .catch(() => {
          if (!cancelled) setLinkedSocialGift(null);
        });
      void api
        .getTransaction(transactionId)
        .then((res) => {
          if (!cancelled) setTx(res.data);
        })
        .catch((err) => {
          if (!cancelled && isNewTx) {
            notify(err instanceof Error ? err.message : 'Lỗi tải chi tiết giao dịch', 'error');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    } else {
      prevTxIdRef.current = null;
      if (dlg.open) dlg.close();
      setTx(null);
      setLoading(false);
      setConfirmDelete(false);
      setIsEditing(false);
      setResendWebhooks(false);
      setDraft(null);
      setLinkedPrecious(null);
      setPreciousPanelOpen(false);
      setLinkedSocialGift(null);
      setSocialGiftPanelOpen(false);
    }
  }, [transactionId, refreshTrigger, notify]);

  useEffect(() => {
    if (transactionId === null) return;
    let cancelled = false;
    void api
      .listTransactionTags()
      .then((res) => {
        if (!cancelled) setAllTags(res.data);
      })
      .catch(() => {});
    void api
      .listCategories(true)
      .then((res) => {
        if (!cancelled) setAllCategories(res.data || []);
      })
      .catch(() => {});
    void api
      .listKnownAccounts()
      .then((res) => {
        if (!cancelled) setSavedAccounts(res.data || []);
      })
      .catch(() => {});
    void api
      .listCreditCards()
      .then((res) => {
        if (!cancelled) setCcCards(res.data?.cards || []);
      })
      .catch(() => {});
    void api
      .listWallets()
      .then((res) => {
        if (!cancelled) setWallets(res.data?.wallets || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [transactionId, refreshTrigger]);

  useEffect(() => {
    setSelectedWalletId(tx?.wallet_id ? String(tx.wallet_id) : '');
  }, [tx?.id, tx?.wallet_id]);

  const activeWallets = useMemo(
    () => wallets.filter((w) => !w.wallet.is_archived),
    [wallets],
  );

  const linkedWallet = useMemo(
    () => (tx?.wallet_id ? wallets.find((w) => w.wallet.id === tx.wallet_id) || null : null),
    [tx?.wallet_id, wallets],
  );

  const matchedCreditCard = useMemo(() => {
    if (!tx || ccCards.length === 0) return null;
    const byTxRef = ccCards.find(
      (c) =>
        (c.recent_transactions || []).some((rt) => rt.id === tx.id) ||
        (c.installments || []).some(
          (pl) =>
            pl.origin_transaction_id === tx.id ||
            pl.refund_transaction_id === tx.id ||
            (pl.payments || []).some((pm) => pm.transaction_id === tx.id),
        ),
    );
    if (byTxRef) return byTxRef;
    const txTail = (tx.account_number || '').replace(/\D+/g, '').slice(-4);
    if (txTail.length >= 4) {
      const byTail = ccCards.find(
        (c) => c.card.account_number.replace(/\D+/g, '').slice(-4) === txTail,
      );
      if (byTail) return byTail;
    }
    return null;
  }, [tx, ccCards]);

  const handleToggleReportExclude = async () => {
    if (!tx || togglingReport) return;
    const nextVal = !tx.exclude_from_report;
    setTogglingReport(true);
    try {
      const res = await api.updateTransaction(tx.id, { exclude_from_report: nextVal });
      setTx(res.data);
      notify(
        nextVal
          ? `Đã ẩn giao dịch #${tx.id} khỏi báo cáo thu chi`
          : `Đã hiện lại giao dịch #${tx.id} trong báo cáo thu chi`,
      );
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cập nhật trạng thái báo cáo thất bại', 'error');
    } finally {
      setTogglingReport(false);
    }
  };

  const [transferCandidates, setTransferCandidates] = useState<Array<{
    id: number;
    bank_code: string;
    bank_name: string;
    account_number: string | null;
    amount: number;
    transaction_type: 'credit' | 'debit';
    transaction_date: string | null;
    created_at: string;
    exclude_from_report: boolean;
    diff_minutes: number | null;
  }>>([]);
  const [pairingTransferId, setPairingTransferId] = useState<number | null>(null);

  useEffect(() => {
    if (!tx || tx.exclude_from_report) {
      setTransferCandidates([]);
      return;
    }
    let cancelled = false;
    void api
      .getInternalTransferCandidates(tx.id)
      .then((res) => {
        if (!cancelled) setTransferCandidates(res.data || []);
      })
      .catch(() => {
        if (!cancelled) setTransferCandidates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tx?.id, tx?.exclude_from_report]);

  const handlePairInternalTransfer = async (candidateId: number) => {
    if (!tx || pairingTransferId !== null) return;
    setPairingTransferId(candidateId);
    try {
      await api.markInternalTransfer([tx.id, candidateId]);
      const refreshed = await api.getTransaction(tx.id);
      setTx(refreshed.data);
      setTransferCandidates([]);
      notify(`Đã ghép cặp chuyển nội bộ #${tx.id} ↔ #${candidateId} và ẩn khỏi báo cáo`);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không ghép được giao dịch nội bộ', 'error');
    } finally {
      setPairingTransferId(null);
    }
  };

  const openDebtPanel = async (mode: 'new' | 'attach') => {
    if (!tx) return;
    setDebtMode(mode);
    setDebtDirection(tx.transaction_type === 'debit' ? 'lend' : 'borrow');
    setDebtCounterparty(tx.sender_name || '');
    setDebtTitle(tx.description || `Giao dịch #${tx.id}`);
    setDebtPanelOpen(true);
    try {
      const res = await api.listDebts({ status: 'active' });
      setActiveDebts(res.items || []);
      if (res.items && res.items.length > 0 && !selectedDebtId) {
        setSelectedDebtId(String(res.items[0].id));
      }
    } catch {
      // ignore
    }
  };

  const handleConvertTxToDebt = async () => {
    if (!tx) return;
    const counterparty = debtCounterparty.trim() || tx.sender_name || 'Đối tác';
    const title = debtTitle.trim() || tx.description || `Giao dịch #${tx.id}`;
    setDebtBusy(true);
    try {
      await api.createDebt({
        direction: debtDirection,
        counterparty_name: counterparty,
        title,
        principal_amount: tx.amount,
        started_at: (tx.transaction_date || tx.created_at).slice(0, 10),
        note: `Tạo từ giao dịch #${tx.id}`,
        linked_transaction_id: tx.id,
        create_transaction: false,
      });
      notify(debtDirection === 'lend' ? 'Đã tạo khoản Cho vay từ giao dịch!' : 'Đã tạo khoản Đi vay từ giao dịch!');
      setDebtPanelOpen(false);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể tạo khoản vay/nợ', 'error');
    } finally {
      setDebtBusy(false);
    }
  };

  const openCcRepayPanel = async () => {
    if (!tx) return;
    setCcPanelOpen(true);
    setInstPanelOpen(false);
    setDebtPanelOpen(false);
    try {
      const res = await api.listCreditCards();
      const cards = res.data?.cards || [];
      setCcCards(cards);
      if (cards.length > 0 && !selectedCardId) {
        setSelectedCardId(String(cards[0].card.id));
      }
    } catch {
      // ignore
    }
  };

  const openInstallmentPanel = async (mode: 'create' | 'link_period' | 'link_refund') => {
    if (!tx) return;
    setInstMode(mode);
    setInstPanelOpen(true);
    setCcPanelOpen(false);
    setDebtPanelOpen(false);
    setInstTitle((tx.description || '').slice(0, 60));
    setInstConvertedDate(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10));
    try {
      const res = await api.listCreditCards();
      const cards = res.data?.cards || [];
      setCcCards(cards);
      if (cards.length > 0) {
        const txTail = (tx.account_number || '').replace(/\D+/g, '').slice(-4);
        const matched = txTail
          ? cards.find((c) => c.card.account_number.replace(/\D+/g, '').slice(-4) === txTail)
          : undefined;
        const targetCard = matched || cards[0];
        setInstCardId(String(targetCard.card.id));
        const allPlans = cards.flatMap((c) => c.installments || []);
        const activePlans = allPlans.filter((pl) => pl.status === 'active');
        if (mode === 'link_period' && activePlans.length > 0) {
          setInstPlanId(String(activePlans[0].id));
        } else if (mode === 'link_refund' && allPlans.length > 0) {
          setInstPlanId(String(allPlans[0].id));
        } else {
          setInstPlanId('');
        }
      }
    } catch {
      // ignore
    }
  };

  const handleInstallmentAction = async () => {
    if (!tx) return;
    setInstBusy(true);
    try {
      if (instMode === 'create') {
        if (!instCardId) {
          notify('Vui lòng chọn thẻ tín dụng', 'error');
          return;
        }
        const purchaseDate = (tx.transaction_date || tx.created_at || '').slice(0, 10);
        await api.createCreditCardInstallment(Number(instCardId), {
          title: instTitle.trim() || tx.description || 'Khoản trả góp',
          total_amount: tx.amount,
          total_months: Math.max(2, Math.min(60, Math.trunc(Number(instMonths || 6)))),
          interest_rate_pct: Math.max(0, Number(instRate || 0)),
          fee_amount: Math.max(0, Math.round(Number(instFee.replace(/[^\d]/g, '') || 0))),
          purchase_date: /^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) ? purchaseDate : undefined,
          converted_date: instConvertedDate || undefined,
          origin_transaction_id: tx.id,
        });
        notify('Đã chuyển giao dịch sang kế hoạch trả góp mới');
      } else if (instMode === 'link_period') {
        if (!instPlanId) {
          notify('Vui lòng chọn kế hoạch trả góp', 'error');
          return;
        }
        await api.advanceCreditCardInstallment(Number(instPlanId), false, {
          transaction_id: tx.id,
          paid_at: tx.transaction_date || tx.created_at,
        });
        notify('Đã gắn giao dịch này vào kỳ trả góp tiếp theo');
      } else {
        if (!instPlanId) {
          notify('Vui lòng chọn kế hoạch trả góp', 'error');
          return;
        }
        await api.updateCreditCardInstallment(Number(instPlanId), {
          refund_transaction_id: tx.id,
        });
        notify('Đã gắn giao dịch hoàn tiền cho kế hoạch trả góp');
      }
      setInstPanelOpen(false);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thực hiện được thao tác trả góp', 'error');
    } finally {
      setInstBusy(false);
    }
  };

  const handleConvertTxToCcRepay = async () => {
    if (!tx || !selectedCardId) return;
    setCcBusy(true);
    try {
      await api.convertTransactionToCreditCardRepayment(tx.id, {
        card_id: Number(selectedCardId),
        note: ccNote.trim() || undefined,
      });
      const updated = await api.getTransaction(tx.id);
      setTx(updated.data);
      setCcPanelOpen(false);
      setCcNote('');
      notify(`Đã chuyển GD #${tx.id} thành thanh toán thẻ và ẩn khỏi báo cáo thu chi!`);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể chuyển thành thanh toán thẻ', 'error');
    } finally {
      setCcBusy(false);
    }
  };

  const openPreciousPanel = async () => {
    if (!tx) return;
    setPreciousPanelOpen(true);
    setCcPanelOpen(false);
    setDebtPanelOpen(false);
    try {
      const res = await api.getPreciousOverview();
      const quotes = res.data?.quotes || [];
      setPreciousQuotes(quotes);
      const firstMatch = quotes.find((q) => q.asset_type === precAssetType) || quotes[0];
      if (firstMatch) {
        setPrecQuoteCode(firstMatch.code);
        const qtyNum = Number(precQty) || 1;
        setPrecUnitPrice(String(Math.round(tx.amount / qtyNum)));
      }
    } catch {
      // ignore
    }
  };

  const handleSelectPreciousAsset = (nextType: 'gold' | 'silver' | 'fx') => {
    setPrecAssetType(nextType);
    const firstMatch = preciousQuotes.find((q) => q.asset_type === nextType);
    if (firstMatch) setPrecQuoteCode(firstMatch.code);
  };

  const handleUseCurrentQuoteForTx = () => {
    if (!tx) return;
    const unbranded = UNBRANDED_GOLD_PRESETS.find((p) => p.code === precQuoteCode);
    if (unbranded && precQuoteCode.startsWith('UNBRANDED:GOLD_')) {
      const resolved = resolveUnbrandedGoldUnitPrice(precQuoteCode, unbranded.defaultUnit, preciousQuotes);
      if (resolved && resolved.unitPrice > 0) {
        setPrecUnitPrice(String(Math.round(resolved.unitPrice)));
        setPrecQty(String(Math.round((tx.amount / resolved.unitPrice) * 10000) / 10000));
      }
      return;
    }
    const q = preciousQuotes.find((x) => x.code === precQuoteCode);
    if (!q) return;
    const price = tx.transaction_type === 'credit' ? q.sell_price || q.buy_price : q.buy_price || q.sell_price;
    if (price > 0) {
      setPrecUnitPrice(String(Math.round(price)));
      setPrecQty(String(Math.round((tx.amount / price) * 10000) / 10000));
    }
  };

  const handleConvertTxToPrecious = async () => {
    if (!tx) return;
    const unbranded = UNBRANDED_GOLD_PRESETS.find((p) => p.code === precQuoteCode);
    const q = preciousQuotes.find((x) => x.code === precQuoteCode);
    const qtyNum = Number(precQty);
    const unitPriceNum = Number(precUnitPrice);
    if ((!Number.isFinite(qtyNum) || qtyNum <= 0) && (!Number.isFinite(unitPriceNum) || unitPriceNum <= 0)) {
      notify('Vui lòng nhập số lượng hoặc đơn giá hợp lệ', 'error');
      return;
    }
    setPrecBusy(true);
    try {
      const res = await api.convertTransactionToPrecious(tx.id, {
        asset_type: precAssetType,
        quote_code: unbranded?.code || q?.code || `MANUAL:${precAssetType.toUpperCase()}`,
        brand_name: unbranded?.name || q?.name || (precAssetType === 'gold' ? 'Vàng' : precAssetType === 'silver' ? 'Bạc' : 'Ngoại tệ'),
        unit: unbranded?.defaultUnit || q?.unit || (precAssetType === 'silver' ? 'lượng' : precAssetType === 'fx' ? 'VND' : 'chỉ'),
        quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : undefined,
        unit_price: Number.isFinite(unitPriceNum) && unitPriceNum > 0 ? unitPriceNum : undefined,
        note: precNote.trim() || undefined,
        exclude_from_report: precExcludeReport,
      });
      setLinkedPrecious(res.data.holding);
      setPreciousPanelOpen(false);
      if (res.data.transaction_excluded) {
        const updated = await api.getTransaction(tx.id);
        setTx(updated.data);
      }
      notify(`Đã ghi GD #${tx.id} sang Sổ Vàng, Bạc & Ngoại tệ!`);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể liên kết giao dịch sang Sổ Vàng & Bạc', 'error');
    } finally {
      setPrecBusy(false);
    }
  };

  const openSocialGiftPanel = async () => {
    if (!tx) return;
    setSocialGiftPanelOpen(true);
    setPreciousPanelOpen(false);
    setCcPanelOpen(false);
    setDebtPanelOpen(false);
    setSgExcludeReport(tx.transaction_type === 'credit');
    setSgMode('create');
    setSgExistingGiftId('');
    setSgGiftForm(String(tx.bank_code || '').toUpperCase() === 'CASH' ? 'cash' : 'transfer');
    setSgAssetQty('1');
    setSgAssetUnit('chỉ');
    setSgAssetLabel('');
    setSgInKindDesc('');
    setSgInvitedBy('');
    setSgNewContactName(tx.sender_name || '');
    setSgEventTitle('');
    setSgNote(tx.description ? tx.description.slice(0, 160) : '');
    try {
      const res = await api.getEventsOverview();
      setEvContacts(res.data?.contacts || []);
      setEvItems((res.data?.events || []).filter((e) => !e.is_archived));
      const expectedDir = tx.transaction_type === 'credit' ? 'received' : 'given';
      const txAmt = Math.round(Number(tx.amount || 0));
      const unlinked = (res.data?.gifts || [])
        .filter((g) => !g.linked_transaction_id && g.direction === expectedDir)
        .sort((a, b) => {
          const aExact = (a.amount_vnd || a.current_estimated_vnd) === txAmt ? 1 : 0;
          const bExact = (b.amount_vnd || b.current_estimated_vnd) === txAmt ? 1 : 0;
          if (bExact !== aExact) return bExact - aExact;
          return b.gift_date.localeCompare(a.gift_date);
        });
      setEvUnlinkedGifts(unlinked);
      if (unlinked.length > 0 && (unlinked[0].amount_vnd || unlinked[0].current_estimated_vnd) === txAmt) {
        setSgExistingGiftId(String(unlinked[0].id));
      }
    } catch {
      // ignore
    }
  };

  const handleConvertTxToSocialGift = async () => {
    if (!tx) return;
    if (sgMode === 'existing') {
      if (!sgExistingGiftId) {
        notify('Vui lòng chọn mục Hiếu Hỉ đã có để gắn giao dịch', 'error');
        return;
      }
    } else if (!sgContactId && !sgNewContactName.trim()) {
      notify('Vui lòng chọn hoặc nhập tên người / hộ gia đình', 'error');
      return;
    }
    const isPrecious = sgGiftForm === 'gold' || sgGiftForm === 'silver' || sgGiftForm === 'fx';
    setSgBusy(true);
    try {
      const res = await api.convertTransactionToSocialGift(
        tx.id,
        sgMode === 'existing'
          ? {
              existing_gift_id: Number(sgExistingGiftId),
              exclude_from_report: sgExcludeReport,
            }
          : {
              contact_id: sgContactId ? Number(sgContactId) : null,
              new_contact_name: !sgContactId ? sgNewContactName.trim() : undefined,
              new_contact_relation_group: !sgContactId ? sgNewContactGroup : undefined,
              event_id: sgEventId ? Number(sgEventId) : null,
              event_type: sgEventType,
              event_title: sgEventTitle.trim() || SOCIAL_EVENT_TYPE_LABELS[sgEventType],
              invited_by: sgInvitedBy.trim() || undefined,
              reciprocity_type: sgReciprocity,
              gift_form: sgGiftForm,
              asset_quantity: isPrecious ? Math.max(0.01, Number(sgAssetQty) || 1) : null,
              asset_unit: isPrecious ? sgAssetUnit.trim() || 'chỉ' : null,
              asset_label: isPrecious ? sgAssetLabel.trim() || GIFT_FORM_LABELS[sgGiftForm] : null,
              in_kind_description: sgGiftForm === 'in_kind' ? sgInKindDesc.trim() : '',
              note: sgNote.trim() || undefined,
              exclude_from_report: sgExcludeReport,
            },
      );
      setLinkedSocialGift(res.data.gift);
      setSocialGiftPanelOpen(false);
      if (res.data.transaction_excluded) {
        const updated = await api.getTransaction(tx.id);
        setTx(updated.data);
      }
      notify(`Đã liên kết GD #${tx.id} sang Sổ Hiếu Hỉ!`);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể liên kết giao dịch sang Sổ Hiếu Hỉ', 'error');
    } finally {
      setSgBusy(false);
    }
  };

  const handleAttachTxToDebt = async () => {
    if (!tx || !selectedDebtId) return;
    setDebtBusy(true);
    try {
      const updated = await api.addDebtPayment(Number(selectedDebtId), {
        amount: tx.amount,
        paid_at: (tx.transaction_date || tx.created_at).slice(0, 10),
        note: tx.description || `Thanh toán từ GD #${tx.id}`,
        linked_transaction_id: tx.id,
        create_transaction: false,
      });
      notify(updated.status === 'settled' ? 'Đã gắn giao dịch & tất toán khoản vay!' : 'Đã gắn giao dịch vào đợt trả/thu nợ!');
      setDebtPanelOpen(false);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không thể gắn vào khoản vay/nợ', 'error');
    } finally {
      setDebtBusy(false);
    }
  };

  const handleToggleTag = async (tagId: number) => {
    if (!tx || tagBusy) return;
    const currentIds = (tx.tags || []).map((t) => t.id);
    const nextIds = currentIds.includes(tagId)
      ? currentIds.filter((id) => id !== tagId)
      : [...currentIds, tagId];
    setTagBusy(true);
    try {
      const res = await api.setTransactionTags(tx.id, nextIds);
      setTx({ ...tx, tags: res.data });
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cập nhật thẻ thất bại', 'error');
    } finally {
      setTagBusy(false);
    }
  };

  const handleCreateAndAttachTag = async () => {
    if (!tx || !newTagName.trim() || tagBusy) return;
    setTagBusy(true);
    try {
      const created = await api.createTransactionTag({ name: newTagName.trim() });
      const currentIds = (tx.tags || []).map((t) => t.id);
      const nextIds = Array.from(new Set([...currentIds, created.data.id]));
      const res = await api.setTransactionTags(tx.id, nextIds);
      setTx({ ...tx, tags: res.data });
      setAllTags((prev) =>
        prev.some((t) => t.id === created.data.id) ? prev : [...prev, created.data],
      );
      setNewTagName('');
      onChanged();
      notify(`Đã gắn thẻ "${created.data.name}"`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không tạo được thẻ', 'error');
    } finally {
      setTagBusy(false);
    }
  };

  const beginEdit = (record: TransactionRecord) => {
    setConfirmDelete(false);
    setResendWebhooks(false);
    setDraftWalletId(record.wallet_id ?? null);
    setDraft({
      amount: String(record.amount),
      transaction_type: record.transaction_type,
      bank_code: record.bank_code,
      transaction_date: isoToVnDatetimeLocal(record.transaction_date),
      order_id: record.order_id || '',
      reference_code: record.reference_code || '',
      account_number: record.account_number || '',
      balance_after:
        record.balance_after !== null && record.balance_after !== undefined
          ? String(record.balance_after)
          : '',
      sender_name: record.sender_name || '',
      description: record.description || '',
      note: record.note || '',
    });
    setIsEditing(true);
  };

  const handleLinkWallet = async (walletId: number) => {
    if (!tx || walletBusy) return;
    setWalletBusy(true);
    try {
      const res = await api.linkTransactionsToWallet(walletId, [tx.id], 'link');
      const wName = res.data?.wallet?.wallet?.name || 'ví';
      setTx((prev) => (prev ? { ...prev, wallet_id: walletId } : prev));
      setWallets((prev) =>
        prev.map((item) => (item.wallet.id === walletId ? res.data.wallet : item)),
      );
      notify(`Đã liên kết giao dịch vào ${wName}`);
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không liên kết được ví / quỹ', 'error');
    } finally {
      setWalletBusy(false);
    }
  };

  const handleUnlinkWallet = async () => {
    if (!tx || !tx.wallet_id || walletBusy) return;
    const prevWalletId = tx.wallet_id;
    setWalletBusy(true);
    try {
      const res = await api.linkTransactionsToWallet(prevWalletId, [tx.id], 'unlink');
      setTx((prev) => (prev ? { ...prev, wallet_id: null } : prev));
      setSelectedWalletId('');
      setWallets((prev) =>
        prev.map((item) => (item.wallet.id === prevWalletId ? res.data.wallet : item)),
      );
      notify('Đã gỡ liên kết khỏi ví / quỹ');
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không gỡ được liên kết ví / quỹ', 'error');
    } finally {
      setWalletBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!tx || !draft) return;
    const parsedAmount = parseVndDigitsInput(draft.amount);
    if (parsedAmount === null || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      notify('Số tiền giao dịch phải là số nguyên lớn hơn 0', 'error');
      return;
    }
    const parsedBalance = parseVndDigitsInput(draft.balance_after);
    if (parsedBalance !== null && (!Number.isFinite(parsedBalance) || parsedBalance < 0)) {
      notify('Số dư sau giao dịch không hợp lệ', 'error');
      return;
    }
    const nextDateIso = vnDatetimeLocalToIso(draft.transaction_date);
    if (!nextDateIso || !Number.isFinite(Date.parse(nextDateIso))) {
      notify('Thời gian giao dịch không hợp lệ', 'error');
      return;
    }
    const bankCode = draft.bank_code.trim().toUpperCase();
    if (!bankCode) {
      notify('Vui lòng chọn hoặc nhập mã ngân hàng', 'error');
      return;
    }
    const matchedBank = VIETQR_BANKS.find((b) => b.code.toUpperCase() === bankCode);
    const matchedDraftWallet = draftWalletId
      ? wallets.find((w) => w.wallet.id === draftWalletId)
      : undefined;
    const savedAcc = savedAccounts.find(
      (a) => a.bank_code.toUpperCase() === bankCode && a.account_number === draft.account_number.trim(),
    );
    const bankName =
      matchedDraftWallet?.wallet.name ||
      (bankCode === 'CASH'
        ? 'Tiền mặt / Ghi tay'
        : savedAcc?.bank_name || matchedBank?.shortName || (bankCode === tx.bank_code ? tx.bank_name : bankCode));

    setSaving(true);
    try {
      const res = await api.updateTransaction(tx.id, {
        amount: parsedAmount,
        transaction_type: draft.transaction_type,
        bank_code: bankCode,
        bank_name: bankName,
        transaction_date: nextDateIso,
        order_id: draft.order_id.trim() || null,
        reference_code: draft.reference_code.trim() || null,
        account_number: draft.account_number.trim() || null,
        balance_after: parsedBalance,
        sender_name: draft.sender_name.trim() || null,
        description: draft.description.trim() || null,
        note: draft.note.trim() || null,
        resend_webhooks: resendWebhooks,
      });
      let updatedTx = res.data;
      const prevWalletId = tx.wallet_id ?? null;
      if (draftWalletId !== prevWalletId) {
        if (draftWalletId) {
          await api.linkTransactionsToWallet(draftWalletId, [tx.id], 'link');
          updatedTx = { ...updatedTx, wallet_id: draftWalletId };
        } else if (prevWalletId) {
          await api.linkTransactionsToWallet(prevWalletId, [tx.id], 'unlink');
          updatedTx = { ...updatedTx, wallet_id: null };
        }
      }
      setTx(updatedTx);
      setIsEditing(false);
      setDraft(null);
      notify(
        resendWebhooks
          ? `Đã cập nhật giao dịch #${tx.id} và gửi báo đơn lại`
          : `Đã cập nhật giao dịch #${tx.id}`,
      );
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cập nhật giao dịch thất bại', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRetry = async () => {
    if (!tx) return;
    setRetrying(true);
    try {
      const res = await api.retryTransactionWebhook(tx.id);
      setTx(res.data);
      if (res.telegram && !res.telegram.ok && !res.telegram.skipped) {
        notify(`Gửi Telegram thất bại: ${res.telegram.description || 'Lỗi không xác định'}`, 'error');
      } else {
        notify('Đã gửi báo đơn lại cho giao dịch này');
      }
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gửi lại thất bại', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const handleDelete = async () => {
    if (!tx) return;
    setDeleting(true);
    try {
      await api.deleteTransaction(tx.id);
      notify(`Đã xoá giao dịch #${tx.id}`);
      onChanged();
      onClose();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xoá thất bại', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const dt = tx ? formatShortDateTime(tx.transaction_date) : null;
  const createdDt = tx ? formatShortDateTime(tx.created_at) : null;
  const prettyRaw = useMemo(() => formatPrettyPayload(tx?.raw_data || null), [tx?.raw_data]);
  const hasInFlightDelivery = Boolean(
    tx?.deliveries?.some(
      (d) => d.status === 'pending' && d.attempt_number === 0 && Date.now() - Date.parse(d.created_at) < 30_000,
    ),
  );
  const previewAmount = useMemo(() => {
    if (!draft) return null;
    const parsed = parseVndDigitsInput(draft.amount);
    return parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [draft]);

  const renderTagPicker = (inEditMode = false) => {
    if (!tx) return null;
    return (
    <div className={inEditMode ? undefined : 'ledger-cell span-2'}>
      <span className="ledger-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <Tag size={12} aria-hidden="true" />
        <span>Thẻ phân loại (bấm để gắn/bỏ)</span>
      </span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6, alignItems: 'center' }}>
        {allTags.length <= 5 ? (
          allTags.map((tg) => {
            const active = Boolean(tx.tags?.some((x) => x.id === tg.id));
            return (
              <button
                key={tg.id}
                type="button"
                disabled={tagBusy}
                onClick={() => void handleToggleTag(tg.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: '12px',
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  border: active ? `1.5px solid ${tg.color}` : '1px solid var(--border-subtle)',
                  background: active ? `${tg.color}18` : 'var(--bg-subtle)',
                  color: active ? tg.color : 'var(--ink-secondary)',
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: tg.color,
                  }}
                />
                <span>{tg.name}</span>
              </button>
            );
          })
        ) : (
          <>
            {(tx.tags || []).map((tg) => (
              <button
                key={tg.id}
                type="button"
                disabled={tagBusy}
                onClick={() => void handleToggleTag(tg.id)}
                title="Bấm để bỏ thẻ"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: `1.5px solid ${tg.color}`,
                  background: `${tg.color}18`,
                  color: tg.color,
                }}
              >
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: tg.color }} />
                <span>{tg.name}</span>
                <X size={11} aria-hidden="true" />
              </button>
            ))}
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setDrawerTagOpen((v) => !v)}
                style={{ height: 28, padding: '2px 10px', gap: 5 }}
              >
                <Plus size={12} aria-hidden="true" />
                <span>Gắn / Tìm thẻ ({allTags.length})</span>
                <ChevronDown size={13} aria-hidden="true" />
              </button>
              {drawerTagOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    marginTop: 6,
                    width: 260,
                    maxWidth: '80vw',
                    zIndex: 50,
                    background: 'var(--bg-surface, #fff)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 12,
                    boxShadow: '0 10px 28px rgba(15, 23, 42, 0.16)',
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <input
                    type="search"
                    className="input"
                    style={{ height: 32, fontSize: '12.5px' }}
                    placeholder="Tìm thẻ..."
                    value={drawerTagSearch}
                    onChange={(e) => setDrawerTagSearch(e.target.value)}
                    autoFocus
                  />
                  <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {allTags
                      .filter(
                        (tg) =>
                          !drawerTagSearch.trim() ||
                          tg.name.toLowerCase().includes(drawerTagSearch.trim().toLowerCase()),
                      )
                      .map((tg) => {
                        const active = Boolean(tx.tags?.some((x) => x.id === tg.id));
                        return (
                          <button
                            key={tg.id}
                            type="button"
                            disabled={tagBusy}
                            onClick={() => void handleToggleTag(tg.id)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              padding: '6px 8px',
                              borderRadius: 8,
                              border: 'none',
                              cursor: 'pointer',
                              fontSize: '12.5px',
                              background: active ? `${tg.color}18` : 'transparent',
                              color: active ? tg.color : 'var(--ink-primary)',
                              fontWeight: active ? 600 : 500,
                              textAlign: 'left',
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                              <span style={{ width: 8, height: 8, borderRadius: '50%', background: tg.color }} />
                              <span>{tg.name}</span>
                            </span>
                            {active && <Check size={13} aria-hidden="true" />}
                          </button>
                        );
                      })}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-subtle)', paddingTop: 6 }}>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDrawerTagOpen(false)}>
                      Xong
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <input
            type="text"
            className="input"
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleCreateAndAttachTag();
              }
            }}
            placeholder="Thêm thẻ mới..."
            style={{ height: 28, fontSize: '12px', padding: '2px 8px', width: 124 }}
          />
          <button
            type="button"
            className="btn btn-sm"
            disabled={tagBusy || !newTagName.trim()}
            onClick={() => void handleCreateAndAttachTag()}
            style={{ height: 28, padding: '0 8px' }}
          >
            <Plus size={12} aria-hidden="true" />
            <span>Gắn</span>
          </button>
        </div>
      </div>
    </div>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      className="drawer"
      aria-label={tx ? `Chi tiết giao dịch ${formatTransactionCode(tx)}` : 'Chi tiết giao dịch'}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="dialog-inner">
        <div className="dialog-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h3>Chi tiết giao dịch {tx ? <span className="mono">{formatTransactionCode(tx)}</span> : ''}</h3>
            {tx && (
              <span className={tx.transaction_type === 'debit' ? 'badge badge-danger' : 'badge badge-success'}>
                {tx.transaction_type === 'debit' ? 'Tiền ra (-)' : 'Tiền vào (+)'}
              </span>
            )}
            {tx?.exclude_from_report && (
              <span className="badge badge-warning" title="Giao dịch vẫn lưu nhưng không cộng vào báo cáo thu chi">
                Ẩn khỏi báo cáo
              </span>
            )}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Đóng chi tiết">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="dialog-body">
          {loading || !tx ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="skeleton" style={{ height: 104 }} />
              <div className="skeleton" style={{ height: 168 }} />
              <div className="skeleton" style={{ height: 96 }} />
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {/* Receipt Summary Header */}
              <div className="receipt-banner">
                <div className="receipt-banner-top">
                  <div>
                    <div style={{ fontSize: '12px', color: 'var(--ink-muted)', fontWeight: 600 }}>
                      Số tiền giao dịch
                    </div>
                    <div
                      className={`receipt-amount ${tx.transaction_type === 'debit' ? 'amount-debit' : 'amount-credit'}`}
                    >
                      {tx.transaction_type === 'debit' ? '-' : '+'}
                      {formatVND(tx.amount)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                    <BankBadge code={tx.bank_code} name={tx.bank_name} />
                    <StatusBadge status={tx.webhook_status} />
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingTop: 8,
                    borderTop: '1px dashed var(--border-strong)',
                    fontSize: '12.5px',
                    color: 'var(--ink-secondary)',
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }} className="mono">
                    <Clock size={13} aria-hidden="true" />
                    {dt?.date} · {dt?.time}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span>
                      Nhận từ:{' '}
                      <strong>
                        {tx.source === 'email'
                          ? 'Email ngân hàng'
                          : tx.source === 'manual'
                            ? 'Nhập thủ công'
                            : tx.source === 'webhook'
                              ? 'Webhook'
                              : 'Thông báo điện thoại'}
                      </strong>
                    </span>
                    {(() => {
                      const pm = getParseMethodBadge(tx.parse_method, { includeManual: true });
                      return pm ? (
                        <span className="tag-chip" style={{ fontSize: 11, ...pm.style }} title={pm.title}>
                          {pm.label}
                        </span>
                      ) : null;
                    })()}
                  </span>
                </div>
              </div>

              {/* Full Parsed Ledger Fields */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 7,
                    flexWrap: 'wrap',
                  }}
                >
                  <div className="field-label">
                    {isEditing
                      ? 'Chỉnh sửa thông tin giao dịch'
                      : 'Thông tin trích xuất tự động (bấm vào từng ô để sao chép)'}
                  </div>
                  {!isEditing ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={tx.exclude_from_report ? 'btn btn-sm' : 'btn btn-ghost btn-sm'}
                        disabled={togglingReport}
                        onClick={() => void handleToggleReportExclude()}
                        title={
                          tx.exclude_from_report
                            ? 'Bấm để tính lại giao dịch này vào báo cáo thu chi'
                            : 'Bấm để giữ giao dịch nhưng không tính vào báo cáo thu chi'
                        }
                      >
                        {tx.exclude_from_report ? (
                          <Eye size={13} aria-hidden="true" />
                        ) : (
                          <EyeOff size={13} aria-hidden="true" />
                        )}
                        <span>
                          {togglingReport
                            ? 'Đang lưu...'
                            : tx.exclude_from_report
                              ? 'Hiện trong báo cáo'
                              : 'Ẩn khỏi báo cáo'}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => beginEdit(tx)}
                      >
                        <Pencil size={13} aria-hidden="true" />
                        <span>Sửa thông tin</span>
                      </button>
                    </div>
                  ) : (
                    <span className="badge badge-warning">Đang chỉnh sửa</span>
                  )}
                </div>

                {!isEditing && !tx.exclude_from_report && transferCandidates.length > 0 && (
                  <div
                    className="flat-well"
                    style={{
                      marginBottom: 10,
                      padding: '10px 12px',
                      background: 'var(--brand-soft)',
                      border: '1px solid var(--brand-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: 'var(--brand-ink)' }}>
                      <ArrowLeftRight size={14} aria-hidden="true" />
                      <span>Phát hiện giao dịch đối ứng cùng số tiền (có thể là chuyển nội bộ)</span>
                    </div>
                    {transferCandidates.map((cand) => {
                      const dt = formatShortDateTime(cand.transaction_date || cand.created_at);
                      const isPairing = pairingTransferId === cand.id;
                      return (
                        <div
                          key={cand.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                            fontSize: 12.5,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                            <strong className="mono">#{cand.id}</strong>
                            <BankBadge code={cand.bank_code} name={cand.bank_name} />
                            <span className={cand.transaction_type === 'debit' ? 'amount-debit' : 'amount-credit'}>
                              {cand.transaction_type === 'debit' ? '-' : '+'}
                              {formatVND(cand.amount)}
                            </span>
                            <span style={{ color: 'var(--ink-muted)', fontSize: 11.5 }}>
                              {dt.date} {dt.time}
                              {cand.diff_minutes !== null ? ` (cách ${cand.diff_minutes} phút)` : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={pairingTransferId !== null}
                            onClick={() => void handlePairInternalTransfer(cand.id)}
                          >
                            <ArrowLeftRight size={13} aria-hidden="true" />
                            <span>{isPairing ? 'Đang ghép...' : 'Ghép & ẩn cả 2'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {isEditing && draft ? (
                  <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div className="form-grid">
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            marginBottom: 5,
                          }}
                        >
                          <label className="field-label" htmlFor="edit-tx-amount">
                            Số tiền giao dịch (VND)
                          </label>
                          {previewAmount !== null && (
                            <span
                              className={
                                draft.transaction_type === 'debit' ? 'amount-debit' : 'amount-credit'
                              }
                              style={{ fontSize: '12px' }}
                            >
                              {draft.transaction_type === 'debit' ? '-' : '+'}
                              {formatVND(previewAmount)}
                            </span>
                          )}
                        </div>
                        <input
                          id="edit-tx-amount"
                          type="text"
                          inputMode="numeric"
                          className="input mono"
                          value={draft.amount}
                          onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                          placeholder="VD: 360000"
                        />
                      </div>

                      <div>
                        <div className="field-label" style={{ marginBottom: 5 }}>
                          Loại giao dịch
                        </div>
                        <div className="segmented" role="group" aria-label="Loại giao dịch">
                          <button
                            type="button"
                            aria-pressed={draft.transaction_type === 'credit'}
                            className={draft.transaction_type === 'credit' ? 'is-active' : ''}
                            onClick={() => setDraft({ ...draft, transaction_type: 'credit' })}
                          >
                            Tiền vào (+)
                          </button>
                          <button
                            type="button"
                            aria-pressed={draft.transaction_type === 'debit'}
                            className={draft.transaction_type === 'debit' ? 'is-active' : ''}
                            onClick={() => setDraft({ ...draft, transaction_type: 'debit' })}
                          >
                            Tiền ra (-)
                          </button>
                        </div>
                      </div>

                      <div style={{ gridColumn: '1 / -1' }}>
                        <label className="field-label" htmlFor="edit-tx-saved-acc" style={{ display: 'block', marginBottom: 5 }}>
                          Chọn nhanh tài khoản / ví / quỹ đã lưu
                        </label>
                        <select
                          id="edit-tx-saved-acc"
                          className="input"
                          value={(() => {
                            if (draftWalletId && activeWallets.some((w) => w.wallet.id === draftWalletId)) {
                              return `wallet:${draftWalletId}`;
                            }
                            if (draft.bank_code.toUpperCase() === 'CASH') return 'CASH';
                            const hit = savedAccounts.find(
                              (a) =>
                                a.bank_code.toUpperCase() === draft.bank_code.toUpperCase() &&
                                a.account_number === draft.account_number.trim(),
                            );
                            return hit ? hit.id : '';
                          })()}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val.startsWith('wallet:')) {
                              const wid = Number(val.slice('wallet:'.length));
                              const hitWallet = activeWallets.find((w) => w.wallet.id === wid);
                              if (hitWallet) {
                                setDraftWalletId(hitWallet.wallet.id);
                                setDraft({
                                  ...draft,
                                  bank_code: hitWallet.wallet.provider_code || 'CASH',
                                  account_number: hitWallet.wallet.account_ref || '',
                                });
                              }
                            } else if (val === 'CASH') {
                              const defaultCash = activeWallets.find(
                                (w) => w.wallet.wallet_type === 'cash' && w.wallet.is_default,
                              ) || activeWallets.find((w) => w.wallet.provider_code.toUpperCase() === 'CASH');
                              setDraftWalletId(defaultCash ? defaultCash.wallet.id : null);
                              setDraft({ ...draft, bank_code: 'CASH', account_number: '' });
                            } else if (val) {
                              const acc = savedAccounts.find((a) => a.id === val);
                              if (acc) {
                                setDraftWalletId(null);
                                setDraft({
                                  ...draft,
                                  bank_code: acc.bank_code,
                                  account_number: acc.account_number,
                                });
                              }
                            }
                          }}
                        >
                          <option value="">-- Giữ nguyên / tự chỉnh bên dưới --</option>
                          {savedAccounts.length > 0 && (
                            <optgroup label="Tài khoản ngân hàng &amp; Thẻ">
                              {savedAccounts.map((acc) => (
                                <option key={acc.id} value={acc.id}>
                                  {acc.bank_name} • {acc.account_number}
                                  {acc.aliases && acc.aliases.length > 0 ? ` [${acc.aliases.slice(0, 2).join(', ')}]` : ''}
                                  {acc.account_holder ? ` (${acc.account_holder})` : acc.is_saved ? '' : ' · Đã có GD'}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {activeWallets.length > 0 && (
                            <optgroup label="Ví &amp; Quỹ">
                              {activeWallets.map((w) => (
                                <option key={`wallet:${w.wallet.id}`} value={`wallet:${w.wallet.id}`}>
                                  {w.wallet.name} · {WALLET_TYPE_LABELS[w.wallet.wallet_type]} ({w.wallet.provider_code}
                                  {w.wallet.account_ref ? ` · ${w.wallet.account_ref}` : ''})
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <option value="CASH">Tiền mặt / Ghi tay (CASH)</option>
                        </select>
                      </div>

                      <div>
                        <label className="field-label" htmlFor="edit-tx-bank" style={{ display: 'block', marginBottom: 5 }}>
                          Ngân hàng
                        </label>
                        <select
                          id="edit-tx-bank"
                          className="input"
                          value={draft.bank_code}
                          onChange={(e) => setDraft({ ...draft, bank_code: e.target.value })}
                        >
                          {draft.bank_code.toUpperCase() !== 'CASH' &&
                            !VIETQR_BANKS.some((b) => b.code.toUpperCase() === draft.bank_code.toUpperCase()) && (
                              <option value={draft.bank_code}>
                                {tx.bank_name} ({draft.bank_code})
                              </option>
                            )}
                          <option value="CASH">Tiền mặt / Ghi tay (CASH)</option>
                          {VIETQR_BANKS.map((b) => (
                            <option key={b.code} value={b.code}>
                              {b.shortName} ({b.code})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="field-label" htmlFor="edit-tx-date" style={{ display: 'block', marginBottom: 5 }}>
                          Thời gian giao dịch (Giờ VN)
                        </label>
                        <input
                          id="edit-tx-date"
                          type="datetime-local"
                          step="1"
                          className="input mono"
                          value={draft.transaction_date}
                          onChange={(e) => setDraft({ ...draft, transaction_date: e.target.value })}
                        />
                      </div>

                      <div>
                        <label className="field-label" htmlFor="edit-tx-order" style={{ display: 'block', marginBottom: 5 }}>
                          Mã đơn hàng
                        </label>
                        <input
                          id="edit-tx-order"
                          type="text"
                          className="input mono"
                          value={draft.order_id}
                          onChange={(e) => setDraft({ ...draft, order_id: e.target.value })}
                          placeholder="VD: DH1024, AUTO8B3A8C4886"
                        />
                      </div>

                      <div>
                        <label className="field-label" htmlFor="edit-tx-ref" style={{ display: 'block', marginBottom: 5 }}>
                          Mã giao dịch ngân hàng
                        </label>
                        <input
                          id="edit-tx-ref"
                          type="text"
                          className="input mono"
                          value={draft.reference_code}
                          onChange={(e) => setDraft({ ...draft, reference_code: e.target.value })}
                          placeholder="VD: 6342BIDVELQ4BYZI"
                        />
                      </div>

                      <div>
                        <label className="field-label" htmlFor="edit-tx-account" style={{ display: 'block', marginBottom: 5 }}>
                          Số tài khoản
                        </label>
                        <input
                          id="edit-tx-account"
                          type="text"
                          className="input mono"
                          value={draft.account_number}
                          onChange={(e) => setDraft({ ...draft, account_number: e.target.value })}
                          placeholder="Số tài khoản nhận/chi"
                        />
                      </div>

                      <div>
                        <label className="field-label" htmlFor="edit-tx-balance" style={{ display: 'block', marginBottom: 5 }}>
                          Số dư sau giao dịch (VND)
                        </label>
                        <input
                          id="edit-tx-balance"
                          type="text"
                          inputMode="numeric"
                          className="input mono"
                          value={draft.balance_after}
                          onChange={(e) => setDraft({ ...draft, balance_after: e.target.value })}
                          placeholder="Để trống nếu không rõ"
                        />
                      </div>

                      <div style={{ gridColumn: '1 / -1' }}>
                        <label className="field-label" htmlFor="edit-tx-sender" style={{ display: 'block', marginBottom: 5 }}>
                          Người chuyển / Đối ứng
                        </label>
                        <input
                          id="edit-tx-sender"
                          type="text"
                          className="input"
                          value={draft.sender_name}
                          onChange={(e) => setDraft({ ...draft, sender_name: e.target.value })}
                          placeholder="Để trống nếu không có"
                        />
                      </div>

                      <div style={{ gridColumn: '1 / -1' }}>
                        <label className="field-label" htmlFor="edit-tx-desc" style={{ display: 'block', marginBottom: 5 }}>
                          Nội dung chuyển khoản
                        </label>
                        <textarea
                          id="edit-tx-desc"
                          className="input mono"
                          rows={2}
                          value={draft.description}
                          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                        />
                      </div>

                      <div style={{ gridColumn: '1 / -1' }}>
                        <label className="field-label" htmlFor="edit-tx-note" style={{ display: 'block', marginBottom: 5 }}>
                          Ghi chú thêm (giữ nguyên nội dung thanh toán gốc)
                        </label>
                        <textarea
                          id="edit-tx-note"
                          className="input"
                          rows={2}
                          placeholder="VD: Mua đồ gia dụng, chi phí nhóm, ghi chú đối soát..."
                          value={draft.note}
                          onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                        />
                      </div>

                      <div style={{ gridColumn: '1 / -1' }}>
                        {renderTagPicker(true)}
                      </div>
                    </div>

                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: '13px',
                        cursor: 'pointer',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={resendWebhooks}
                        onChange={(e) => setResendWebhooks(e.target.checked)}
                      />
                      <span>Gửi báo đơn lại sang Web / Telegram với thông tin mới sau khi lưu</span>
                    </label>
                  </div>
                ) : (
                  <div className="ledger-table">
                    <div className="ledger-cell">
                      <span className="ledger-label">Mã đơn hàng</span>
                      <div className="ledger-val">
                        {tx.order_id ? (
                          <CopyChip value={tx.order_id} label="mã đơn hàng" />
                        ) : (
                          <span style={{ color: 'var(--ink-muted)', fontSize: '13px' }}>Không có mã đơn</span>
                        )}
                      </div>
                    </div>

                    <div className="ledger-cell">
                      <span className="ledger-label">Mã giao dịch ngân hàng</span>
                      <div className="ledger-val">
                        {tx.reference_code ? (
                          <CopyChip
                            value={tx.reference_code}
                            label="mã giao dịch"
                            className="code-chip-neutral"
                          />
                        ) : (
                          <span className="mono">—</span>
                        )}
                      </div>
                    </div>

                    <div className="ledger-cell">
                      <span className="ledger-label">Số tài khoản</span>
                      <div className="ledger-val">
                        {tx.account_number ? (
                          <CopyChip
                            value={tx.account_number}
                            label="số tài khoản"
                            className="code-chip-neutral"
                          />
                        ) : (
                          <span className="mono">—</span>
                        )}
                      </div>
                    </div>

                    <div className="ledger-cell">
                      <span className="ledger-label">Số dư sau giao dịch</span>
                      <div className="ledger-val mono">
                        {tx.balance_after !== null && tx.balance_after !== undefined
                          ? formatVND(tx.balance_after)
                          : '—'}
                      </div>
                    </div>

                    <div className="ledger-cell">
                      <span className="ledger-label">Người chuyển / Đối ứng</span>
                      <div className="ledger-val">{tx.sender_name || '—'}</div>
                    </div>

                    <div className="ledger-cell">
                      <span className="ledger-label">Thời gian giao dịch</span>
                      <div className="ledger-val mono" style={{ fontSize: '12.5px' }}>
                        {dt ? `${dt.date} ${dt.time}` : '—'}
                      </div>
                    </div>

                    <div className="ledger-cell">
                      <span className="ledger-label">Lúc lưu vào sổ</span>
                      <div className="ledger-val mono" style={{ fontSize: '12.5px' }}>
                        {createdDt ? `${createdDt.date} ${createdDt.time}` : '—'}
                      </div>
                    </div>

                    {renderTagPicker()}

                    <div className="ledger-cell span-2">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span className="ledger-label">Nội dung chuyển khoản</span>
                        {tx.description && (
                          <CopyButton
                            value={tx.description}
                            label="nội dung chuyển khoản"
                            text="Chép"
                            size="sm"
                            variant="ghost"
                          />
                        )}
                      </div>
                      <div className="ledger-val mono" style={{ fontSize: '13px', marginTop: 2 }}>
                        {tx.description || '—'}
                      </div>
                    </div>

                    <div className="ledger-cell span-2">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span className="ledger-label">🗒️ Ghi chú thêm (giữ nguyên nội dung gốc)</span>
                      </div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center' }}>
                        <input
                          type="text"
                          className="input"
                          style={{ flex: 1, fontSize: '13px', padding: '6px 10px' }}
                          placeholder="Thêm ghi chú mô tả cho giao dịch này..."
                          value={quickNote}
                          onChange={(e) => setQuickNote(e.target.value)}
                          onKeyDown={async (e) => {
                            if (e.key === 'Enter' && !savingQuickNote && quickNote.trim() !== (tx.note || '').trim()) {
                              e.preventDefault();
                              setSavingQuickNote(true);
                              try {
                                const res = await api.updateTransaction(tx.id, { note: quickNote.trim() || null });
                                setTx(res.data);
                                setQuickNote(res.data.note || '');
                                onChanged?.();
                                notify(res.data.note ? 'Đã lưu ghi chú giao dịch' : 'Đã xóa ghi chú giao dịch');
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Không lưu được ghi chú', 'error');
                              } finally {
                                setSavingQuickNote(false);
                              }
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={savingQuickNote || quickNote.trim() === (tx.note || '').trim()}
                          onClick={async () => {
                            setSavingQuickNote(true);
                            try {
                              const res = await api.updateTransaction(tx.id, { note: quickNote.trim() || null });
                              setTx(res.data);
                              setQuickNote(res.data.note || '');
                              onChanged?.();
                              notify(res.data.note ? 'Đã lưu ghi chú giao dịch' : 'Đã xóa ghi chú giao dịch');
                            } catch (err) {
                              notify(err instanceof Error ? err.message : 'Không lưu được ghi chú', 'error');
                            } finally {
                              setSavingQuickNote(false);
                            }
                          }}
                        >
                          {savingQuickNote ? 'Đang lưu...' : 'Lưu ghi chú'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {tx.image_data_url && (
                <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: '13px' }}>Ảnh chứng từ / hoá đơn</strong>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setPreviewReceiptOpen(true)}
                      >
                        Phóng to
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={async () => {
                          try {
                            const res = await api.updateTransaction(tx.id, { image_data_url: null });
                            setTx(res.data);
                            onChanged?.();
                            notify('Đã xóa ảnh chứng từ khỏi giao dịch');
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Không xóa được ảnh', 'error');
                          }
                        }}
                      >
                        Xóa ảnh
                      </button>
                    </div>
                  </div>
                  <img
                    src={tx.image_data_url}
                    alt="Ảnh chứng từ giao dịch"
                    onClick={() => setPreviewReceiptOpen(true)}
                    style={{
                      maxHeight: 220,
                      width: '100%',
                      objectFit: 'contain',
                      borderRadius: 8,
                      cursor: 'zoom-in',
                      background: 'var(--bg-subtle, #f3f5f4)',
                    }}
                  />
                  {previewReceiptOpen && (
                    <div
                      className="modal-backdrop"
                      style={{ zIndex: 1200 }}
                      onClick={() => setPreviewReceiptOpen(false)}
                    >
                      <div
                        className="modal-card"
                        style={{ maxWidth: 680, padding: 14 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                          <strong style={{ fontSize: 15 }}>Ảnh chứng từ giao dịch</strong>
                          <button type="button" className="btn btn-sm" onClick={() => setPreviewReceiptOpen(false)}>
                            Đóng
                          </button>
                        </div>
                        <img
                          src={tx.image_data_url}
                          alt="Ảnh chứng từ giao dịch"
                          style={{ maxWidth: '100%', maxHeight: '75vh', objectFit: 'contain', borderRadius: 10, display: 'block', margin: '0 auto' }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Chuyển đổi / Liên kết Vay & Nợ */}
              <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {tx.linked_debt ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span className="badge badge-success" style={{ alignSelf: 'flex-start' }}>
                        {tx.linked_debt.link_role === 'origin'
                          ? `Đã chuyển thành ${tx.linked_debt.direction === 'lend' ? 'Cho vay' : 'Đi vay'}`
                          : `Đã gắn ${tx.linked_debt.direction === 'lend' ? 'Thu nợ' : 'Trả nợ'}`}
                      </span>
                      <span style={{ fontSize: '13px', fontWeight: 600 }}>
                        #{tx.linked_debt.id} · {tx.linked_debt.counterparty_name} — {tx.linked_debt.title}
                      </span>
                      <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                        {tx.linked_debt.status === 'settled'
                          ? 'Đã tất toán xong'
                          : `Còn lại: ${formatVND(tx.linked_debt.remaining_amount)}`}
                      </span>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          onClose();
                          onNavigate('debts');
                        }}
                      >
                        <span>Mở Sổ Vay / Nợ</span>
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <HandCoins size={14} aria-hidden="true" />
                      <span>Chuyển thành Vay / Nợ hoặc Trả nợ</span>
                    </span>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void openDebtPanel('new')}
                      >
                        Tạo khoản {tx.transaction_type === 'debit' ? 'Cho vay' : 'Đi vay'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void openDebtPanel('attach')}
                      >
                        Gắn trả / thu nợ
                      </button>
                    </div>
                  </div>
                )}

                {debtPanelOpen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                    <div className="segmented" role="group">
                      <button
                        type="button"
                        className={debtMode === 'new' ? 'is-active' : ''}
                        onClick={() => setDebtMode('new')}
                      >
                        Tạo khoản mới
                      </button>
                      <button
                        type="button"
                        className={debtMode === 'attach' ? 'is-active' : ''}
                        onClick={() => setDebtMode('attach')}
                      >
                        Gắn vào khoản đang mở
                      </button>
                    </div>

                    {debtMode === 'new' ? (
                      <>
                        <div className="segmented" role="group">
                          <button
                            type="button"
                            className={debtDirection === 'lend' ? 'is-active' : ''}
                            onClick={() => setDebtDirection('lend')}
                          >
                            Cho vay (Phải thu)
                          </button>
                          <button
                            type="button"
                            className={debtDirection === 'borrow' ? 'is-active' : ''}
                            onClick={() => setDebtDirection('borrow')}
                          >
                            Đi vay (Phải trả)
                          </button>
                        </div>
                        <input
                          type="text"
                          className="input"
                          placeholder="Tên đối tác (VD: Anh Minh)"
                          value={debtCounterparty}
                          onChange={(e) => setDebtCounterparty(e.target.value)}
                        />
                        <input
                          type="text"
                          className="input"
                          placeholder="Nội dung khoản vay"
                          value={debtTitle}
                          onChange={(e) => setDebtTitle(e.target.value)}
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDebtPanelOpen(false)}>
                            Đóng
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={debtBusy}
                            onClick={() => void handleConvertTxToDebt()}
                          >
                            {debtBusy ? 'Đang lưu...' : `Lưu khoản (${formatVND(tx.amount)})`}
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        {activeDebts.length === 0 ? (
                          <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                            Chưa có khoản vay/nợ nào đang mở để gắn.
                          </div>
                        ) : (
                          <>
                            <select
                              className="input"
                              value={selectedDebtId}
                              onChange={(e) => setSelectedDebtId(e.target.value)}
                            >
                              {activeDebts.map((d) => (
                                <option key={d.id} value={d.id}>
                                  [{d.direction === 'lend' ? 'Cho vay' : 'Đi vay'}] {d.counterparty_name} — {d.title} (Còn {formatVND(d.remaining_amount)})
                                </option>
                              ))}
                            </select>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDebtPanelOpen(false)}>
                                Đóng
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={debtBusy || !selectedDebtId}
                                onClick={() => void handleAttachTxToDebt()}
                              >
                                {debtBusy ? 'Đang gắn...' : `Gắn trả/thu (${formatVND(tx.amount)})`}
                              </button>
                            </div>
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}

                {tx.transaction_type === 'debit' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <CreditCard size={14} aria-hidden="true" />
                        <span>Chuyển thành Thanh toán thẻ tín dụng</span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void openCcRepayPanel()}
                      >
                        Chọn thẻ thanh toán
                      </button>
                    </div>
                    {ccPanelOpen && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
                        {ccCards.length === 0 ? (
                          <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                            Chưa có thẻ tín dụng nào. Hãy thêm thẻ ở mục Thẻ tín dụng trước.
                          </div>
                        ) : (
                          <>
                            <select
                              className="input"
                              value={selectedCardId}
                              onChange={(e) => setSelectedCardId(e.target.value)}
                            >
                              {ccCards.map((c) => (
                                <option key={c.card.id} value={c.card.id}>
                                  {c.card.bank_name} ••••{c.card.account_number.slice(-4)} — Đã chốt {formatVND(c.billed_amount)} · Tổng nợ {formatVND(c.total_debt)}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              className="input"
                              placeholder="Ghi chú (tuỳ chọn)"
                              value={ccNote}
                              onChange={(e) => setCcNote(e.target.value)}
                            />
                            <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                              Giao dịch chuyển đi này sẽ được ẩn khỏi báo cáo thu chi (tránh tính trùng) và ghi nhận giảm dư nợ cho thẻ đã chọn.
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCcPanelOpen(false)}>
                                Đóng
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={ccBusy || !selectedCardId}
                                onClick={() => void handleConvertTxToCcRepay()}
                              >
                                {ccBusy ? 'Đang xử lý...' : `Xác nhận thanh toán thẻ (${formatVND(tx.amount)})`}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {allCategories.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                    <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Tag size={14} aria-hidden="true" />
                      <span>Danh mục thu chi</span>
                    </span>
                    <select
                      className="input"
                      disabled={savingCat}
                      value={tx.category_id != null ? String(tx.category_id) : ''}
                      onChange={(e) => {
                        const nextId = e.target.value ? Number(e.target.value) : null;
                        setSavingCat(true);
                        void api
                          .setTransactionCategory(tx.id, nextId)
                          .then(() => {
                            setTx((prev) => (prev ? { ...prev, category_id: nextId } : prev));
                            notify(nextId ? 'Đã gắn danh mục cho giao dịch' : 'Đã gỡ danh mục');
                            onChanged();
                          })
                          .catch((err) => {
                            notify(err instanceof Error ? err.message : 'Không cập nhật được danh mục', 'error');
                          })
                          .finally(() => setSavingCat(false));
                      }}
                    >
                      <option value="">— Chưa phân loại —</option>
                      {allCategories
                        .filter((c) => c.parent_id === null)
                        .map((parent) => {
                          const visibleParent = !parent.is_hidden || tx.category_id === parent.id;
                          const kids = allCategories.filter(
                            (ch) => ch.parent_id === parent.id && (!ch.is_hidden || tx.category_id === ch.id),
                          );
                          if (!visibleParent && kids.length === 0) return null;
                          return kids.length > 0 ? (
                            <optgroup key={parent.id} label={parent.is_hidden ? `${parent.name} (Đang ẩn)` : parent.name}>
                              {visibleParent && (
                                <option value={parent.id}>
                                  {parent.name}{parent.is_hidden ? ' (Đang ẩn)' : ' (Nhóm)'}
                                </option>
                              )}
                              {kids.map((ch) => (
                                <option key={ch.id} value={ch.id}>
                                  {ch.name}{ch.is_hidden ? ' (Đang ẩn)' : ''}
                                </option>
                              ))}
                            </optgroup>
                          ) : (
                            <option key={parent.id} value={parent.id}>
                              {parent.name}{parent.is_hidden ? ' (Đang ẩn)' : ''}
                            </option>
                          );
                        })}
                    </select>
                  </div>
                )}

                {matchedCreditCard && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <CreditCard size={14} aria-hidden="true" />
                      <span>{tx.transaction_type === 'debit' ? 'Trả góp thẻ tín dụng' : 'Hoàn tiền / Trả góp thẻ tín dụng'}</span>
                    </span>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {tx.transaction_type === 'debit' ? (
                        <>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openInstallmentPanel('create')}>
                            Chuyển sang trả góp
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openInstallmentPanel('link_period')}>
                            Gắn vào kỳ trả góp
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openInstallmentPanel('link_refund')}>
                          Gắn hoàn tiền trả góp
                        </button>
                      )}
                    </div>
                  </div>
                  {instPanelOpen && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
                      {ccCards.length === 0 ? (
                        <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                          Chưa có thẻ tín dụng nào. Hãy thêm thẻ ở mục Thẻ tín dụng trước.
                        </div>
                      ) : instMode === 'create' ? (
                        <>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '12px' }}>
                            <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>Thẻ tín dụng</span>
                            <select className="input" value={instCardId} onChange={(e) => setInstCardId(e.target.value)}>
                              {ccCards.map((c) => (
                                <option key={c.card.id} value={c.card.id}>
                                  {c.card.bank_name} ••••{c.card.account_number.slice(-4)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '12px' }}>
                            <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>Tên khoản trả góp</span>
                            <input
                              className="input"
                              placeholder="Tên khoản trả góp"
                              value={instTitle}
                              onChange={(e) => setInstTitle(e.target.value)}
                            />
                          </label>
                          <div className="form-grid">
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '12px' }}>
                              <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>Số tháng (kỳ)</span>
                              <input
                                className="input mono"
                                type="number"
                                min="2"
                                max="60"
                                placeholder="Số tháng"
                                value={instMonths}
                                onChange={(e) => setInstMonths(e.target.value)}
                              />
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '12px' }}>
                              <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>Lãi suất (%/tháng)</span>
                              <input
                                className="input mono"
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0"
                                value={instRate}
                                onChange={(e) => setInstRate(e.target.value)}
                              />
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '12px' }}>
                              <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>Phí chuyển đổi (VNĐ)</span>
                              <input
                                className="input mono"
                                type="number"
                                min="0"
                                step="1000"
                                placeholder="0"
                                value={instFee}
                                onChange={(e) => setInstFee(e.target.value)}
                              />
                            </label>
                            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '12px' }}>
                              <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>Ngày chuyển trả góp</span>
                              <input
                                className="input"
                                type="date"
                                value={instConvertedDate}
                                onChange={(e) => setInstConvertedDate(e.target.value)}
                              />
                            </label>
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                            Tự gắn giao dịch gốc <strong>{formatVND(tx.amount)}</strong> và ngày mua{' '}
                            <strong>{(tx.transaction_date || tx.created_at).slice(0, 10)}</strong>.
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInstPanelOpen(false)}>
                              Đóng
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={instBusy || !instCardId}
                              onClick={() => void handleInstallmentAction()}
                            >
                              {instBusy ? 'Đang lưu...' : 'Tạo kế hoạch trả góp'}
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          {(() => {
                            const plans = ccCards.flatMap((c) =>
                              (c.installments || [])
                                .filter((pl) => instMode === 'link_refund' || pl.status === 'active')
                                .map((pl) => ({ ...pl, cardLabel: `${c.card.bank_name} ••••${c.card.account_number.slice(-4)}` })),
                            );
                            if (plans.length === 0) {
                              return (
                                <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                                  Chưa có kế hoạch trả góp phù hợp để liên kết.
                                </div>
                              );
                            }
                            return (
                              <>
                                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '12px' }}>
                                  <span style={{ color: 'var(--ink-secondary)', fontWeight: 500 }}>Chọn kế hoạch trả góp</span>
                                  <select className="input" value={instPlanId} onChange={(e) => setInstPlanId(e.target.value)}>
                                  {plans.map((pl) => (
                                    <option key={pl.id} value={pl.id}>
                                      {pl.title} ({pl.cardLabel} · {pl.paid_months}/{pl.total_months} kỳ)
                                    </option>
                                  ))}
                                  </select>
                                </label>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setInstPanelOpen(false)}>
                                    Đóng
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    disabled={instBusy || !instPlanId}
                                    onClick={() => void handleInstallmentAction()}
                                  >
                                    {instBusy
                                      ? 'Đang gắn...'
                                      : instMode === 'link_refund'
                                        ? 'Xác nhận gắn hoàn tiền'
                                        : 'Xác nhận gắn kỳ trả góp'}
                                  </button>
                                </div>
                              </>
                            );
                          })()}
                        </>
                      )}
                    </div>
                  )}
                </div>

                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Wallet size={14} aria-hidden="true" />
                      <span>Liên kết sang Ví / Quỹ</span>
                    </span>
                    {linkedWallet && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="badge badge-success">
                          {linkedWallet.wallet.name} ({WALLET_TYPE_LABELS[linkedWallet.wallet.wallet_type]})
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={walletBusy}
                          onClick={() => void handleUnlinkWallet()}
                        >
                          Gỡ liên kết
                        </button>
                      </div>
                    )}
                  </div>
                  {activeWallets.length === 0 ? (
                    <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                      Chưa có ví / quỹ nào. Bạn có thể tạo ở mục Ví &amp; Quỹ.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <select
                        className="input"
                        style={{ flex: '1 1 220px', minWidth: 0 }}
                        disabled={walletBusy}
                        value={selectedWalletId}
                        onChange={(e) => setSelectedWalletId(e.target.value)}
                      >
                        <option value="">— Chọn ví / quỹ —</option>
                        {activeWallets.map((w) => (
                          <option key={w.wallet.id} value={String(w.wallet.id)}>
                            {w.wallet.name} · {WALLET_TYPE_LABELS[w.wallet.wallet_type]} ({w.wallet.provider_code}) — {formatVND(w.current_balance)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={
                          walletBusy ||
                          !selectedWalletId ||
                          Number(selectedWalletId) === (tx.wallet_id ?? 0)
                        }
                        onClick={() => {
                          const wid = Number(selectedWalletId);
                          if (Number.isInteger(wid) && wid > 0) {
                            void handleLinkWallet(wid);
                          }
                        }}
                      >
                        {walletBusy ? 'Đang lưu...' : linkedWallet ? 'Chuyển ví' : 'Liên kết ví'}
                      </button>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Coins size={14} aria-hidden="true" />
                      <span>Liên kết sang Sổ Vàng, Bạc &amp; Ngoại tệ</span>
                    </span>
                    {linkedPrecious ? (
                      <button
                        type="button"
                        className="badge badge-success"
                        style={{ cursor: onNavigate ? 'pointer' : 'default', border: 'none' }}
                        onClick={() => {
                          if (onNavigate) {
                            onClose();
                            onNavigate('precious');
                          }
                        }}
                      >
                        Đã ghi: {linkedPrecious.brand_name} ({linkedPrecious.quantity} {linkedPrecious.unit})
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void openPreciousPanel()}
                      >
                        {tx.transaction_type === 'credit' ? 'Ghi bán Vàng / Ngoại tệ' : 'Ghi mua Vàng / Ngoại tệ'}
                      </button>
                    )}
                  </div>

                  {preciousPanelOpen && !linkedPrecious && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {(
                          [
                            { id: 'gold', label: 'Vàng' },
                            { id: 'silver', label: 'Bạc' },
                            { id: 'fx', label: 'Ngoại tệ' },
                          ] as const
                        ).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className={`filter-chip${precAssetType === item.id ? ' is-active' : ''}`}
                            onClick={() => handleSelectPreciousAsset(item.id)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>

                      <select
                        className="input"
                        value={precQuoteCode}
                        onChange={(e) => setPrecQuoteCode(e.target.value)}
                      >
                        {precAssetType === 'gold' && (
                          <optgroup label="Vàng không thương hiệu / Vàng tiệm">
                            {UNBRANDED_GOLD_PRESETS.map((p) => (
                              <option key={p.code} value={p.code}>
                                {p.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Theo bảng giá thị trường">
                          {preciousQuotes
                            .filter((q) => q.asset_type === precAssetType)
                            .map((q) => (
                              <option key={q.code} value={q.code}>
                                {q.name} ({q.unit}) — Mua {Math.round(q.buy_price).toLocaleString('vi-VN')} / Bán{' '}
                                {Math.round(q.sell_price).toLocaleString('vi-VN')}
                              </option>
                            ))}
                        </optgroup>
                      </select>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'center' }}>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          className="input"
                          placeholder="Số lượng"
                          value={precQty}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPrecQty(val);
                            const qNum = Number(val);
                            if (Number.isFinite(qNum) && qNum > 0) {
                              setPrecUnitPrice(String(Math.round(tx.amount / qNum)));
                            }
                          }}
                        />
                        <input
                          type="number"
                          step="any"
                          min="0"
                          className="input"
                          placeholder="Đơn giá / Tỷ giá"
                          value={precUnitPrice}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPrecUnitPrice(val);
                            const pNum = Number(val);
                            if (Number.isFinite(pNum) && pNum > 0) {
                              setPrecQty(String(Math.round((tx.amount / pNum) * 10000) / 10000));
                            }
                          }}
                        />
                        <button type="button" className="btn btn-sm" onClick={handleUseCurrentQuoteForTx}>
                          Giá hiện tại
                        </button>
                      </div>

                      <input
                        type="text"
                        className="input"
                        placeholder="Ghi chú (tuỳ chọn)"
                        value={precNote}
                        onChange={(e) => setPrecNote(e.target.value)}
                      />

                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '12.5px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={precExcludeReport}
                          onChange={(e) => setPrecExcludeReport(e.target.checked)}
                        />
                        <span>Loại trừ giao dịch ngân hàng gốc khỏi báo cáo thu chi</span>
                      </label>

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreciousPanelOpen(false)}>
                          Đóng
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={precBusy}
                          onClick={() => void handleConvertTxToPrecious()}
                        >
                          {precBusy
                            ? 'Đang lưu...'
                            : `Lưu ${tx.transaction_type === 'credit' ? 'Bán' : 'Mua'} (${formatVND(tx.amount)})`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <CalendarHeart size={14} aria-hidden="true" />
                      <span>Liên kết sang Sổ Hiếu Hỉ &amp; Sự kiện</span>
                    </span>
                    {linkedSocialGift ? (
                      <button
                        type="button"
                        className="badge badge-success"
                        style={{ cursor: onNavigate ? 'pointer' : 'default', border: 'none' }}
                        onClick={() => {
                          if (onNavigate) {
                            onClose();
                            onNavigate('events');
                          }
                        }}
                      >
                        Đã ghi Hiếu Hỉ: {linkedSocialGift.event_title}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void openSocialGiftPanel()}
                      >
                        {tx.transaction_type === 'credit' ? 'Ghi nhận tiền mừng' : 'Ghi đi mừng / phúng viếng'}
                      </button>
                    )}
                  </div>

                  {socialGiftPanelOpen && !linkedSocialGift && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${sgMode === 'create' ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setSgMode('create')}
                        >
                          Tạo mục Hiếu Hỉ mới
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${sgMode === 'existing' ? 'btn-primary' : 'btn-secondary'}`}
                          disabled={evUnlinkedGifts.length === 0}
                          onClick={() => setSgMode('existing')}
                        >
                          Gắn mục đã có ({evUnlinkedGifts.length})
                        </button>
                      </div>

                      {sgMode === 'existing' ? (
                        <select
                          className="input"
                          value={sgExistingGiftId}
                          onChange={(e) => setSgExistingGiftId(e.target.value)}
                        >
                          <option value="">— Chọn mục Hiếu Hỉ chưa gắn GD —</option>
                          {evUnlinkedGifts.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.contact_name} · {formatGiftValueShort(g)} · {g.event_title} ({g.gift_date})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <>
                          <select
                            className="input"
                            value={sgContactId}
                            onChange={(e) => setSgContactId(e.target.value)}
                          >
                            <option value="">— Tạo mới người / hộ gia đình bên dưới —</option>
                            {evContacts.map((cs) => (
                              <option key={cs.contact.id} value={cs.contact.id}>
                                {cs.contact.name}{cs.contact.household_note ? ` · ${cs.contact.household_note}` : ''}
                              </option>
                            ))}
                          </select>

                          {!sgContactId && (
                            <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 8 }}>
                              <input
                                className="input"
                                placeholder="Tên người / hộ gia đình *"
                                value={sgNewContactName}
                                onChange={(e) => setSgNewContactName(e.target.value)}
                              />
                              <select
                                className="input"
                                value={sgNewContactGroup}
                                onChange={(e) => setSgNewContactGroup(e.target.value as EventRelationGroup)}
                              >
                                {RELATION_GROUP_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>{o.label}</option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                            <select
                              className="input"
                              value={sgEventType}
                              onChange={(e) => setSgEventType(e.target.value as SocialEventType)}
                            >
                              {SOCIAL_EVENT_TYPE_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>{o.label}</option>
                              ))}
                            </select>
                            <select
                              className="input"
                              value={sgGiftForm}
                              onChange={(e) => {
                                const nextForm = e.target.value as GiftFormKind;
                                setSgGiftForm(nextForm);
                                if (nextForm === 'gold') {
                                  setSgAssetUnit('chỉ');
                                  if (!sgAssetLabel) setSgAssetLabel('Vàng 9999');
                                } else if (nextForm === 'silver') {
                                  setSgAssetUnit('lượng');
                                  if (!sgAssetLabel) setSgAssetLabel('Bạc');
                                } else if (nextForm === 'fx') {
                                  setSgAssetUnit('USD');
                                  if (!sgAssetLabel) setSgAssetLabel('USD');
                                }
                              }}
                            >
                              {(Object.keys(GIFT_FORM_LABELS) as GiftFormKind[]).map((k) => (
                                <option key={k} value={k}>
                                  {k === 'gold' || k === 'silver' || k === 'fx' || k === 'in_kind'
                                    ? `Mua ${GIFT_FORM_LABELS[k]}`
                                    : GIFT_FORM_LABELS[k]}
                                </option>
                              ))}
                            </select>
                          </div>

                          {(sgGiftForm === 'gold' || sgGiftForm === 'silver' || sgGiftForm === 'fx') && (
                            <div style={{ display: 'grid', gridTemplateColumns: '0.7fr 0.8fr 1.3fr', gap: 6 }}>
                              <input
                                type="number"
                                step="0.01"
                                min={0.01}
                                className="input mono"
                                placeholder="SL (VD: 1)"
                                value={sgAssetQty}
                                onChange={(e) => setSgAssetQty(e.target.value)}
                              />
                              <input
                                className="input"
                                placeholder="Đơn vị"
                                value={sgAssetUnit}
                                onChange={(e) => setSgAssetUnit(e.target.value)}
                              />
                              <input
                                className="input"
                                placeholder="Nhãn (VD: Vàng DOJI)"
                                value={sgAssetLabel}
                                onChange={(e) => setSgAssetLabel(e.target.value)}
                              />
                            </div>
                          )}

                          {sgGiftForm === 'in_kind' && (
                            <input
                              className="input"
                              placeholder="Mô tả quà hiện vật (VD: Lẵng hoa, giỏ quà...)"
                              value={sgInKindDesc}
                              onChange={(e) => setSgInKindDesc(e.target.value)}
                            />
                          )}

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                            <select
                              className="input"
                              value={sgReciprocity}
                              onChange={(e) => setSgReciprocity(e.target.value as GiftReciprocityType)}
                            >
                              {(Object.keys(GIFT_RECIPROCITY_LABELS) as GiftReciprocityType[]).map((k) => (
                                <option key={k} value={k}>{GIFT_RECIPROCITY_LABELS[k]}</option>
                              ))}
                            </select>
                            <input
                              className="input"
                              placeholder="Khách của (VD: Bố, Mẹ, Con...)"
                              value={sgInvitedBy}
                              onChange={(e) => setSgInvitedBy(e.target.value)}
                            />
                          </div>

                          <select
                            className="input"
                            value={sgEventId}
                            onChange={(e) => {
                              setSgEventId(e.target.value);
                              const hit = evItems.find((ev) => ev.id === Number(e.target.value));
                              if (hit) {
                                setSgEventType(hit.event_type);
                                if (!sgEventTitle) setSgEventTitle(hit.title);
                              }
                            }}
                          >
                            <option value="">— Không gắn sự kiện cụ thể —</option>
                            {evItems.map((ev) => (
                              <option key={ev.id} value={ev.id}>{ev.title}</option>
                            ))}
                          </select>

                          <input
                            className="input"
                            placeholder="Tên sự kiện / dịp (VD: Cưới anh Nam)"
                            value={sgEventTitle}
                            onChange={(e) => setSgEventTitle(e.target.value)}
                          />

                          <input
                            className="input"
                            placeholder="Ghi chú (tuỳ chọn)"
                            value={sgNote}
                            onChange={(e) => setSgNote(e.target.value)}
                          />
                        </>
                      )}

                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '12.5px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={sgExcludeReport}
                          onChange={(e) => setSgExcludeReport(e.target.checked)}
                        />
                        <span>Loại trừ giao dịch này khỏi báo cáo thu chi thường kỳ</span>
                      </label>

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSocialGiftPanelOpen(false)}>
                          Đóng
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={sgBusy}
                          onClick={() => void handleConvertTxToSocialGift()}
                        >
                          {sgBusy ? 'Đang lưu...' : `Lưu Sổ Hiếu Hỉ (${formatVND(tx.amount)})`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Outbound Webhook Delivery Timeline */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Send size={13} aria-hidden="true" />
                    <span>Lịch sử báo đơn sang Web / Nhóm chat ({tx.deliveries?.length || 0})</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleRetry()}
                    disabled={retrying || hasInFlightDelivery}
                    title={hasInFlightDelivery ? 'Hệ thống đang gửi báo đơn lần đầu...' : undefined}
                  >
                    <RotateCw size={13} className={retrying ? 'spin-icon' : ''} aria-hidden="true" />
                    <span>{retrying ? 'Đang gửi lại...' : 'Gửi báo đơn lại'}</span>
                  </button>
                </div>

                {!tx.deliveries?.length ? (
                  <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ color: 'var(--ink-secondary)', fontSize: '13px' }}>
                      Giao dịch này đã lưu an toàn vào sổ, nhưng bạn chưa gắn địa chỉ Web bán hàng / Bot nào để bắn tiếp.
                    </span>
                    {onNavigate && (
                      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => {
                            onClose();
                            onNavigate('webhooks');
                          }}
                        >
                          <span>Gắn Web bán hàng / Bot</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => {
                            onClose();
                            onNavigate('settings');
                          }}
                        >
                          <span>Bật báo tin qua Telegram</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="delivery-timeline">
                    {tx.deliveries.map((d) => {
                      const is2xx = d.response_code !== null && d.response_code >= 200 && d.response_code < 300;
                      const isErr = d.status === 'failed' || d.status === 'dead' || (d.response_code !== null && d.response_code >= 400);
                      const isPendingInit =
                        d.response_code === null &&
                        !d.error_code &&
                        !d.error_message &&
                        d.status === 'pending' &&
                        d.attempt_number === 0;
                      const attemptDt = formatShortDateTime(d.last_attempt_at || d.created_at);

                      return (
                        <div key={d.id} className="timeline-item">
                          <div className="timeline-head">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <StatusBadge status={d.status} attemptNumber={d.attempt_number} />
                              <strong style={{ fontSize: '13.5px' }}>{d.webhook_name}</strong>
                            </div>

                            <div className="timeline-metrics">
                              <span className={`http-pill${is2xx ? ' is-2xx' : isErr ? ' is-err' : ''}`}>
                                {d.response_code !== null
                                  ? is2xx
                                    ? `Thành công (${d.response_code})`
                                    : `Mã lỗi ${d.response_code}`
                                  : isPendingInit
                                    ? 'Đang gửi...'
                                    : 'Lỗi mạng'}
                              </span>
                              <span className="http-pill">{d.response_time_ms ?? 0} ms</span>
                              <span className="http-pill">Lần #{d.attempt_number}</span>
                            </div>
                          </div>

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              marginTop: 6,
                              flexWrap: 'wrap',
                            }}
                          >
                            <span
                              className="mono"
                              style={{
                                fontSize: '12px',
                                color: 'var(--ink-secondary)',
                                wordBreak: 'break-all',
                              }}
                            >
                              {d.url}
                            </span>
                            <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                              {attemptDt.date} {attemptDt.time}
                            </span>
                          </div>

                          {(d.error_message || d.response_body) && (
                            <pre
                              className="code-block"
                              style={{ marginTop: 8, padding: '8px 10px', fontSize: '12px', maxHeight: 150 }}
                            >
                              {d.error_message ? `[${d.error_code || 'LỖI'}] ${d.error_message}\n` : ''}
                              {d.response_body || ''}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible Raw Payload Viewer */}
              {tx.raw_data && (
                <details className="raw-details">
                  <summary>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <FileCode2 size={14} aria-hidden="true" />
                      <span>Xem nội dung tin nhắn gốc</span>
                    </span>
                    <span className="mono" style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                      {tx.raw_data.length.toLocaleString('vi-VN')} ký tự
                    </span>
                  </summary>
                  <div className="raw-details-body">
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
                      <CopyButton
                        value={tx.raw_data}
                        label="tin nhắn gốc"
                        text="Sao chép"
                        size="sm"
                      />
                    </div>
                    <pre className="code-block" style={{ maxHeight: 240 }}>
                      {prettyRaw}
                    </pre>
                  </div>
                </details>
              )}
            </div>
          )}
        </div>

        <div className="dialog-foot">
          {tx && isEditing ? (
            <>
              <button
                type="button"
                className="btn"
                disabled={saving}
                onClick={() => {
                  setIsEditing(false);
                  setDraft(null);
                  setResendWebhooks(false);
                }}
              >
                Huỷ
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving}
                onClick={() => void handleSaveEdit()}
              >
                <Check size={15} aria-hidden="true" />
                <span>
                  {saving ? 'Đang lưu...' : resendWebhooks ? 'Lưu & Báo đơn lại' : 'Lưu thay đổi'}
                </span>
              </button>
            </>
          ) : (
            <>
              {tx && (
                <div style={{ marginRight: 'auto', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {!confirmDelete && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => beginEdit(tx)}
                      >
                        <Pencil size={14} aria-hidden="true" />
                        <span>Sửa giao dịch</span>
                      </button>
                    </>
                  )}
                  {!confirmDelete ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Xoá giao dịch</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={deleting}
                        onClick={() => void handleDelete()}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>{deleting ? 'Đang xoá...' : 'Chắc chắn xoá?'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={deleting}
                        onClick={() => setConfirmDelete(false)}
                      >
                        Huỷ
                      </button>
                    </>
                  )}
                </div>
              )}
              {tx && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      void unlockAudioEngine();
                      const prefs = loadVoicePrefs();
                      speakVietnamese(
                        buildTransactionTtsPrompt(tx, {
                          includeBank: prefs.includeBank,
                          includeOrder: prefs.includeOrder,
                        }),
                        {
                          rate: prefs.rate,
                          volume: prefs.volume,
                          voicePreset: prefs.voicePreset,
                          playChimeFirst: prefs.chimeEnabled,
                          interruptCurrent: true,
                        },
                      );
                    }}
                  >
                    <Volume2 size={14} aria-hidden="true" />
                    <span>Đọc số tiền</span>
                  </button>
                  {onPrintTransaction && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        onClose();
                        onPrintTransaction(tx);
                      }}
                    >
                      <Printer size={14} aria-hidden="true" />
                      <span>In Bill</span>
                    </button>
                  )}
                </div>
              )}
              <button type="button" className="btn" onClick={onClose}>
                Đóng
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
