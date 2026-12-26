import React from 'react';
import { Copy, Eye, EyeOff, Save, Send, Zap } from 'lucide-react';
import {
  CHART_IMAGE_PRESETS,
  getChartImageDimensions,
  parseChartImageQualityInput,
} from '../../../shared/report-charts';
import type { TelegramMenuButtonId } from '../../../shared/telegram-menu';
import type { TelegramHiddenRoutingMode } from '../../../shared/types';
import { api } from '../../api';
import { TelegramMenuCustomizer } from '../TelegramMenuCustomizer';
import type { ToastNotifyOptions, ToastTone } from '../Toast';

export interface TelegramWebhookInfo {
  ok?: boolean;
  url?: string;
  pending_update_count?: number;
  last_error_message?: string;
  secret_configured?: boolean;
  error?: string;
}

export interface TelegramSettingsSectionProps {
  saving: boolean;
  settingUpBot: boolean;
  testingTele: boolean;
  teleEnabled: boolean;
  setTeleEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  teleMiniAppEnabled: boolean;
  setTeleMiniAppEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  teleToken: string;
  setTeleToken: React.Dispatch<React.SetStateAction<string>>;
  showTeleToken: boolean;
  setShowTeleToken: React.Dispatch<React.SetStateAction<boolean>>;
  teleChatId: string;
  setTeleChatId: React.Dispatch<React.SetStateAction<string>>;
  teleHiddenMode: TelegramHiddenRoutingMode;
  setTeleHiddenMode: React.Dispatch<React.SetStateAction<TelegramHiddenRoutingMode>>;
  teleHiddenChatId: string;
  setTeleHiddenChatId: React.Dispatch<React.SetStateAction<string>>;
  teleAllowedUsers: string;
  setTeleAllowedUsers: React.Dispatch<React.SetStateAction<string>>;
  teleQrTtl: string;
  setTeleQrTtl: React.Dispatch<React.SetStateAction<string>>;
  teleWebhookSecret: string;
  setTeleWebhookSecret: React.Dispatch<React.SetStateAction<string>>;
  showTeleWebhookSecret: boolean;
  setShowTeleWebhookSecret: React.Dispatch<React.SetStateAction<boolean>>;
  revealingTeleWebhookSecret: boolean;
  setRevealingTeleWebhookSecret: React.Dispatch<React.SetStateAction<boolean>>;
  teleWebhookInfo: TelegramWebhookInfo | null;
  teleMenuButtons: TelegramMenuButtonId[];
  setTeleMenuButtons: React.Dispatch<React.SetStateAction<TelegramMenuButtonId[]>>;
  teleMenuColumns: 2 | 3;
  setTeleMenuColumns: React.Dispatch<React.SetStateAction<2 | 3>>;
  chartImageScale: string;
  setChartImageScale: React.Dispatch<React.SetStateAction<string>>;
  handleSaveTelegram: () => Promise<void>;
  handleSetupTelegramBot: () => Promise<void>;
  handleTestTelegram: () => Promise<void>;
  notify: (text: string, type?: ToastTone, opts?: ToastNotifyOptions) => void;
}

