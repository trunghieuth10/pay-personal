import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, HelpCircle, X } from 'lucide-react';
import { api } from '../api';
import type { BankAccountRecord, DashboardSummary } from '../../shared/types';
import type { SettingsSection } from '../views/SettingsView';

interface QuickGuideModalProps {
  open: boolean;
  appTitle: string;
  onClose: () => void;
  onNavigate: (tab: string) => void;
  onOpenSettings: (section?: SettingsSection) => void;
}

export function QuickGuideModal({
  open,
  appTitle,
  onClose,
  onNavigate,
  onOpenSettings,
}: QuickGuideModalProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [webhookCount, setWebhookCount] = useState(0);
  const [telegramEnabled, setTelegramEnabled] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void (async () => {
      try {
        const [dashRes, accRes, settingsRes, webhooksRes] = await Promise.all([
          api.dashboard().catch(() => null),
          api.listBankAccounts().catch(() => null),
          api.getSettings().catch(() => null),
          api.listWebhooks().catch(() => null),
        ]);
        if (!active) return;
        if (dashRes?.data) setSummary(dashRes.data);
        if (accRes?.data) setAccounts(accRes.data);
        if (settingsRes?.data) {
          setTelegramEnabled(Boolean(settingsRes.data.telegram_enabled && settingsRes.data.telegram_chat_id));
        }
        if (webhooksRes?.data) setWebhookCount(webhooksRes.data.filter((w) => w.is_active).length);
      } catch {
        // ignore
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const step1Done = loaded && (summary?.total_count ?? 0) > 0;
  const step2Done = loaded && accounts.length > 0;
  const step3Done = loaded && (telegramEnabled || webhookCount > 0);
  const completedSteps = [step1Done, step2Done, step3Done].filter(Boolean).length;

  const go = (tab: string) => {
    onClose();
    onNavigate(tab);
  };

  const goSettings = (section: SettingsSection) => {
    onClose();
    onOpenSettings(section);
  };

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${appTitle} • Hướng dẫn`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: 680, minHeight: 'min(76dvh, 640px)' }}>
        <div className="modal-header" style={{ alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 16.5, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <HelpCircle size={17} style={{ color: 'var(--brand)' }} aria-hidden="true" />
                <span>{appTitle} • Hướng dẫn</span>
              </h3>
              {loaded ? (
                <span className={completedSteps === 3 ? 'badge badge-success' : 'badge badge-brand'}>
                  Hoàn tất {completedSteps}/3
                </span>
              ) : (
                <span className="badge badge-neutral">Đang kiểm tra...</span>
              )}
            </div>
            <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
              Sổ thu chi thông minh, quản lý tài chính cá nhân, tạo VietQR và báo đơn tự động theo thời gian thực.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Đóng hướng dẫn">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 14 }}>
          <div className="onboarding-grid" style={{ padding: 0, gap: 12 }}>
            <div className={`onboarding-step${step1Done ? ' is-done' : ''}`}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`step-badge-circle${step1Done ? ' is-done' : ''}`} aria-hidden="true">
                    {step1Done ? <Check size={13} /> : '1'}
                  </span>
                  <strong style={{ fontSize: '13.5px' }}>Kết nối nguồn nhận biến động</strong>
                </div>
                {!loaded ? (
                  <div className="skeleton" style={{ height: 18, width: '78%' }} />
                ) : (
                  <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                    {step1Done
                      ? `Đã kết nối thành công và ghi nhận ${(summary?.total_count ?? 0).toLocaleString('vi-VN')} giao dịch.`
                      : 'Cài Phím tắt iPhone, MacroDroid hoặc chuyển tiếp Email ngân hàng để tự động ghi nhận giao dịch.'}
                  </span>
                )}
              </div>
              <button type="button" className="link-btn" onClick={() => go('inbound')}>
                <span>{step1Done ? 'Mở Kết nối nhận tin' : 'Cài đặt nguồn nhận ngay'}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>

            <div className={`onboarding-step${step2Done ? ' is-done' : ''}`}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`step-badge-circle${step2Done ? ' is-done' : ''}`} aria-hidden="true">
                    {step2Done ? <Check size={13} /> : '2'}
                  </span>
                  <strong style={{ fontSize: '13.5px' }}>Thiết lập Tài khoản ngân hàng &amp; Ví</strong>
                </div>
                {!loaded ? (
                  <div className="skeleton" style={{ height: 18, width: '84%' }} />
                ) : (
                  <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                    {step2Done
                      ? `Đã lưu ${accounts.length} tài khoản thụ hưởng cho VietQR, QR tại quầy, Link thu tiền và đối soát số dư.`
                      : 'Thêm tài khoản ngân hàng hoặc ví trong mục Tài chính & Ví để dùng VietQR, QR tại quầy và theo dõi số dư.'}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" className="link-btn" onClick={() => go('accounts')}>
                  <span>{step2Done ? 'Mở Tài chính & Ví' : 'Thêm tài khoản ngay'}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
                {step2Done && (
                  <button type="button" className="link-btn" onClick={() => go('vietqr')}>
                    <span>Tạo mã VietQR</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className={`onboarding-step${step3Done ? ' is-done' : ''}`}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`step-badge-circle${step3Done ? ' is-done' : ''}`} aria-hidden="true">
                    {step3Done ? <Check size={13} /> : '3'}
                  </span>
                  <strong style={{ fontSize: '13.5px' }}>Bật cảnh báo Telegram &amp; Webhook</strong>
                </div>
                {!loaded ? (
                  <div className="skeleton" style={{ height: 18, width: '72%' }} />
                ) : (
                  <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                    {step3Done
                      ? `Đã kích hoạt${telegramEnabled ? ' thông báo Telegram Bot' : ''}${telegramEnabled && webhookCount > 0 ? ' và ' : ''}${webhookCount > 0 ? `${webhookCount} webhook tự động` : ''}.`
                      : 'Cấu hình Telegram Bot (trong Cài đặt) để nhận báo biến động tức thì hoặc bật Webhook đẩy đơn sang Web/Sheets.'}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" className="link-btn" onClick={() => goSettings('telegram')}>
                  <span>Cài đặt Telegram</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
                <button type="button" className="link-btn" onClick={() => go('webhooks')}>
                  <span>Webhook &amp; API Mở</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
