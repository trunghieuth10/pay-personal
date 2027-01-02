import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckSquare,
  Mail,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  FlaskConical,
  Trash2,
  Webhook,
} from 'lucide-react';
import type { StoredMail } from '../../shared/mail';
import type { InboundEventRecord } from '../../shared/types';
import { api } from '../api';
import { CopyButton, CopyChip, useToast } from '../components/Toast';
import { getParseMethodBadge } from '../parse-method';
import { formatTransactionCode } from '../../shared/display-code';
import { formatShortDateTime, isTrustedGoogleConfirmUrl, StatusBadge } from './DashboardView';

function snippet(ev: InboundEventRecord): string {
  let raw = (ev.preview || '').trim();
  const subject = (ev.subject || '').trim();
  if (subject && raw.startsWith(`[${subject}]`)) {
    raw = raw.slice(subject.length + 2).trim();
  }
  raw = raw.replace(/^\[[^\]]{0,180}\]\s*/, '').trim();
  return raw || subject || 'Không có đoạn xem trước';
}

function matchesQuery(ev: InboundEventRecord, query: string): boolean {
  if (!query) return true;
  const haystack = [ev.sender, ev.recipient, ev.subject, ev.preview, ev.error_message, ev.channel]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}

function channelLabel(channel: string): string {
  return channel === 'email' ? 'Email' : 'Webhook';
}

