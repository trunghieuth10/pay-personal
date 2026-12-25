import React from 'react';
import { Play } from 'lucide-react';
import type { EdgeCapabilities } from '../../../shared/types';
import type { NativeVoiceOption } from '../../audio';
import type { SpeechEngineMode, VoicePrefs } from '../../realtime';

export interface VoiceSettingsSectionProps {
  voicePrefs: VoicePrefs;
  updateVoicePrefs: (patch: Partial<VoicePrefs>) => void;
  nativeVoices: NativeVoiceOption[];
  edgeCapabilities?: EdgeCapabilities | null;
  testingVoice: boolean;
  handleTestVoice: () => Promise<void>;
}

export function VoiceSettingsSection({
  voicePrefs,
  updateVoicePrefs,
  nativeVoices,
  edgeCapabilities,
  testingVoice,
  handleTestVoice,
}: VoiceSettingsSectionProps) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>Cấu hình Loa đọc tiền về &amp; Chuông Ting Ting (Trên thiết bị này)</h2>
          <p className="panel-sub">
            Thay đổi có hiệu lực ngay lập tức trên tab Loa đọc tiền về, Màn hình QR Quầy và Cổng Thu Ngân trên thiết bị đang mở.
          </p>
        </div>
        <span className="badge badge-brand">Lưu tự động</span>
      </div>

      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label className="switch-row" style={{ cursor: 'pointer' }}>
          <div className="switch-copy">
            <strong>Phát chuông "Ting ting" khi có tiền về</strong>
            <span>Âm báo ngân hàng rõ ràng, không cần file MP3 ngoài.</span>
          </div>
          <input
            type="checkbox"
            checked={voicePrefs.chimeEnabled}
            onChange={(e) => updateVoicePrefs({ chimeEnabled: e.target.checked })}
          />
        </label>

        <label className="switch-row" style={{ cursor: 'pointer' }}>
          <div className="switch-copy">
            <strong>Đọc thành tiếng số tiền bằng giọng Google Tiếng Việt</strong>
            <span>Ví dụ: "Đã nhận hai trăm năm mươi nghìn đồng".</span>
          </div>
          <input
            type="checkbox"
            checked={voicePrefs.voiceEnabled}
            onChange={(e) => updateVoicePrefs({ voiceEnabled: e.target.checked })}
          />
        </label>

        <label className="switch-row" style={{ cursor: 'pointer' }}>
          <div className="switch-copy">
            <strong>Chỉ đọc giao dịch tiền vào (+)</strong>
            <span>Bỏ qua tiếng báo với các khoản chuyển đi / thanh toán ra.</span>
          </div>
          <input
            type="checkbox"
            checked={voicePrefs.creditOnly}
            onChange={(e) => updateVoicePrefs({ creditOnly: e.target.checked })}
          />
        </label>

        <div className="form-grid">
          <label className="switch-row" style={{ cursor: 'pointer' }}>
            <div className="switch-copy">
              <strong>Đọc tên ngân hàng</strong>
              <span>VD: "...vào Vietcombank"</span>
            </div>
            <input
              type="checkbox"
              checked={voicePrefs.includeBank}
              onChange={(e) => updateVoicePrefs({ includeBank: e.target.checked })}
            />
          </label>

          <label className="switch-row" style={{ cursor: 'pointer' }}>
            <div className="switch-copy">
              <strong>Đọc mã đơn hàng</strong>
              <span>VD: "...mã đơn DH1024"</span>
            </div>
            <input
              type="checkbox"
              checked={voicePrefs.includeOrder}
              onChange={(e) => updateVoicePrefs({ includeOrder: e.target.checked })}
            />
          </label>
        </div>

        <label className="field">
          <span className="field-label">Cách phát giọng đọc</span>
          <select
            className="select"
            value={voicePrefs.engineMode}
            onChange={(e) => updateVoicePrefs({ engineMode: e.target.value as SpeechEngineMode })}
          >
            <option value="hybrid">
              Tự động kết hợp (ưu tiên giọng rõ nhất, mất mạng vẫn đọc được)
            </option>
            <option value="native">
              Giọng có sẵn trên máy (phát ngay, không cần mạng)
            </option>
            <option value="cloud">
              Giọng đọc Google trực tuyến (đồng nhất mọi thiết bị)
            </option>
          </select>
        </label>

        <div className="form-grid">
          <label className="field">
            <span className="field-label">Kiểu giọng đọc Google</span>
            <select
              className="select"
              value={voicePrefs.voicePreset}
              onChange={(e) => updateVoicePrefs({ voicePreset: e.target.value })}
            >
              <option value="google-vi">Giọng Nữ Google chuẩn (Mặc định · Miễn phí)</option>
              <option value="google-vi-slow">Giọng Nữ đọc chậm rõ từng số (Miễn phí)</option>
              {edgeCapabilities?.google_tts_configured && (
                <>
                  <option value="vi-VN-Neural2-A">Giọng Nữ tự nhiên cao cấp 1</option>
                  <option value="vi-VN-Neural2-D">Giọng Nam tự nhiên cao cấp 1</option>
                  <option value="vi-VN-Wavenet-A">Giọng Nữ truyền cảm 2</option>
                  <option value="vi-VN-Wavenet-B">Giọng Nam truyền cảm 2</option>
                </>
              )}
            </select>
          </label>

          {(voicePrefs.engineMode === 'native' || voicePrefs.engineMode === 'hybrid') && (
            <label className="field">
              <span className="field-label">
                Giọng đọc có sẵn trên máy này ({nativeVoices.length} giọng tiếng Việt)
              </span>
              <select
                className="select"
                value={voicePrefs.nativeVoiceURI}
                onChange={(e) => updateVoicePrefs({ nativeVoiceURI: e.target.value })}
                disabled={nativeVoices.length === 0}
              >
                {nativeVoices.length === 0 ? (
                  <option value="">Không tìm thấy giọng trên máy (tự dùng giọng Google)</option>
                ) : (
                  <>
                    <option value="">Tự chọn giọng rõ nhất ({nativeVoices[0].name})</option>
                    {nativeVoices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} {v.isNatural ? '★ Tự nhiên' : ''}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </label>
          )}
        </div>

        <div className="form-grid">
          <label className="field">
            <span className="field-label">Tốc độ đọc ({voicePrefs.rate.toFixed(2)}x)</span>
            <input
              type="range"
              min={0.75}
              max={1.35}
              step={0.05}
              value={voicePrefs.rate}
              onChange={(e) => updateVoicePrefs({ rate: Number(e.target.value) })}
            />
          </label>

          <label className="field">
            <span className="field-label">Cao độ giọng ({voicePrefs.pitch.toFixed(2)})</span>
            <input
              type="range"
              min={0.7}
              max={1.3}
              step={0.05}
              value={voicePrefs.pitch}
              onChange={(e) => updateVoicePrefs({ pitch: Number(e.target.value) })}
            />
          </label>

          <label className="field">
            <span className="field-label">Âm lượng ({Math.round(voicePrefs.volume * 100)}%)</span>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={voicePrefs.volume}
              onChange={(e) => updateVoicePrefs({ volume: Number(e.target.value) })}
            />
          </label>
        </div>

        <div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={testingVoice}
            onClick={() => void handleTestVoice()}
          >
            <Play size={13} aria-hidden="true" />
            <span>{testingVoice ? 'Đang phát...' : 'Nghe thử giọng đọc hiện tại'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
