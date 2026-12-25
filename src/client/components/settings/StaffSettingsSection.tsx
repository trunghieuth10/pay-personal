import React from 'react';
import { RotateCw, Users } from 'lucide-react';
import { VIETQR_BANKS } from '../../../shared/banks';
import { hasPermission, type AuthUserProfile } from '../../../shared/rbac';
import type { AppSettingsWithOtter } from '../../api';
import { CopyButton } from '../Toast';
import { UsersManagerPanel } from '../UsersManagerPanel';

export interface StaffSettingsSectionProps {
  currentUser: AuthUserProfile | null | undefined;
  settings: AppSettingsWithOtter | null;
  staffViewerEnabled: boolean;
  setStaffViewerEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  staffAllowedBanks: string[];
  setStaffAllowedBanks: React.Dispatch<React.SetStateAction<string[]>>;
  confirmRotate: 'api_key' | 'hmac' | 'staff_token' | null;
  setConfirmRotate: React.Dispatch<React.SetStateAction<'api_key' | 'hmac' | 'staff_token' | null>>;
  rotating: boolean;
  handleRotate: (target: 'api_key' | 'hmac' | 'staff_token') => Promise<void>;
}

export function StaffSettingsSection({
  currentUser,
  settings,
  staffViewerEnabled,
  setStaffViewerEnabled,
  staffAllowedBanks,
  setStaffAllowedBanks,
  confirmRotate,
  setConfirmRotate,
  rotating,
  handleRotate,
}: StaffSettingsSectionProps) {
  const staffUrl = settings?.staff_viewer_token
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/staff/${settings.staff_viewer_token}`
    : '';

  return (
    <>
      {hasPermission(currentUser, 'users.manage') && (
        <UsersManagerPanel currentUser={currentUser} />
      )}
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Chia sẻ biến động cho Nhân viên / Thu ngân (Ẩn số dư gốc)</h2>
            <p className="panel-sub">
              Cấp riêng 1 link cho nhân viên xem tiền vào (+) theo thời gian thực, bật loa đọc tiền và tạo QR quầy mà không lộ số dư tài khoản hay chi tiêu cá nhân.
            </p>
          </div>
          <span className={staffViewerEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
            {staffViewerEnabled ? 'Đang bật' : 'Đang tắt'}
          </span>
        </div>

        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="switch-row" style={{ cursor: 'pointer' }}>
            <div className="switch-copy">
              <strong>Bật cổng Thu Ngân riêng (/staff/...)</strong>
              <span>Chống giả mạo bill chuyển khoản: thu ngân chỉ thấy tiền vào và không thể sửa hay xoá sổ.</span>
            </div>
            <input
              type="checkbox"
              checked={staffViewerEnabled}
              onChange={(e) => setStaffViewerEnabled(e.target.checked)}
            />
          </label>

          <div className="field">
            <span className="field-label">Đường dẫn mở trên máy Thu ngân / Quầy</span>
            <div className="copy-row">
              <input readOnly className="input mono" value={staffUrl} />
              <CopyButton value={staffUrl} label="Link Thu Ngân" text="Chép Link" />
              {confirmRotate !== 'staff_token' ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setConfirmRotate('staff_token')}
                  title="Đổi link thu ngân mới"
                >
                  <RotateCw size={14} aria-hidden="true" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={rotating}
                    onClick={() => void handleRotate('staff_token')}
                  >
                    Đổi link?
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setConfirmRotate(null)}>
                    Huỷ
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="field">
            <span className="field-label">
              Lọc ngân hàng cho Thu ngân xem (bỏ chọn hết = xem tất cả ngân hàng)
            </span>
            <div className="chip-group">
              {VIETQR_BANKS.slice(0, 12).map((b) => {
                const active = staffAllowedBanks.includes(b.code);
                return (
                  <button
                    key={b.code}
                    type="button"
                    className={`filter-chip${active ? ' is-active' : ''}`}
                    onClick={() =>
                      setStaffAllowedBanks((prev) =>
                        prev.includes(b.code) ? prev.filter((c) => c !== b.code) : [...prev, b.code],
                      )
                    }
                  >
                    <Users size={11} aria-hidden="true" />
                    <span>{b.shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
