import React from 'react';
import { Eye, EyeOff, RefreshCw, RotateCcw, Save, Sparkles } from 'lucide-react';
import {
  AI_PROMPT_DEFINITIONS,
  resolveAiPrompt,
  sanitizeAiPromptByKey,
  type AiPromptKey,
} from '../../../shared/ai-prompts';
import { parseInboundFilterConfig } from '../../../shared/inbound-filter';
import type {
  AiProviderMode,
  EdgeCapabilities,
  ParsedTransactionResult,
} from '../../../shared/types';
import { formatVND } from '../../../shared/vietqr';
import { api, type AppSettingsWithOtter } from '../../api';
import {
  AI_MODEL_OPTIONS,
  AI_SAMPLE_MESSAGES,
  OPENAI_PROVIDER_PRESETS,
  aiProviderLabel,
  sameOriginLoose,
  type OpenAiProviderPreset,
} from './constants';
import type { ToastNotifyOptions, ToastTone } from '../Toast';

export interface AiTestResult {
  ok: boolean;
  ai_bound: boolean;
  provider?: 'openai_compatible' | 'workers_ai' | 'workers_ai_fallback' | 'none';
  model: string;
  used_ai: boolean;
  ai_reason?: string;
  ai_error?: string;
  latency_ms?: number;
  endpoint_used?: string;
  parsed: ParsedTransactionResult;
}

export interface AiSettingsSectionProps {
  settings: AppSettingsWithOtter | null;
  edgeCapabilities?: EdgeCapabilities | null;
  aiProvider: AiProviderMode;
  setAiProvider: React.Dispatch<React.SetStateAction<AiProviderMode>>;
  aiModel: string;
  setAiModel: React.Dispatch<React.SetStateAction<string>>;
  aiFallbackEnabled: boolean;
  setAiFallbackEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  aiWorkersFallback: boolean;
  setAiWorkersFallback: React.Dispatch<React.SetStateAction<boolean>>;
  aiFallbackTelegramNotify: boolean;
  setAiFallbackTelegramNotify: React.Dispatch<React.SetStateAction<boolean>>;
  aiCustomBaseUrl: string;
  setAiCustomBaseUrl: React.Dispatch<React.SetStateAction<string>>;
  aiCustomApiKey: string;
  setAiCustomApiKey: React.Dispatch<React.SetStateAction<string>>;
  aiCustomTextModel: string;
  setAiCustomTextModel: React.Dispatch<React.SetStateAction<string>>;
  aiCustomVisionModel: string;
  setAiCustomVisionModel: React.Dispatch<React.SetStateAction<string>>;
  showCustomAiKey: boolean;
  setShowCustomAiKey: React.Dispatch<React.SetStateAction<boolean>>;
  revealingAiKey: boolean;
  setRevealingAiKey: React.Dispatch<React.SetStateAction<boolean>>;
  setRevealedAiKeyValue: React.Dispatch<React.SetStateAction<string | null>>;
  fetchedAiModels: string[];
  loadingAiModels: boolean;
  savingAiConfig: boolean;
  activeAiPreset: OpenAiProviderPreset;
  resolvedPreviewEndpoint: string | null;
  modelSuggestions: string[];
  activeAiPromptKey: AiPromptKey;
  setActiveAiPromptKey: React.Dispatch<React.SetStateAction<AiPromptKey>>;
  aiSystemPrompts: Record<AiPromptKey, string>;
  setAiSystemPrompts: React.Dispatch<React.SetStateAction<Record<AiPromptKey, string>>>;
  aiTestSender: string;
  setAiTestSender: React.Dispatch<React.SetStateAction<string>>;
  aiTestText: string;
  setAiTestText: React.Dispatch<React.SetStateAction<string>>;
  testingAi: boolean;
  aiTestResult: AiTestResult | null;
  handleApplyAiPreset: (preset: OpenAiProviderPreset) => void;
  handleFetchAiModels: () => Promise<void>;
  handleSaveAiConfig: () => Promise<void>;
  handleTestAi: () => Promise<void>;
  notify: (text: string, type?: ToastTone, opts?: ToastNotifyOptions) => void;
  onNavigate?: (tab: string) => void;
}

