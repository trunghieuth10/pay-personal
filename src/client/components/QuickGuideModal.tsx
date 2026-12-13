import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, HelpCircle, X } from 'lucide-react';
import { api } from '../api';
import type { BankAccountRecord, DashboardSummary } from '../../shared/types';

interface QuickGuideModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: string) => void;
}

export function QuickGuideModal({ open, onClose, onNavigate }: QuickGuideModalProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [accounts, setAccounts] = useState<BankAccountRecord[]>([]);
  const [webhookCount, setWebhookCount] = useState(0);
  const [telegramEnabled, setTelegramEnabled] = useState(false);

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

  const step1Done = (summary?.total_count ?? 0) > 0;
  const step2Done = accounts.length > 0;
  const step3Done = telegramEnabled || webhookCount > 0;
  const completedSteps = [step1Done, step2Done, step3Done].filter(Boolean).length;

  const go = (tab: string) => {
    onClose();
    onNavigate(tab);
  };

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Hướng dẫn thiết lập nhanh 3 bước"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: 680 }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: 16, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <HelpCircle size={17} style={{ color: 'var(--brand)' }} aria-hidden="true" />
              <span>Bắt đầu nhanh trong 3 bước</span>
            </h3>
            <span className={completedSteps === 3 ? 'badge badge-success' : 'badge badge-brand'}>
              Hoàn tất {completedSteps}/3
            </span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Đóng hướng dẫn">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="onboarding-grid" style={{ padding: 0 }}>
            <div className={`onboarding-step${step1Done ? ' is-done' : ''}`}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`step-badge-circle${step1Done ? ' is-done' : ''}`} aria-hidden="true">
                    {step1Done ? <Check size={13} /> : '1'}
                  </span>
                  <strong style={{ fontSize: '13.5px' }}>Kết nối điện thoại hoặc Gmail</strong>
                </div>
                <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                  {step1Done
                    ? `Đã kết nối thành công và ghi nhận ${(summary?.total_count ?? 0).toLocaleString('vi-VN')} giao dịch.`
                    : 'Cài Phím tắt iPhone, MacroDroid hoặc chuyển tiếp Email ngân hàng vào cổng nhận.'}
                </span>
              </div>
              <button type="button" className="link-btn" onClick={() => go('inbound')}>
                <span>{step1Done ? 'Xem hướng dẫn & cổng nhận' : 'Cài đặt nguồn nhận ngay'}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>

            <div className={`onboarding-step${step2Done ? ' is-done' : ''}`}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`step-badge-circle${step2Done ? ' is-done' : ''}`} aria-hidden="true">
                    {step2Done ? <Check size={13} /> : '2'}
                  </span>
                  <strong style={{ fontSize: '13.5px' }}>Lưu tài khoản ngân hàng tạo QR</strong>
                </div>
                <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                  {step2Done
                    ? `Đã lưu ${accounts.length} tài khoản thụ hưởng để tạo mã VietQR 1 chạm.`
                    : 'Lưu số tài khoản cá nhân để tạo nhanh ảnh mã VietQR gửi cho khách thanh toán.'}
                </span>
              </div>
              <button type="button" className="link-btn" onClick={() => go('vietqr')}>
                <span>{step2Done ? 'Mở trình tạo VietQR' : 'Thêm tài khoản nhận tiền'}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>

            <div className={`onboarding-step${step3Done ? ' is-done' : ''}`}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`step-badge-circle${step3Done ? ' is-done' : ''}`} aria-hidden="true">
                    {step3Done ? <Check size={13} /> : '3'}
                  </span>
                  <strong style={{ fontSize: '13.5px' }}>Bật báo tin Telegram / Web bán hàng</strong>
                </div>
                <span style={{ fontSize: '12.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                  {step3Done
                    ? `Đã kích hoạt${telegramEnabled ? ' thông báo Telegram' : ''}${telegramEnabled && webhookCount > 0 ? ' và ' : ''}${webhookCount > 0 ? `${webhookCount} webhook tự động` : ''}.`
                    : 'Nhận thông báo tức thì qua Telegram hoặc đẩy đơn tự động sang website bán hàng.'}
                </span>
              </div>
              <button type="button" className="link-btn" onClick={() => go('webhooks')}>
                <span>{step3Done ? 'Quản lý thông báo & Webhook' : 'Cấu hình Telegram / Webhook'}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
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