export function MailboxView({
  refreshTrigger = 0,
  selectedId,
  onSelectMail,
  onInspectTransaction,
  onNavigate,
}: {
  refreshTrigger?: number;
  selectedId: number | null;
  onSelectMail: (id: number | null) => void;
  onInspectTransaction: (id: number) => void;
  onNavigate: (tab: string) => void;
}) {
  const { notify } = useToast();
  type MailboxFilter =
    | ''
    | 'processed'
    | 'skipped'
    | 'duplicate'
    | 'rejected_spoof'
    | 'forward_confirmation'
    | 'failed_pending';
  const VALID_FILTERS: MailboxFilter[] = [
    '',
    'processed',
    'skipped',
    'duplicate',
    'rejected_spoof',
    'forward_confirmation',
    'failed_pending',
  ];

  const [events, setEvents] = useState<InboundEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('pp_mailbox_channel_filter');
      return saved === 'email' || saved === 'webhook' ? saved : '';
    } catch {
      return '';
    }
  });
  const [status, setStatus] = useState<MailboxFilter>(() => {
    try {
      const saved = window.localStorage.getItem('pp_mailbox_status_filter') as MailboxFilter | null;
      return saved && VALID_FILTERS.includes(saved) ? saved : '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem('pp_mailbox_channel_filter', channelFilter);
    } catch {
      // ignore storage errors
    }
  }, [channelFilter]);

  useEffect(() => {
    try {
      window.localStorage.setItem('pp_mailbox_status_filter', status);
    } catch {
      // ignore storage errors
    }
  }, [status]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [reparsing, setReparsing] = useState(false);
  const [bulkReparsing, setBulkReparsing] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState<{
    mode: 'one' | 'selected' | 'spam' | 'filtered';
    id?: number;
    title: string;
    hasLinkedTx: boolean;
  } | null>(null);
  const [alsoDeleteTx, setAlsoDeleteTx] = useState(false);

  const [detail, setDetail] = useState<InboundEventRecord | null>(null);
  const [mail, setMail] = useState<StoredMail | null>(null);
  const [webhookPayload, setWebhookPayload] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const loadMailbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listInboundEvents({
        channel: channelFilter || undefined,
        view: 'summary',
        limit: 200,
      });
      setEvents(res.data);
      setSelectedIds((prev) => prev.filter((id) => res.data.some((ev) => ev.id === id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được hộp thư đến');
    } finally {
      setLoading(false);
    }
  }, [channelFilter]);

  useEffect(() => {
    void loadMailbox();
  }, [loadMailbox, refreshTrigger]);

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      setMail(null);
      setWebhookPayload(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    void api
      .getInboundEvent(selectedId)
      .then((res) => {
        if (cancelled) return;
        setDetail(res.data);
        setMail(res.mail);
        setWebhookPayload(res.webhook_payload ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setDetail(null);
        setMail(null);
        setWebhookPayload(null);
        setDetailError(err instanceof Error ? err.message : 'Không đọc được nội dung tin này');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const selectStatusFilter = (next: MailboxFilter) => {
    if (next === status) return;
    setStatus(next);
    setSelectedIds([]);
  };

  const matchesMailboxFilter = (ev: InboundEventRecord, filter: MailboxFilter): boolean => {
    if (!filter) return true;
    if (filter === 'failed_pending') return ev.status === 'failed' || ev.status === 'pending';
    return ev.status === filter;
  };

  const statusCounts = useMemo(() => {
    const counts: Record<MailboxFilter, number> = {
      '': events.length,
      processed: 0,
      skipped: 0,
      duplicate: 0,
      rejected_spoof: 0,
      forward_confirmation: 0,
      failed_pending: 0,
    };
    for (const ev of events) {
      if (ev.status === 'processed') counts.processed++;
      else if (ev.status === 'skipped') counts.skipped++;
      else if (ev.status === 'duplicate') counts.duplicate++;
      else if (ev.status === 'rejected_spoof') counts.rejected_spoof++;
      else if (ev.status === 'forward_confirmation') counts.forward_confirmation++;
      else if (ev.status === 'failed' || ev.status === 'pending') counts.failed_pending++;
    }
    return counts;
  }, [events]);

  const normalizedQuery = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      events.filter(
        (ev) =>
          (!channelFilter || ev.channel === channelFilter) &&
          matchesMailboxFilter(ev, status) &&
          matchesQuery(ev, normalizedQuery),
      ),
    [events, channelFilter, status, normalizedQuery],
  );

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allVisibleSelected = visible.length > 0 && visible.every((ev) => selectedIds.includes(ev.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visible.map((ev) => ev.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      visible.forEach((ev) => next.add(ev.id));
      setSelectedIds(Array.from(next));
    }
  };

  const openDeleteOneDialog = (ev: InboundEventRecord) => {
    setAlsoDeleteTx(false);
    setDeleteDialog({
      mode: 'one',
      id: ev.id,
      title: 'Xóa tin này khỏi hộp thư?',
      hasLinkedTx: Boolean(ev.transaction_id),
    });
  };

  const openDeleteSelectedDialog = () => {
    if (selectedIds.length === 0) return;
    const hasLinkedTx = events.some((ev) => selectedIds.includes(ev.id) && Boolean(ev.transaction_id));
    setAlsoDeleteTx(false);
    setDeleteDialog({
      mode: 'selected',
      title: `Xóa ${selectedIds.length} tin đã chọn khỏi hộp thư?`,
      hasLinkedTx,
    });
  };

  const openDeleteFilterDialog = (mode: 'spam' | 'filtered') => {
    const scoped = mode === 'spam' ? visible : visible;
    const hasLinkedTx =
      mode !== 'spam' && scoped.some((ev) => Boolean(ev.transaction_id));
    setAlsoDeleteTx(false);
    setDeleteDialog({
      mode,
      title:
        mode === 'spam'
          ? status === 'rejected_spoof'
            ? 'Dọn sạch toàn bộ thư giả mạo / Spam?'
            : 'Dọn sạch toàn bộ tin chưa ghi / bỏ qua?'
          : channelFilter || status
            ? 'Xóa toàn bộ tin đang khớp bộ lọc hiện tại?'
            : 'Xóa toàn bộ tin trong hộp thư?',
      hasLinkedTx,
    });
  };

  const confirmDelete = async () => {
    if (!deleteDialog) return;
    setDeleting(true);
    try {
      if (deleteDialog.mode === 'one' && deleteDialog.id) {
        const res = await api.deleteInboundEvent(deleteDialog.id, alsoDeleteTx);
        setEvents((prev) => prev.filter((ev) => ev.id !== deleteDialog.id));
        setSelectedIds((prev) => prev.filter((x) => x !== deleteDialog.id));
        if (selectedId === deleteDialog.id) onSelectMail(null);
        notify(
          res.deleted_transactions
            ? `Đã xóa tin và ${res.deleted_transactions} giao dịch liên kết`
            : 'Đã xóa tin khỏi hộp thư',
        );
      } else if (deleteDialog.mode === 'selected') {
        const res = await api.bulkDeleteInboundEvents({
          ids: selectedIds,
          delete_transaction: alsoDeleteTx,
        });
        const deletedSet = new Set(selectedIds);
        setEvents((prev) => prev.filter((ev) => !deletedSet.has(ev.id)));
        if (selectedId !== null && deletedSet.has(selectedId)) onSelectMail(null);
        setSelectedIds([]);
        notify(
          res.deleted_transactions
            ? `Đã xóa ${res.deleted} tin và ${res.deleted_transactions} giao dịch liên kết`
            : `Đã xóa ${res.deleted} tin khỏi hộp thư`,
        );
      } else {
        const payload =
          deleteDialog.mode === 'spam'
            ? {
                channel: channelFilter || undefined,
                status: status === 'rejected_spoof' ? 'rejected_spoof' : 'skipped',
                delete_transaction: false,
              }
            : status === 'failed_pending'
              ? { ids: visible.map((ev) => ev.id), delete_transaction: alsoDeleteTx }
              : channelFilter || status
                ? { channel: channelFilter || undefined, status: status || undefined, delete_transaction: alsoDeleteTx }
                : { all: true, delete_transaction: alsoDeleteTx };
        const res = await api.bulkDeleteInboundEvents(payload);
        onSelectMail(null);
        setSelectedIds([]);
        await loadMailbox();
        notify(
          res.deleted_transactions
            ? `Đã xóa ${res.deleted} tin và ${res.deleted_transactions} giao dịch liên kết`
            : `Đã xóa ${res.deleted} tin khỏi hộp thư`,
        );
      }
      setDeleteDialog(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Xóa hộp tin đến thất bại', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleReparseAi = async (id: number, force = false) => {
    setReparsing(true);
    try {
      const res = await api.reparseInboundEvent(id, force ? { force: true } : undefined);
      notify(res.message, res.ok ? 'ok' : 'info');
      await loadMailbox();
      const refreshed = await api.getInboundEvent(id);
      setDetail(refreshed.data);
      setMail(refreshed.mail);
      setWebhookPayload(refreshed.webhook_payload ?? null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không phân tích lại được tin này', 'error');
    } finally {
      setReparsing(false);
    }
  };

  const handleBulkReparseAi = async () => {
    if (selectedIds.length === 0) return;
    if (selectedIds.length > 30) {
      notify('Mỗi lần chỉ phân tích hàng loạt tối đa 30 tin để tránh quá tải.', 'info');
    }
    setBulkReparsing(true);
    try {
      const res = await api.bulkReparseInboundEvents(selectedIds.slice(0, 30));
      notify(
        `Đã phân tích ${res.total} tin: ${res.processed} ghi sổ, ${res.duplicate} trùng lặp, ${res.skipped} bỏ qua/spam${res.failed ? `, ${res.failed} lỗi` : ''}`,
        res.processed > 0 ? 'ok' : 'info',
      );
      setSelectedIds([]);
      await loadMailbox();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Phân tích hàng loạt thất bại', 'error');
    } finally {
      setBulkReparsing(false);
    }
  };

  const handleMarkSpam = async (id: number) => {
    try {
      await api.markInboundEventSpam(id);
      notify('Đã chuyển tin sang hộp thư Spam');
      onSelectMail(null);
      await loadMailbox();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Không chuyển được sang Spam', 'error');
    }
  };

  const isEmail = detail?.channel === 'email';
  const bodyText = isEmail
    ? mail?.text?.trim() || detail?.preview?.trim() || ''
    : webhookPayload?.trim() || detail?.payload_json?.trim() || detail?.preview?.trim() || '';
  const subject = mail?.subject || detail?.subject || (isEmail ? '(Không có tiêu đề)' : 'Thông báo từ Webhook');
  const from = mail?.from || detail?.sender || '—';
  const to = mail?.to || detail?.recipient || '—';
  const received = detail ? formatShortDateTime(detail.received_at) : null;
  const legacyPreviewOnly = Boolean(detail && isEmail && !mail && !detail.has_body);

  return (
    <div>
      <header className="page-header">
        <div>
          <h1>Hộp thư & Thông báo đến</h1>
          <p>Quản lý tập trung Email và thông báo Webhook với bộ lọc theo trạng thái xử lý.</p>
        </div>
        <div className="header-actions">
          <button type="button" className="btn" onClick={() => onNavigate('inbound')}>
            <Mail size={15} aria-hidden="true" />
            <span>Cấu hình nguồn nhận</span>
          </button>
        </div>
      </header>

      <section className="panel mail-panel" aria-label="Hộp thư và thông báo gửi vào">
        <div className="mail-toolbar">
          <label className="mail-search">
            <Search size={15} aria-hidden="true" />
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm người gửi, tiêu đề, nội dung..."
              aria-label="Tìm trong hộp thư"
            />
          </label>
          <select
            className="select"
            aria-label="Lọc nguồn nhận"
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
          >
            <option value="">Mọi nguồn</option>
            <option value="email">Email ngân hàng</option>
            <option value="webhook">Webhook / Điện thoại</option>
          </select>
          <button type="button" className="btn btn-sm" onClick={() => void loadMailbox()} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin-icon' : ''} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
          <span className="mail-count">{loading ? 'Đang tải' : `${visible.length} tin`}</span>
        </div>

        <div
          className="chip-scroll-row"
          role="tablist"
          aria-label="Lọc trạng thái thư"
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
          }}
        >
          {(
            [
              ['', 'Tất cả'],
              ['processed', 'Đã ghi GD'],
              ['skipped', 'Chưa ghi / Bỏ qua'],
              ['duplicate', 'Trùng lặp'],
              ['rejected_spoof', 'Spam / Giả mạo'],
              ['forward_confirmation', 'Xác nhận Gmail'],
              ['failed_pending', 'Lỗi / Chờ xử lý'],
            ] as const
          )
            .filter(([key]) => key !== 'failed_pending' || statusCounts.failed_pending > 0 || status === 'failed_pending')
            .map(([key, label]) => (
              <button
                key={key || 'all'}
                type="button"
                role="tab"
                aria-selected={status === key}
                className={`filter-chip${status === key ? ' is-active' : ''}`}
                onClick={() => selectStatusFilter(key)}
              >
                {label} ({statusCounts[key]})
              </button>
            ))}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            padding: '8px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={toggleSelectAllVisible}
              disabled={visible.length === 0}
            >
              {allVisibleSelected ? <CheckSquare size={14} aria-hidden="true" /> : <Square size={14} aria-hidden="true" />}
              <span>{allVisibleSelected ? 'Bỏ chọn' : 'Chọn tất cả'}</span>
            </button>
            {selectedIds.length > 0 ? (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void handleBulkReparseAi()}
                  disabled={bulkReparsing || deleting}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  <span>
                    {bulkReparsing ? 'Đang phân tích AI...' : `Phân tích AI đã chọn (${selectedIds.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={openDeleteSelectedDialog}
                  disabled={deleting || bulkReparsing}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>Xóa đã chọn ({selectedIds.length})</span>
                </button>
              </>
            ) : null}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {status === 'skipped' || status === 'rejected_spoof' ? (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => openDeleteFilterDialog('spam')}
                disabled={deleting || !visible.length}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>{status === 'rejected_spoof' ? 'Dọn sạch Spam' : 'Dọn sạch Bỏ qua'}</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => openDeleteFilterDialog('filtered')}
                disabled={deleting || !visible.length}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>{channelFilter || status ? 'Xóa theo bộ lọc' : 'Xóa tất cả'}</span>
              </button>
            )}
          </div>
        </div>

        {loading && !events.length ? (
          <div className="mail-loading" aria-busy="true" aria-live="polite">
            <div className="skeleton" style={{ height: 64 }} />
            <div className="skeleton" style={{ height: 64 }} />
            <div className="skeleton" style={{ height: 64 }} />
            <div className="skeleton" style={{ height: 64 }} />
          </div>
        ) : error ? (
          <div className="empty-state">
            <div className="empty-state-icon" aria-hidden="true">
              <Mail size={20} />
            </div>
            <h3>Không tải được hộp thư đến</h3>
            <p>{error}</p>
            <button type="button" className="btn" onClick={() => void loadMailbox()}>
              Thử lại
            </button>
          </div>
        ) : !events.length ? (
          <div className="empty-state">
            <div className="empty-state-icon" aria-hidden="true">
              <Mail size={20} />
            </div>
            <h3>Chưa có email hoặc thông báo nào</h3>
            <p>Khi ngân hàng gửi Email hoặc điện thoại đẩy Webhook vào hệ thống, tin nhắn sẽ xuất hiện tại đây.</p>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate('inbound')}>
              Mở cấu hình nhận tin
            </button>
          </div>
        ) : (
          <div className={`mail-shell${selectedId !== null ? ' is-reading' : ''}`}>
            <div className="mail-list" role="list" aria-label="Danh sách tin đến">

              {visible.length === 0 ? (
                <div className="empty-state" style={{ padding: '28px 16px' }}>
                  <h3>Không có tin nào khớp bộ lọc</h3>
                  <p>Thử từ khóa khác hoặc chọn lại nguồn / loại thư.</p>
                </div>
              ) : (
                visible.map((ev) => {
                  const dt = formatShortDateTime(ev.received_at);
                  const active = ev.id === selectedId;
                  const checked = selectedIds.includes(ev.id);
                  return (
                    <div
                      key={ev.id}
                      className={`mail-item${active ? ' is-active' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`Chọn tin từ ${ev.sender || 'nguồn không rõ'}`}
                        onChange={() => toggleSelect(ev.id)}
                        style={{ marginTop: 3, cursor: 'pointer', flexShrink: 0 }}
                      />
                      <button
                        type="button"
                        className="mail-item-body"
                        onClick={() => onSelectMail(ev.id)}
                        aria-current={active ? 'true' : undefined}
                      >
                        <div className="mail-item-top">
                          <strong>{ev.sender || 'Nguồn không rõ'}</strong>
                          <time dateTime={ev.received_at}>
                            {dt.date} {dt.time}
                          </time>
                        </div>
                        <div className="mail-item-subject">{ev.subject || snippet(ev)}</div>
                        <div className="mail-item-snippet">{snippet(ev)}</div>
                        <div className="mail-item-meta">
                          <span className={ev.channel === 'email' ? 'badge badge-brand' : 'badge badge-neutral'}>
                            {channelLabel(ev.channel)}
                          </span>
                          <StatusBadge status={ev.status} pendingLabel="Đang xử lý" />
                          {(() => {
                            const pm = getParseMethodBadge(ev.parse_method);
                            return pm ? (
                              <span
                                className="tag-chip"
                                style={{ fontSize: 10.5, ...pm.style }}
                                title={pm.title}
                              >
                                {pm.label}
                              </span>
                            ) : null;
                          })()}
                          {ev.transaction_id ? (
                            <span className="badge badge-success mono">
                              {ev.transaction_code ||
                                formatTransactionCode({
                                  id: ev.transaction_id,
                                  created_at: ev.processed_at || ev.received_at,
                                })}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <article className="mail-reader" aria-live="polite">
              {selectedId === null ? (
                <div className="empty-state">
                  <div className="empty-state-icon" aria-hidden="true">
                    <Mail size={20} />
                  </div>
                  <h3>Chọn một tin để xem chi tiết</h3>
                  <p>Nội dung gốc của Email hoặc payload Webhook sẽ hiển thị tại đây.</p>
                </div>
              ) : detailLoading && !detail ? (
                <div className="mail-loading" aria-busy="true">
                  <div className="skeleton" style={{ height: 28, width: '70%' }} />
                  <div className="skeleton" style={{ height: 16, width: '46%' }} />
                  <div className="skeleton" style={{ height: 180 }} />
                </div>
              ) : detailError ? (
                <div className="empty-state">
                  <h3>Không đọc được tin</h3>
                  <p>{detailError}</p>
                  <button type="button" className="btn" onClick={() => onSelectMail(null)}>
                    Quay lại danh sách
                  </button>
                </div>
              ) : detail ? (
                <>
                  <div className="mail-reader-head">
                    <button type="button" className="btn btn-sm mail-back" onClick={() => onSelectMail(null)}>
                      <ArrowLeft size={14} aria-hidden="true" />
                      <span>Danh sách tin</span>
                    </button>
                    <h2>{subject}</h2>
                    <div className="mail-reader-people">
                      <div>
                        <span>Nguồn</span>
                        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          {isEmail ? <Mail size={13} /> : <Webhook size={13} />}
                          {channelLabel(detail.channel)}
                        </strong>
                      </div>
                      <div>
                        <span>Từ</span>
                        <strong>{from}</strong>
                      </div>
                      <div>
                        <span>Đến</span>
                        <strong>{to}</strong>
                      </div>
                      <div>
                        <span>Nhận lúc</span>
                        <strong>{received ? `${received.date} ${received.time}` : '—'}</strong>
                      </div>
                    </div>
                    <div className="mail-item-meta">
                      <StatusBadge status={detail.status} pendingLabel="Đang xử lý" />
                      {(() => {
                        const pm = getParseMethodBadge(detail.parse_method);
                        return pm ? (
                          <span
                            className="tag-chip"
                            style={{ fontSize: 11, ...pm.style }}
                            title={pm.title}
                          >
                            {pm.label}
                          </span>
                        ) : null;
                      })()}
                      {detail.transaction_id ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onInspectTransaction(detail.transaction_id as number)}
                          >
                            {detail.status === 'duplicate' ? 'Xem GD trùng ' : 'Xem GD '}
                            {detail.transaction_code ||
                              formatTransactionCode({
                                id: detail.transaction_id,
                                created_at: detail.processed_at || detail.received_at,
                              })}
                          </button>
                          {detail.status === 'duplicate' && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => void handleReparseAi(detail.id, true)}
                              disabled={reparsing}
                              title="Bỏ đánh dấu trùng lặp và ghi nhận tin này thành giao dịch thật mới"
                            >
                              <RefreshCw size={13} aria-hidden="true" />
                              <span>{reparsing ? 'Đang ghi sổ...' : 'Bỏ trùng & ghi sổ'}</span>
                            </button>
                          )}
                        </>
                      ) : detail.status === 'duplicate' ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => void handleReparseAi(detail.id, true)}
                          disabled={reparsing}
                          title="Bỏ đánh dấu trùng lặp và ghi nhận tin này thành giao dịch thật mới"
                        >
                          <RefreshCw size={13} aria-hidden="true" />
                          <span>{reparsing ? 'Đang ghi sổ...' : 'Bỏ trùng & ghi sổ'}</span>
                        </button>
                      ) : detail.status === 'skipped' || detail.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => void handleReparseAi(detail.id)}
                            disabled={reparsing}
                          >
                            <Sparkles size={13} aria-hidden="true" />
                            <span>{reparsing ? 'Đang phân tích AI...' : 'Phân tích lại bằng AI'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              try {
                                sessionStorage.setItem(
                                  'pay_parser_handoff',
                                  JSON.stringify({
                                    text: bodyText || detail.preview || '',
                                    sender: from && from !== '—' ? from : detail.sender || '',
                                    source: isEmail ? 'email' : 'android_notification',
                                  }),
                                );
                              } catch {
                                // ignore storage errors
                              }
                              onNavigate('parser');
                            }}
                          >
                            <FlaskConical size={13} aria-hidden="true" />
                            <span>Thử / Tạo luật Parser</span>
                          </button>
                        </>
                      ) : null}
                      {!detail.transaction_id && detail.status !== 'skipped' && detail.status !== 'rejected_spoof' ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleMarkSpam(detail.id)}
                        >
                          <ShieldAlert size={13} aria-hidden="true" />
                          <span>Chuyển sang Spam</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => openDeleteOneDialog(detail)}
                        disabled={deleting}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        <span>Xóa tin này</span>
                      </button>
                    </div>
                    {detail.error_message ? <p className="mail-error">{detail.error_message}</p> : null}
                    {mail?.confirmation_code || mail?.requested_by ? (
                      <div className="notice notice-warning mail-confirm">
                        <div>
                          Cần xác nhận chuyển tiếp Gmail
                          {mail.requested_by ? ` từ ${mail.requested_by}` : ''}.
                        </div>
                        {mail.confirmation_code ? (
                          <div className="mail-confirm-row">
                            <span>Mã xác nhận</span>
                            <CopyChip value={mail.confirmation_code} label="mã xác nhận Gmail" />
                          </div>
                        ) : null}
                        {isTrustedGoogleConfirmUrl(mail.confirmation_link || undefined) ? (
                          <a href={mail.confirmation_link || undefined} target="_blank" rel="noopener noreferrer">
                            Mở liên kết xác nhận Google
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="mail-reader-body">
                    {legacyPreviewOnly ? (
                      <p className="mail-note">Thư này được lưu trước khi có hộp thư, chỉ còn đoạn xem trước.</p>
                    ) : null}
                    {bodyText ? (
                      <pre className="mail-body">{bodyText}</pre>
                    ) : (
                      <p className="mail-note">Tin này không có nội dung văn bản.</p>
                    )}
                    {mail?.text_truncated ? (
                      <p className="mail-note">Nội dung dài đã được cắt bớt khi lưu để vừa cơ sở dữ liệu.</p>
                    ) : null}
                  </div>
                  {bodyText ? (
                    <div className="mail-reader-foot">
                      <CopyButton value={bodyText} label="nội dung" text="Chép nội dung" size="sm" />
                    </div>
                  ) : null}
                </>
              ) : null}
            </article>
          </div>
        )}
      </section>

      {deleteDialog ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mailbox-delete-title"
          onClick={() => !deleting && setDeleteDialog(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            background: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 440,
              background: 'var(--bg-surface, #ffffff)',
              color: 'var(--ink-primary, #0f172a)',
              borderRadius: 14,
              border: '1px solid var(--border-subtle, #e2e8f0)',
              boxShadow: '0 20px 50px rgba(15, 23, 42, 0.28)',
              padding: 20,
            }}
          >
            <h3 id="mailbox-delete-title" style={{ marginTop: 0 }}>{deleteDialog.title}</h3>
            <p style={{ color: 'var(--ink-secondary)', fontSize: '13.5px', lineHeight: 1.5 }}>
              Thao tác này sẽ xóa vĩnh viễn các bản ghi đã chọn khỏi hộp thư.
            </p>
            {deleteDialog.hasLinkedTx ? (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-subtle)',
                  cursor: 'pointer',
                  fontSize: '13.5px',
                  marginBottom: 14,
                }}
              >
                <input
                  type="checkbox"
                  checked={alsoDeleteTx}
                  onChange={(e) => setAlsoDeleteTx(e.target.checked)}
                  style={{ marginTop: 2 }}
                />
                <span>
                  <strong>Xóa luôn giao dịch đã ghi sổ liên kết</strong>
                  <br />
                  <span style={{ color: 'var(--ink-muted)', fontSize: '12px' }}>
                    Nếu bỏ chọn, các giao dịch trong Sổ GD vẫn được giữ nguyên.
                  </span>
                </span>
              </label>
            ) : null}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button
                type="button"
                className="btn"
                onClick={() => setDeleteDialog(null)}
                disabled={deleting}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void confirmDelete()}
                disabled={deleting}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{deleting ? 'Đang xóa...' : 'Xác nhận xóa'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