export function TelegramSettingsSection({
  saving,
  settingUpBot,
  testingTele,
  teleEnabled,
  setTeleEnabled,
  teleMiniAppEnabled,
  setTeleMiniAppEnabled,
  teleToken,
  setTeleToken,
  showTeleToken,
  setShowTeleToken,
  teleChatId,
  setTeleChatId,
  teleHiddenMode,
  setTeleHiddenMode,
  teleHiddenChatId,
  setTeleHiddenChatId,
  teleAllowedUsers,
  setTeleAllowedUsers,
  teleQrTtl,
  setTeleQrTtl,
  teleWebhookSecret,
  setTeleWebhookSecret,
  showTeleWebhookSecret,
  setShowTeleWebhookSecret,
  revealingTeleWebhookSecret,
  setRevealingTeleWebhookSecret,
  teleWebhookInfo,
  teleMenuButtons,
  setTeleMenuButtons,
  teleMenuColumns,
  setTeleMenuColumns,
  chartImageScale,
  setChartImageScale,
  handleSaveTelegram,
  handleSetupTelegramBot,
  handleTestTelegram,
  notify,
}: TelegramSettingsSectionProps) {
  return (
      <>
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Nhận tin báo thu chi qua Telegram</h2>
              <p className="panel-sub">
                Mỗi khi có tiền vào hoặc tiền ra, Bot sẽ nhắn ngay vào Telegram cá nhân hoặc nhóm làm việc của bạn.
              </p>
            </div>
            <span className={teleEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
              {teleEnabled ? 'Đang bật' : 'Đang tắt'}
            </span>
          </div>

          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
            <div className="flat-well" style={{ fontSize: '13px', color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
              <strong>Cách lấy thông số trong 1 phút:</strong> Mở Telegram tìm{' '}
              <code className="mono">@BotFather</code> → gõ <code className="mono">/newbot</code> để nhận{' '}
              <strong>Mã bot (Bot Token)</strong> (nhớ bấm <em>Start</em> với bot vừa tạo). Sau đó mở{' '}
              <code className="mono">@userinfobot</code> để lấy dãy số <strong>Chat ID</strong> của bạn.
            </div>

            <label className="switch-row" style={{ cursor: 'pointer' }}>
              <div className="switch-copy">
                <strong>Bật gửi tin nhắn báo biến động qua Telegram</strong>
                <span>Tự động gửi tóm tắt số tiền, ngân hàng, mã đơn và nội dung ngay khi ghi sổ.</span>
              </div>
              <input
                type="checkbox"
                checked={teleEnabled}
                onChange={(e) => setTeleEnabled(e.target.checked)}
              />
            </label>

            <label className="switch-row" style={{ cursor: 'pointer' }}>
              <div className="switch-copy">
                <strong>Bật Telegram Mini App (nút "Mở Web" trong Bot)</strong>
                <span>Tắt để ẩn nút Mở Web cạnh ô chat và chặn mở Mini App từ bên trong Telegram (trình duyệt thường vẫn vào bình thường).</span>
              </div>
              <input
                type="checkbox"
                checked={teleMiniAppEnabled}
                onChange={(e) => setTeleMiniAppEnabled(e.target.checked)}
              />
            </label>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="tele-token-input" className="field-label">
                  Mã bot Telegram (Bot Token lấy từ @BotFather)
                </label>
                <div className="input-with-action">
                  <input
                    id="tele-token-input"
                    type={showTeleToken ? 'text' : 'password'}
                    className="input mono"
                    style={{ paddingRight: 36 }}
                    placeholder="VD: 7123456789:AAH..."
                    value={teleToken}
                    onChange={(e) => setTeleToken(e.target.value)}
                  />
                  <button
                    type="button"
                    className="input-trailing-btn"
                    onClick={() => setShowTeleToken((v) => !v)}
                    aria-label={showTeleToken ? 'Ẩn mã bot' : 'Hiện mã bot'}
                  >
                    {showTeleToken ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="tele-chatid-input" className="field-label">
                  Danh sách Chat ID nhận báo đơn (Cá nhân &amp; Nhóm)
                </label>
                <input
                  id="tele-chatid-input"
                  className="input mono"
                  placeholder="-1001234567890, 123456789 (ngăn cách bằng dấu phẩy)"
                  value={teleChatId}
                  onChange={(e) => setTeleChatId(e.target.value)}
                />
                <span className="field-hint">
                  Nhập nhiều ID cá nhân hoặc ID nhóm (bắt đầu bằng -100...) cách nhau bởi dấu phẩy hoặc khoảng trắng để báo đơn đồng thời.
                </span>
              </div>
            </div>

            <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <strong style={{ fontSize: '13.5px' }}>Định tuyến riêng cho giao dịch ẩn khỏi báo cáo</strong>
                <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', marginTop: 2 }}>
                  Khi giao dịch được đánh dấu <strong>Ẩn khỏi báo cáo</strong> (thủ công hoặc tự động khớp quy tắc), bạn có thể đẩy tin sang kênh/cá nhân khác thay vì làm trôi nhóm chính.
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="tele-hidden-chatid-input" className="field-label">
                    Channel / Chat ID nhận giao dịch ẩn báo cáo
                  </label>
                  <input
                    id="tele-hidden-chatid-input"
                    className="input mono"
                    placeholder="VD: -1001234567890, @kenh_rieng, 123456789"
                    value={teleHiddenChatId}
                    onChange={(e) => setTeleHiddenChatId(e.target.value)}
                  />
                  <span className="field-hint">
                    Để trống nếu không cần tách kênh riêng. Hỗ trợ nhiều ID hoặc @channel cách nhau bằng dấu phẩy.
                  </span>
                </div>

                <div className="field">
                  <span className="field-label">Chế độ gửi khi giao dịch bị ẩn báo cáo</span>
                  <div className="segmented" role="group" aria-label="Chế độ gửi giao dịch ẩn báo cáo">
                    <button
                      type="button"
                      aria-pressed={teleHiddenMode === 'same'}
                      className={teleHiddenMode === 'same' ? 'is-active' : ''}
                      onClick={() => setTeleHiddenMode('same')}
                    >
                      Kênh chính
                    </button>
                    <button
                      type="button"
                      aria-pressed={teleHiddenMode === 'parallel'}
                      className={teleHiddenMode === 'parallel' ? 'is-active' : ''}
                      onClick={() => setTeleHiddenMode('parallel')}
                    >
                      Gửi song song
                    </button>
                    <button
                      type="button"
                      aria-pressed={teleHiddenMode === 'only_hidden'}
                      className={teleHiddenMode === 'only_hidden' ? 'is-active' : ''}
                      onClick={() => setTeleHiddenMode('only_hidden')}
                    >
                      Chỉ gửi kênh ẩn giao dịch
                    </button>
                  </div>
                  <span className="field-hint">
                    {teleHiddenMode === 'only_hidden'
                      ? 'Chỉ gửi vào Channel / Chat ID ẩn báo cáo đã nhập, không gửi vào Chat ID chính.'
                      : teleHiddenMode === 'parallel'
                        ? 'Gửi đồng thời vào cả Chat ID chính và Channel / Chat ID ẩn báo cáo.'
                        : 'Gửi như bình thường vào Chat ID chính.'}
                  </span>
                </div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="tele-qr-ttl-input" className="field-label">
                Thời gian chờ tự xóa mã VietQR trên Telegram (phút)
              </label>
              <input
                id="tele-qr-ttl-input"
                type="number"
                min={1}
                max={1440}
                className="input mono"
                value={teleQrTtl}
                onChange={(e) => setTeleQrTtl(e.target.value)}
                style={{ maxWidth: 160 }}
              />
              <span className="field-hint">
                Mặc định 10 phút. Bot tự xóa ảnh QR và báo kết quả khi có thanh toán khớp hoặc hết thời gian chờ.
              </span>
            </div>

            <TelegramMenuCustomizer
              buttons={teleMenuButtons}
              columns={teleMenuColumns}
              onChangeButtons={setTeleMenuButtons}
              onChangeColumns={setTeleMenuColumns}
            />

            <div className="field">
              <label htmlFor="tele-chart-scale-input" className="field-label">
                Chất lượng ảnh biểu đồ báo cáo gửi ra
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {CHART_IMAGE_PRESETS.map((preset) => {
                  const activeScale = parseChartImageQualityInput(chartImageScale);
                  const isActive = activeScale === preset.scale;
                  return (
                    <button
                      key={preset.scale}
                      type="button"
                      className={isActive ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
                      onClick={() => setChartImageScale(String(preset.scale))}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <input
                  id="tele-chart-scale-input"
                  type="text"
                  className="input mono"
                  placeholder="VD: 1.5, 2.5 hoặc 1280, 1920"
                  value={chartImageScale}
                  onChange={(e) => setChartImageScale(e.target.value)}
                  style={{ maxWidth: 220 }}
                />
                {(() => {
                  const parsed = parseChartImageQualityInput(chartImageScale);
                  if (parsed === null) {
                    return (
                      <span className="badge badge-danger">
                        Nhập 1–4 (hệ số) hoặc 640–2560 (px)
                      </span>
                    );
                  }
                  const dim = getChartImageDimensions(parsed);
                  return (
                    <span className="badge badge-neutral mono">
                      {dim.scale}× · {dim.width} × {dim.height} px
                    </span>
                  );
                })()}
              </div>
              <span className="field-hint">
                Chọn nhanh mức có sẵn hoặc nhập tuỳ chỉnh hệ số phóng đại (1–4, VD: <code>2.5</code>) hoặc chiều rộng px (640–2560, VD: <code>1600</code>). Mặc định 2× HD (1280×720 px).
              </span>
            </div>

            <div className="field">
              <label htmlFor="tele-allowed-input" className="field-label">
                User ID được phép điều khiển Bot (Ghi GD, lọc, xem báo cáo)
              </label>
              <input
                id="tele-allowed-input"
                className="input mono"
                placeholder="123456789, 987654321 (bỏ trống sẽ dùng các ID ở ô trên)"
                value={teleAllowedUsers}
                onChange={(e) => setTeleAllowedUsers(e.target.value)}
              />
              <span className="field-hint">
                Thành viên nhắn <code>/id</code> cho Bot để lấy User ID, sau đó dán vào đây để cấp quyền dùng phím tắt &amp; lệnh.
              </span>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={saving}
                onClick={() => void handleSaveTelegram()}
              >
                <Save size={13} aria-hidden="true" />
                <span>{saving ? 'Đang lưu...' : 'Lưu cấu hình Telegram'}</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={testingTele || !teleToken.trim() || !teleChatId.trim()}
                onClick={() => void handleTestTelegram()}
              >
                <Send size={13} aria-hidden="true" />
                <span>{testingTele ? 'Đang gửi thử...' : 'Lưu & Gửi tin nhắn thử vào Telegram'}</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={settingUpBot || !teleToken.trim()}
                onClick={() => void handleSetupTelegramBot()}
              >
                <Zap size={13} aria-hidden="true" />
                <span>{settingUpBot ? 'Đang kích hoạt...' : 'Kích hoạt Bot & Menu lệnh'}</span>
              </button>
            </div>

            {teleWebhookInfo ? (
              <div className="flat-well" style={{ fontSize: '12.5px', lineHeight: 1.5 }}>
                <div>
                  <strong>Webhook Bot:</strong>{' '}
                  <code className="mono">{teleWebhookInfo.url || '(Chưa gắn)'}</code> · Chờ xử lý:{' '}
                  <strong>{teleWebhookInfo.pending_update_count}</strong>
                </div>
                {teleWebhookInfo.last_error_message ? (
                  <div style={{ color: 'var(--danger, #dc2626)', marginTop: 4 }}>
                    <strong>Lỗi từ Telegram:</strong> {teleWebhookInfo.last_error_message}
                    {/403/.test(teleWebhookInfo.last_error_message)
                      ? ' — Do Cloudflare WAF/Bot Fight Mode đang chặn đường dẫn /api/telegram/webhook. Hãy tạo WAF Skip rule cho URI Path chứa /api/telegram/webhook.'
                      : ''}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flat-well" style={{ fontSize: '12.5px', lineHeight: 1.5, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>Webhook Secret Token (cấu hình Cloudflare WAF Bypass)</strong>
                <span className="badge badge-neutral mono" style={{ fontSize: '11px' }}>
                  Header: X-Telegram-Bot-Api-Secret-Token
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type={showTeleWebhookSecret ? 'text' : 'password'}
                  readOnly
                  className="input mono"
                  style={{ flex: '1 1 220px', fontSize: '12px' }}
                  value={showTeleWebhookSecret && teleWebhookSecret ? teleWebhookSecret : '••••••••••••••••••••••••'}
                  aria-label="Telegram Webhook Secret Token"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={revealingTeleWebhookSecret}
                  onClick={async () => {
                    if (showTeleWebhookSecret) {
                      setShowTeleWebhookSecret(false);
                      return;
                    }
                    if (!teleWebhookSecret) {
                      setRevealingTeleWebhookSecret(true);
                      try {
                        const r = await api.revealTelegramWebhookSecret();
                        setTeleWebhookSecret(r.data.telegram_webhook_secret || '');
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Không lấy được Webhook Secret', 'error');
                        setRevealingTeleWebhookSecret(false);
                        return;
                      } finally {
                        setRevealingTeleWebhookSecret(false);
                      }
                    }
                    setShowTeleWebhookSecret(true);
                  }}
                >
                  {showTeleWebhookSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                  <span>{revealingTeleWebhookSecret ? 'Đang lấy...' : showTeleWebhookSecret ? 'Ẩn' : 'Hiện'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={revealingTeleWebhookSecret}
                  onClick={async () => {
                    let sec = teleWebhookSecret;
                    if (!sec) {
                      setRevealingTeleWebhookSecret(true);
                      try {
                        const r = await api.revealTelegramWebhookSecret();
                        sec = r.data.telegram_webhook_secret || '';
                        setTeleWebhookSecret(sec);
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Không lấy được Webhook Secret', 'error');
                        setRevealingTeleWebhookSecret(false);
                        return;
                      } finally {
                        setRevealingTeleWebhookSecret(false);
                      }
                    }
                    if (sec && navigator.clipboard?.writeText) {
                      try {
                        await navigator.clipboard.writeText(sec);
                        notify('Đã copy Webhook Secret Token!');
                      } catch {
                        notify('Không thể sao chép Webhook Secret Token', 'error');
                      }
                    } else if (sec) {
                      notify('Trình duyệt không hỗ trợ sao chép tự động', 'error');
                    }
                  }}
                >
                  <Copy size={13} />
                  <span>Copy</span>
                </button>
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
                Trên Cloudflare → <strong>Security → WAF → Custom rules</strong>, tạo rule <strong>Skip</strong> (bỏ qua Bot Fight Mode / Managed Rules) khi:{' '}
                <code>URI Path equals /api/telegram/webhook</code> và Header <code>X-Telegram-Bot-Api-Secret-Token</code> bằng giá trị Secret trên.
              </div>
            </div>
          </div>
        </section>

        {/* Voice Announcer Settings (per-device, synced live) */}
      </>
  );
}
