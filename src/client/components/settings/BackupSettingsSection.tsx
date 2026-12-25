import React from 'react';
import {
  Cloud,
  Database,
  Download,
  Eye,
  EyeOff,
  RefreshCw,
  RotateCw,
  Save,
  Upload,
} from 'lucide-react';
import {
  describeBackupSchedule,
  type BackupAutoTarget,
  type BackupScheduleMode,
} from '../../../shared/backup-schedule';
import type {
  BackupValidationResult,
  EdgeCapabilities,
  FullBackupPayload,
  S3BackupItem,
} from '../../../shared/types';
import { api, type AppSettingsWithOtter } from '../../api';
import type { ToastNotifyOptions, ToastTone } from '../Toast';

export interface RestorePreview {
  fileName: string;
  encrypted: boolean;
  payload: FullBackupPayload | Record<string, unknown>;
  exported_at: string;
  counts: Record<string, number>;
}

export interface BackupSettingsSectionProps {
  edgeCapabilities?: EdgeCapabilities | null;
  backupIncludeSecrets: boolean;
  setBackupIncludeSecrets: React.Dispatch<React.SetStateAction<boolean>>;
  backupPassword: string;
  setBackupPassword: React.Dispatch<React.SetStateAction<string>>;
  showBackupPassword: boolean;
  setShowBackupPassword: React.Dispatch<React.SetStateAction<boolean>>;
  restorePassword: string;
  setRestorePassword: React.Dispatch<React.SetStateAction<string>>;
  backupBusy: boolean;
  restorePreview: RestorePreview | null;
  setRestorePreview: React.Dispatch<React.SetStateAction<RestorePreview | null>>;
  restoring: boolean;
  restoreValidation: BackupValidationResult | null;
  setRestoreValidation: React.Dispatch<React.SetStateAction<BackupValidationResult | null>>;
  validatingRestore: boolean;
  restoreFileInputRef: React.RefObject<HTMLInputElement>;
  s3Endpoint: string;
  setS3Endpoint: React.Dispatch<React.SetStateAction<string>>;
  s3Region: string;
  setS3Region: React.Dispatch<React.SetStateAction<string>>;
  s3Bucket: string;
  setS3Bucket: React.Dispatch<React.SetStateAction<string>>;
  s3Prefix: string;
  setS3Prefix: React.Dispatch<React.SetStateAction<string>>;
  s3AccessKey: string;
  setS3AccessKey: React.Dispatch<React.SetStateAction<string>>;
  s3SecretKey: string;
  setS3SecretKey: React.Dispatch<React.SetStateAction<string>>;
  s3HasSecret: boolean;
  showS3Secret: boolean;
  setShowS3Secret: React.Dispatch<React.SetStateAction<boolean>>;
  s3Saving: boolean;
  s3Uploading: boolean;
  s3LoadingList: boolean;
  s3Items: S3BackupItem[];
  s3RestoringKey: string | null;
  r2ApiToken: string;
  setR2ApiToken: React.Dispatch<React.SetStateAction<string>>;
  r2AutoBucket: string;
  setR2AutoBucket: React.Dispatch<React.SetStateAction<string>>;
  r2AutoBusy: boolean;
  r2Uploading: boolean;
  r2LoadingList: boolean;
  r2Items: S3BackupItem[];
  r2RestoringKey: string | null;
  autoBackupEnabled: boolean;
  setAutoBackupEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  autoBackupTarget: BackupAutoTarget;
  setAutoBackupTarget: React.Dispatch<React.SetStateAction<BackupAutoTarget>>;
  autoBackupMode: BackupScheduleMode;
  setAutoBackupMode: React.Dispatch<React.SetStateAction<BackupScheduleMode>>;
  autoBackupInterval: string;
  setAutoBackupInterval: React.Dispatch<React.SetStateAction<string>>;
  autoBackupTime: string;
  setAutoBackupTime: React.Dispatch<React.SetStateAction<string>>;
  autoBackupDow: number;
  setAutoBackupDow: React.Dispatch<React.SetStateAction<number>>;
  autoBackupDom: number;
  setAutoBackupDom: React.Dispatch<React.SetStateAction<number>>;
  autoBackupCron: string;
  setAutoBackupCron: React.Dispatch<React.SetStateAction<string>>;
  autoBackupIncludeSecrets: boolean;
  setAutoBackupIncludeSecrets: React.Dispatch<React.SetStateAction<boolean>>;
  autoBackupFormat: 'json' | 'sql';
  setAutoBackupFormat: React.Dispatch<React.SetStateAction<'json' | 'sql'>>;
  autoBackupCompress: boolean;
  setAutoBackupCompress: React.Dispatch<React.SetStateAction<boolean>>;
  autoBackupLastRunAt: string;
  autoBackupLastStatus: string;
  autoBackupSaving: boolean;
  setAutoBackupSaving: React.Dispatch<React.SetStateAction<boolean>>;
  retentionCount: string;
  setRetentionCount: React.Dispatch<React.SetStateAction<string>>;
  retentionDays: string;
  setRetentionDays: React.Dispatch<React.SetStateAction<string>>;
  autoBackupPassword: string;
  setAutoBackupPassword: React.Dispatch<React.SetStateAction<string>>;
  autoBackupHasPassword: boolean;
  showAutoBackupPassword: boolean;
  setShowAutoBackupPassword: React.Dispatch<React.SetStateAction<boolean>>;
  handleDownloadBackup: () => Promise<void>;
  handleDownloadSqlBackup: (compress?: boolean) => Promise<void>;
  handleSelectRestoreFile: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleConfirmRestore: () => Promise<void>;
  handleSaveAutoBackup: () => Promise<void>;
  handleSaveS3Config: () => Promise<void>;
  handleAutoSetupR2: () => Promise<void>;
  handleLoadS3List: () => Promise<void>;
  handleUploadS3Backup: () => Promise<void>;
  handleRestoreFromS3: (key: string) => Promise<void>;
  handleLoadR2List: () => Promise<void>;
  handleUploadR2Backup: () => Promise<void>;
  handleRestoreFromR2: (key: string) => Promise<void>;
  applyLoaded: (s: AppSettingsWithOtter) => void;
  notify: (text: string, type?: ToastTone, opts?: ToastNotifyOptions) => void;
}