export function AiSettingsSection({
  settings,
  edgeCapabilities,
  aiProvider,
  setAiProvider,
  aiModel,
  setAiModel,
  aiFallbackEnabled,
  setAiFallbackEnabled,
  aiWorkersFallback,
  setAiWorkersFallback,
  aiFallbackTelegramNotify,
  setAiFallbackTelegramNotify,
  aiCustomBaseUrl,
  setAiCustomBaseUrl,
  aiCustomApiKey,
  setAiCustomApiKey,
  aiCustomTextModel,
  setAiCustomTextModel,
  aiCustomVisionModel,
  setAiCustomVisionModel,
  showCustomAiKey,
  setShowCustomAiKey,
  revealingAiKey,
  setRevealingAiKey,
  setRevealedAiKeyValue,
  fetchedAiModels,
  loadingAiModels,
  savingAiConfig,
  activeAiPreset,
  resolvedPreviewEndpoint,
  modelSuggestions,
  activeAiPromptKey,
  setActiveAiPromptKey,
  aiSystemPrompts,
  setAiSystemPrompts,
  aiTestSender,
  setAiTestSender,
  aiTestText,
  setAiTestText,
  testingAi,
  aiTestResult,
  handleApplyAiPreset,
  handleFetchAiModels,
  handleSaveAiConfig,
  handleTestAi,
  notify,
  onNavigate,
}: AiSettingsSectionProps) {
  return (
      <>
        {(() => {
          const filterCfg = parseInboundFilterConfig(settings?.inbound_filter_rules_json);
          const enabledFilterCount = filterCfg.rules.filter((r) => r.enabled).length;
          return (
            <div
              className="panel"
              style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}
            >
              <div style={{ fontSize: 13 }}>
                <strong>Quy tắc lọc tin chạy trước AI:</strong>{' '}
                <span style={{ color: 'var(--ink-secondary)' }}>
                  {filterCfg.enabled
                    ? `Đang bật ${enabledFilterCount}/${filterCfg.rules.length} quy tắc chặn rác & tiết kiệm token.`
                    : 'Đang tắt — mọi tin lạ đều đi thẳng vào Regex / AI.'}
                </span>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    try {
                      window.sessionStorage.setItem('pp_inbound_subtab', 'filter_rules');
                    } catch {
                      // ignore
                    }
                    window.dispatchEvent(new CustomEvent('pp:open-inbound-subtab', { detail: 'filter_rules' }));
                    onNavigate('inbound');
                  }}
                >
                  Quản lý quy tắc lọc →
                </button>
              )}
            </div>
          );
        })()}
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Trí tuệ nhân tạo (Lọc tin rác &amp; Soi ảnh Bill / Menu)</h2>
              <p className="panel-sub">
                Dùng Workers AI miễn phí sẵn có của Cloudflare hoặc gắn API AI riêng chuẩn OpenAI-compatible (Gemini, OpenAI, OpenRouter, Groq, Proxy...).
              </p>
            </div>
            <span className={aiFallbackEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
              {!aiFallbackEnabled
                ? 'Đang tắt'
                : aiProvider === 'openai_compatible'
                  ? 'API riêng (OpenAI-compatible)'
                  : 'Cloudflare AI Free'}
            </span>
          </div>

          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
            <label className="switch-row" style={{ cursor: 'pointer' }}>
              <div className="switch-copy">
                <strong>Bật AI chống nhận nhầm thông báo rác / nhắc hoá đơn</strong>
                <span>Chỉ kích hoạt khi gặp tin nhắn lạ hoặc mập mờ; tin ngân hàng chuẩn vẫn chạy tức thì 0ms.</span>
              </div>
              <input
                type="checkbox"
                checked={aiFallbackEnabled}
                onChange={(e) => setAiFallbackEnabled(e.target.checked)}
              />
            </label>

            <div className="field">
              <span className="field-label">Nguồn xử lý AI (cho cả Lọc tin nhắn &amp; Soi ảnh Bill / Quét Menu)</span>
              <div className="segmented" role="radiogroup" aria-label="Nguồn xử lý AI">
                <button
                  type="button"
                  role="radio"
                  aria-checked={aiProvider === 'workers_ai'}
                  className={aiProvider === 'workers_ai' ? 'is-active' : ''}
                  onClick={() => setAiProvider('workers_ai')}
                >
                  Cloudflare Workers AI (Miễn phí 10k Neurons/ngày)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={aiProvider === 'openai_compatible'}
                  className={aiProvider === 'openai_compatible' ? 'is-active' : ''}
                  onClick={() => setAiProvider('openai_compatible')}
                >
                  API AI Riêng (OpenAI-compatible)
                </button>
              </div>
            </div>

            {aiProvider === 'workers_ai' ? (
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Model Cloudflare Workers AI</span>
                  <select
                    className="select"
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value)}
                  >
                    {AI_MODEL_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                    {!AI_MODEL_OPTIONS.some((m) => m.value === aiModel) && (
                      <option value={aiModel}>{aiModel}</option>
                    )}
                  </select>
                </label>

                <div className="field">
                  <span className="field-label">Trạng thái binding trên Worker</span>
                  <div className="flat-well" style={{ padding: '9px 12px', fontSize: '13px' }}>
                    {edgeCapabilities?.ai_bound
                      ? 'Đã sẵn sàng (miễn phí 10.000 Neurons/ngày)'
                      : 'Chưa gắn binding AI (bạn có thể chuyển sang API AI Riêng)'}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="field">
                  <span className="field-label">Chọn nhanh nhà cung cấp (tự điền Base URL &amp; Model gợi ý)</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {OPENAI_PROVIDER_PRESETS.map((preset) => {
                      const isSelected =
                        preset.id === 'custom'
                          ? activeAiPreset.id === 'custom'
                          : sameOriginLoose(preset.baseUrl, aiCustomBaseUrl);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={isSelected ? 'btn btn-sm btn-primary' : 'btn btn-sm'}
                          onClick={() => handleApplyAiPreset(preset)}
                        >
                          <span>{preset.label}</span>
                          {preset.badge && (
                            <span
                              style={{
                                fontSize: '10.5px',
                                opacity: 0.85,
                                marginLeft: 2,
                              }}
                            >
                              · {preset.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <span className="field-hint">{activeAiPreset.keyHint}</span>
                </div>

                <div className="form-grid">
                  <label className="field">
                    <span className="field-label">Base URL (chuẩn OpenAI-compatible)</span>
                    <input
                      type="url"
                      className="input mono"
                      placeholder="https://generativelanguage.googleapis.com/v1beta/openai"
                      value={aiCustomBaseUrl}
                      onChange={(e) => setAiCustomBaseUrl(e.target.value)}
                    />
                    <span className="field-hint mono" style={{ wordBreak: 'break-all' }}>
                      {resolvedPreviewEndpoint
                        ? `→ Tự gọi tới: ${resolvedPreviewEndpoint}`
                        : 'Nhập URL gốc (tự động gắn /v1/chat/completions nếu chưa có)'}
                    </span>
                  </label>

                  <div className="field">
                    <span className="field-label">
                      API Key {settings?.ai_custom_has_key && aiCustomApiKey.includes('••••') ? '(đang dùng khoá đã lưu)' : ''}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type={showCustomAiKey || aiCustomApiKey.includes('••••') ? 'text' : 'password'}
                        className="input mono"
                        placeholder="sk-... / AIza... / gsk_... (để trống nếu proxy không cần key)"
                        value={aiCustomApiKey}
                        onChange={(e) => setAiCustomApiKey(e.target.value)}
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={revealingAiKey}
                        onClick={async () => {
                          if (aiCustomApiKey.includes('••••')) {
                            setRevealingAiKey(true);
                            try {
                              const res = await api.revealAiKey();
                              const raw = res.data.ai_custom_api_key || '';
                              setRevealedAiKeyValue(raw);
                              setAiCustomApiKey(raw);
                              setShowCustomAiKey(true);
                            } catch (err) {
                              notify(err instanceof Error ? err.message : 'Không lấy được API Key đã lưu', 'error');
                            } finally {
                              setRevealingAiKey(false);
                            }
                          } else {
                            setShowCustomAiKey((prev) => !prev);
                          }
                        }}
                        title={showCustomAiKey ? 'Ẩn khoá' : 'Hiện khoá'}
                        aria-label={showCustomAiKey ? 'Ẩn API Key' : 'Hiện API Key'}
                      >
                        {showCustomAiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      {aiCustomApiKey && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setAiCustomApiKey('');
                            setShowCustomAiKey(false);
                          }}
                          title="Xoá API Key"
                        >
                          Xoá
                        </button>
                      )}
                    </div>
                    <span className="field-hint">
                      Khoá được lưu an toàn trong D1 và tự động che bớt khi hiển thị lại trên trình duyệt.
                    </span>
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <span className="field-label">Tên Model chính (Lọc tin nhắn &amp; chữ)</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        type="text"
                        list="openai-compat-model-list"
                        className="input mono"
                        placeholder="VD: gemini-2.5-flash, gpt-4o-mini..."
                        value={aiCustomTextModel}
                        onChange={(e) => setAiCustomTextModel(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={loadingAiModels || !aiCustomBaseUrl.trim()}
                        onClick={() => void handleFetchAiModels()}
                        title="Gọi GET /models để lấy danh sách model thật từ API của bạn"
                      >
                        <RefreshCw size={13} className={loadingAiModels ? 'spin-icon' : undefined} aria-hidden="true" />
                        <span>{loadingAiModels ? 'Đang lấy...' : 'Lấy DS Model'}</span>
                      </button>
                    </div>
                    <datalist id="openai-compat-model-list">
                      {modelSuggestions.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                    {fetchedAiModels.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                        {fetchedAiModels.slice(0, 8).map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={aiCustomTextModel === m ? 'btn btn-sm btn-primary mono' : 'btn btn-sm mono'}
                            onClick={() => setAiCustomTextModel(m)}
                          >
                            {m}
                          </button>
                        ))}
                        {fetchedAiModels.length > 8 && (
                          <span className="field-hint">+{fetchedAiModels.length - 8} model khác trong ô gợi ý</span>
                        )}
                      </div>
                    )}
                  </div>

                  <label className="field">
                    <span className="field-label">Model Vision đọc ảnh Bill &amp; Menu (tuỳ chọn)</span>
                    <input
                      type="text"
                      list="openai-compat-model-list"
                      className="input mono"
                      placeholder="Để trống = dùng chung Model chính ở bên trái"
                      value={aiCustomVisionModel}
                      onChange={(e) => setAiCustomVisionModel(e.target.value)}
                    />
                    <span className="field-hint">
                      Gemini / GPT-4o-mini đã hỗ trợ sẵn ảnh nên có thể để trống; chỉ điền nếu model chính không đọc được ảnh.
                    </span>
                  </label>
                </div>

                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Tự động dự phòng bằng Cloudflare Workers AI miễn phí khi API riêng lỗi</strong>
                    <span>Nếu API riêng hết hạn mức hoặc chậm quá 6.5s, hệ thống tự chuyển qua Workers AI để không gián đoạn đơn hàng.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={aiWorkersFallback}
                    onChange={(e) => setAiWorkersFallback(e.target.checked)}
                  />
                </label>

                <label className="switch-row" style={{ cursor: 'pointer' }}>
                  <div className="switch-copy">
                    <strong>Gửi cảnh báo qua Telegram đã cài khi Gemini / AI riêng lỗi cần fallback</strong>
                    <span>Mặc định tắt. Khi bật, hệ thống gửi thông báo qua Telegram Bot đã cấu hình (tối đa 1 tin/phút) mỗi lần API riêng gặp lỗi hoặc hết hạn mức.</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={aiFallbackTelegramNotify}
                    onChange={(e) => setAiFallbackTelegramNotify(e.target.checked)}
                  />
                </label>
              </div>
            )}

            <hr className="section-divider" />

            {(() => {
              const customCount = AI_PROMPT_DEFINITIONS.filter((d) =>
                Boolean(sanitizeAiPromptByKey(d.key, aiSystemPrompts[d.key])),
              ).length;
              const activeDef =
                AI_PROMPT_DEFINITIONS.find((d) => d.key === activeAiPromptKey) || AI_PROMPT_DEFINITIONS[0];
              const groups: Array<{ id: 'system' | 'user' | 'template' | 'mcp'; title: string; subtitle: string }> = [
                {
                  id: 'system',
                  title: 'System Prompt (lõi AI & OCR)',
                  subtitle: 'Quy định vai trò, schema JSON và quy tắc trích xuất cho từng tác vụ AI.',
                },
                {
                  id: 'user',
                  title: 'User Prompt (lời nhắc kèm ảnh / nội dung)',
                  subtitle: 'Tin nhắn gửi trực tiếp cùng ảnh hoặc nội dung thông báo tới mô hình AI.',
                },
                {
                  id: 'template',
                  title: 'Mẫu Prompt sinh quy tắc & sao chép bảng giá',
                  subtitle: 'Dùng cho Universal Parser và các nút sao chép prompt bảng giá cho AI bên ngoài.',
                },
                {
                  id: 'mcp',
                  title: 'MCP Prompts (trợ lý kết nối /api/mcp)',
                  subtitle: 'Nội dung trả về khi AI client (ChatGPT, Claude, Cursor) gọi prompts/get.',
                },
              ];
              return (
                <div className="field">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span>Tuỳ chỉnh toàn bộ Prompt AI ({AI_PROMPT_DEFINITIONS.length} prompt)</span>
                      <span className={`pill ${customCount > 0 ? 'pill-info' : 'pill-muted'}`} style={{ fontSize: 11 }}>
                        {customCount > 0 ? `${customCount}/${AI_PROMPT_DEFINITIONS.length} tuỳ chỉnh` : 'Tất cả mặc định'}
                      </span>
                    </span>
                    {customCount > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          setAiSystemPrompts(
                            Object.fromEntries(
                              AI_PROMPT_DEFINITIONS.map((def) => [def.key, resolveAiPrompt(def.key)]),
                            ) as Record<AiPromptKey, string>,
                          )
                        }
                      >
                        <RotateCcw size={13} /> Khôi phục tất cả mặc định
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 10 }}>
                    {groups.map((grp) => {
                      const grpDefs = AI_PROMPT_DEFINITIONS.filter((d) => d.group === grp.id);
                      if (grpDefs.length === 0) return null;
                      return (
                        <div key={grp.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 600 }}>{grp.title} ({grpDefs.length})</div>
                            <div className="field-hint">{grp.subtitle}</div>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            {grpDefs.map((def) => {
                              const val = aiSystemPrompts[def.key] ?? def.defaultPrompt;
                              const isCustom = Boolean(sanitizeAiPromptByKey(def.key, val));
                              const isFocused = def.key === activeDef.key;
                              return (
                                <div
                                  key={def.key}
                                  onClick={() => setActiveAiPromptKey(def.key)}
                                  style={{
                                    padding: '12px',
                                    borderRadius: 10,
                                    border: isFocused ? '1px solid var(--brand-border)' : '1px solid var(--border-subtle)',
                                    background: 'var(--bg-subtle)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 8,
                                  }}
                                >
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                      <strong style={{ fontSize: 13.5 }}>{def.label}</strong>
                                      <span
                                        className={`pill ${isCustom ? 'pill-info' : 'pill-muted'}`}
                                        style={{ fontSize: 11 }}
                                      >
                                        {isCustom ? 'Tuỳ chỉnh' : 'Mặc định'}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      disabled={!isCustom}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setAiSystemPrompts((prev) => ({
                                          ...prev,
                                          [def.key]: def.defaultPrompt,
                                        }));
                                      }}
                                    >
                                      <RotateCcw size={13} /> Khôi phục mặc định
                                    </button>
                                  </div>

                                  <textarea
                                    className="input mono"
                                    rows={def.rows}
                                    maxLength={def.maxLen}
                                    placeholder={def.defaultPrompt}
                                    value={val}
                                    onChange={(e) => {
                                      const nextVal = e.target.value;
                                      setActiveAiPromptKey(def.key);
                                      setAiSystemPrompts((prev) => ({
                                        ...prev,
                                        [def.key]: nextVal,
                                      }));
                                    }}
                                    style={{ fontSize: 12.5, lineHeight: 1.5, resize: 'vertical' }}
                                  />

                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
                                    <span className="field-hint" style={{ flex: 1 }}>
                                      {def.description} Lưu ý biến/khoá: <code>{def.jsonKeysHint}</code>. Bấm <strong>Lưu cấu hình AI</strong> hoặc <strong>Lưu cài đặt</strong> để áp dụng.
                                    </span>
                                    <span className="field-hint mono" style={{ whiteSpace: 'nowrap' }}>
                                      {val.length}/{def.maxLen}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <hr className="section-divider" />

            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="field-label">Chạy thử AI với dữ liệu đang nhập (không cần lưu trước)</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {AI_SAMPLE_MESSAGES.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setAiTestSender(sample.sender);
                        setAiTestText(sample.text);
                      }}
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                <input
                  type="text"
                  className="input"
                  placeholder="Người gửi (VD: TPBank)"
                  value={aiTestSender}
                  onChange={(e) => setAiTestSender(e.target.value)}
                />
                <input
                  type="text"
                  className="input"
                  placeholder="Nội dung thông báo cần kiểm tra..."
                  value={aiTestText}
                  onChange={(e) => setAiTestText(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={testingAi || !aiTestText.trim()}
                  onClick={() => void handleTestAi()}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>{testingAi ? 'Đang phân tích...' : 'Chạy thử AI ngay'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={savingAiConfig}
                  onClick={() => void handleSaveAiConfig()}
                >
                  <Save size={13} aria-hidden="true" />
                  <span>{savingAiConfig ? 'Đang lưu...' : 'Lưu cấu hình AI'}</span>
                </button>
              </div>
              {aiTestResult && (
                <div className="flat-well" style={{ marginTop: 8, fontSize: '13px', lineHeight: 1.55 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong>Kết quả:</strong>
                    {aiTestResult.parsed.is_transaction ? (
                      <span className="amount-credit">
                        Giao dịch ({aiTestResult.parsed.transaction_type}) · {formatVND(aiTestResult.parsed.amount)} ·{' '}
                        {aiTestResult.parsed.bank_name}
                      </span>
                    ) : (
                      <span className="badge badge-neutral">Bỏ qua (không phải biến động số dư)</span>
                    )}
                    <span className="badge badge-brand">{aiProviderLabel(aiTestResult.provider)}</span>
                    {aiTestResult.model && <span className="badge badge-neutral mono">{aiTestResult.model}</span>}
                    {typeof aiTestResult.latency_ms === 'number' && (
                      <span className="badge badge-neutral mono">{aiTestResult.latency_ms}ms</span>
                    )}
                  </div>
                  {aiTestResult.ai_reason && (
                    <div style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>
                      Giải thích AI: {aiTestResult.ai_reason}
                    </div>
                  )}
                  {aiTestResult.ai_error && (
                    <div style={{ color: 'var(--danger, #b91c1c)', marginTop: 4 }}>
                      Chi tiết lỗi API: {aiTestResult.ai_error}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

      </>
  );
}