export function BackupSettingsSection({
  edgeCapabilities,
  backupIncludeSecrets,
  setBackupIncludeSecrets,
  backupPassword,
  setBackupPassword,
  showBackupPassword,
  setShowBackupPassword,
  restorePassword,
  setRestorePassword,
  backupBusy,
  restorePreview,
  setRestorePreview,
  restoring,
  restoreValidation,
  setRestoreValidation,
  validatingRestore,
  restoreFileInputRef,
  s3Endpoint,
  setS3Endpoint,
  s3Region,
  setS3Region,
  s3Bucket,
  setS3Bucket,
  s3Prefix,
  setS3Prefix,
  s3AccessKey,
  setS3AccessKey,
  s3SecretKey,
  setS3SecretKey,
  s3HasSecret,
  showS3Secret,
  setShowS3Secret,
  s3Saving,
  s3Uploading,
  s3LoadingList,
  s3Items,
  s3RestoringKey,
  r2ApiToken,
  setR2ApiToken,
  r2AutoBucket,
  setR2AutoBucket,
  r2AutoBusy,
  r2Uploading,
  r2LoadingList,
  r2Items,
  r2RestoringKey,
  autoBackupEnabled,
  setAutoBackupEnabled,
  autoBackupTarget,
  setAutoBackupTarget,
  autoBackupMode,
  setAutoBackupMode,
  autoBackupInterval,
  setAutoBackupInterval,
  autoBackupTime,
  setAutoBackupTime,
  autoBackupDow,
  setAutoBackupDow,
  autoBackupDom,
  setAutoBackupDom,
  autoBackupCron,
  setAutoBackupCron,
  autoBackupIncludeSecrets,
  setAutoBackupIncludeSecrets,
  autoBackupFormat,
  setAutoBackupFormat,
  autoBackupCompress,
  setAutoBackupCompress,
  autoBackupLastRunAt,
  autoBackupLastStatus,
  autoBackupSaving,
  setAutoBackupSaving,
  retentionCount,
  setRetentionCount,
  retentionDays,
  setRetentionDays,
  autoBackupPassword,
  setAutoBackupPassword,
  autoBackupHasPassword,
  showAutoBackupPassword,
  setShowAutoBackupPassword,
  handleDownloadBackup,
  handleDownloadSqlBackup,
  handleSelectRestoreFile,
  handleConfirmRestore,
  handleSaveAutoBackup,
  handleSaveS3Config,
  handleAutoSetupR2,
  handleLoadS3List,
  handleUploadS3Backup,
  handleRestoreFromS3,
  handleLoadR2List,
  handleUploadR2Backup,
  handleRestoreFromR2,
  applyLoaded,
  notify,
}: BackupSettingsSectionProps) {
  return (
      <>
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Database size={17} aria-hidden="true" />
                <span>Sao lưu &amp; Khôi phục toàn bộ dữ liệu</span>
              </h2>
              <p className="panel-sub">
                Xuất toàn bộ giao dịch, tài khoản ngân hàng, thẻ tín dụng, trả góp, vay nợ, nhãn, webhook và cấu hình hệ thống ra file JSON để dự phòng hoặc chuyển sang máy chủ mới.
              </p>
            </div>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label className="checkbox-row" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={backupIncludeSecrets}
                onChange={(e) => setBackupIncludeSecrets(e.target.checked)}
              />
              <span>Bao gồm khoá bảo mật (Bot Token, API Key, HMAC, Webhook Secret) trong file sao lưu</span>
            </label>

            <label className="field" style={{ maxWidth: 460 }}>
              <span className="field-label">Mật khẩu mã hoá / giải mã file sao lưu (tùy chọn — AES-256-GCM)</span>
              <div className="input-with-action">
                <input
                  type={showBackupPassword ? 'text' : 'password'}
                  className="input"
                  style={{ paddingRight: 34 }}
                  placeholder="Để trống nếu xuất JSON thường; nhập pass để mã hoá (.enc.json)"
                  value={backupPassword}
                  onChange={(e) => setBackupPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="input-trailing-btn"
                  onClick={() => setShowBackupPassword((v) => !v)}
                  aria-label={showBackupPassword ? 'Ẩn mật khẩu sao lưu' : 'Hiện mật khẩu sao lưu'}
                >
                  {showBackupPassword ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                </button>
              </div>
            </label>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={backupBusy || restoring}
                onClick={() => void handleDownloadBackup()}
              >
                <Download size={15} aria-hidden="true" />
                <span>{backupBusy ? 'Đang đóng gói...' : 'Tải file sao lưu (.json)'}</span>
              </button>

              <button
                type="button"
                className="btn"
                disabled={backupBusy || restoring}
                onClick={() => void handleDownloadSqlBackup(false)}
                title="Xuất file .sql chuẩn SQLite / Cloudflare D1 (có thể khôi phục qua web hoặc chạy trực tiếp bằng wrangler d1 execute)"
              >
                <Download size={15} aria-hidden="true" />
                <span>Tải sao lưu (.sql)</span>
              </button>

              <button
                type="button"
                className="btn"
                disabled={backupBusy || restoring}
                onClick={() => void handleDownloadSqlBackup(true)}
                title="Xuất file .sql nén Gzip (.sql.gz) giảm ~80% dung lượng, khôi phục trực tiếp qua web"
              >
                <Download size={15} aria-hidden="true" />
                <span>Tải SQL nén (.sql.gz)</span>
              </button>

              <input
                ref={restoreFileInputRef}
                type="file"
                accept=".json,.sql,.gz,application/json,application/sql,application/gzip,text/plain"
                style={{ display: 'none' }}
                onChange={(e) => void handleSelectRestoreFile(e)}
              />
              <button
                type="button"
                className="btn"
                disabled={backupBusy || restoring}
                onClick={() => restoreFileInputRef.current?.click()}
              >
                <Upload size={15} aria-hidden="true" />
                <span>Chọn file .json / .sql / .gz để khôi phục...</span>
              </button>
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Cloud size={16} aria-hidden="true" />
                <strong style={{ fontSize: '13.5px' }}>Sao lưu &amp; Khôi phục qua S3 / Cloudflare R2</strong>
              </div>
              <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                Hỗ trợ Cloudflare R2 (<code className="mono">https://&lt;account_id&gt;.r2.cloudflarestorage.com</code>, region <code className="mono">auto</code>), AWS S3, MinIO hoặc dịch vụ chuẩn S3.
              </p>

              <div
                style={{
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-well)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '12.5px' }}>⚡ Tự động cấu hình Cloudflare R2 (chỉ cần 1 API Token)</strong>
                  <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                    Tự lấy Account ID, Endpoint, tạo Bucket &amp; S3 Key
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="password"
                    className="input mono"
                    style={{ flex: '2 1 220px' }}
                    placeholder="Dán Cloudflare User API Token (quyền Workers R2 Storage:Edit)..."
                    value={r2ApiToken}
                    onChange={(e) => setR2ApiToken(e.target.value)}
                  />
                  <input
                    className="input mono"
                    style={{ flex: '1 1 150px' }}
                    placeholder="Tên bucket (VD: finmark-backups)"
                    value={r2AutoBucket}
                    onChange={(e) => setR2AutoBucket(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={r2AutoBusy || !r2ApiToken.trim()}
                    onClick={() => void handleAutoSetupR2()}
                  >
                    <Cloud size={14} aria-hidden="true" />
                    <span>{r2AutoBusy ? 'Đang cấu hình...' : 'Tự động cấu hình R2'}</span>
                  </button>
                </div>
                <details style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--brand-ink)' }}>
                    Hướng dẫn chi tiết cách lấy Cloudflare API Token &amp; S3 Key
                  </summary>
                  <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6, lineHeight: 1.55 }}>
                    <div>
                      <strong>Cách 1 — Tự động (1 API Token):</strong>
                      <ol style={{ margin: '4px 0 0 18px', padding: 0 }}>
                        <li>Mở <strong>Cloudflare Dashboard</strong> → biểu tượng hồ sơ (góc trên phải) → <strong>My Profile</strong> → <strong>API Tokens</strong> → <strong>Create Token</strong> → <strong>Create Custom Token</strong>.</li>
                        <li>Ở mục <strong>Permissions</strong>, thêm 2 quyền: <code className="mono">Account · Workers R2 Storage · Edit</code> và <code className="mono">Account · Account Settings · Read</code>.</li>
                        <li>Ở mục <strong>Account Resources</strong>, chọn <strong>Include</strong> → chọn đúng tài khoản đã bật R2 (nếu có nhiều tài khoản).</li>
                        <li>Bấm <strong>Continue to summary</strong> → <strong>Create Token</strong>, copy token dán vào ô trên và bấm <strong>Tự động cấu hình R2</strong>.</li>
                      </ol>
                    </div>
                    <div>
                      <strong>Cách 2 — Nhập thủ công S3 / R2 Access Key:</strong>
                      <ol style={{ margin: '4px 0 0 18px', padding: 0 }}>
                        <li>Vào <strong>R2 Object Storage</strong> → <strong>Manage R2 API Tokens</strong> → <strong>Create API Token</strong> (quyền <strong>Object Read &amp; Write</strong>).</li>
                        <li>Copy <strong>Access Key ID</strong>, <strong>Secret Access Key</strong> và Endpoint <code className="mono">https://&lt;account_id&gt;.r2.cloudflarestorage.com</code> dán xuống phần cấu hình thủ công bên dưới, Region nhập <code className="mono">auto</code>.</li>
                      </ol>
                    </div>
                  </div>
                </details>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">S3 / R2 Endpoint URL</span>
                  <input
                    className="input mono"
                    placeholder="https://<account_id>.r2.cloudflarestorage.com"
                    value={s3Endpoint}
                    onChange={(e) => setS3Endpoint(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Region (R2 dùng &quot;auto&quot;)</span>
                  <input
                    className="input mono"
                    placeholder="auto"
                    value={s3Region}
                    onChange={(e) => setS3Region(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Tên Bucket</span>
                  <input
                    className="input mono"
                    placeholder="finmark-backups"
                    value={s3Bucket}
                    onChange={(e) => setS3Bucket(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Thư mục / Prefix (tùy chọn)</span>
                  <input
                    className="input mono"
                    placeholder="finmark/"
                    value={s3Prefix}
                    onChange={(e) => setS3Prefix(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Access Key ID</span>
                  <input
                    className="input mono"
                    placeholder="Access Key ID"
                    value={s3AccessKey}
                    onChange={(e) => setS3AccessKey(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">
                    Secret Access Key {s3HasSecret ? '(đã lưu)' : ''}
                  </span>
                  <div className="input-with-action">
                    <input
                      type={showS3Secret ? 'text' : 'password'}
                      className="input mono"
                      style={{ paddingRight: 34 }}
                      placeholder={s3HasSecret ? 'Để nguyên nếu không đổi' : 'Nhập Secret Access Key'}
                      value={s3SecretKey}
                      onChange={(e) => setS3SecretKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className="input-trailing-btn"
                      onClick={() => setShowS3Secret((v) => !v)}
                      aria-label={showS3Secret ? 'Ẩn Secret Key' : 'Hiện Secret Key'}
                    >
                      {showS3Secret ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                    </button>
                  </div>
                </label>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={s3Saving}
                  onClick={() => void handleSaveS3Config()}
                >
                  <Save size={14} aria-hidden="true" />
                  <span>{s3Saving ? 'Đang lưu...' : 'Lưu cấu hình S3 / R2'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={s3Uploading || s3Saving}
                  onClick={() => void handleUploadS3Backup()}
                >
                  <Cloud size={14} aria-hidden="true" />
                  <span>{s3Uploading ? 'Đang đẩy lên S3/R2...' : 'Sao lưu lên S3 / R2 ngay'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={s3LoadingList || s3Saving}
                  onClick={() => void handleLoadS3List()}
                >
                  <RefreshCw size={14} className={s3LoadingList ? 'spin-icon' : ''} aria-hidden="true" />
                  <span>{s3LoadingList ? 'Đang tải...' : 'Tải danh sách trên S3 / R2'}</span>
                </button>
              </div>

              {s3Items.length > 0 && (
                <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <strong style={{ fontSize: '12.5px' }}>Bản sao lưu trên S3 / R2 ({s3Items.length} file gần nhất)</strong>
                  {s3Items.map((item) => (
                    <div
                      key={item.key}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                        paddingTop: 6,
                        borderTop: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="mono" style={{ fontSize: '12px', wordBreak: 'break-all' }}>{item.key}</div>
                        <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
                          {item.lastModified ? new Date(item.lastModified).toLocaleString('vi-VN') : '—'} · {Math.max(1, Math.round(item.size / 1024))} KB
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={s3RestoringKey !== null}
                        onClick={() => void handleRestoreFromS3(item.key)}
                      >
                        <RotateCw size={13} aria-hidden="true" />
                        <span>{s3RestoringKey === item.key ? 'Đang khôi phục...' : 'Khôi phục'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="field-hint" style={{ marginTop: 2 }}>
              Lưu ý: Các bản ghi gắn với thiết bị/tên miền (Passkey, đăng ký thông báo Push, phiên MCP OAuth) không nằm trong file sao lưu — bạn cần đăng ký lại sau khi khôi phục sang tên miền mới.
            </div>
            {edgeCapabilities?.r2_backup && (
              <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: 'var(--accent)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '13.5px' }}>Cloudflare R2 Binding (BACKUP_BUCKET)</strong>
                  <span className="badge badge-success">Đã gắn trực tiếp trên Worker</span>
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--ink-secondary)' }}>
                  Sao lưu và khôi phục trực tiếp vào R2 Bucket được khai báo trong <code className="mono">wrangler.toml</code> mà không cần nhập Access Key / Secret Key.
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={r2Uploading}
                    onClick={() => void handleUploadR2Backup()}
                  >
                    <Cloud size={14} aria-hidden="true" />
                    <span>{r2Uploading ? 'Đang đẩy lên R2...' : 'Sao lưu lên R2 ngay'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={r2LoadingList}
                    onClick={() => void handleLoadR2List()}
                  >
                    <RefreshCw size={14} className={r2LoadingList ? 'spin-icon' : ''} aria-hidden="true" />
                    <span>{r2LoadingList ? 'Đang tải...' : 'Tải danh sách R2'}</span>
                  </button>
                </div>
                {r2Items.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {r2Items.map((item) => (
                      <div
                        key={item.key}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                          paddingTop: 6,
                          borderTop: '1px solid var(--border)',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="mono" style={{ fontSize: '12px', wordBreak: 'break-all' }}>{item.key}</div>
                          <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
                            {item.lastModified ? new Date(item.lastModified).toLocaleString('vi-VN') : '—'} · {Math.max(1, Math.round(item.size / 1024))} KB
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={r2RestoringKey !== null}
                          onClick={() => void handleRestoreFromR2(item.key)}
                        >
                          <RotateCw size={13} aria-hidden="true" />
                          <span>{r2RestoringKey === item.key ? 'Đang khôi phục...' : 'Khôi phục'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: '13.5px' }}>Lịch sao lưu tự động lên S3 / Cloudflare R2</strong>
                  <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {describeBackupSchedule({
                      enabled: autoBackupEnabled,
                      target: autoBackupTarget,
                      mode: autoBackupMode,
                      interval: Math.max(1, Number(autoBackupInterval) || 1),
                      timeHm: autoBackupTime,
                      dayOfWeek: autoBackupDow,
                      dayOfMonth: autoBackupDom,
                      cronExpr: autoBackupCron,
                    })}
                  </div>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '13px', fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={autoBackupEnabled}
                    onChange={(e) => setAutoBackupEnabled(e.target.checked)}
                  />
                  <span>{autoBackupEnabled ? 'Đang BẬT' : 'Đang TẮT'}</span>
                </label>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Đích sao lưu</span>
                  <select
                    className="select"
                    value={autoBackupTarget}
                    onChange={(e) => setAutoBackupTarget(e.target.value as BackupAutoTarget)}
                  >
                    <option value="s3">S3 / R2 (qua Access Key)</option>
                    <option value="r2">Cloudflare R2 Binding (BACKUP_BUCKET)</option>
                    <option value="both">Cả hai (S3 + R2 Binding)</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Chu kỳ tự động</span>
                  <select
                    className="select"
                    value={autoBackupMode}
                    onChange={(e) => setAutoBackupMode(e.target.value as BackupScheduleMode)}
                  >
                    <option value="every_minute">Mỗi X phút</option>
                    <option value="hourly">Mỗi X giờ</option>
                    <option value="daily">Hàng ngày</option>
                    <option value="weekly">Hàng tuần</option>
                    <option value="monthly">Hàng tháng</option>
                    <option value="cron">Cron tùy chỉnh (5 trường)</option>
                  </select>
                </label>
              </div>

              {(autoBackupMode === 'every_minute' || autoBackupMode === 'hourly') && (
                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">
                      {autoBackupMode === 'every_minute' ? 'Khoảng cách (phút)' : 'Khoảng cách (giờ)'}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={autoBackupMode === 'every_minute' ? 1440 : 24}
                      className="input mono"
                      value={autoBackupInterval}
                      onChange={(e) => setAutoBackupInterval(e.target.value)}
                    />
                  </label>
                  {autoBackupMode === 'hourly' && (
                    <label className="field">
                      <span className="field-label">Phút chạy trong giờ (lấy phần :mm)</span>
                      <input
                        type="time"
                        className="input mono"
                        value={autoBackupTime}
                        onChange={(e) => setAutoBackupTime(e.target.value)}
                      />
                    </label>
                  )}
                </div>
              )}

              {(autoBackupMode === 'daily' || autoBackupMode === 'weekly' || autoBackupMode === 'monthly') && (
                <div className="form-grid">
                  {autoBackupMode === 'weekly' && (
                    <label className="field">
                      <span className="field-label">Thứ trong tuần</span>
                      <select
                        className="select"
                        value={autoBackupDow}
                        onChange={(e) => setAutoBackupDow(Number(e.target.value))}
                      >
                        <option value={1}>Thứ 2</option>
                        <option value={2}>Thứ 3</option>
                        <option value={3}>Thứ 4</option>
                        <option value={4}>Thứ 5</option>
                        <option value={5}>Thứ 6</option>
                        <option value={6}>Thứ 7</option>
                        <option value={0}>Chủ nhật</option>
                      </select>
                    </label>
                  )}
                  {autoBackupMode === 'monthly' && (
                    <label className="field">
                      <span className="field-label">Ngày trong tháng (1–31)</span>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        className="input mono"
                        value={autoBackupDom}
                        onChange={(e) => setAutoBackupDom(Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                      />
                    </label>
                  )}
                  <label className="field">
                    <span className="field-label">Giờ chạy (Giờ Việt Nam UTC+7)</span>
                    <input
                      type="time"
                      className="input mono"
                      value={autoBackupTime}
                      onChange={(e) => setAutoBackupTime(e.target.value)}
                    />
                  </label>
                </div>
              )}

              {autoBackupMode === 'cron' && (
                <label className="field">
                  <span className="field-label">Biểu thức Cron (5 trường theo giờ VN: phút giờ ngày tháng thứ)</span>
                  <input
                    className="input mono"
                    placeholder="0 2 * * *"
                    value={autoBackupCron}
                    onChange={(e) => setAutoBackupCron(e.target.value)}
                  />
                  <span className="field-hint">
                    Ví dụ: <code className="mono">*/5 * * * *</code> (mỗi 5 phút) · <code className="mono">0 */6 * * *</code> (mỗi 6 giờ) · <code className="mono">30 23 * * 0</code> (23:30 Chủ nhật)
                  </span>
                </label>
              )}

              <div className="form-grid" style={{ borderTop: '1px dashed var(--border)', paddingTop: 10 }}>
                <label className="field">
                  <span className="field-label">Giữ tối đa (số bản, 0 = không giới hạn)</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    className="input mono"
                    value={retentionCount}
                    onChange={(e) => setRetentionCount(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span className="field-label">Tự xóa bản cũ hơn (ngày, 0 = không giới hạn)</span>
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    className="input mono"
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(e.target.value)}
                  />
                </label>
                <span className="field-hint" style={{ gridColumn: '1 / -1' }}>
                  {Number(retentionCount) > 0 || Number(retentionDays) > 0
                    ? `Tự động dọn bản cũ sau mỗi lần sao lưu${Number(retentionCount) > 0 ? ` · Giữ tối đa ${Number(retentionCount)} bản mới nhất` : ''}${Number(retentionDays) > 0 ? ` · Xóa bản cũ hơn ${Number(retentionDays)} ngày` : ''} (luôn giữ lại ít nhất 1 bản mới nhất).`
                    : 'Đang đặt 0 — giữ toàn bộ bản sao lưu, không tự động xóa.'}
                </span>
              </div>

              <label className="field">
                <span className="field-label">
                  Mật khẩu mã hoá bản sao lưu tự động (AES-256-GCM, tùy chọn) {autoBackupHasPassword ? '· đã đặt' : ''}
                </span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div className="input-with-action" style={{ flex: 1 }}>
                    <input
                      type={showAutoBackupPassword ? 'text' : 'password'}
                      className="input mono"
                      style={{ paddingRight: 34 }}
                      placeholder={autoBackupHasPassword ? 'Để trống nếu giữ nguyên mật khẩu hiện tại' : 'Nhập mật khẩu để mã hoá .enc.json (tối thiểu 4 ký tự)'}
                      value={autoBackupPassword}
                      onChange={(e) => setAutoBackupPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="input-trailing-btn"
                      onClick={() => setShowAutoBackupPassword((v) => !v)}
                      aria-label={showAutoBackupPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {showAutoBackupPassword ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                    </button>
                  </div>
                  {autoBackupHasPassword && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={autoBackupSaving}
                      onClick={async () => {
                        setAutoBackupSaving(true);
                        try {
                          const res = await api.updateSettings({ backup_auto_password: '' });
                          applyLoaded(res.data);
                          notify('Đã gỡ mật khẩu mã hoá sao lưu tự động');
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'Gỡ mật khẩu thất bại', 'error');
                        } finally {
                          setAutoBackupSaving(false);
                        }
                      }}
                    >
                      Gỡ mật khẩu
                    </button>
                  )}
                </div>
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                <label className="field" style={{ gap: 4 }}>
                  <span className="field-label">Định dạng lưu trữ (khi không đặt mật khẩu)</span>
                  <select
                    className="input"
                    value={autoBackupFormat}
                    onChange={(e) => setAutoBackupFormat(e.target.value === 'sql' ? 'sql' : 'json')}
                  >
                    <option value="json">JSON chuẩn (.json / .json.gz)</option>
                    <option value="sql">SQL chuẩn D1 (.sql / .sql.gz)</option>
                  </select>
                </label>
                <div style={{ display: 'flex', alignItems: 'center', paddingTop: 18 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '12.5px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={autoBackupCompress}
                      onChange={(e) => setAutoBackupCompress(e.target.checked)}
                    />
                    <span>Nén Gzip (.gz) giảm dung lượng</span>
                  </label>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '12.5px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={autoBackupIncludeSecrets}
                    onChange={(e) => setAutoBackupIncludeSecrets(e.target.checked)}
                  />
                  <span>Bao gồm secret (token, API key)</span>
                </label>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={autoBackupSaving}
                  onClick={() => void handleSaveAutoBackup()}
                >
                  <Save size={14} aria-hidden="true" />
                  <span>{autoBackupSaving ? 'Đang lưu...' : 'Lưu lịch sao lưu tự động'}</span>
                </button>
              </div>

              {autoBackupLastRunAt && (
                <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                  Lần chạy tự động gần nhất: <strong>{new Date(autoBackupLastRunAt).toLocaleString('vi-VN')}</strong>
                  {autoBackupLastStatus ? ` — ${autoBackupLastStatus}` : ''}
                </div>
              )}
            </div>

            {restorePreview && (
              <div className="flat-well" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: 'var(--accent)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '13.5px' }}>
                    Xem trước bản sao lưu: <code className="mono">{restorePreview.fileName}</code>
                  </strong>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {restorePreview.encrypted && (
                      <span className="badge badge-warning">🔒 Đã mã hoá AES-256-GCM</span>
                    )}
                    <span className="badge badge-info">
                      Xuất lúc: {new Date(restorePreview.exported_at).toLocaleString('vi-VN')}
                    </span>
                  </div>
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>Giao dịch: <strong>{restorePreview.counts?.transactions ?? 0}</strong></span>
                  <span>Tài khoản / Thẻ: <strong>{restorePreview.counts?.bank_accounts ?? 0}</strong></span>
                  <span>Vay / Nợ: <strong>{restorePreview.counts?.debts ?? 0}</strong></span>
                  <span>Trả góp: <strong>{restorePreview.counts?.credit_card_installments ?? 0}</strong></span>
                  <span>Webhook: <strong>{restorePreview.counts?.webhooks ?? 0}</strong></span>
                  <span>Cài đặt: <strong>{restorePreview.counts?.settings ?? 0}</strong></span>
                </div>
                {!restorePreview.encrypted && (
                  <div style={{ fontSize: '12px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {validatingRestore && (
                      <span className="badge badge-info">Đang kiểm tra toàn vẹn SHA-256...</span>
                    )}
                    {!validatingRestore && restoreValidation?.checksum_status === 'verified' && (
                      <span className="badge badge-success">✓ Khớp chữ ký toàn vẹn SHA-256</span>
                    )}
                    {!validatingRestore && restoreValidation?.checksum_status === 'mismatch' && (
                      <span className="badge badge-danger">✕ Sai chữ ký toàn vẹn SHA-256</span>
                    )}
                    {!validatingRestore && restoreValidation?.checksum_status === 'missing' && (
                      <span className="badge badge-warning">⚠ File cũ không có chữ ký SHA-256</span>
                    )}
                    {!validatingRestore && restoreValidation?.warnings?.length ? (
                      <span style={{ color: 'var(--ink-secondary)' }}>
                        {restoreValidation.warnings.join(' · ')}
                      </span>
                    ) : null}
                  </div>
                )}
                {restorePreview.encrypted && (
                  <label className="field" style={{ maxWidth: 380 }}>
                    <span className="field-label">Mật khẩu giải mã file sao lưu</span>
                    <input
                      type="password"
                      className="input"
                      placeholder="Nhập mật khẩu đã dùng khi mã hoá..."
                      value={restorePassword}
                      onChange={(e) => setRestorePassword(e.target.value)}
                    />
                  </label>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={restoring || validatingRestore || Boolean(restoreValidation && !restoreValidation.valid)}
                    onClick={() => void handleConfirmRestore()}
                  >
                    <RotateCw size={14} aria-hidden="true" />
                    <span>{restoring ? 'Đang khôi phục...' : 'Xác nhận khôi phục toàn bộ dữ liệu'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={restoring}
                    onClick={() => { setRestorePreview(null); setRestoreValidation(null); }}
                  >
                    Huỷ
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </>
  );
}
