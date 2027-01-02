import {
  buildOwnerProfile,
  canViewBankAccount,
  hasPermission,
  resolveRoutePermission,
  type AuthUserProfile,
} from '../shared/rbac';
import { handleAuthSessionsRoutes } from './routes/auth-sessions';
import { handleCategoriesRoutes } from './routes/categories';
import { handleInternalTransfersRoutes } from './routes/internal-transfers';
import { handlePaymentLinksRoutes } from './routes/payment-links';
import { handleWebhooksRoutes } from './routes/webhooks';
import { handleUsersRoutes } from './routes/users';
import { handleTelegramUsersRoutes } from './routes/telegram-users';
import { handleEventsRoutes } from './routes/events';
import { exportEventsIcs, sendPersonalEventReminders, syncExternalIcsUrlIfDue } from './events-db';
import {
  getTelegramUserByTelegramId,
  isWebUserBlockedByTelegram,
  verifyTelegramMiniAppInitData,
} from './telegram-users-db';
import { listAuditLogs } from './audit-log';
import {
  getUserById,
  getUserByUsername,
  toAuthUserProfile,
  touchUserLastLogin,
  updateUserPassword,
} from './users-db';
import {
  applyCategoryRulesToUncategorized,
  createCategory,
  createCategoryRule,
  deleteCategory,
  deleteCategoryRule,
  getCategoryBudgetSummary,
  getCategoryReport,
  listCategories,
  listCategoryRules,
  reorderCategories,
  seedDefaultCategoriesIfEmpty,
  setTransactionCategory,
  updateCategory,
  updateCategoryRule,
  upsertCategoryBudget,
} from './categories-db';
import { parseShortcutForm } from './shortcut-form';
import { renderThemedErrorHtml } from './error-page';
import { passkeyRequest } from './passkeys';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCodes,
  signMfaToken,
  verifyAndConsumeRecoveryCode,
  verifyMfaToken,
  verifyTotpCode,
  verifyTotpCodeWithStep,
} from './totp';
import { autoSetupCloudflareR2 } from './r2-auto';
import { expireDueTelegramQrSessions, getTelegramWebhookInfo, handleTelegramWebhookUpdate, setupTelegramBotWebhook } from './telegram-bot';
import QRCode from 'qrcode';
import { findBank, VIETQR_BANKS } from '../shared/banks';
import { isRequestHostAllowed, parseAllowedDomains, validateDomainLockConfig } from '../shared/allowed-domains';
import { shouldRunPreciousCron } from '../shared/precious-assets';
import {
  createCustomPreciousSource,
  createPreciousHolding,
  deletePreciousHolding,
  deletePreciousQuote,
  deletePreciousSource,
  listPreciousOverview,
  sendPreciousTelegramAlertIfDue,
  syncPreciousMarketPrices,
  testPreciousSource,
  bulkAssignPreciousHoldingBrand,
  updatePreciousHolding,
  updatePreciousSource,
  upsertManualPreciousQuote,
  getPreciousHoldingByTransactionId,
  convertTransactionToPreciousHolding,
  importPreciousHoldingsCsv,
} from './precious';
import { BANK_APP_DEEPLINKS } from '../shared/deeplinks';
import { bytesToBase64, sanitizeHalftonePreset } from '../shared/halftone';
import type {
  AdminAuthMethod,
  AdminPasswordSource,
  AiProviderMode,
  AiTestMode,
  CatalogFieldMapping,
  EdgeCapabilities,
  OrderLineItem,
  ParsedTransactionResult,
  PublicLegalInfo,
  QrStudioTemplate,
  SystemDiagnosticsSnapshot,
  TransactionRecord,
  UniversalParserConfig,
  UniversalParserRule,
  UniversalParserRuleVersion,
  UniversalParserSample,
} from '../shared/types';
import {
  filterConfigForOwner,
  MAX_PREVIOUS_RULE_VERSIONS,
  parseUniversalParserConfigJson,
  runUniversalParserEngine,
  sanitizeOwnerId,
  sanitizeSourceName,
  sanitizeUniversalParserRuleInput,
  UNIVERSAL_PARSER_PRESETS,
  universalToLegacyParsed,
} from '../shared/universal-parser';
import { inspectCatalogPayload } from '../shared/catalog';
import { fetchRemoteCatalogPayload, loadMergedCatalog, readResponseBytesBounded } from './catalog-fetcher';
import { renderVietQrPng } from './qr-png';
import { selectBackupsToPrune, shouldRunAutoBackup } from '../shared/backup-schedule';
import { s3DeleteBackupObject, s3GetBackupObjectBytes, s3ListBackupObjects, s3PutBackupObject, type S3BackupConfig } from './s3-backup';
import {
  exportBankAccountsCsv,
  exportCreditCardsCsv,
  exportSavingsBooksCsv,
  exportWalletsCsv,
  importBankAccountsCsv,
  importCreditCardsCsv,
  importSavingsBooksCsv,
  importWalletsCsv,
} from './finance-csv';
import { decryptBackupPayload, encryptBackupPayload, isEncryptedBackupEnvelope } from '../shared/backup-crypto';
import { parseSqlBackupToPayload, serializeBackupToSql } from '../shared/sql-backup';
import { gzipCompress, gzipDecompressText, isGzipBytes } from '../shared/backup-compression';
import { formatVND, generateVietQRPayload, normalizeAccountNumber, parseAccountAliases } from '../shared/vietqr';
import { formatCreditCardReminderMessage, isWithinReminderWindow, selectDueReminderCards } from '../shared/credit-cards';
import { formatSavingsReminderMessage, selectDueSavingsReminders } from '../shared/savings';
import {
  buildParserAiStatus,
  classifyWithWorkersAi,
  generateRegexRuleWithWorkersAi,
  isAiRuntimeAvailable,
  shouldInvokeAiFallback,
} from './ai-classifier';
import {
  fetchOpenAiCompatibleModels,
  maskSecretPreview,
  resolveOpenAiEndpoints,
  resolveOriginBoundSecret,
  resolveSubmittedAiApiKey,
} from './openai-compat';
import {
  generateRandomSecret,
  sha256Hex,
  signAdminSession,
  timingSafeEqualStr,
  verifyAdminSessionDecoded,
  verifyPasswordPbkdf2,
  verifyWebhookSignature,
} from './crypto';
import {
  applyReportExcludeRulesToExistingTransactions,
  bulkDeleteInboundEvents,
  deleteTransactionsByIds,
  bulkTagTransactions,
  cancelPaymentLink,
  checkLoginRateLimit,
  clearLoginFailures,
  consumeLoginAttempt,
  consumeSingleUseGuard,
  consumeActionRateLimit,
  createAdminSessionRecord,
  createManualMcpOauthClient,
  createPaymentLink,
  addDebtPayment,
  createDebt,
  createTransactionTag,
  deleteDebt,
  deleteDebtPayment,
  exportDebtsCsv,
  getDebtById,
  listDebts,
  updateDebt,
  createWebhook,
  deleteInboundEvent,
  deleteTransactionTag,
  deleteMcpOauthClient,
  ensureSchema,
  formatErrorForLog,
  expireDuePaymentLinks,
  exportTransactionsCsv,
  importTransactionsCsv,
  importDebtsCsv,
  getDashboardSummary,
  getDashboardCashflowAnalytics,
  getDashboardPieAnalytics,
  type DashboardCashflowRange,
  getInboundEvent,
  getInboundFilterStats,
  getPublicPaymentLinkBySlug,
  getMfaConfig,
  getDomainLockSettings,
  getPublicBranding,
  getSettings,
  saveMfaConfig,
  consumeMfaRecoveryCodeAtomic,
  updateMfaRecoveryHashes,
  disableMfaConfig,
  getTransactionDetail,
  getUniversalParserConfig,
  getWebhookById,
  invalidateBankAccountsCache,
  invalidateTransactionCaches,
  isFtsAvailable,
  listActiveAdminSessions,
  listBankAccounts,
  createSavingsBook,
  deleteSavingsBook,
  getSavingsBookSummary,
  listCreditCardSummaries,
  listSavingsOverview,
  listDueSavingsReminderCandidates,
  rolloverSavingsBook,
  settleSavingsBook,
  updateSavingsBook,
  listWalletsOverview,
  createWallet,
  updateWallet,
  deleteWallet,
  listWalletTransactions,
  createWalletTransaction,
  linkTransactionsToWallet,
  createWalletTransfer,
  deleteWalletTransfer,
  advanceCreditCardInstallment,
  updateCreditCardInstallment,
  unlinkCreditCardInstallmentPayment,
  createCreditCardInstallment,
  deleteCreditCardInstallment,
  repayCreditCard,
  convertTransactionToCreditCardRepayment,
  scanAndAutoCreateCreditCards,
  deleteBankAccountWithOptions,
  listKnownAccounts,
  listDeliveries,
  listInboundEvents,
  listMcpOauthClients,
  listMcpOauthSessions,
  listPaymentLinks,
  listSepayApiTransactions,
  listStaffCreditTransactions,
  listTransactionTags,
  listTransactions,
  listWebhooks,
  mapDeliveryRow,
  mapTransactionRow,
  markGeneratedAdminPasswordClaimed,
  pruneExpiredAuthArtifacts,
  recordLoginFailure,
  redactSettingsForClient,
  resolveAllowedAdminEmails,
  resolveGoogleClientId,
  resolveRuntimeSecrets,
  revokeAdminSessionByIdWithInfo,
  revokeAdminSessionBySessionId,
  revokeGoogleAdminSessions,
  revokeMcpOauthSession,
  revokeOtherAdminSessions,
  saveUniversalParserConfig,
  touchAdminSession,
  TransactionValidationError,
  setTransactionTags,
  TX_SUMMARY_COLUMNS,
  updateCustomAdminPassword,
  exportFullBackup,
  restoreFullBackup,
  validateBackupPayload,
  resetSelectedData,
  updateSettings,
  createManualTransaction,
  updateTransaction,
  updateWebhook,
  validateTrackedAdminSessionWithTouch,
  verifyAdminPasswordInput,
  type RuntimeSecrets,
} from './db';
import {
  assertAllowedWebhookUrl,
  dispatchWebhooksForTransaction,
  executeDeliveryById,
  formatVietnamSqlDateTime,
  normalizeWebhookMethod,
  recomputeTransactionWebhookStatus,
  retryDueDeliveries,
  retryTransactionDeliveries,
  parseTelegramChatIds,
  sendTelegramMessage,
  sendTelegramTransactionAlert,
  telegramApiCall,
  sendTestWebhook,
} from './dispatcher';
import { parseStoredMail } from '../shared/mail';
import type { Env } from './env';
import {
  extractOrderId,
  htmlToCleanText,
  parseBankEmail,
  parseBankNotification,
  splitNotificationBatch,
} from './parser';
import {
  evaluateNotificationPipeline,
  ingestJsonEmail,
  ingestRawMimeEmail,
  ingestUniversalPayload,
  ingestWebhookJson,
  parseMacroDroidTextEnvelope,
  parseWebhookPayload,
  reparseInboundEventWithAi,
  resolveMergedOrderPrefixes,
  tryUniversalRulesOverride,
  unwrapNestedNotificationJson,
} from './pipeline';
import { verifyCloudflareAccessJwt, verifyGoogleIdToken, verifyTurnstileToken } from './security';
import { autoBindCloudflareEmailDomain } from './email-routing';
import { buildOpenApiSpec, handleGptActionRequest, handleMcpRequest } from './mcp';
import { getMcpWidgetHtml, MCP_WIDGET_URIS } from '../shared/mcp-widgets';
import { handleOauthRequest, validateOauthClientRedirectUri } from './oauth';
import {
  broadcastRealtimePaymentLink,
  broadcastRealtimeTransactionUpdate,
  revokeAdminRealtimeSockets,
  revokeStaffRealtimeSockets,
  scheduleRealtimeWakeup,
  syncRealtimeAlarmFromDb,
} from './realtime';
import { synthesizeVietnameseSpeech } from './tts';
import {
  deleteAllOtherAdminPushSubscriptions,
  deletePushSubscriptionsForSessions,
  deleteStaffPushSubscriptions,
  getOrCreateVapidKeys,
  removePushSubscriptionByEndpoint,
  sendTestWebPush,
  upsertPushSubscription,
  validatePushSubscriptionInput,
} from './web-push';
import { extractReceiptTransactionWithVision, extractSavingsBookWithVision, matchesImageMagicBytes, scanMenuImageWithVision, verifyTransferReceiptImage, VisionInputError } from './vision';
import { APP_VERSION, normalizeUpstreamRepo } from '../shared/version';
import { checkSystemVersion } from './updater';
import { isTxVisibleToKey, matchesIfNoneMatch } from '../shared/open-api';
import {
  authenticateOpenApiKey,
  createOpenApiKeyAdmin,
  deleteOpenApiKeyAdmin,
  extractOpenApiToken,
  handleOpenApiV1Request,
  invalidateApiKeysCache,
  listOpenApiKeysAdmin,
  sendOpenApiTestEventAdmin,
  updateOpenApiKeyAdmin,
  type CachedApiKey,
} from './open-api';

export { RealtimeHub } from './realtime';

const SESSION_COOKIE = 'pp_session';
const MAX_JSON_BYTES = 256 * 1024;

async function checkRestoreCredentialReauth(
  request: Request,
  env: Env,
  plainBackup: unknown,
): Promise<Response | null> {
  const backupTables =
    plainBackup && typeof plainBackup === 'object' && 'tables' in plainBackup
      ? ((plainBackup as { tables?: Record<string, unknown> }).tables ?? {})
      : {};
  const backupSettingsRows = Array.isArray(backupTables.settings) ? backupTables.settings : [];
  const overwritesAdminCredentials =
    backupSettingsRows.some((row) => {
      if (!row || typeof row !== 'object') return false;
      const k = String((row as { key?: unknown }).key || '');
      return (
        k === 'admin_password_hash' ||
        k === 'generated_admin_password' ||
        k === 'internal_session_secret' ||
        k === 'mfa_totp_enabled' ||
        k === 'mfa_totp_secret' ||
        k === 'mfa_recovery_hashes' ||
        k === 'mcp_api_key' ||
        k === 'staff_viewer_token' ||
        k === 'ingest_api_key' ||
        k === 'ingest_hmac_secret'
      );
    }) ||
    (Array.isArray(backupTables.admin_sessions) && backupTables.admin_sessions.length > 0) ||
    (Array.isArray(backupTables.users) && backupTables.users.length > 0) ||
    (Array.isArray(backupTables.api_keys) && backupTables.api_keys.length > 0);
  if (!overwritesAdminCredentials) return null;
  const suppliedCurrentPwd =
    (request.headers.get('x-current-password') || '').trim() ||
    (plainBackup &&
    typeof plainBackup === 'object' &&
    typeof (plainBackup as { current_password?: unknown }).current_password === 'string'
      ? String((plainBackup as { current_password?: unknown }).current_password).trim()
      : '');
  const secrets = await resolveRuntimeSecrets(env.DB, env);
  if (!suppliedCurrentPwd || !(await verifyAdminPasswordInput(suppliedCurrentPwd, secrets))) {
    return json(
      {
        error:
          'File sao lưu có chứa thông tin đăng nhập quản trị (admin_password_hash). Vui lòng xác nhận bằng mật khẩu quản trị hiện tại (header X-Current-Password) trước khi khôi phục.',
        requires_reauth: true,
      },
      403,
    );
  }
  return null;
}


const MAX_EMAIL_BYTES = 2 * 1024 * 1024;

function buildAppCsp(requestUrl?: URL): string {
  const wsSource = requestUrl
    ? `${requestUrl.protocol === 'https:' ? 'wss:' : 'ws:'}//${requestUrl.host}`
    : '';
  const connectSources = [
    "'self'",
    wsSource,
    'https://challenges.cloudflare.com',
    'https://fonts.googleapis.com',
    'https://fonts.gstatic.com',
    'https://accounts.google.com',
    'https://cloudflareinsights.com',
  ]
    .filter(Boolean)
    .join(' ');
  return `default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://accounts.google.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://cdn.vietqr.io https://img.vietqr.io https://vietqr.net https://lh3.googleusercontent.com; media-src 'self' blob: data:; connect-src ${connectSources}; frame-src 'self' https://challenges.cloudflare.com https://accounts.google.com; frame-ancestors 'none'; manifest-src 'self'; worker-src 'self'; base-uri 'self'; form-action 'self'`;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': buildAppCsp(),
};

class HttpError extends Error {
  status: number;
  extraHeaders?: Record<string, string>;
  constructor(status: number, message: string, extraHeaders?: Record<string, string>) {
    super(message);
    this.status = status;
    this.extraHeaders = extraHeaders;
  }
}

function withSecurityHeaders(res: Response, requestUrl?: URL): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (k === 'Content-Security-Policy') {
      headers.set(k, buildAppCsp(requestUrl));
    } else if (!headers.has(k)) {
      headers.set(k, v);
    }
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

const ERROR_PAGE_CSP =
  "default-src 'self'; script-src 'self' 'sha256-99yldeRGNBebaA/+/jntPKTybehh3gRcrFAXWfBi0CM='; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data:; font-src 'self' https://fonts.gstatic.com data:; frame-ancestors 'none'; base-uri 'self'";

const STANDARD_HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

function isHtmlBrowserRequest(request: Request): boolean {
  const secFetchMode = (request.headers.get('sec-fetch-mode') || '').toLowerCase();
  const secFetchDest = (request.headers.get('sec-fetch-dest') || '').toLowerCase();
  if (secFetchMode === 'navigate' || secFetchDest === 'document') return true;
  const accept = (request.headers.get('accept') || '').toLowerCase();
  return accept.includes('text/html') && !accept.includes('application/json');
}

async function themedErrorResponse(
  request: Request,
  status: number,
  message?: string,
  extraHeaders?: Record<string, string>,
  overridePath?: string,
  env?: Env,
): Promise<Response> {
  const url = new URL(request.url);
  let appTitle = (env?.APP_TITLE || '').trim() || 'Finmark';
  let logoUrl = '';
  if (env?.DB) {
    try {
      const branding = await getPublicBranding(env.DB, env);
      appTitle = branding.appTitle;
      logoUrl = branding.logoUrl;
    } catch {
      // Fallback to env.APP_TITLE / default when D1 is temporarily unavailable
    }
  }
  const html = renderThemedErrorHtml({
    status,
    message,
    path: overridePath ?? `${url.pathname}${url.search}`,
    method: request.method,
    appTitle,
    logoUrl,
  });
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      ...SECURITY_HEADERS,
      'Content-Security-Policy': ERROR_PAGE_CSP,
      ...extraHeaders,
    },
  });
}

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

async function readBoundedBuffer(request: Request, maxBytes: number): Promise<ArrayBuffer> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, 'Kích thước dữ liệu gửi lên vượt quá giới hạn cho phép');
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    throw new HttpError(413, 'Kích thước dữ liệu gửi lên vượt quá giới hạn cho phép');
  }
  return buf;
}

async function readBoundedText(request: Request, maxBytes = MAX_JSON_BYTES): Promise<string> {
  const buf = await readBoundedBuffer(request, maxBytes);
  return new TextDecoder().decode(buf);
}

async function readJsonBody<T = Record<string, unknown>>(
  request: Request,
  maxBytes = MAX_JSON_BYTES,
): Promise<T> {
  const raw = await readBoundedText(request, maxBytes);
  if (!raw.trim()) return {} as T;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, 'Dữ liệu JSON phải là một đối tượng hợp lệ');
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Dữ liệu JSON gửi lên không hợp lệ');
  }
}

function isSameOriginMutation(
  request: Request,
  expectedOrigin: string,
  requireExplicitSignal = false,
): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = request.headers.get('origin');
  if (origin && origin !== expectedOrigin) return false;
  const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  let refererSameOrigin = false;
  if (!origin) {
    const referer = request.headers.get('referer');
    if (referer) {
      try {
        if (new URL(referer).origin !== expectedOrigin) return false;
        refererSameOrigin = true;
      } catch {
        return false;
      }
    }
  }
  if (requireExplicitSignal && Boolean(request.headers.get('cf-ray'))) {
    return origin === expectedOrigin || fetchSite === 'same-origin' || refererSameOrigin;
  }
  return true;
}

function safeDecodePathSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function getClientIp(request: Request): string {
  const raw = request.headers.get('cf-connecting-ip')?.trim() || 'local';
  if (raw.includes(':')) {
    const parts = raw.toLowerCase().split(':');
    if (parts.length >= 4 && !raw.includes('::')) {
      return `${parts.slice(0, 4).join(':')}::/64`;
    }
    const [head] = raw.toLowerCase().split('::');
    const headParts = head ? head.split(':').filter(Boolean) : [];
    if (headParts.length > 0) {
      return `${headParts.slice(0, 4).join(':')}::/64`;
    }
  }
  return raw;
}

function getEdgeCache(): Cache | undefined {
  return typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
}

async function storeInEdgeCache(
  edgeCache: Cache | undefined,
  cacheKey: Request | undefined,
  body: ArrayBuffer | string,
  contentType: string,
  ttlSec: number,
  ctx?: ExecutionContext,
): Promise<void> {
  if (!edgeCache || !cacheKey) return;
  const cacheCopy = new Response(body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': `public, max-age=${ttlSec}`,
    },
  });
  if (ctx) ctx.waitUntil(edgeCache.put(cacheKey, cacheCopy));
  else await edgeCache.put(cacheKey, cacheCopy);
}

function buildEdgeCacheHitResponse(
  cached: Response,
  opts: { cacheControl: string; etag: string; crossOrigin?: boolean },
): Response {
  const headers = new Headers(cached.headers);
  headers.set('Cache-Control', opts.cacheControl);
  headers.set('ETag', opts.etag);
  headers.set('X-Edge-Cache', 'HIT');
  if (opts.crossOrigin) headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(cached.body, {
    status: cached.status,
    statusText: cached.statusText,
    headers,
  });
}

async function enforceTokenRateLimit(db: D1Database, request: Request): Promise<void> {
  const rate = await checkLoginRateLimit(db, `tok:${getClientIp(request)}`);
  if (!rate.allowed) {
    throw new HttpError(
      429,
      `Quá nhiều yêu cầu sai khoá xác thực. Vui lòng thử lại sau ${rate.retryAfterSec} giây.`,
      { 'Retry-After': String(rate.retryAfterSec) },
    );
  }
}

async function recordTokenFailure(db: D1Database, request: Request): Promise<void> {
  await recordLoginFailure(db, `tok:${getClientIp(request)}`);
}

async function resolveQrAccountForRequest(
  request: Request,
  env: Env,
  bankParam: string,
  accParam: string,
  allowDefaultFallback: boolean,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<
  | {
      ok: true;
      bank: NonNullable<ReturnType<typeof findBank>>;
      accountNumber: string;
      accountHolder: string;
      isAdmin: boolean;
      isOwnedAccount: boolean;
    }
  | { ok: false; response: Response }
> {
  const accounts = await listBankAccounts(env.DB);
  const isAdmin = await isAdminAuthenticated(request, env, undefined, waitUntil);

  let resolvedAccNumber = normalizeAccountNumber(accParam);
  let resolvedHolder = '';
  let bank = bankParam ? findBank(bankParam) : undefined;

  if (!resolvedAccNumber) {
    if (!allowDefaultFallback) {
      return { ok: false, response: json({ error: 'Thiếu hoặc sai tham số bank / acc hợp lệ' }, 400) };
    }
    const preferred =
      (bank
        ? accounts.find((a) => (findBank(a.bank_code)?.code || a.bank_code).toUpperCase() === bank!.code)
        : undefined) ||
      accounts.find((a) => a.is_default) ||
      accounts[0];
    if (!preferred) {
      return { ok: false, response: json({ error: 'Chưa cấu hình tài khoản ngân hàng nhận tiền trong shop' }, 400) };
    }
    resolvedAccNumber = normalizeAccountNumber(preferred.account_number);
    resolvedHolder = preferred.account_holder;
    bank = bank || findBank(preferred.bank_code);
  } else if (!bank) {
    if (!allowDefaultFallback) {
      return { ok: false, response: json({ error: 'Thiếu hoặc sai tham số bank / acc hợp lệ' }, 400) };
    }
    const matched = accounts.find((a) => normalizeAccountNumber(a.account_number) === resolvedAccNumber);
    if (matched) {
      bank = findBank(matched.bank_code);
      resolvedHolder = matched.account_holder;
    }
  } else {
    const matched = accounts.find(
      (a) =>
        normalizeAccountNumber(a.account_number) === resolvedAccNumber &&
        (findBank(a.bank_code)?.code || a.bank_code).toUpperCase() === bank!.code,
    );
    if (matched) {
      resolvedHolder = matched.account_holder;
    }
  }

  if (!bank || !/^[A-Za-z0-9]{4,24}$/.test(resolvedAccNumber)) {
    return { ok: false, response: json({ error: 'Thiếu hoặc sai tham số bank / acc hợp lệ' }, 400) };
  }

  // Enforce shop bank_accounts allowlist for public / unauthenticated requests
  const isOwnedShopAccount = accounts.some(
    (a) =>
      normalizeAccountNumber(a.account_number) === resolvedAccNumber &&
      (findBank(a.bank_code)?.code || a.bank_code).toUpperCase() === bank!.code,
  );
  if (!isAdmin && !isOwnedShopAccount) {
    return {
      ok: false,
      response: json({ error: 'Số tài khoản chưa được đăng ký trong cấu hình shop của bạn' }, 403),
    };
  }

  return {
    ok: true,
    bank,
    accountNumber: resolvedAccNumber,
    accountHolder: resolvedHolder,
    isAdmin,
    isOwnedAccount: isOwnedShopAccount,
  };
}
function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

const ADMIN_SESSION_TTL_SEC = 7 * 86400;

interface ResolvedAdminAuth {
  authenticated: boolean;
  accessEmail: string | null;
  authMethod: AdminAuthMethod | null;
  currentSessionId: string | null;
  passwordSource: AdminPasswordSource;
  user: AuthUserProfile | null;
}

function buildSessionCookie(token: string, url: URL, maxAgeSeconds = ADMIN_SESSION_TTL_SEC): string {
  const isSecure = url.protocol === 'https:';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${isSecure ? '; Secure' : ''}`;
}

async function issueTrackedAdminSession(params: {
  request: Request;
  env: Env;
  url: URL;
  sessionSecret: string;
  method: 'password' | 'google' | 'passkey';
  email?: string | null;
  user?: AuthUserProfile | null;
  tokenVersion?: number;
}): Promise<{ jti: string; token: string; cookie: string }> {
  const jti = generateRandomSecret('adm_', 12);
  const email = params.email ? params.email.trim().toLowerCase() : null;
  const uid = params.user?.id && params.user.id > 0 ? params.user.id : undefined;
  const role = params.user?.role || 'owner';
  const token = await signAdminSession(params.sessionSecret, ADMIN_SESSION_TTL_SEC, {
    jti,
    method: params.method,
    ...(email ? { email } : {}),
    ...(uid ? { uid, role, tv: params.tokenVersion ?? 1 } : {}),
  });
  await createAdminSessionRecord(params.env.DB, {
    sessionId: jti,
    rawToken: token,
    authMethod: params.method,
    userEmail: email,
    userId: uid ?? null,
    role,
    ipAddress: getClientIp(params.request),
    userAgent: params.request.headers.get('user-agent') || null,
    ttlSeconds: ADMIN_SESSION_TTL_SEC,
  });
  return {
    jti,
    token,
    cookie: buildSessionCookie(token, params.url, ADMIN_SESSION_TTL_SEC),
  };
}

async function enforceTurnstileIfConfigured(
  env: Env,
  turnstileToken: unknown,
  clientIp: string,
  hostname: string,
): Promise<Response | null> {
  const turnstileSecret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!turnstileSecret) return null;
  const check = await verifyTurnstileToken({
    token: String(turnstileToken || ''),
    remoteIp: clientIp,
    expectedHostname: hostname,
    secretKey: turnstileSecret,
  });
  if (!check.ok) {
    return json({ error: check.error || 'Xác minh Cloudflare Turnstile thất bại' }, 403);
  }
  return null;
}

async function resolveAdminAuth(
  request: Request,
  env: Env,
  secrets?: RuntimeSecrets,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<ResolvedAdminAuth> {
  const url = new URL(request.url);
  const resolved = secrets ?? (await resolveRuntimeSecrets(env.DB, env));
  const unauth: ResolvedAdminAuth = {
    authenticated: false,
    accessEmail: null,
    authMethod: null,
    currentSessionId: null,
    passwordSource: resolved.passwordSource,
    user: null,
  };

  if (env.CF_ACCESS_TEAM_DOMAIN?.trim() && env.CF_ACCESS_AUD?.trim()) {
    const access = await verifyCloudflareAccessJwt(request, env);
    if (access.ok) {
      if (!isSameOriginMutation(request, url.origin)) {
        return unauth;
      }
      if (resolved.adminPasswordGenerated && !resolved.adminPasswordClaimed) {
        const claimPromise = markGeneratedAdminPasswordClaimed(env.DB).catch(() => {});
        if (waitUntil) waitUntil(claimPromise);
        else await claimPromise;
      }
      return {
        authenticated: true,
        accessEmail: access.email || null,
        authMethod: 'cf_access',
        currentSessionId: null,
        passwordSource: resolved.passwordSource,
        user: buildOwnerProfile(access.email || null),
      };
    }
    if (env.REQUIRE_CF_ACCESS === 'true') {
      return unauth;
    }
  }

  const secret = resolved.sessionSecret;
  if (!secret || !resolved.adminPassword) {
    return unauth;
  }

  const validateToken = async (token: string): Promise<ResolvedAdminAuth | null> => {
    const decoded = await verifyAdminSessionDecoded(token, secret);
    if (!decoded.valid) return null;
    if (!decoded.jti) return null;
    const { active, needsTouch } = await validateTrackedAdminSessionWithTouch(env.DB, decoded.jti, token);
    if (!active) return null;
    let userProfile: AuthUserProfile;
    if (decoded.sub === 'user' && decoded.uid) {
      const dbUser = await getUserById(env.DB, decoded.uid);
      if (!dbUser || !dbUser.is_active) return null;
      if (decoded.tv !== dbUser.token_version) return null;
      userProfile = toAuthUserProfile(dbUser);
    } else {
      userProfile = buildOwnerProfile(decoded.email || null);
    }
    if (needsTouch) {
      const touchPromise = touchAdminSession(env.DB, decoded.jti).catch(() => {});
      if (waitUntil) waitUntil(touchPromise);
      else await touchPromise;
    }
    const authMethod: AdminAuthMethod = decoded.method ?? 'password';
    return {
      authenticated: true,
      accessEmail: decoded.email || userProfile.email || null,
      authMethod,
      currentSessionId: decoded.jti || null,
      passwordSource: resolved.passwordSource,
      user: userProfile,
    };
  };

  const authHeader = request.headers.get('authorization') || '';
  if (/^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    const res = await validateToken(bearer);
    if (res) return res;
  }

  const cookieToken = readCookie(request, SESSION_COOKIE);
  if (cookieToken) {
    if (!isSameOriginMutation(request, url.origin, true)) {
      return unauth;
    }
    const res = await validateToken(cookieToken);
    if (res) return res;
  }
  return unauth;
}

async function isAdminAuthenticated(
  request: Request,
  env: Env,
  secrets?: RuntimeSecrets,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<boolean> {
  const auth = await resolveAdminAuth(request, env, secrets, waitUntil);
  return auth.authenticated;
}

function resolveParserOwner(
  _auth: ResolvedAdminAuth,
  url: URL,
  bodyOwner?: unknown,
): string {
  return sanitizeOwnerId(
    typeof bodyOwner === 'string' && bodyOwner.trim()
      ? bodyOwner
      : url.searchParams.get('owner'),
  );
}

function getEdgeCapabilities(env: Env): EdgeCapabilities {
  return {
    ai_bound: Boolean(env.AI),
    realtime_bound: Boolean(env.REALTIME_HUB),
    turnstile_configured: Boolean(env.TURNSTILE_SITE_KEY?.trim() && env.TURNSTILE_SECRET_KEY?.trim()),
    access_configured: Boolean(env.CF_ACCESS_TEAM_DOMAIN?.trim() && env.CF_ACCESS_AUD?.trim()),
    google_tts_configured: Boolean(env.GOOGLE_TTS_API_KEY?.trim()),
    smart_placement: true,
    r2_backup: Boolean(env.BACKUP_BUCKET),
  };
}

async function verifyApiKeyAuth(request: Request, env: Env): Promise<{ ok: boolean; reason?: string }> {
  await enforceTokenRateLimit(env.DB, request);
  const settings = await getSettings(env.DB, env);
  const suppliedKey =
    request.headers.get('x-api-key')?.trim() ||
    request.headers
      .get('authorization')
      ?.replace(/^(?:Bearer|Apikey)\s+/i, '')
      .trim() ||
    '';
  if (suppliedKey && (await timingSafeEqualStr(suppliedKey, settings.ingest_api_key))) {
    return { ok: true };
  }
  await recordTokenFailure(env.DB, request);
  return { ok: false, reason: 'Thiếu hoặc sai API Key (X-Api-Key / Authorization: Bearer)' };
}

async function verifySepayPullAuth(
  request: Request,
  env: Env,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<
  | { ok: true; apiKey?: CachedApiKey; corsOrigin?: string | null }
  | { ok: false; status: number; reason: string; extraHeaders?: Record<string, string>; corsOrigin?: string | null }
> {
  await enforceTokenRateLimit(env.DB, request);
  const extracted = extractOpenApiToken(request, false);
  if (extracted.queryForbidden) {
    await recordTokenFailure(env.DB, request);
    return { ok: false, status: 401, reason: 'Không truyền API Key qua query string' };
  }
  if (!extracted.token.startsWith('ppk_')) {
    await recordTokenFailure(env.DB, request);
    return {
      ok: false,
      status: 401,
      reason: 'Yêu cầu Open API Key (ppk_...) với quyền transactions:read',
    };
  }
  const res = await authenticateOpenApiKey(request, env, {
    requiredScopes: ['transactions:read'],
    waitUntil,
    enforceTokenRateLimit,
    recordTokenFailure,
  });
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      reason: res.body.error,
      extraHeaders: res.headers,
      corsOrigin: res.corsOrigin,
    };
  }
  return { ok: true, apiKey: res.key, corsOrigin: res.corsOrigin };
}

function buildSepayCorsHeaders(corsOrigin?: string | null, extraHeaders?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...extraHeaders };
  if (corsOrigin) {
    out['Access-Control-Allow-Origin'] = corsOrigin;
    out['Access-Control-Expose-Headers'] = 'X-RateLimit-Remaining';
    out['Vary'] = 'Origin';
  }
  return out;
}

function extractStaffTokenFromWsProtocol(headerValue: string | null): string {
  if (!headerValue) return '';
  for (const part of headerValue.split(',')) {
    const trimmed = part.trim();
    if (trimmed.startsWith('staff-token.')) {
      return trimmed.slice('staff-token.'.length).trim();
    }
  }
  return '';
}

async function verifyStaffToken(
  request: Request,
  env: Env,
  recordEmpty = false,
): Promise<{ ok: boolean; allowedBanks: string[]; appTitle: string }> {
  const url = new URL(request.url);
  if (url.searchParams.has('staff_token')) {
    return { ok: false, allowedBanks: [], appTitle: env.APP_TITLE || 'Finmark' };
  }
  const supplied =
    request.headers.get('x-staff-token')?.trim() ||
    request.headers
      .get('authorization')
      ?.replace(/^Bearer\s+/i, '')
      .trim() ||
    extractStaffTokenFromWsProtocol(request.headers.get('sec-websocket-protocol')) ||
    '';
  if (!supplied && !recordEmpty) {
    return { ok: false, allowedBanks: [], appTitle: env.APP_TITLE || 'Finmark' };
  }
  await enforceTokenRateLimit(env.DB, request);
  const settings = await getSettings(env.DB, env);
  if (!supplied || !settings.staff_viewer_enabled || !settings.staff_viewer_token) {
    await recordTokenFailure(env.DB, request);
    return { ok: false, allowedBanks: [], appTitle: env.APP_TITLE || 'Finmark' };
  }
  const ok = await timingSafeEqualStr(supplied, settings.staff_viewer_token);
  if (!ok) {
    await recordTokenFailure(env.DB, request);
  }
  return {
    ok,
    allowedBanks: ok ? settings.staff_allowed_banks : [],
    appTitle: resolveAppTitle(settings, env),
  };
}

function resolveAppTitle(settings: { app_title?: string | null } | null | undefined, env: Env): string {
  return (settings?.app_title || '').trim() || (env.APP_TITLE || '').trim() || 'Finmark';
}

function toSepayTransactionDto(tx: TransactionRecord, allowSensitive = true) {
  return {
    id: String(tx.id),
    bank_brand_name: tx.bank_name,
    account_number: tx.account_number || '',
    transaction_date: formatVietnamSqlDateTime(tx.transaction_date),
    amount_out: tx.transaction_type === 'debit' ? String(Math.round(tx.amount)) : '0',
    amount_in: tx.transaction_type === 'credit' ? String(Math.round(tx.amount)) : '0',
    accumulated:
      allowSensitive && tx.balance_after !== null && tx.balance_after !== undefined
        ? String(Math.round(tx.balance_after))
        : '0',
    transaction_content: tx.description || '',
    reference_number: tx.reference_code || '',
    code: tx.order_id || null,
    sub_account: null,
    bank_account_id: tx.bank_code,
  };
}

async function verifyIngestAuth(
  request: Request,
  rawBody: string,
  env: Env,
): Promise<{ ok: boolean; reason?: string }> {
  await enforceTokenRateLimit(env.DB, request);
  const settings = await getSettings(env.DB, env);

  // 1. Check API Key header (X-Api-Key or Authorization: Bearer/Apikey)
  const suppliedKey =
    request.headers.get('x-api-key')?.trim() ||
    request.headers
      .get('authorization')
      ?.replace(/^(?:Bearer|Apikey)\s+/i, '')
      .trim() ||
    '';

  if (suppliedKey && (await timingSafeEqualStr(suppliedKey, settings.ingest_api_key))) {
    return { ok: true };
  }

  // 2. Check HMAC-SHA256 signature header (X-Webhook-Signature or X-SePay-Signature)
  const sigHeader =
    request.headers.get('x-webhook-signature') ||
    request.headers.get('x-sepay-signature') ||
    request.headers.get('x-signature');
  const tsHeader = request.headers.get('x-sepay-timestamp');

  if (sigHeader) {
    const valid = await verifyWebhookSignature(settings.ingest_hmac_secret, rawBody, sigHeader, tsHeader);
    if (valid) return { ok: true };
    await recordTokenFailure(env.DB, request);
    return { ok: false, reason: 'Chữ ký HMAC không hợp lệ' };
  }

  await recordTokenFailure(env.DB, request);
  return { ok: false, reason: 'Thiếu hoặc sai X-Api-Key / X-Webhook-Signature' };
}

function parseInboundWebhookBody(rawBody: string, contentType: string): Record<string, unknown> | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  const ct = contentType.toLowerCase();
  if (ct.includes('application/x-www-form-urlencoded')) {
    const safeFormRaw = /[ \r\n\t]/.test(rawBody) ? rawBody.replace(/\+(?=\s*\d)/g, '%2B') : rawBody;
    return Object.fromEntries(new URLSearchParams(safeFormRaw).entries());
  }

  if (trimmed.startsWith('{') || ct.includes('application/json')) {
    try {
      const parsed = JSON.parse(rawBody) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      if (typeof parsed === 'string') return { message: parsed };
    } catch {
      // Salvage iOS Shortcuts JSON templates containing raw unescaped newlines inside string values
      if (trimmed.startsWith('{')) {
        try {
          const salvaged = JSON.parse(rawBody.replace(/\r?\n/g, '\\n')) as unknown;
          if (salvaged && typeof salvaged === 'object' && !Array.isArray(salvaged)) {
            return salvaged as Record<string, unknown>;
          }
        } catch {
          return null;
        }
      }
      if (ct.includes('application/json')) return null;
    }
  }

  if (ct.includes('text/plain') || !ct) {
    return parseMacroDroidTextEnvelope(rawBody) || { message: rawBody };
  }

  return parseMacroDroidTextEnvelope(rawBody);
}

async function handleApiRequest(
  request: Request,
  env: Env,
  ctx?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const waitUntil = ctx ? (p: Promise<unknown>) => ctx.waitUntil(p) : undefined;

  // ─── Public Health & Auth Routes ─────────────────────────────────────────
  if (method === 'GET' && path === '/api/health') {
    const secrets = await resolveRuntimeSecrets(env.DB, env);
    const healthSettings = await getSettings(env.DB, env);
    return json({
      ok: true,
      service: 'finmark',
      app_title: resolveAppTitle(healthSettings, env),
      password_configured: Boolean(secrets.adminPassword),
    });
  }

  if (method === 'GET' && path === '/api/auth/me') {
    const secrets = await resolveRuntimeSecrets(env.DB, env);
    const [auth, settings] = await Promise.all([
      resolveAdminAuth(request, env, secrets, waitUntil),
      getSettings(env.DB, env),
    ]);
    const googleClientId = resolveGoogleClientId(settings, env);
    return json({
      authenticated: auth.authenticated,
      access_email: auth.authenticated ? auth.accessEmail : null,
      auth_method: auth.authenticated ? auth.authMethod : null,
      user_email: auth.authenticated ? auth.accessEmail : null,
      user: auth.authenticated ? auth.user : null,
      password_source: auth.authenticated ? auth.passwordSource : null,
      google_auth_enabled: Boolean(settings.google_auth_enabled && googleClientId),
      mfa_totp_enabled: auth.authenticated ? Boolean(settings.mfa_totp_enabled) : false,
      google_client_id: googleClientId || null,
      app_title: resolveAppTitle(settings, env),
      enabled_modules: auth.authenticated ? settings.enabled_modules : [],
      sidebar_layout: auth.authenticated ? settings.sidebar_layout : [],
      password_configured: Boolean(secrets.adminPassword),
      generated_admin_password: null,
      turnstile_site_key: env.TURNSTILE_SITE_KEY?.trim() || null,
      edge_capabilities: auth.authenticated ? getEdgeCapabilities(env) : undefined,
    });
  }

  if (method === 'POST' && path === '/api/auth/claim-bootstrap') {
    const reqOrigin = request.headers.get('origin');
    const reqReferer = request.headers.get('referer');
    let hasStrictSameOrigin = false;
    if (reqOrigin) {
      hasStrictSameOrigin = reqOrigin === url.origin;
    } else if (reqReferer) {
      try {
        hasStrictSameOrigin = new URL(reqReferer).origin === url.origin;
      } catch {
        hasStrictSameOrigin = false;
      }
    }
    if (!hasStrictSameOrigin || !isSameOriginMutation(request, url.origin)) {
      return json({ error: 'Yêu cầu chéo nguồn hoặc thiếu Origin bị từ chối' }, 403);
    }
    const claimRate = await consumeActionRateLimit(env.DB, `claim_bootstrap:${getClientIp(request)}`, 10, 60);
    if (!claimRate.allowed) {
      return json(
        { error: `Quá nhiều yêu cầu. Vui lòng thử lại sau ${claimRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(claimRate.retryAfterSec) },
      );
    }
    const secrets = await resolveRuntimeSecrets(env.DB, env);
    const auth = await resolveAdminAuth(request, env, secrets, waitUntil);
    const body = await readJsonBody<{ password?: string }>(request, 4096).catch(() => ({ password: '' }));
    const passwordOk =
      typeof body.password === 'string' && body.password.length > 0
        ? await verifyAdminPasswordInput(body.password, secrets)
        : false;
    if (!auth.authenticated && !passwordOk) {
      return json({ error: 'Cần xác thực mật khẩu khởi tạo để xác nhận' }, 401);
    }
    if (secrets.adminPasswordGenerated && !secrets.adminPasswordClaimed) {
      await markGeneratedAdminPasswordClaimed(env.DB);
    }
    return json({ ok: true, claimed: true });
  }

  if (method === 'POST' && path === '/api/auth/telegram-miniapp-check') {
    const body = await readJsonBody<{ init_data?: string }>(request, 16 * 1024);
    const initData = String(body.init_data || '').trim();
    if (!initData) {
      return json({ blocked: false, verified: false });
    }
    const settings = await getSettings(env.DB, env);
    const botToken = settings.telegram_bot_token.trim();
    if (!botToken) {
      return json({ blocked: false, verified: false });
    }
    const verified = await verifyTelegramMiniAppInitData(initData, botToken);
    if (!verified) {
      return json({ blocked: false, verified: false });
    }
    if (settings.telegram_miniapp_enabled === false) {
      return json({
        blocked: true,
        verified: true,
        telegram_user_id: verified.userId,
        reason: 'Telegram Mini App hiện đang được quản trị viên tắt.',
      });
    }
    const tgUser = await getTelegramUserByTelegramId(env.DB, verified.userId);
    if (tgUser && (tgUser.is_blocked_web || tgUser.permissions.can_use_miniapp === false)) {
      return json({
        blocked: true,
        verified: true,
        telegram_user_id: verified.userId,
        reason: tgUser.is_blocked_web
          ? 'Tài khoản Telegram của bạn đã bị quản trị viên chặn truy cập Web / Mini App.'
          : 'Quản trị viên đã tắt quyền mở Telegram Mini App cho tài khoản của bạn.',
      });
    }
    return json({ blocked: false, verified: true, telegram_user_id: verified.userId });
  }

  const passkeyOptions = path === '/api/auth/passkeys/login/options';
  const passkeyLogin = path === '/api/auth/passkeys/login/verify';
  if (method === 'POST' && (path === '/api/auth/login' || passkeyOptions || passkeyLogin)) {
    if (!isSameOriginMutation(request, url.origin, true)) {
      return json({ error: 'Yêu cầu đăng nhập chéo nguồn bị từ chối' }, 403);
    }
    const secrets = await resolveRuntimeSecrets(env.DB, env);
    if (!secrets.adminPassword) {
      return json(
        { error: 'Chưa cấu hình ADMIN_PASSWORD trên Worker (chạy wrangler secret put ADMIN_PASSWORD)' },
        503,
      );
    }
    const clientIp = getClientIp(request);
    const rate = await checkLoginRateLimit(env.DB, clientIp);
    if (!rate.allowed) {
      return json(
        { error: `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }

    const body = await readJsonBody<Record<string, unknown>>(request, 16 * 1024);
    const passkeySettings = await getSettings(env.DB, env);
    const passkeyInput = { path, method, origin: url.origin, appTitle: resolveAppTitle(passkeySettings, env), body };
    if (passkeyOptions) {
      await ensureSchema(env.DB);
      const limit = await consumeActionRateLimit(env.DB, `passkey_options:${clientIp}`, 15, 60);
      if (!limit.allowed) return json({ error: 'Vui lòng thử lại sau một phút.' }, 429);
      const [status, data] = await passkeyRequest(env.DB, passkeyInput);
      return json(data, status);
    }
    const turnstileError = await enforceTurnstileIfConfigured(
      env,
      typeof body.turnstile_token === 'string' ? body.turnstile_token : undefined,
      clientIp,
      url.hostname,
    );
    if (turnstileError) return turnstileError;

    const attempt = await consumeLoginAttempt(env.DB, clientIp);
    if (!attempt.allowed) {
      return json(
        { error: `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${attempt.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(attempt.retryAfterSec) },
      );
    }

    if (passkeyLogin) {
      await ensureSchema(env.DB);
      const [status, data] = await passkeyRequest(env.DB, passkeyInput);
      if (status !== 200 || !('verified' in data) || (data as { verified?: boolean }).verified !== true) {
        return json({ error: 'Passkey không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.' }, 401);
      }
    } else {
      const submittedUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
      if (submittedUsername && submittedUsername !== 'owner') {
        const dbUser = await getUserByUsername(env.DB, submittedUsername);
        if (dbUser) {
          if (!dbUser.is_active) {
            return json({ error: 'Tài khoản này đã bị tạm khoá. Vui lòng liên hệ quản trị viên.' }, 403);
          }
          const ok = await verifyPasswordPbkdf2(String(body.password || ''), dbUser.password_hash);
          if (!ok) {
            return json({ error: 'Tên đăng nhập hoặc mật khẩu không chính xác' }, 401);
          }
          if (await isWebUserBlockedByTelegram(env.DB, dbUser.id)) {
            return json(
              { error: 'Tài khoản Web của bạn đang bị chặn từ quản lý người dùng Telegram.' },
              403,
            );
          }
          await clearLoginFailures(env.DB, clientIp);
          await touchUserLastLogin(env.DB, dbUser.id);
          const profile = toAuthUserProfile(dbUser);
          const issued = await issueTrackedAdminSession({
            request,
            env,
            url,
            sessionSecret: secrets.sessionSecret,
            method: 'password',
            email: dbUser.email || null,
            user: profile,
            tokenVersion: dbUser.token_version,
          });
          return json({ ok: true, user: profile }, 200, { 'Set-Cookie': issued.cookie });
        }
        if (submittedUsername !== 'admin') {
          return json({ error: 'Tên đăng nhập hoặc mật khẩu không chính xác' }, 401);
        }
      }
      if (!(await verifyAdminPasswordInput(String(body.password || ''), secrets))) {
        return json({ error: 'Mật khẩu quản trị không chính xác' }, 401);
      }
    }
    await clearLoginFailures(env.DB, clientIp);
    if (secrets.adminPasswordGenerated && !secrets.adminPasswordClaimed) {
      await markGeneratedAdminPasswordClaimed(env.DB);
    }
    if (!passkeyLogin) {
      const mfaConfig = await getMfaConfig(env.DB);
      if (mfaConfig.enabled && mfaConfig.secret) {
        const mfaToken = await signMfaToken(
          { purpose: 'mfa_login', exp: Date.now() + 5 * 60_000, jti: generateRandomSecret('mfa_', 12) },
          secrets.sessionSecret,
        );
        return json({ ok: false, requires_mfa: true, mfa_token: mfaToken }, 200);
      }
    }
    const issued = await issueTrackedAdminSession({
      request,
      env,
      url,
      sessionSecret: secrets.sessionSecret,
      method: passkeyLogin ? 'passkey' : 'password',
    });
    return json({ ok: true }, 200, { 'Set-Cookie': issued.cookie });
  }

  if (method === 'POST' && path === '/api/auth/mfa/verify') {
    if (!isSameOriginMutation(request, url.origin, true)) {
      return json({ error: 'Yêu cầu đăng nhập chéo nguồn bị từ chối' }, 403);
    }
    const secrets = await resolveRuntimeSecrets(env.DB, env);
    const clientIp = getClientIp(request);
    const rate = await consumeLoginAttempt(env.DB, clientIp);
    if (!rate.allowed) {
      return json(
        { error: `Xác thực sai quá nhiều lần. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{ mfa_token?: string; code?: string }>(request, 4096);
    const tokenPayload = await verifyMfaToken(
      String(body.mfa_token || ''),
      'mfa_login',
      secrets.sessionSecret,
    );
    if (!tokenPayload) {
      return json({ error: 'Phiên xác thực 2 lớp đã hết hạn. Vui lòng đăng nhập lại bằng mật khẩu.' }, 401);
    }
    if (tokenPayload.jti) {
      await ensureSchema(env.DB);
      const alreadyUsed = await env.DB
        .prepare("SELECT 1 FROM passkey_challenges WHERE challenge = ? AND purpose = 'mfa_jti' AND expires_at > ?")
        .bind(tokenPayload.jti, Date.now())
        .first();
      if (alreadyUsed) {
        return json({ error: 'Phiên xác thực 2 lớp đã được sử dụng hoặc bị huỷ. Vui lòng đăng nhập lại.' }, 401);
      }
    }
    const mfaConfig = await getMfaConfig(env.DB);
    if (!mfaConfig.enabled || !mfaConfig.secret) {
      return json({ error: 'Xác thực 2 lớp chưa được bật.' }, 400);
    }
    const rawCode = String(body.code || '').trim();
    const totpCheck = await verifyTotpCodeWithStep(mfaConfig.secret, rawCode);
    let matched = totpCheck.valid;
    if (matched && totpCheck.step !== null) {
      const freshStep = await consumeSingleUseGuard(env.DB, `totp:${totpCheck.step}`, 'totp_used', 120_000);
      if (!freshStep) {
        matched = false;
      }
    }
    let usedRecovery = false;
    let recoveryRemaining = mfaConfig.recoveryHashes.length;
    if (!matched) {
      const recovery = await verifyAndConsumeRecoveryCode(rawCode, mfaConfig.recoveryHashes);
      if (recovery.matched && recovery.matchedHash) {
        const freshRecovery = await consumeMfaRecoveryCodeAtomic(
          env.DB,
          recovery.matchedHash,
          recovery.remainingHashes,
        );
        if (freshRecovery) {
          matched = true;
          usedRecovery = true;
          recoveryRemaining = recovery.remainingHashes.length;
        }
      }
    }
    if (!matched) {
      if (tokenPayload.jti) {
        const mfaFailRate = await consumeActionRateLimit(env.DB, `mfa_fail:${tokenPayload.jti}`, 4, 5 * 60);
        if (!mfaFailRate.allowed) {
          await consumeSingleUseGuard(env.DB, tokenPayload.jti, 'mfa_jti', 5 * 60_000);
          return json(
            { error: 'Bạn đã nhập sai mã xác thực 2 lớp quá 5 lần. Phiên xác thực đã bị huỷ, vui lòng đăng nhập lại.' },
            401,
          );
        }
      }
      return json({ error: 'Mã OTP 6 số hoặc mã khôi phục không chính xác hoặc đã được sử dụng.' }, 401);
    }
    if (tokenPayload.jti) {
      const freshToken = await consumeSingleUseGuard(env.DB, tokenPayload.jti, 'mfa_jti', 5 * 60_000);
      if (!freshToken) {
        return json({ error: 'Phiên xác thực 2 lớp đã được sử dụng. Vui lòng đăng nhập lại.' }, 401);
      }
    }
    await clearLoginFailures(env.DB, clientIp);
    const issued = await issueTrackedAdminSession({
      request,
      env,
      url,
      sessionSecret: secrets.sessionSecret,
      method: tokenPayload.method === 'google' ? 'google' : 'password',
      email: tokenPayload.email,
    });
    return json(
      { ok: true, used_recovery_code: usedRecovery, recovery_remaining: recoveryRemaining },
      200,
      { 'Set-Cookie': issued.cookie },
    );
  }

  if (method === 'POST' && path === '/api/auth/google') {
    if (!isSameOriginMutation(request, url.origin, true)) {
      return json({ error: 'Yêu cầu đăng nhập chéo nguồn bị từ chối' }, 403);
    }
    const clientIp = getClientIp(request);
    const rate = await checkLoginRateLimit(env.DB, clientIp);
    if (!rate.allowed) {
      return json(
        { error: `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }

    const body = await readJsonBody<{ credential?: string; turnstile_token?: string }>(request, 16 * 1024);
    const turnstileError = await enforceTurnstileIfConfigured(
      env,
      body.turnstile_token,
      clientIp,
      url.hostname,
    );
    if (turnstileError) return turnstileError;

    const settings = await getSettings(env.DB, env);
    const googleClientId = resolveGoogleClientId(settings, env);
    if (!settings.google_auth_enabled) {
      return json({ error: 'Đăng nhập Google đang tắt trong cài đặt cửa hàng' }, 403);
    }
    if (!googleClientId) {
      return json({ error: 'Chưa cấu hình Google OAuth Client ID' }, 400);
    }

    const verified = await verifyGoogleIdToken({
      idToken: String(body.credential || ''),
      expectedClientId: googleClientId,
    });
    if (!verified.ok || !verified.email) {
      await recordLoginFailure(env.DB, clientIp);
      return json({ error: verified.error || 'Xác thực Google ID token thất bại' }, 401);
    }

    const verifiedEmail = verified.email.trim().toLowerCase();
    const allowedEmails = resolveAllowedAdminEmails(settings, env);
    if (allowedEmails.length === 0 || !allowedEmails.includes(verifiedEmail)) {
      await recordLoginFailure(env.DB, clientIp);
      return json({ error: 'Tài khoản Google này chưa nằm trong danh sách email quản trị được phép' }, 403);
    }

    await clearLoginFailures(env.DB, clientIp);
    const secrets = await resolveRuntimeSecrets(env.DB, env);
    if (secrets.adminPasswordGenerated && !secrets.adminPasswordClaimed) {
      await markGeneratedAdminPasswordClaimed(env.DB);
    }
    const mfaConfig = await getMfaConfig(env.DB);
    if (mfaConfig.enabled && mfaConfig.secret) {
      const mfaToken = await signMfaToken(
        {
          purpose: 'mfa_login',
          exp: Date.now() + 5 * 60_000,
          method: 'google',
          email: verifiedEmail,
          jti: generateRandomSecret('mfa_', 12),
        },
        secrets.sessionSecret,
      );
      return json({ ok: false, requires_mfa: true, mfa_token: mfaToken, email: verifiedEmail }, 200);
    }
    const issued = await issueTrackedAdminSession({
      request,
      env,
      url,
      sessionSecret: secrets.sessionSecret,
      method: 'google',
      email: verifiedEmail,
    });
    return json({ ok: true, email: verifiedEmail }, 200, { 'Set-Cookie': issued.cookie });
  }

  if (method === 'POST' && path === '/api/auth/logout') {
    if (!isSameOriginMutation(request, url.origin, true)) {
      return json({ error: 'Yêu cầu đăng xuất chéo nguồn bị từ chối' }, 403);
    }
    const cookieToken = readCookie(request, SESSION_COOKIE);
    if (cookieToken) {
      const secrets = await resolveRuntimeSecrets(env.DB, env);
      const decoded = await verifyAdminSessionDecoded(cookieToken, secrets.sessionSecret);
      if (decoded.valid && decoded.jti) {
        await revokeAdminSessionBySessionId(env.DB, decoded.jti);
        await deletePushSubscriptionsForSessions(env.DB, [decoded.jti]);
        await revokeAdminRealtimeSockets(env, { onlySessionIds: [decoded.jti] });
      }
    }
    return json({ ok: true }, 200, {
      'Set-Cookie': buildSessionCookie('', url, 0),
    });
  }

  // ─── Telegram Bot Interactive Webhook ───────────────────────────────────
  if (method === 'POST' && path === '/api/telegram/webhook') {
    await ensureSchema(env.DB);
    const settings = await getSettings(env.DB, env);
    const expectedSecret = (settings.telegram_webhook_secret || '').trim();
    const suppliedSecret = (request.headers.get('x-telegram-bot-api-secret-token') || '').trim();
    if (!expectedSecret || !suppliedSecret || !(await timingSafeEqualStr(suppliedSecret, expectedSecret))) {
      return json({ error: 'Unauthorized Telegram webhook' }, 401);
    }
    const rawBody = await readBoundedText(request, MAX_JSON_BYTES);
    let update: Record<string, unknown>;
    try {
      update = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return json({ error: 'Invalid JSON' }, 400);
    }
    const runTelegramUpdate = handleTelegramWebhookUpdate(env, update, url.origin).catch((err: unknown) => {
      console.error('[finmark] Telegram webhook handler error:', err);
    });
    if (waitUntil) {
      waitUntil(runTelegramUpdate);
    } else {
      await runTelegramUpdate;
    }
    return json({ ok: true });
  }

  // ─── Inbound Gateways (Email HTTP & Webhook HTTP) ────────────────────────
  if (method === 'POST' && path === '/api/ingest/webhook') {
    const rawBody = await readBoundedText(request, MAX_JSON_BYTES);
    const auth = await verifyIngestAuth(request, rawBody, env);
    if (!auth.ok) return json({ error: auth.reason || 'Unauthorized' }, 401);

    const contentType = request.headers.get('content-type') || '';
    const parsedBody = contentType.split(';', 1)[0].trim().toLowerCase() === 'multipart/form-data'
      ? await parseShortcutForm(rawBody, contentType)
      : parseInboundWebhookBody(rawBody, contentType);
    if (!parsedBody) {
      return json({ error: 'Payload không phải JSON hoặc văn bản thông báo hợp lệ' }, 400);
    }

    const outcome = await ingestWebhookJson({
      db: env.DB,
      env,
      rawBody,
      body: parsedBody,
      waitUntil,
    });
    return json({ success: true, ...outcome });
  }

  if (method === 'POST' && path === '/api/ingest/email') {
    const contentType = (request.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const rawBody = await readBoundedText(request, MAX_EMAIL_BYTES);
      const auth = await verifyIngestAuth(request, rawBody, env);
      if (!auth.ok) return json({ error: auth.reason || 'Unauthorized' }, 401);
      let body: Record<string, string>;
      try {
        const parsed = JSON.parse(rawBody) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return json({ error: 'Payload JSON email không hợp lệ' }, 400);
        }
        body = parsed as Record<string, string>;
      } catch {
        return json({ error: 'Payload JSON email không hợp lệ' }, 400);
      }
      const outcome = await ingestJsonEmail({ db: env.DB, env, body, waitUntil });
      return json({ success: true, ...outcome });
    } else {
      const rawBuffer = await readBoundedBuffer(request, MAX_EMAIL_BYTES);
      const rawText = new TextDecoder().decode(rawBuffer);
      const auth = await verifyIngestAuth(request, rawText, env);
      if (!auth.ok) return json({ error: auth.reason || 'Unauthorized' }, 401);
      const outcome = await ingestRawMimeEmail({ db: env.DB, env, rawBuffer, waitUntil });
      return json({ success: true, ...outcome });
    }
  }

  if (method === 'POST' && path === '/api/ingest/universal') {
    const rawBody = await readBoundedText(request, MAX_JSON_BYTES);
    const auth = await verifyIngestAuth(request, rawBody, env);
    if (!auth.ok) return json({ error: auth.reason || 'Unauthorized' }, 401);

    const contentType = (request.headers.get('content-type') || '').toLowerCase();
    let payload: unknown = rawBody;
    if (contentType.includes('application/json') || rawBody.trimStart().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawBody) as unknown;
        if (parsed && !Array.isArray(parsed)) {
          payload = parsed;
        } else {
          payload = parseInboundWebhookBody(rawBody, contentType) ?? rawBody;
        }
      } catch {
        payload = parseInboundWebhookBody(rawBody, contentType) ?? rawBody;
      }
    }

    const outcome = await ingestUniversalPayload({
      db: env.DB,
      env,
      rawBody,
      payload,
      source: url.searchParams.get('source'),
      sender: url.searchParams.get('sender'),
      ownerId: url.searchParams.get('owner'),
      waitUntil,
    });
    return json({ success: true, ...outcome });
  }

  // ─── Public Payment Link Checkout & Dynamic QR Image ────────────────────
  const publicPayWsMatch = path.match(/^\/api\/public\/pay\/([a-zA-Z0-9_-]{4,32})\/ws$/);
  if (method === 'GET' && publicPayWsMatch) {
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return json({ error: 'Expected Upgrade: websocket' }, 426);
    }
    const originHeader = request.headers.get('origin');
    if (originHeader && originHeader !== url.origin) {
      return json({ error: 'Kết nối WebSocket chéo nguồn bị từ chối' }, 403);
    }
    const cleanSlug = publicPayWsMatch[1].trim().toLowerCase();
    await ensureSchema(env.DB);
    const wsRate = await consumeActionRateLimit(env.DB, `pub_ws:${getClientIp(request)}`, 20, 60);
    if (!wsRate.allowed) {
      return json(
        { error: `Quá nhiều kết nối realtime. Vui lòng thử lại sau ${wsRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(wsRate.retryAfterSec) },
      );
    }
    const exists = await env.DB
      .prepare('SELECT slug FROM payment_links WHERE slug = ? LIMIT 1')
      .bind(cleanSlug)
      .first<{ slug: string }>();
    if (!exists) {
      return json({ error: 'Không tìm thấy liên kết thanh toán' }, 404);
    }
    if (!env.REALTIME_HUB) {
      return json({ error: 'Chưa gắn Durable Object REALTIME_HUB trong cấu hình Worker' }, 503);
    }
    const stub = env.REALTIME_HUB.getByName('default');
    const hubUrl = new URL(request.url);
    hubUrl.searchParams.set('role', 'checkout');
    hubUrl.searchParams.set('slug', cleanSlug);
    return stub.fetch(new Request(hubUrl.toString(), request));
  }

  const publicPayMatch = path.match(/^\/api\/public\/pay\/([a-zA-Z0-9_-]{4,32})$/);
  if (method === 'GET' && publicPayMatch) {
    const settings = await getSettings(env.DB, env);
    const checkout = await getPublicPaymentLinkBySlug(
      env.DB,
      publicPayMatch[1],
      settings.shop_name.trim() || resolveAppTitle(settings, env),
      settings,
    );
    if (!checkout) return json({ error: 'Không tìm thấy liên kết thanh toán' }, 404);
    return json({ data: checkout });
  }

  if (method === 'GET' && path === '/api/public/legal') {
    const settings = await getSettings(env.DB, env);
    const legalInfo: PublicLegalInfo = {
      app_title: settings.shop_name.trim() || resolveAppTitle(settings, env),
      shop_name: settings.shop_name.trim(),
      shop_tax_id: settings.shop_tax_id.trim(),
      shop_address: settings.shop_address.trim(),
      shop_phone: settings.shop_phone.trim(),
      shop_email: settings.shop_email.trim(),
      shop_refund_policy: settings.shop_refund_policy.trim(),
      checkout_tax_note: settings.checkout_tax_note.trim(),
      policy_version: '1.0',
      features: {
        ai_enabled: Boolean(settings.ai_fallback_enabled || env.AI),
        ai_custom_provider:
          settings.ai_provider === 'openai_compatible' && Boolean(settings.ai_custom_base_url.trim()),
        telegram_enabled: Boolean(
          settings.telegram_enabled && settings.telegram_bot_token.trim() && settings.telegram_chat_id.trim(),
        ),
        google_auth_enabled: Boolean(settings.google_auth_enabled && settings.google_client_id.trim()),
        mcp_enabled: Boolean(settings.mcp_enabled),
        turnstile_enabled: Boolean(env.TURNSTILE_SITE_KEY?.trim() && env.TURNSTILE_SECRET_KEY?.trim()),
      },
    };
    return json({ data: legalInfo });
  }

  if (method === 'GET' && path === '/api/banks') {
    const etag = `"banks-v1-${VIETQR_BANKS.length}-${BANK_APP_DEEPLINKS.length}"`;
    const headers = {
      ETag: etag,
      'Cache-Control': 'public, max-age=86400',
    };
    if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
      return new Response(null, { status: 304, headers: { ...headers, ...SECURITY_HEADERS } });
    }
    return json(
      {
        banks: VIETQR_BANKS,
        deeplinks: BANK_APP_DEEPLINKS,
        total_banks: VIETQR_BANKS.length,
        total_deeplinks: BANK_APP_DEEPLINKS.length,
      },
      200,
      headers,
    );
  }

  if (method === 'GET' && (path === '/img' || path === '/qr.png' || path === '/api/qr.png')) {
    const bankParam = (url.searchParams.get('bank') || '').trim();
    const accParam = (url.searchParams.get('acc') || url.searchParams.get('account') || '').trim();
    const amountRaw = Number(url.searchParams.get('amount') || 0);
    const normalizedAmount = Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw) : undefined;
    const desParam = (url.searchParams.get('des') || url.searchParams.get('addInfo') || '').trim().slice(0, 80);
    const templateRaw = (url.searchParams.get('template') || 'sepay').trim().toLowerCase();
    const template: QrStudioTemplate =
      templateRaw === 'standee' ||
      templateRaw === 'compact' ||
      templateRaw === 'qronly' ||
      templateRaw === 'halftone'
        ? templateRaw
        : 'sepay';
    const badgeParam = (url.searchParams.get('badge') || '').trim().slice(0, 12);
    const ditherParam = (url.searchParams.get('dither') || '').trim();
    const contrastParam = url.searchParams.has('contrast')
      ? Number(url.searchParams.get('contrast'))
      : undefined;
    const brightnessParam = url.searchParams.has('brightness')
      ? Number(url.searchParams.get('brightness'))
      : undefined;
    const colorModeParam = (url.searchParams.get('colormode') || url.searchParams.get('colorMode') || '').trim();
    const fgParam = (url.searchParams.get('fg') || '').trim();
    const bgParam = (url.searchParams.get('bg') || '').trim();
    const presetIdParam = (url.searchParams.get('preset') || '').trim();

    const resolved = await resolveQrAccountForRequest(request, env, bankParam, accParam, true, waitUntil);
    if (!resolved.ok) return resolved.response;
    const { bank, accountNumber: resolvedAccNumber, accountHolder: resolvedHolder, isAdmin, isOwnedAccount } = resolved;

    const settings = await getSettings(env.DB, env);
    const preset = presetIdParam
      ? settings.halftone_presets.find((p) => p.preset_id === presetIdParam) || null
      : null;
    const shopName = settings.shop_name.trim() || resolveAppTitle(settings, env);

    const payload = generateVietQRPayload({
      bin: bank.bin,
      accountNumber: resolvedAccNumber,
      amount: normalizedAmount,
      addInfo: desParam || undefined,
    });

    const normalizedContrast = contrastParam !== undefined && Number.isFinite(contrastParam) ? contrastParam : undefined;
    const normalizedBrightness =
      brightnessParam !== undefined && Number.isFinite(brightnessParam) ? brightnessParam : undefined;
    const etagHash = await sha256Hex(
      JSON.stringify([
        'png-v1',
        payload,
        template,
        bank.code,
        bank.shortName,
        resolvedAccNumber,
        resolvedHolder,
        normalizedAmount ?? 0,
        desParam,
        shopName,
        badgeParam,
        ditherParam,
        normalizedContrast ?? null,
        normalizedBrightness ?? null,
        colorModeParam,
        fgParam,
        bgParam,
        preset
          ? [
              preset.preset_id,
              preset.created_at,
              preset.grid_w,
              preset.dither,
              preset.contrast,
              preset.brightness,
              preset.color_mode,
              preset.fg,
              preset.bg,
              preset.bits_pack,
              preset.rgb_pack ?? null,
            ]
          : null,
      ]),
    );
    const etag = `"${etagHash.slice(0, 32)}"`;
    const cacheControl = isAdmin ? 'private, max-age=300' : 'public, max-age=3600';

    if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': cacheControl,
          'Cross-Origin-Resource-Policy': 'cross-origin',
          ...SECURITY_HEADERS,
        },
      });
    }

    const edgeCache = isOwnedAccount ? getEdgeCache() : undefined;
    const cacheKey = edgeCache
      ? new Request(`https://qr-cache.finmark.local/png/v1/${encodeURIComponent(etagHash)}`)
      : undefined;
    if (edgeCache && cacheKey) {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        return buildEdgeCacheHitResponse(cached, { cacheControl, etag, crossOrigin: true });
      }
    }

    const pngBytes = renderVietQrPng({
      payload,
      template,
      bankCode: bank.code,
      bankShortName: bank.shortName,
      accountNumber: resolvedAccNumber,
      accountHolder: resolvedHolder,
      amount: normalizedAmount,
      addInfo: desParam || undefined,
      shopName,
      badge: badgeParam || undefined,
      dither: ditherParam || undefined,
      contrast: normalizedContrast,
      brightness: normalizedBrightness,
      colorMode: colorModeParam || undefined,
      fgColor: fgParam || undefined,
      bgColor: bgParam || undefined,
      preset,
    });

    const pngBody = pngBytes.buffer.slice(pngBytes.byteOffset, pngBytes.byteOffset + pngBytes.byteLength) as ArrayBuffer;
    await storeInEdgeCache(edgeCache, cacheKey, pngBody.slice(0), 'image/png', 86400, ctx);
    return new Response(pngBody, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        ETag: etag,
        'Cache-Control': cacheControl,
        'X-Edge-Cache': edgeCache ? 'MISS' : 'BYPASS',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (method === 'GET' && path === '/api/qr/img') {
    const bankParam = (url.searchParams.get('bank') || '').trim();
    const accParam = (url.searchParams.get('acc') || url.searchParams.get('account') || '').trim();
    const amountRaw = Number(url.searchParams.get('amount') || 0);
    const normalizedAmount = Number.isFinite(amountRaw) && amountRaw > 0 ? Math.round(amountRaw) : undefined;
    const desParam = (url.searchParams.get('des') || url.searchParams.get('addInfo') || '').trim().slice(0, 80);
    const resolved = await resolveQrAccountForRequest(request, env, bankParam, accParam, false, waitUntil);
    if (!resolved.ok) return resolved.response;
    const { bank, accountNumber: resolvedAccNumber, isAdmin, isOwnedAccount } = resolved;

    const payload = generateVietQRPayload({
      bin: bank.bin,
      accountNumber: resolvedAccNumber,
      amount: normalizedAmount,
      addInfo: desParam || undefined,
    });

    const etagHash = await sha256Hex(JSON.stringify(['svg-v1', payload]));
    const etag = `"${etagHash.slice(0, 32)}"`;
    const cacheControl = isAdmin ? 'private, max-age=300' : 'public, max-age=86400';

    if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          'Cache-Control': cacheControl,
          'Cross-Origin-Resource-Policy': 'cross-origin',
          ...SECURITY_HEADERS,
        },
      });
    }

    const edgeCache = isOwnedAccount ? getEdgeCache() : undefined;
    const cacheKey = edgeCache
      ? new Request(`https://qr-cache.finmark.local/svg/v1/${encodeURIComponent(etagHash)}`)
      : undefined;
    if (edgeCache && cacheKey) {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        return buildEdgeCacheHitResponse(cached, { cacheControl, etag, crossOrigin: true });
      }
    }

    const svg = await QRCode.toString(payload, {
      type: 'svg',
      margin: 1,
      width: 320,
      color: { dark: '#0b1426', light: '#ffffff' },
    });
    await storeInEdgeCache(edgeCache, cacheKey, svg, 'image/svg+xml; charset=utf-8', 86400, ctx);
    return new Response(svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        ETag: etag,
        'Cache-Control': cacheControl,
        'X-Edge-Cache': edgeCache ? 'MISS' : 'BYPASS',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        ...SECURITY_HEADERS,
      },
    });
  }

  // ─── Open API v1 & WebSocket Hibernation Stream (/api/v1/*) ─────────────
  if (path.startsWith('/api/v1/')) {
    const v1Settings = await getSettings(env.DB, env);
    let appTitle = resolveAppTitle(v1Settings, env);
    if (method === 'GET' && path === '/api/v1/openapi.json') {
      appTitle = v1Settings.shop_name.trim() || appTitle;
    }
    return handleOpenApiV1Request(request, env, {
      securityHeaders: SECURITY_HEADERS,
      appTitle,
      waitUntil,
      enforceTokenRateLimit,
      recordTokenFailure,
    });
  }

  // ─── SePay-Compatible Pull API (/api/sepay/* & /userapi/*) ───────────────
  if (method === 'OPTIONS' && (path.startsWith('/api/sepay/') || path.startsWith('/userapi/'))) {
    const reqOrigin = request.headers.get('origin')?.trim() || '*';
    return new Response(null, {
      status: 204,
      headers: {
        ...SECURITY_HEADERS,
        'Access-Control-Allow-Origin': reqOrigin,
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, X-Api-Key, Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      },
    });
  }

  if (
    method === 'GET' &&
    (path === '/api/sepay/transactions/list' ||
      path === '/userapi/transactions/list' ||
      path === '/userapi/v2/transactions')
  ) {
    const auth = await verifySepayPullAuth(request, env, waitUntil);
    if (!auth.ok) {
      return json(
        { status: auth.status, error: auth.reason },
        auth.status,
        buildSepayCorsHeaders(auth.corsOrigin, auth.extraHeaders),
      );
    }
    const sinceIdRaw = url.searchParams.get('since_id');
    const amtInRaw = url.searchParams.get('amount_in');
    const amtOutRaw = url.searchParams.get('amount_out');
    const reqLimit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)));
    const fetchLimit = auth.apiKey ? Math.min(200, Math.max(reqLimit, reqLimit * 4)) : reqLimit;
    const rawList = await listSepayApiTransactions(env.DB, {
      account_number: url.searchParams.get('account_number') || undefined,
      transaction_date_min: url.searchParams.get('transaction_date_min') || undefined,
      transaction_date_max: url.searchParams.get('transaction_date_max') || undefined,
      since_id: sinceIdRaw ? Number(sinceIdRaw) : undefined,
      limit: fetchLimit,
      reference_number: url.searchParams.get('reference_number') || undefined,
      amount_in: amtInRaw ? Number(amtInRaw) : undefined,
      amount_out: amtOutRaw ? Number(amtOutRaw) : undefined,
    });
    const list = auth.apiKey
      ? rawList.filter((tx) => isTxVisibleToKey(tx, auth.apiKey!)).slice(0, reqLimit)
      : rawList;
    const allowSensitive = auth.apiKey ? auth.apiKey.allow_sensitive : true;
    return json(
      {
        status: 200,
        error: null,
        messages: { success: true },
        transactions: list.map((tx) => toSepayTransactionDto(tx, allowSensitive)),
      },
      200,
      buildSepayCorsHeaders(auth.corsOrigin),
    );
  }

  const sepayDetailMatch = path.match(/^\/(?:api\/sepay|userapi)\/transactions\/details\/(\d+)$/);
  if (method === 'GET' && sepayDetailMatch) {
    const auth = await verifySepayPullAuth(request, env, waitUntil);
    if (!auth.ok) {
      return json(
        { status: auth.status, error: auth.reason },
        auth.status,
        buildSepayCorsHeaders(auth.corsOrigin, auth.extraHeaders),
      );
    }
    const tx = await getTransactionDetail(env.DB, Number(sepayDetailMatch[1]));
    if (!tx || (auth.apiKey && !isTxVisibleToKey(tx, auth.apiKey))) {
      return json(
        { status: 404, error: 'Transaction not found' },
        404,
        buildSepayCorsHeaders(auth.corsOrigin),
      );
    }
    return json(
      {
        status: 200,
        error: null,
        messages: { success: true },
        transaction: toSepayTransactionDto(tx, auth.apiKey ? auth.apiKey.allow_sensitive : true),
      },
      200,
      buildSepayCorsHeaders(auth.corsOrigin),
    );
  }

  if (
    method === 'GET' &&
    (path === '/api/sepay/bankaccounts/list' || path === '/userapi/bankaccounts/list')
  ) {
    const auth = await verifySepayPullAuth(request, env, waitUntil);
    if (!auth.ok) {
      return json(
        { status: auth.status, error: auth.reason },
        auth.status,
        buildSepayCorsHeaders(auth.corsOrigin, auth.extraHeaders),
      );
    }
    const allAccounts = await listBankAccounts(env.DB);
    const accounts =
      auth.apiKey && auth.apiKey.allowed_banks.length > 0
        ? allAccounts.filter((a) => auth.apiKey!.allowed_banks.includes(a.bank_code.trim().toUpperCase()))
        : allAccounts;
    return json(
      {
        status: 200,
        error: null,
        messages: { success: true },
        bankaccounts: accounts.map((a) => ({
          id: String(a.id),
          bank_short_name: a.bank_name,
          bank_code: a.bank_code,
          account_number: a.account_number,
          account_holder_name: a.account_holder,
          active: '1',
        })),
      },
      200,
      buildSepayCorsHeaders(auth.corsOrigin),
    );
  }

  // ─── Staff / Cashier Read-Only Feed (Hides balance_after & debits) ───────
  if (method === 'GET' && path === '/api/staff/feed') {
    const staff = await verifyStaffToken(request, env, true);
    if (!staff.ok) {
      return json({ error: 'Liên kết thu ngân đã bị tắt hoặc mã truy cập không đúng' }, 401);
    }
    const [allAccounts, transactions] = await Promise.all([
      listBankAccounts(env.DB),
      listStaffCreditTransactions(env.DB, staff.allowedBanks, 40),
    ]);
    const filteredAccounts =
      staff.allowedBanks.length > 0
        ? allAccounts.filter((a) => staff.allowedBanks.includes(a.bank_code.toUpperCase()))
        : allAccounts;
    return json({
      data: {
        app_title: staff.appTitle,
        allowed_banks: staff.allowedBanks,
        bank_accounts: filteredAccounts,
        transactions,
      },
    });
  }

  // ─── Realtime WebSocket & Google TTS (Admin OR valid Staff Token) ────────
  if (method === 'GET' && path === '/api/realtime/ws') {
    const adminAuth = await resolveAdminAuth(request, env, undefined, waitUntil);
    const staff = adminAuth.authenticated
      ? { ok: false, allowedBanks: [] as string[] }
      : await verifyStaffToken(request, env);
    if (!adminAuth.authenticated && !staff.ok) {
      return json({ error: 'Phiên đăng nhập hết hạn hoặc chưa xác thực' }, 401);
    }
    const originHeader = request.headers.get('origin');
    if (originHeader && originHeader !== url.origin) {
      return json({ error: 'Kết nối WebSocket chéo nguồn bị từ chối' }, 403);
    }
    if (!env.REALTIME_HUB) {
      return json({ error: 'Chưa gắn Durable Object REALTIME_HUB trong cấu hình Worker' }, 503);
    }
    const stub = env.REALTIME_HUB.getByName('default');
    const hubUrl = new URL(request.url);
    hubUrl.searchParams.delete('role');
    hubUrl.searchParams.delete('banks');
    hubUrl.searchParams.delete('sid');
    if (!adminAuth.authenticated && staff.ok) {
      hubUrl.searchParams.set('role', 'staff');
      hubUrl.searchParams.set('banks', staff.allowedBanks.join(','));
    } else {
      const u = adminAuth.user;
      if (
        u &&
        !u.is_owner &&
        (u.allowed_banks.length > 0 ||
          !hasPermission(u, 'transactions.view') ||
          !hasPermission(u, 'balance.view'))
      ) {
        return json({ error: 'Luồng realtime quản trị không khả dụng cho tài khoản bị giới hạn quyền' }, 403);
      }
      hubUrl.searchParams.set('role', 'admin');
      if (adminAuth.currentSessionId) {
        hubUrl.searchParams.set('sid', adminAuth.currentSessionId);
      }
    }
    return stub.fetch(new Request(hubUrl.toString(), request));
  }

  const publicCalPathMatch = path.match(/^\/calendar\/([a-zA-Z0-9_-]{8,128})\.ics$/);
  if ((method === 'GET' || method === 'HEAD') && (publicCalPathMatch || path === '/api/events/calendar.ics')) {
    const suppliedToken = publicCalPathMatch
      ? publicCalPathMatch[1].trim()
      : (url.searchParams.get('token') || '').trim();
    if (suppliedToken) {
      const settings = await getSettings(env.DB, env);
      const expectedToken = (settings.events_ical_token || '').trim();
      if (!expectedToken || !(await timingSafeEqualStr(suppliedToken, expectedToken))) {
        return json({ error: 'Token đồng bộ lịch không hợp lệ hoặc đã được làm mới' }, 401);
      }
      const ics = method === 'HEAD' ? '' : await exportEventsIcs(env.DB, env);
      return new Response(method === 'HEAD' ? null : ics, {
        status: 200,
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'inline; filename="finmark-lich-su-kien.ics"',
          'Cache-Control': 'public, max-age=900',
          'Access-Control-Allow-Origin': '*',
          'X-Content-Type-Options': 'nosniff',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      });
    }
    if (publicCalPathMatch) {
      return json({ error: 'Token đồng bộ lịch không hợp lệ' }, 401);
    }
  }

  if (method === 'GET' && path === '/api/tts') {
    const isAdmin = await isAdminAuthenticated(request, env, undefined, waitUntil);
    const staff = isAdmin ? { ok: false } : await verifyStaffToken(request, env);
    if (!isAdmin && !staff.ok) {
      return json({ error: 'Phiên đăng nhập hết hạn hoặc chưa xác thực' }, 401);
    }
    const rawText = (url.searchParams.get('text') || '').trim();
    const voice = (url.searchParams.get('voice') || 'google-vi').trim();
    if (!rawText || rawText.length > 800) {
      return json({ error: 'Nội dung TTS phải dài từ 1 đến 800 ký tự' }, 400);
    }

    const ttsHash = await sha256Hex(
      JSON.stringify(['tts-v2', voice, Boolean(env.GOOGLE_TTS_API_KEY), rawText]),
    );
    const etag = `"${ttsHash.slice(0, 32)}"`;
    const cacheControl = 'private, max-age=86400';
    if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
      return new Response(null, {
        status: 304,
        headers: { ETag: etag, 'Cache-Control': cacheControl, ...SECURITY_HEADERS },
      });
    }

    const edgeCache = getEdgeCache();
    const cacheKey = edgeCache
      ? new Request(`https://tts-cache.finmark.local/v2/${encodeURIComponent(ttsHash)}`)
      : undefined;
    if (edgeCache && cacheKey) {
      const cached = await edgeCache.match(cacheKey);
      if (cached) {
        return buildEdgeCacheHitResponse(cached, { cacheControl, etag });
      }
    }

    try {
      const audioBytes = await synthesizeVietnameseSpeech({
        text: rawText,
        voice,
        googleApiKey: env.GOOGLE_TTS_API_KEY,
      });
      const bodyBuffer = audioBytes.buffer.slice(
        audioBytes.byteOffset,
        audioBytes.byteOffset + audioBytes.byteLength,
      ) as ArrayBuffer;
      await storeInEdgeCache(edgeCache, cacheKey, bodyBuffer.slice(0), 'audio/mpeg', 604800, ctx);
      return new Response(bodyBuffer, {
        status: 200,
        headers: {
          'Content-Type': 'audio/mpeg',
          ETag: etag,
          'Cache-Control': cacheControl,
          'X-Edge-Cache': edgeCache ? 'MISS' : 'BYPASS',
          ...SECURITY_HEADERS,
        },
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Không thể tạo giọng đọc tiếng Việt' },
        502,
      );
    }
  }

  // Static generic MCP App HTML widget shell for isolated sandboxed iframe preview
  if (method === 'GET' && path === '/api/mcp/widget-preview') {
    const uri = (url.searchParams.get('uri') || '').trim();
    const allowed = (Object.values(MCP_WIDGET_URIS) as string[]).includes(uri);
    const html = allowed ? getMcpWidgetHtml(uri) : null;
    if (!html) {
      return json({ error: 'Không tìm thấy widget MCP' }, 404);
    }
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'",
      },
    });
  }

  // ─── Web Push (VAPID P-256 + RFC 8291) for Admin & Staff ─────────────────
  if (
    (method === 'GET' && path === '/api/push/vapid-public-key') ||
    (method === 'POST' && (path === '/api/push/subscribe' || path === '/api/push/unsubscribe'))
  ) {
    const adminAuth = await resolveAdminAuth(request, env, undefined, waitUntil);
    let actorRole: 'admin' | 'staff' | null = null;
    let actorSessionId: string | null = null;
    if (adminAuth.authenticated) {
      if (method === 'POST' && !isSameOriginMutation(request, url.origin)) {
        return json({ error: 'Yêu cầu chéo nguồn bị từ chối' }, 403);
      }
      actorRole = 'admin';
      actorSessionId = adminAuth.currentSessionId;
    } else {
      const staff = await verifyStaffToken(request, env);
      if (staff.ok) {
        actorRole = 'staff';
      }
    }
    if (!actorRole) {
      return json({ error: 'Phiên đăng nhập hết hạn hoặc chưa xác thực' }, 401);
    }

    if (method === 'GET' && path === '/api/push/vapid-public-key') {
      const keys = await getOrCreateVapidKeys(env.DB);
      return json({ data: { public_key: keys.publicKey } });
    }

    const body = await readJsonBody<{
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    }>(request, 16 * 1024);

    if (path === '/api/push/subscribe') {
      const subRate = await consumeActionRateLimit(env.DB, `push_sub:${actorRole}:${getClientIp(request)}`, 15, 60);
      if (!subRate.allowed) {
        return json(
          { error: `Thao tác đăng ký Web Push quá nhanh. Thử lại sau ${subRate.retryAfterSec} giây.` },
          429,
          { 'Retry-After': String(subRate.retryAfterSec) },
        );
      }
      try {
        const subscription = validatePushSubscriptionInput(
          body,
          env.ALLOW_LOCAL_WEBHOOKS === 'true',
        );
        await upsertPushSubscription(env.DB, {
          subscription,
          role: actorRole,
          sessionId: actorSessionId,
          userAgent: request.headers.get('user-agent'),
        });
        return json({ ok: true });
      } catch (err) {
        return json(
          { error: err instanceof Error ? err.message : 'Thông tin đăng ký Web Push không hợp lệ' },
          400,
        );
      }
    }

    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    const removed = await removePushSubscriptionByEndpoint(env.DB, endpoint, actorRole);
    return json({ ok: true, removed });
  }

const MAX_VISION_JSON_BYTES = Math.floor(2.2 * 1024 * 1024);

async function handleVisionVerifyReceipt(params: {
  request: Request;
  env: Env;
  settings: Awaited<ReturnType<typeof getSettings>>;
  allowedBanks?: string[];
}): Promise<Response> {
  const body = await readJsonBody<{
    image_data_url?: string;
    expected_order_code?: string;
    expected_amount?: number;
  }>(params.request, MAX_VISION_JSON_BYTES);
  try {
    const result = await verifyTransferReceiptImage({
      db: params.env.DB,
      ai: params.env.AI,
      settings: params.settings,
      allowLocal: params.env.ALLOW_LOCAL_WEBHOOKS === 'true',
      imageDataUrl: body.image_data_url,
      expectedOrderCode: typeof body.expected_order_code === 'string' ? body.expected_order_code : undefined,
      expectedAmount: typeof body.expected_amount === 'number' ? body.expected_amount : undefined,
      allowedBanks: params.allowedBanks,
    });
    return json({ data: result });
  } catch (err) {
    if (err instanceof VisionInputError) {
      return json({ error: err.message }, err.status);
    }
    return json(
      { error: err instanceof Error ? err.message : 'Không thể phân tích ảnh biên lai' },
      502,
    );
  }
}

  // ─── Staff Receipt Image Checker (Workers AI Vision, read-only ledger check) ───
  if (method === 'POST' && path === '/api/staff/verify-receipt') {
    await ensureSchema(env.DB);
    const staff = await verifyStaffToken(request, env, true);
    if (!staff.ok) {
      return json({ error: 'Token thu ngân không hợp lệ hoặc cổng nhân viên đang tắt' }, 401);
    }
    const visRate = await consumeActionRateLimit(env.DB, `vis:${getClientIp(request)}`, 12, 60);
    if (!visRate.allowed) {
      return json(
        { error: `Quá nhiều yêu cầu kiểm tra ảnh. Thử lại sau ${visRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(visRate.retryAfterSec) },
      );
    }
    const settings = await getSettings(env.DB, env);
    return handleVisionVerifyReceipt({
      request,
      env,
      settings,
      allowedBanks: staff.allowedBanks,
    });
  }

  // ─── Admin Authentication Gate for all remaining /api/* routes ───────────
  const adminSecrets = await resolveRuntimeSecrets(env.DB, env);
  const adminAuth = await resolveAdminAuth(request, env, adminSecrets, waitUntil);
  if (!adminAuth.authenticated) {
    return json({ error: 'Phiên đăng nhập hết hạn hoặc chưa xác thực' }, 401);
  }
  if (
    method !== 'GET' &&
    method !== 'HEAD' &&
    method !== 'OPTIONS' &&
    !isSameOriginMutation(request, url.origin)
  ) {
    return json({ error: 'Yêu cầu chéo nguồn bị từ chối' }, 403);
  }

  await ensureSchema(env.DB);
  const allowLocal = env.ALLOW_LOCAL_WEBHOOKS === 'true';

  // Centralized RBAC enforcement for all authenticated /api/* routes
  const requiredPerm = resolveRoutePermission(method, path);
  if (requiredPerm && !hasPermission(adminAuth.user, requiredPerm)) {
    return json(
      { error: `Tài khoản của bạn không có quyền thực hiện thao tác này (${requiredPerm})` },
      403,
    );
  }

  // Centralized bank-scope / balance.view guard for global non-scoped endpoints
  if (
    adminAuth.user &&
    !adminAuth.user.is_owner &&
    (adminAuth.user.allowed_banks.length > 0 || !hasPermission(adminAuth.user, 'balance.view'))
  ) {
    const isGlobalFinanceCsv = /^\/api\/(bank-accounts|credit-cards|wallets|savings-books|debts)\/(export|import)\.csv$/.test(path);
    const isWebhookOrDelivery =
      path === '/api/webhooks' ||
      path.startsWith('/api/webhooks/') ||
      path === '/api/deliveries' ||
      path.startsWith('/api/deliveries/');
    const isBankAccountMutation =
      (path === '/api/bank-accounts' || path.startsWith('/api/bank-accounts/')) &&
      method !== 'GET' &&
      method !== 'HEAD';
    if (isGlobalFinanceCsv || isWebhookOrDelivery || isBankAccountMutation) {
      return json(
        { error: 'Chức năng này không khả dụng cho tài khoản bị giới hạn ngân hàng hoặc ẩn số dư' },
        403,
      );
    }
  }

  // Multi-user RBAC Management API
  const usersRes = await handleUsersRoutes({
    request,
    env,
    method,
    path,
    user: adminAuth.user,
    json,
    readJsonBody,
  });
  if (usersRes) return usersRes;

  const tgUsersRes = await handleTelegramUsersRoutes({
    request,
    env,
    method,
    path,
    user: adminAuth.user,
    json,
    readJsonBody,
  });
  if (tgUsersRes) return tgUsersRes;

  const eventsRes = await handleEventsRoutes({
    request,
    env,
    method,
    path,
    user: adminAuth.user,
    json,
    readJsonBody,
  });
  if (eventsRes) return eventsRes;

  if (method === 'GET' && path === '/api/audit-logs') {
    if (adminAuth.user && !adminAuth.user.is_owner && adminAuth.user.allowed_banks.length > 0) {
      return json({ error: 'Nhật ký kiểm toán tổng hợp không khả dụng cho tài khoản bị giới hạn ngân hàng' }, 403);
    }
    await ensureSchema(env.DB);
    const limit = Number(url.searchParams.get('limit') || 50);
    const action = url.searchParams.get('action') || undefined;
    const rows = await listAuditLogs(env.DB, { limit, action });
    return json({ ok: true, data: rows });
  }

  if (
    (path === '/api/auth/passkeys' ||
      path.startsWith('/api/auth/passkeys/') ||
      path.startsWith('/api/auth/mfa/')) &&
    adminAuth.user &&
    !adminAuth.user.is_owner
  ) {
    return json({ error: 'Chỉ tài khoản Chủ sở hữu mới có thể quản lý Passkey và 2FA toàn hệ thống' }, 403);
  }

  if (path === '/api/auth/passkeys' || path.startsWith('/api/auth/passkeys/')) {
    const pkBody = method === 'POST' ? await readJsonBody<Record<string, unknown>>(request, 65536) : {};
    if (method === 'POST' && path === '/api/auth/passkeys/register/options' && adminAuth.authMethod !== 'cf_access') {
      const pkRateKey = `pk_reg:${getClientIp(request)}`;
      const pkRate = await checkLoginRateLimit(env.DB, pkRateKey);
      if (!pkRate.allowed) {
        return json(
          { error: `Thử sai quá nhiều lần. Vui lòng thử lại sau ${pkRate.retryAfterSec} giây.` },
          429,
          { 'Retry-After': String(pkRate.retryAfterSec) },
        );
      }
      const currentPw = typeof pkBody.current_password === 'string' ? pkBody.current_password : '';
      if (!currentPw || !(await verifyAdminPasswordInput(currentPw, adminSecrets))) {
        await recordLoginFailure(env.DB, pkRateKey);
        return json({ error: 'Vui lòng nhập đúng mật khẩu quản trị hiện tại để thêm passkey.' }, 401);
      }
      await clearLoginFailures(env.DB, pkRateKey);
    }
    const [status, data] = await passkeyRequest(env.DB, {
      path,
      method,
      origin: url.origin,
      appTitle: resolveAppTitle(await getSettings(env.DB, env), env),
      sessionId: adminAuth.currentSessionId ?? (adminAuth.accessEmail ? `access:${adminAuth.accessEmail}` : undefined),
      body: pkBody,
    });
    return json(data, status);
  }

  if (method === 'GET' && path === '/api/auth/mfa/status') {
    const mfaConfig = await getMfaConfig(env.DB);
    return json({
      enabled: mfaConfig.enabled,
      recovery_remaining: mfaConfig.recoveryHashes.length,
    });
  }

  if (method === 'POST' && path === '/api/auth/mfa/setup') {
    const [settings, secrets, existingMfa] = await Promise.all([
      getSettings(env.DB, env),
      resolveRuntimeSecrets(env.DB, env),
      getMfaConfig(env.DB),
    ]);
    let reauthVerified = false;
    if (existingMfa.enabled && existingMfa.secret) {
      const clientIp = getClientIp(request);
      const rate = await checkLoginRateLimit(env.DB, clientIp);
      if (!rate.allowed) {
        return json(
          { error: `Xác thực sai quá nhiều lần. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
          429,
          { 'Retry-After': String(rate.retryAfterSec) },
        );
      }
      const body = await readJsonBody<{ current_code?: string }>(request, 4096).catch(() => ({ current_code: '' }));
      const rawCurrent = String(body.current_code || '').trim();
      const codeOk = rawCurrent ? await verifyTotpCode(existingMfa.secret, rawCurrent) : false;
      const recoveryOk =
        !codeOk && rawCurrent
          ? (await verifyAndConsumeRecoveryCode(rawCurrent, existingMfa.recoveryHashes)).matched
          : false;
      if (!codeOk && !recoveryOk) {
        await recordLoginFailure(env.DB, clientIp);
        return json({ error: '2FA đang bật. Vui lòng nhập mã OTP hiện tại hoặc mã khôi phục để thiết lập lại.' }, 401);
      }
      await clearLoginFailures(env.DB, clientIp);
      reauthVerified = true;
    }
    const secret = generateTotpSecret(20);
    const issuer = resolveAppTitle(settings, env) || 'Finmark';
    const accountName = adminAuth.accessEmail || url.hostname || 'admin';
    const otpauthUri = buildOtpAuthUri({ secret, issuer, accountName });
    const svg = await QRCode.toString(otpauthUri, {
      type: 'svg',
      margin: 2,
      width: 220,
      errorCorrectionLevel: 'M',
    });
    const qrDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const setupToken = await signMfaToken(
      { purpose: 'mfa_setup', exp: Date.now() + 10 * 60_000, secret, reauth_verified: reauthVerified },
      secrets.sessionSecret,
    );
    return json({
      secret,
      otpauth_uri: otpauthUri,
      qr_data_url: qrDataUrl,
      setup_token: setupToken,
    });
  }

  if (method === 'POST' && path === '/api/auth/mfa/enable') {
    const body = await readJsonBody<{ setup_token?: string; code?: string; current_code?: string }>(request, 4096);
    const [secrets, existingMfa] = await Promise.all([
      resolveRuntimeSecrets(env.DB, env),
      getMfaConfig(env.DB),
    ]);
    const setupPayload = await verifyMfaToken(
      String(body.setup_token || ''),
      'mfa_setup',
      secrets.sessionSecret,
    );
    if (!setupPayload || !setupPayload.secret) {
      return json({ error: 'Phiên thiết lập QR đã hết hạn. Vui lòng tạo mã QR mới.' }, 400);
    }
    if (existingMfa.enabled && existingMfa.secret && !setupPayload.reauth_verified) {
      const rawCurrent = String(body.current_code || '').trim();
      const currentOk = rawCurrent ? await verifyTotpCode(existingMfa.secret, rawCurrent) : false;
      const recoveryOk =
        !currentOk && rawCurrent
          ? (await verifyAndConsumeRecoveryCode(rawCurrent, existingMfa.recoveryHashes)).matched
          : false;
      if (!currentOk && !recoveryOk) {
        return json({ error: '2FA đang bật. Cần xác minh mã OTP hiện tại trước khi thay đổi.' }, 401);
      }
    }
    const validOtp = await verifyTotpCode(setupPayload.secret, String(body.code || ''));
    if (!validOtp) {
      return json({ error: 'Mã OTP 6 số chưa khớp. Hãy kiểm tra đồng hồ thiết bị và thử lại.' }, 400);
    }
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryHashes = await hashRecoveryCodes(recoveryCodes);
    await saveMfaConfig(env.DB, {
      secret: setupPayload.secret,
      recoveryHashes,
    });
    return json({
      ok: true,
      enabled: true,
      recovery_codes: recoveryCodes,
      recovery_remaining: recoveryCodes.length,
    });
  }

  if (method === 'POST' && path === '/api/auth/mfa/recovery-codes') {
    const clientIp = getClientIp(request);
    const rate = await checkLoginRateLimit(env.DB, clientIp);
    if (!rate.allowed) {
      return json(
        { error: `Xác thực sai quá nhiều lần. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{ code?: string }>(request, 4096);
    const mfaConfig = await getMfaConfig(env.DB);
    if (!mfaConfig.enabled || !mfaConfig.secret) {
      return json({ error: 'Xác thực 2 lớp chưa được bật.' }, 400);
    }
    const rawCode = String(body.code || '').trim();
    const codeOk = rawCode ? await verifyTotpCode(mfaConfig.secret, rawCode) : false;
    const recoveryOk =
      !codeOk && rawCode
        ? (await verifyAndConsumeRecoveryCode(rawCode, mfaConfig.recoveryHashes)).matched
        : false;
    if (!codeOk && !recoveryOk) {
      await recordLoginFailure(env.DB, clientIp);
      return json({ error: 'Vui lòng nhập đúng mã OTP 6 số hoặc mã khôi phục để tạo lại bộ mã mới.' }, 401);
    }
    await clearLoginFailures(env.DB, clientIp);
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryHashes = await hashRecoveryCodes(recoveryCodes);
    await updateMfaRecoveryHashes(env.DB, recoveryHashes);
    return json({
      ok: true,
      recovery_codes: recoveryCodes,
      recovery_remaining: recoveryCodes.length,
    });
  }

  if (method === 'POST' && path === '/api/auth/mfa/disable') {
    const clientIp = getClientIp(request);
    const rate = await checkLoginRateLimit(env.DB, clientIp);
    if (!rate.allowed) {
      return json(
        { error: `Xác thực sai quá nhiều lần. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{ code?: string }>(request, 4096);
    const mfaConfig = await getMfaConfig(env.DB);
    if (mfaConfig.enabled && mfaConfig.secret) {
      const rawCode = String(body.code || '').trim();
      const codeOk = rawCode ? await verifyTotpCode(mfaConfig.secret, rawCode) : false;
      const recoveryOk =
        !codeOk && rawCode
          ? (await verifyAndConsumeRecoveryCode(rawCode, mfaConfig.recoveryHashes)).matched
          : false;
      if (!codeOk && !recoveryOk) {
        await recordLoginFailure(env.DB, clientIp);
        return json({ error: 'Vui lòng nhập đúng mã OTP 6 số hoặc mã khôi phục để tắt 2FA.' }, 401);
      }
      await clearLoginFailures(env.DB, clientIp);
    }
    await disableMfaConfig(env.DB);
    return json({ ok: true, enabled: false });
  }

  if (method === 'GET' && path === '/api/system/version') {
    const force = url.searchParams.get('force') === '1';
    if (force) {
      const rate = await consumeActionRateLimit(env.DB, `ver_force:${getClientIp(request)}`, 6, 60);
      if (!rate.allowed) {
        return json(
          { error: `Kiểm tra phiên bản quá nhanh. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
          429,
          { 'Retry-After': String(rate.retryAfterSec) },
        );
      }
    }
    const status = await checkSystemVersion({ env, force, ctx });
    return json({ data: status });
  }

  if (method === 'GET' && path === '/api/system/diagnostics') {
    const [settings, parserCfg, accounts] = await Promise.all([
      getSettings(env.DB, env),
      getUniversalParserConfig(env.DB),
      listBankAccounts(env.DB),
    ]);
    const cutoff24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const [whRes, failDelivRes, skipInbRes] = await env.DB.batch([
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM webhooks WHERE is_active = 1'),
      env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM webhook_deliveries WHERE status IN ('pending', 'dead') AND created_at >= ?",
      ).bind(cutoff24h),
      env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM inbound_events WHERE status = 'skipped' AND received_at >= ?",
      ).bind(cutoff24h),
    ]);
    const countOf = (r: { results?: unknown[] }) =>
      Number(((r.results?.[0] as { cnt?: number } | undefined)?.cnt) || 0);
    const snapshot: SystemDiagnosticsSnapshot = {
      app_version: APP_VERSION,
      upstream_repo: normalizeUpstreamRepo(env.UPSTREAM_REPO),
      generated_at: new Date().toISOString(),
      fts5_active: isFtsAvailable(env.DB),
      strict_email_whitelist: settings.strict_email_whitelist,
      allowed_senders_count: settings.allowed_email_senders.length,
      ai_provider: settings.ai_provider,
      ai_fallback_enabled: settings.ai_fallback_enabled,
      universal_builtin_fallback: parserCfg.builtin_fallback_enabled,
      universal_active_rules_count: parserCfg.rules.filter((r) => r.enabled).length,
      universal_total_rules_count: parserCfg.rules.length,
      bank_accounts_count: accounts.length,
      active_webhooks_count: countOf(whRes),
      failed_deliveries_24h: countOf(failDelivRes),
      skipped_inbound_24h: countOf(skipInbRes),
      mcp_enabled: settings.mcp_enabled,
      staff_viewer_enabled: settings.staff_viewer_enabled,
      ingest_secret_mismatch: Boolean(
        env.INGEST_SECRET?.trim() && env.INGEST_SECRET.trim() !== settings.ingest_api_key,
      ),
      edge_capabilities: getEdgeCapabilities(env),
    };
    return json({ data: snapshot });
  }

  if (method === 'POST' && path === '/api/vision/extract-receipt') {
    const receiptRate = await consumeActionRateLimit(env.DB, `rcpt_extract:${getClientIp(request)}`, 20, 60);
    if (!receiptRate.allowed) {
      return json(
        { error: `Quét hoá đơn AI quá nhanh. Vui lòng thử lại sau ${receiptRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(receiptRate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{ image_data_url?: string; hint?: string }>(request, MAX_VISION_JSON_BYTES);
    try {
      const settings = await getSettings(env.DB, env);
      const result = await extractReceiptTransactionWithVision({
        ai: env.AI,
        settings,
        allowLocal,
        imageDataUrl: body.image_data_url,
        hint: body.hint,
      });
      return json({ data: result });
    } catch (err) {
      if (err instanceof VisionInputError) {
        return json({ error: err.message }, err.status);
      }
      return json({ error: err instanceof Error ? err.message : 'Không quét được ảnh hoá đơn' }, 502);
    }
  }

  if (method === 'POST' && path === '/api/vision/extract-savings-book') {
    const sbRate = await consumeActionRateLimit(env.DB, `sb_extract:${getClientIp(request)}`, 25, 60);
    if (!sbRate.allowed) {
      return json(
        { error: `Quét sổ tiết kiệm AI quá nhanh. Vui lòng thử lại sau ${sbRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(sbRate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{ image_data_url?: string; hint?: string }>(request, MAX_VISION_JSON_BYTES);
    try {
      const settings = await getSettings(env.DB, env);
      const result = await extractSavingsBookWithVision({
        ai: env.AI,
        settings,
        allowLocal,
        imageDataUrl: body.image_data_url,
        hint: body.hint,
      });
      return json({ data: result });
    } catch (err) {
      if (err instanceof VisionInputError) {
        return json({ error: err.message }, err.status);
      }
      return json({ error: err instanceof Error ? err.message : 'Không quét được ảnh sổ tiết kiệm' }, 502);
    }
  }

  if (method === 'POST' && path === '/api/vision/verify-receipt') {
    const visAdminRate = await consumeActionRateLimit(env.DB, `vis_admin:${getClientIp(request)}`, 20, 60);
    if (!visAdminRate.allowed) {
      return json(
        { error: `Kiểm tra biên lai quá nhanh. Vui lòng thử lại sau ${visAdminRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(visAdminRate.retryAfterSec) },
      );
    }
    const settings = await getSettings(env.DB, env);
    return handleVisionVerifyReceipt({ request, env, settings });
  }

  if (method === 'POST' && path === '/api/vision/scan-menu') {
    const scanRate = await consumeActionRateLimit(env.DB, `menu_scan:${getClientIp(request)}`, 15, 60);
    if (!scanRate.allowed) {
      return json(
        { error: `Quét menu AI quá nhanh. Vui lòng thử lại sau ${scanRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(scanRate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{ image_data_url?: string }>(request, MAX_VISION_JSON_BYTES);
    try {
      const settings = await getSettings(env.DB, env);
      const result = await scanMenuImageWithVision({
        ai: env.AI,
        settings,
        allowLocal,
        imageDataUrl: body.image_data_url,
      });
      return json({ data: result });
    } catch (err) {
      if (err instanceof VisionInputError) {
        return json({ error: err.message }, err.status);
      }
      return json(
        { error: err instanceof Error ? err.message : 'Không thể quét menu từ ảnh' },
        502,
      );
    }
  }

  if (method === 'POST' && path === '/api/auth/password') {
    const pwdRateKey = `pwd:${adminAuth.user?.id ?? 'owner'}:${getClientIp(request)}`;
    const rate = await checkLoginRateLimit(env.DB, pwdRateKey);
    if (!rate.allowed) {
      return json(
        { error: `Quá nhiều yêu cầu xác thực mật khẩu sai. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{ current_password?: string; new_password?: string }>(request, 8 * 1024);
    const currentPassword = String(body.current_password || '');
    const newPassword = String(body.new_password || '');
    if (adminAuth.user && adminAuth.user.id !== null) {
      const userRow = await getUserById(env.DB, adminAuth.user.id);
      if (!userRow || !userRow.is_active) {
        return json({ error: 'Tài khoản không tồn tại hoặc đã bị khoá' }, 401);
      }
      if (!(await verifyPasswordPbkdf2(currentPassword, userRow.password_hash))) {
        await recordLoginFailure(env.DB, pwdRateKey);
        return json({ error: 'Mật khẩu hiện tại không chính xác' }, 401);
      }
      await clearLoginFailures(env.DB, pwdRateKey);
      let nextTv: number;
      const oldSids = (
        await env.DB
          .prepare('SELECT session_id FROM admin_sessions WHERE user_id = ? AND revoked_at IS NULL')
          .bind(userRow.id)
          .all<{ session_id: string }>()
      ).results.map((r) => String(r.session_id)).filter(Boolean);
      try {
        nextTv = await updateUserPassword(env.DB, userRow.id, newPassword, true);
      } catch (err) {
        return json(
          { error: err instanceof Error ? err.message : 'Không thể cập nhật mật khẩu' },
          400,
        );
      }
      if (oldSids.length > 0) {
        await deletePushSubscriptionsForSessions(env.DB, oldSids);
        await revokeAdminRealtimeSockets(env, { onlySessionIds: oldSids });
      }
      const nextSecrets = await resolveRuntimeSecrets(env.DB, env);
      const issued = await issueTrackedAdminSession({
        request,
        env,
        url,
        sessionSecret: nextSecrets.sessionSecret,
        method: 'password',
        email: userRow.email || userRow.username,
        user: toAuthUserProfile(userRow),
        tokenVersion: nextTv,
      });
      return json({ ok: true }, 200, { 'Set-Cookie': issued.cookie });
    }
    if (!(await verifyAdminPasswordInput(currentPassword, adminSecrets))) {
      await recordLoginFailure(env.DB, pwdRateKey);
      return json({ error: 'Mật khẩu hiện tại không chính xác' }, 401);
    }
    await clearLoginFailures(env.DB, pwdRateKey);
    try {
      await updateCustomAdminPassword(env.DB, env, newPassword);
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Không thể cập nhật mật khẩu quản trị' },
        400,
      );
    }
    const nextSecrets = await resolveRuntimeSecrets(env.DB, env);
    const nowRevokeIso = new Date().toISOString();
    const currentSettingsForRevoke = await getSettings(env.DB, env);
    await ensureSchema(env.DB);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM admin_passkeys'),
      env.DB.prepare('DELETE FROM passkey_challenges'),
      env.DB.prepare('UPDATE mcp_oauth_tokens SET revoked_at = ? WHERE revoked_at IS NULL').bind(nowRevokeIso),
      env.DB.prepare('DELETE FROM mcp_oauth_codes'),
      env.DB.prepare('UPDATE api_keys SET is_active = 0, updated_at = ? WHERE is_active = 1').bind(nowRevokeIso),
    ]);
    await updateSettings(
      env.DB,
      {
        mcp_api_key: generateRandomSecret('pp_mcp_', 24),
        ...(currentSettingsForRevoke.staff_viewer_token
          ? { staff_viewer_token: generateRandomSecret('stf_', 16) }
          : {}),
      },
      env,
    );
    invalidateApiKeysCache(env.DB);
    await revokeOtherAdminSessions(env.DB, null);
    await deleteAllOtherAdminPushSubscriptions(env.DB, null);
    const issued = await issueTrackedAdminSession({
      request,
      env,
      url,
      sessionSecret: nextSecrets.sessionSecret,
      method: adminAuth.authMethod === 'google' || adminAuth.authMethod === 'passkey' ? adminAuth.authMethod : 'password',
      email: adminAuth.accessEmail,
    });
    await revokeAdminRealtimeSockets(env, { exceptSessionId: issued.jti });
    return json({ ok: true }, 200, { 'Set-Cookie': issued.cookie });
  }

  const authSessionsRes = await handleAuthSessionsRoutes({
    env,
    method,
    path,
    user: adminAuth.user,
    currentSessionId: adminAuth.currentSessionId,
    json,
  });
  if (authSessionsRes) return authSessionsRes;

  // Dashboard
  if (method === 'GET' && path === '/api/dashboard') {
    const summary = await getDashboardSummary(env.DB);
    const hasBankScope = Boolean(adminAuth.user?.allowed_banks?.length);
    const canViewBalance = hasPermission(adminAuth.user, 'balance.view');
    const canViewInbound = hasPermission(adminAuth.user, 'inbound.view');
    if (hasBankScope || !canViewBalance || !canViewInbound) {
      const filteredAccounts = summary.account_summaries
        .filter((acc) => canViewBankAccount(adminAuth.user, acc.bank_code, acc.account_number))
        .map((acc) => (canViewBalance ? acc : { ...acc, latest_balance: null }));
      const filteredRecent = summary.recent_transactions
        .filter((tx) => canViewBankAccount(adminAuth.user, tx.bank_code, tx.account_number))
        .map((tx) => (canViewBalance ? tx : { ...tx, balance_after: null }));
      return json({
        data: {
          ...summary,
          ...(hasBankScope
            ? {
                today_credit: filteredAccounts.reduce((s, a) => s + a.today_credit, 0),
                today_debit: filteredAccounts.reduce((s, a) => s + a.today_debit, 0),
                today_count: filteredAccounts.reduce((s, a) => s + a.today_count, 0),
                total_count: filteredRecent.length,
                daily_series: [],
                pending_confirmations: [],
              }
            : !canViewInbound
              ? { pending_confirmations: [] }
              : {}),
          account_summaries: filteredAccounts,
          recent_transactions: filteredRecent,
        },
      });
    }
    return json({ data: summary });
  }

  if (method === 'GET' && path === '/api/dashboard/cashflow') {
    const rawRange = url.searchParams.get('range') || '7d';
    const range: DashboardCashflowRange =
      rawRange === '30d' || rawRange === '90d' || rawRange === 'month' || rawRange === 'year'
        ? rawRange
        : '7d';
    const allowedBanks = adminAuth.user?.allowed_banks?.length
      ? adminAuth.user.allowed_banks.map((b) => String(b).split(':')[0].trim().toUpperCase()).filter(Boolean)
      : null;
    const data = await getDashboardCashflowAnalytics(env.DB, { range, allowedBanks });
    return json({ data });
  }

  if (method === 'GET' && path === '/api/dashboard/pie') {
    const mode = url.searchParams.get('mode') || 'pie_inout';
    const rawPeriod = url.searchParams.get('period') || 'month';
    const period =
      rawPeriod === 'today' || rawPeriod === '7d' || rawPeriod === 'year' ? rawPeriod : 'month';
    const rawDir = url.searchParams.get('direction') || 'all';
    const direction = rawDir === 'debit' || rawDir === 'credit' ? rawDir : 'all';
    const allowedBanks = adminAuth.user?.allowed_banks?.length
      ? adminAuth.user.allowed_banks.map((b) => String(b).split(':')[0].trim().toUpperCase()).filter(Boolean)
      : null;
    const data = await getDashboardPieAnalytics(env.DB, { mode, period, direction, allowedBanks });
    return json({ data });
  }

  // Transactions
  if (method === 'POST' && path === '/api/transactions') {
    const body = await readJsonBody<{
      transaction_type?: 'credit' | 'debit';
      amount?: number;
      bank_code?: string;
      bank_name?: string;
      account_number?: string | null;
      description?: string;
      note?: string | null;
      transaction_date?: string;
      sender_name?: string | null;
      exclude_from_report?: boolean;
      image_data_url?: string | null;
    }>(request);
    if (
      adminAuth.user?.allowed_banks?.length &&
      !canViewBankAccount(adminAuth.user, body?.bank_code || null, body?.account_number || null)
    ) {
      return json({ error: 'Bạn không có quyền tạo giao dịch cho tài khoản ngân hàng này' }, 403);
    }
    try {
      const created = await createManualTransaction(env.DB, {
        transaction_type: body?.transaction_type === 'credit' ? 'credit' : 'debit',
        amount: Number(body?.amount || 0),
        bank_code: body?.bank_code,
        bank_name: body?.bank_name,
        account_number: body?.account_number,
        description: body?.description,
        note: body?.note ?? null,
        transaction_date: body?.transaction_date,
        sender_name: body?.sender_name,
        exclude_from_report: Boolean(body?.exclude_from_report),
        image_data_url: body?.image_data_url ?? null,
      });
      return json({ ok: true, data: created }, 201);
    } catch (err) {
      return json({ ok: false, error: err instanceof Error ? err.message : 'Không thể tạo giao dịch' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/transactions') {
    const rv = url.searchParams.get('report_visibility');
    const reportVisibility = rv === 'visible' || rv === 'hidden' ? rv : undefined;
    const walletIdParam = Number(url.searchParams.get('wallet_id'));
    const rawCatParam = url.searchParams.get('category_id');
    const catIdParam = rawCatParam !== null && rawCatParam !== '' ? Number(rawCatParam) : Number.NaN;
    const minAmtParam = Number(url.searchParams.get('min_amount') || '');
    const maxAmtParam = Number(url.searchParams.get('max_amount') || '');
    const rawSort = url.searchParams.get('sort') || '';
    const sortParam =
      rawSort === 'date_asc' || rawSort === 'amount_desc' || rawSort === 'amount_asc' || rawSort === 'date_desc'
        ? rawSort
        : undefined;
    const allowedBanks = adminAuth.user?.allowed_banks?.length ? adminAuth.user.allowed_banks : undefined;
    const canViewBalance = hasPermission(adminAuth.user, 'balance.view');
    const result = await listTransactions(env.DB, {
      page: Number(url.searchParams.get('page') || 1),
      limit: Number(url.searchParams.get('limit') || 30),
      search: url.searchParams.get('search') || undefined,
      bank_code: url.searchParams.get('bank_code') || undefined,
      allowed_banks: allowedBanks,
      wallet_id: Number.isInteger(walletIdParam) && walletIdParam > 0 ? walletIdParam : undefined,
      category_id: Number.isInteger(catIdParam) && catIdParam >= 0 ? catIdParam : undefined,
      type: url.searchParams.get('type') || undefined,
      source: url.searchParams.get('source') || undefined,
      webhook_status: url.searchParams.get('webhook_status') || undefined,
      date_from: url.searchParams.get('date_from') || undefined,
      date_to: url.searchParams.get('date_to') || undefined,
      min_amount: Number.isFinite(minAmtParam) && minAmtParam > 0 ? minAmtParam : undefined,
      max_amount: Number.isFinite(maxAmtParam) && maxAmtParam > 0 ? maxAmtParam : undefined,
      sort: sortParam,
      tag_id: url.searchParams.get('tag_id') ? Number(url.searchParams.get('tag_id')) : undefined,
      tag_ids: (url.searchParams.get('tag_ids') || '').split(',').map((v) => Number(v.trim())).filter((n) => Number.isInteger(n) && n > 0),
      report_visibility: reportVisibility,
    });
    if (!canViewBalance) {
      result.data = result.data.map((row) => ({ ...row, balance_after: null }));
    }
    return json(result);
  }

  if (method === 'POST' && path === '/api/transactions/import.csv') {
    if (adminAuth.user?.allowed_banks?.length) {
      return json({ error: 'Tài khoản bị giới hạn ngân hàng không được phép nhập sao kê CSV hàng loạt' }, 403);
    }
    const body = await readJsonBody<{ csv?: string }>(request);
    try {
      const result = await importTransactionsCsv(env.DB, String(body.csv || ''));
      return json({ data: result }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi nhập CSV giao dịch' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/transactions/export.csv') {
    const rv = url.searchParams.get('report_visibility');
    const reportVisibility = rv === 'visible' || rv === 'hidden' ? rv : undefined;
    const tagIdParam = Number(url.searchParams.get('tag_id'));
    const walletIdParam = Number(url.searchParams.get('wallet_id'));
    const rawCatParam = url.searchParams.get('category_id');
    const catIdParam = rawCatParam !== null && rawCatParam !== '' ? Number(rawCatParam) : Number.NaN;
    const minAmtParam = Number(url.searchParams.get('min_amount') || '');
    const maxAmtParam = Number(url.searchParams.get('max_amount') || '');
    const allowedBanks = adminAuth.user?.allowed_banks?.length ? adminAuth.user.allowed_banks : undefined;
    const csv = await exportTransactionsCsv(env.DB, {
      search: url.searchParams.get('search') || undefined,
      bank_code: url.searchParams.get('bank_code') || undefined,
      allowed_banks: allowedBanks,
      wallet_id: Number.isInteger(walletIdParam) && walletIdParam > 0 ? walletIdParam : undefined,
      category_id: Number.isInteger(catIdParam) && catIdParam >= 0 ? catIdParam : undefined,
      type: url.searchParams.get('type') || undefined,
      source: url.searchParams.get('source') || undefined,
      webhook_status: url.searchParams.get('webhook_status') || undefined,
      date_from: url.searchParams.get('date_from') || undefined,
      date_to: url.searchParams.get('date_to') || undefined,
      min_amount: Number.isFinite(minAmtParam) && minAmtParam > 0 ? minAmtParam : undefined,
      max_amount: Number.isFinite(maxAmtParam) && maxAmtParam > 0 ? maxAmtParam : undefined,
      tag_id: Number.isInteger(tagIdParam) && tagIdParam > 0 ? tagIdParam : undefined,
      tag_ids: (url.searchParams.get('tag_ids') || '').split(',').map((v) => Number(v.trim())).filter((n) => Number.isInteger(n) && n > 0),
      report_visibility: reportVisibility,
    });
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="transactions_export.csv"',
        'Cache-Control': 'no-store',
        ...SECURITY_HEADERS,
      },
    });
  }

  const categoriesRes = await handleCategoriesRoutes({
    request,
    env,
    url,
    method,
    path,
    user: adminAuth.user,
    json,
    readJsonBody,
  });
  if (categoriesRes) return categoriesRes;

  // ── Quản lý Vay / Nợ (Debts & Loans) ───────────────────────────────────────
  if (method === 'GET' && path === '/api/debts') {
    const data = await listDebts(env.DB, {
      direction: url.searchParams.get('direction') || undefined,
      status: url.searchParams.get('status') || undefined,
      q: url.searchParams.get('q') || undefined,
    });
    return json(data);
  }

  if (method === 'GET' && path === '/api/bank-accounts/export.csv') {
    const csv = await exportBankAccountsCsv(env.DB);
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="tai-khoan-ngan-hang-${new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
        },
    });
  }

  if (method === 'POST' && path === '/api/bank-accounts/import.csv') {
    const body = await readJsonBody<{ csv?: string }>(request);
    try {
      const result = await importBankAccountsCsv(env.DB, String(body.csv || ''));
      return json({ data: result }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi nhập CSV tài khoản ngân hàng' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/credit-cards/export.csv') {
    const csv = await exportCreditCardsCsv(env.DB);
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="the-tin-dung-${new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
        },
    });
  }

  if (method === 'POST' && path === '/api/credit-cards/import.csv') {
    const body = await readJsonBody<{ csv?: string }>(request);
    try {
      const result = await importCreditCardsCsv(env.DB, String(body.csv || ''));
      return json({ data: result }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi nhập CSV thẻ tín dụng' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/wallets/export.csv') {
    const csv = await exportWalletsCsv(env.DB);
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="vi-tien-mat-${new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
        },
    });
  }

  if (method === 'POST' && path === '/api/wallets/import.csv') {
    const body = await readJsonBody<{ csv?: string }>(request);
    try {
      const result = await importWalletsCsv(env.DB, String(body.csv || ''));
      return json({ data: result }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi nhập CSV ví' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/savings-books/export.csv') {
    const csv = await exportSavingsBooksCsv(env.DB);
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="so-tiet-kiem-${new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
        },
    });
  }

  if (method === 'POST' && path === '/api/savings-books/import.csv') {
    const body = await readJsonBody<{ csv?: string }>(request);
    try {
      const result = await importSavingsBooksCsv(env.DB, String(body.csv || ''));
      return json({ data: result }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi nhập CSV sổ tiết kiệm' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/debts/import.csv') {
    const body = await readJsonBody<{ csv?: string }>(request);
    try {
      const result = await importDebtsCsv(env.DB, String(body.csv || ''));
      return json({ data: result }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi nhập CSV vay nợ' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/debts/export.csv') {
    const csv = await exportDebtsCsv(env.DB, {
      direction: url.searchParams.get('direction') || undefined,
      status: url.searchParams.get('status') || undefined,
      q: url.searchParams.get('q') || undefined,
    });
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="so-vay-no-${new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
        },
    });
  }

  if (method === 'POST' && path === '/api/debts') {
    try {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return json({ ok: false, error: 'Dữ liệu không hợp lệ' }, 400);
      const created = await createDebt(env.DB, {
        direction: body.direction === 'borrow' ? 'borrow' : 'lend',
        counterparty_name: String(body.counterparty_name || ''),
        counterparty_phone: body.counterparty_phone ? String(body.counterparty_phone) : '',
        title: String(body.title || ''),
        principal_amount: Number(body.principal_amount || 0),
        interest_rate: body.interest_rate != null ? Number(body.interest_rate) : 0,
        started_at: body.started_at ? String(body.started_at) : undefined,
        due_date: body.due_date ? String(body.due_date) : null,
        note: body.note ? String(body.note) : '',
        linked_transaction_id: body.linked_transaction_id ? Number(body.linked_transaction_id) : null,
        create_transaction: Boolean(body.create_transaction),
      });
      return json(created, 201);
    } catch (err) {
      return json({ ok: false, error: err instanceof Error ? err.message : 'Không thể tạo khoản vay/nợ' }, 400);
    }
  }

  const debtPaymentDelMatch = path.match(/^\/api\/debts\/(\d+)\/payments\/(\d+)$/);
  if (debtPaymentDelMatch && method === 'DELETE') {
    const debtId = Number(debtPaymentDelMatch[1]);
    const paymentId = Number(debtPaymentDelMatch[2]);
    const updated = await deleteDebtPayment(env.DB, debtId, paymentId);
    if (!updated) return json({ ok: false, error: 'Không tìm thấy khoản vay/nợ' }, 404);
    return json(updated);
  }

  const debtPaymentMatch = path.match(/^\/api\/debts\/(\d+)\/payments$/);
  if (debtPaymentMatch && method === 'POST') {
    try {
      const debtId = Number(debtPaymentMatch[1]);
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return json({ ok: false, error: 'Dữ liệu không hợp lệ' }, 400);
      const updated = await addDebtPayment(env.DB, debtId, {
        amount: Number(body.amount || 0),
        paid_at: body.paid_at ? String(body.paid_at) : undefined,
        note: body.note ? String(body.note) : '',
        linked_transaction_id: body.linked_transaction_id ? Number(body.linked_transaction_id) : null,
        create_transaction: Boolean(body.create_transaction),
      });
      if (!updated) return json({ ok: false, error: 'Không tìm thấy khoản vay/nợ' }, 404);
      return json(updated);
    } catch (err) {
      return json({ ok: false, error: err instanceof Error ? err.message : 'Không thể ghi nhận thanh toán' }, 400);
    }
  }

  const debtItemMatch = path.match(/^\/api\/debts\/(\d+)$/);
  if (debtItemMatch) {
    const debtId = Number(debtItemMatch[1]);
    if (method === 'GET') {
      const item = await getDebtById(env.DB, debtId);
      if (!item) return json({ ok: false, error: 'Không tìm thấy khoản vay/nợ' }, 404);
      return json(item);
    }
    if (method === 'PATCH') {
      try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body) return json({ ok: false, error: 'Dữ liệu không hợp lệ' }, 400);
        const updated = await updateDebt(env.DB, debtId, {
          direction: body.direction === 'borrow' ? 'borrow' : body.direction === 'lend' ? 'lend' : undefined,
          counterparty_name: body.counterparty_name !== undefined ? String(body.counterparty_name) : undefined,
          counterparty_phone: body.counterparty_phone !== undefined ? String(body.counterparty_phone) : undefined,
          title: body.title !== undefined ? String(body.title) : undefined,
          principal_amount: body.principal_amount !== undefined ? Number(body.principal_amount) : undefined,
          interest_rate: body.interest_rate !== undefined ? Number(body.interest_rate) : undefined,
          started_at: body.started_at !== undefined ? String(body.started_at) : undefined,
          due_date: body.due_date !== undefined ? (body.due_date ? String(body.due_date) : null) : undefined,
          note: body.note !== undefined ? String(body.note) : undefined,
          status: typeof body.status === 'string' ? (body.status as 'open' | 'partial' | 'settled' | 'cancelled') : undefined,
        });
        if (!updated) return json({ ok: false, error: 'Không tìm thấy khoản vay/nợ' }, 404);
        return json(updated);
      } catch (err) {
        return json({ ok: false, error: err instanceof Error ? err.message : 'Không thể cập nhật khoản vay/nợ' }, 400);
      }
    }
    if (method === 'DELETE') {
      const ok = await deleteDebt(env.DB, debtId);
      if (!ok) return json({ ok: false, error: 'Không tìm thấy khoản vay/nợ' }, 404);
      return json({ ok: true, id: debtId });
    }
  }

  const checkTxIdsAllowed = async (ids: number[]): Promise<boolean> => {
    if (!adminAuth.user?.allowed_banks?.length || ids.length === 0) return true;
    const CHUNK_SIZE = 80;
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const chunk = ids.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const res = await env.DB
        .prepare(`SELECT id, bank_code, account_number FROM transactions WHERE id IN (${placeholders})`)
        .bind(...chunk)
        .all<{ id: number; bank_code: string; account_number: string | null }>();
      for (const row of res.results || []) {
        if (!canViewBankAccount(adminAuth.user, row.bank_code, row.account_number)) {
          return false;
        }
      }
    }
    return true;
  };

  const internalTransferRes = await handleInternalTransfersRoutes({
    request,
    env,
    method,
    path,
    user: adminAuth.user,
    checkTxIdsAllowed,
    json,
    readJsonBody,
  });
  if (internalTransferRes) return internalTransferRes;

  if (method === 'POST' && path === '/api/transactions/bulk-tag') {
    const body = await readJsonBody<{ ids?: number[]; tag_id?: number; action?: 'add' | 'remove' }>(request);
    const ids = Array.from(
      new Set((Array.isArray(body?.ids) ? body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0)),
    ).slice(0, 500);
    if (!(await checkTxIdsAllowed(ids))) {
      return json({ error: 'Một hoặc nhiều giao dịch nằm ngoài phạm vi tài khoản ngân hàng được phép' }, 403);
    }
    const updated = await bulkTagTransactions(
      env.DB,
      ids,
      Number(body?.tag_id || 0),
      body?.action === 'remove' ? 'remove' : 'add',
    );
    return json({ ok: true, updated });
  }

  const txTagsMatch = path.match(/^\/api\/transactions\/(\d+)\/tags$/);
  if (method === 'PUT' && txTagsMatch) {
    const txId = Number(txTagsMatch[1]);
    if (!(await checkTxIdsAllowed([txId]))) {
      return json({ error: 'Bạn không có quyền sửa thẻ của giao dịch thuộc tài khoản ngân hàng này' }, 403);
    }
    const body = await readJsonBody<{ tag_ids?: number[] }>(request);
    const tags = await setTransactionTags(
      env.DB,
      txId,
      Array.isArray(body?.tag_ids) ? body.tag_ids : [],
    );
    return json({ ok: true, data: tags });
  }

  if (method === 'POST' && path === '/api/transactions/bulk-delete') {
    const body = await readJsonBody<{ ids?: number[] }>(request);
    const ids = Array.from(
      new Set(
        (Array.isArray(body.ids) ? body.ids : [])
          .map(Number)
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ).slice(0, 500);
    if (!(await checkTxIdsAllowed(ids))) {
      return json({ error: 'Một hoặc nhiều giao dịch nằm ngoài phạm vi tài khoản ngân hàng được phép' }, 403);
    }
    if (ids.length > 0) {
      await deleteTransactionsByIds(env.DB, ids);
    }
    return json({ ok: true, deleted: ids.length });
  }

  const txIdMatch = path.match(/^\/api\/transactions\/(\d+)(?:\/(retry))?$/);
  if (txIdMatch) {
    const txId = Number(txIdMatch[1]);
    const action = txIdMatch[2];
    if (method === 'GET' && !action) {
      const detail = await getTransactionDetail(env.DB, txId);
      if (!detail) return json({ error: 'Không tìm thấy giao dịch' }, 404);
      if (!canViewBankAccount(adminAuth.user, detail.bank_code, detail.account_number)) {
        return json({ error: 'Bạn không có quyền xem giao dịch của tài khoản ngân hàng này' }, 403);
      }
      const safeDetail = hasPermission(adminAuth.user, 'balance.view')
        ? detail
        : { ...detail, balance_after: null, raw_data: null };
      return json({ data: safeDetail });
    }
    if ((method === 'PATCH' || method === 'PUT') && !action) {
      const body = await readJsonBody<Record<string, unknown>>(request);
      if (adminAuth.user?.allowed_banks?.length) {
        const existingTx = await getTransactionDetail(env.DB, txId);
        if (!existingTx) return json({ error: 'Không tìm thấy giao dịch' }, 404);
        if (!canViewBankAccount(adminAuth.user, existingTx.bank_code, existingTx.account_number)) {
          return json({ error: 'Bạn không có quyền sửa giao dịch của tài khoản ngân hàng này' }, 403);
        }
        const nextBank = typeof body.bank_code === 'string' ? body.bank_code : existingTx.bank_code;
        const nextAcc =
          body.account_number === null || typeof body.account_number === 'string'
            ? (body.account_number as string | null)
            : existingTx.account_number;
        if (!canViewBankAccount(adminAuth.user, nextBank, nextAcc)) {
          return json({ error: 'Bạn không có quyền chuyển giao dịch sang tài khoản ngân hàng này' }, 403);
        }
      }
      let updateRes: Awaited<ReturnType<typeof updateTransaction>>;
      try {
        updateRes = await updateTransaction(env.DB, txId, body);
      } catch (err) {
        if (err instanceof TransactionValidationError) {
          return json({ error: err.message }, 400);
        }
        throw err;
      }
      if (!updateRes) return json({ error: 'Không tìm thấy giao dịch' }, 404);

      const resendWebhooks = body.resend_webhooks === true;
      let needsRefresh = false;
      if (updateRes.core_changed || resendWebhooks) {
        const nowIso = new Date().toISOString();
        const sup = await env.DB
          .prepare(
            "UPDATE webhook_deliveries SET status = 'dead', error_code = 'SUPERSEDED', error_message = 'Đã huỷ bản thử lại cũ do giao dịch được chỉnh sửa', next_attempt_at = ? WHERE transaction_id = ? AND status = 'pending'",
          )
          .bind(nowIso, txId)
          .run();
        if (Number(sup.meta.changes || 0) > 0) {
          needsRefresh = true;
          if (!resendWebhooks) {
            await recomputeTransactionWebhookStatus(env.DB, txId);
          }
        }
      }

      for (const link of updateRes.updated_payment_links) {
        await broadcastRealtimePaymentLink(env, link);
      }

      if (resendWebhooks) {
        needsRefresh = true;
        const settings = await getSettings(env.DB, env);
        await dispatchWebhooksForTransaction(env.DB, updateRes.transaction, settings, allowLocal);
        await syncRealtimeAlarmFromDb(env);
      }

      const finalDetail = needsRefresh
        ? (await getTransactionDetail(env.DB, txId)) || updateRes.transaction
        : updateRes.transaction;
      await broadcastRealtimeTransactionUpdate(env, {
        ...finalDetail,
        raw_data: null,
        deliveries: [],
      });
      const safeFinal = hasPermission(adminAuth.user, 'balance.view')
        ? finalDetail
        : { ...finalDetail, balance_after: null };
      return json({ ok: true, data: safeFinal });
    }
    if (method === 'DELETE' && !action) {
      if (adminAuth.user?.allowed_banks?.length) {
        const existingTx = await getTransactionDetail(env.DB, txId);
        if (!existingTx) return json({ error: 'Không tìm thấy giao dịch' }, 404);
        if (!canViewBankAccount(adminAuth.user, existingTx.bank_code, existingTx.account_number)) {
          return json({ error: 'Bạn không có quyền xoá giao dịch của tài khoản ngân hàng này' }, 403);
        }
      }
      await deleteTransactionsByIds(env.DB, [txId]);
      return json({ ok: true });
    }
    if (method === 'POST' && action === 'retry') {
      const detail = await getTransactionDetail(env.DB, txId);
      if (!detail) return json({ error: 'Không tìm thấy giao dịch' }, 404);
      if (!canViewBankAccount(adminAuth.user, detail.bank_code, detail.account_number)) {
        return json({ error: 'Bạn không có quyền thao tác giao dịch của tài khoản ngân hàng này' }, 403);
      }
      const settings = await getSettings(env.DB, env);
      const retryResult = await retryTransactionDeliveries(env.DB, detail, settings, allowLocal);
      await syncRealtimeAlarmFromDb(env);
      const updatedDetail = await getTransactionDetail(env.DB, txId);
      if (updatedDetail) {
        await broadcastRealtimeTransactionUpdate(env, {
          ...updatedDetail,
          raw_data: null,
          deliveries: [],
        });
      }
      const safeUpdated =
        updatedDetail && !hasPermission(adminAuth.user, 'balance.view')
          ? { ...updatedDetail, balance_after: null }
          : updatedDetail;
      return json({ ok: true, data: safeUpdated, telegram: retryResult.telegram });
    }
  }

  // Inbound Events
  if (
    (path === '/api/inbound/filter-stats' ||
      path === '/api/inbound-events' ||
      path.startsWith('/api/inbound-events/')) &&
    adminAuth.user &&
    !adminAuth.user.is_owner &&
    (adminAuth.user.allowed_banks.length > 0 || !hasPermission(adminAuth.user, 'balance.view'))
  ) {
    return json({ error: 'Hộp thư thông báo thô không khả dụng cho tài khoản bị giới hạn ngân hàng hoặc ẩn số dư' }, 403);
  }

  if (method === 'GET' && path === '/api/inbound/filter-stats') {
    const days = Number(url.searchParams.get('days') || '30');
    const stats = await getInboundFilterStats(env.DB, Number.isFinite(days) ? days : 30);
    return json(stats);
  }

  if (method === 'GET' && path === '/api/inbound-events') {
    const summary = url.searchParams.get('view') === 'summary';
    const boxParam = url.searchParams.get('box');
    const box = boxParam === 'inbox' || boxParam === 'spam' ? boxParam : undefined;
    const data = await listInboundEvents(env.DB, {
      channel: url.searchParams.get('channel') || undefined,
      status: url.searchParams.get('status') || undefined,
      box,
      q: url.searchParams.get('q') || undefined,
      limit: Number(url.searchParams.get('limit') || 60),
      offset: Number(url.searchParams.get('offset') || 0),
      includePayload: !summary,
    });
    return json({ data });
  }

  if (method === 'POST' && path === '/api/inbound-events/bulk-reparse') {
    const body = await readJsonBody<{ ids?: number[] }>(request);
    const ids = Array.from(
      new Set(
        (Array.isArray(body?.ids) ? body.ids : [])
          .map((n) => Math.floor(Number(n)))
          .filter((n) => Number.isInteger(n) && n > 0),
      ),
    ).slice(0, 30);
    if (ids.length === 0) {
      return json({ error: 'Vui lòng chọn ít nhất 1 tin nhắn để phân tích' }, 400);
    }
    let processed = 0;
    let skipped = 0;
    let duplicate = 0;
    let alreadyLinked = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        const res = await reparseInboundEventWithAi({
          db: env.DB,
          env,
          eventId: id,
          waitUntil,
        });
        if (res.status === 'processed') processed++;
        else if (res.status === 'duplicate') duplicate++;
        else if (res.status === 'already_linked') alreadyLinked++;
        else skipped++;
      } catch {
        failed++;
      }
    }
    return json({
      ok: true,
      total: ids.length,
      processed,
      skipped,
      duplicate,
      already_linked: alreadyLinked,
      failed,
    });
  }

  if (method === 'POST' && path === '/api/inbound-events/bulk-delete') {
    const body = await readJsonBody<{
      ids?: number[];
      channel?: string;
      status?: string;
      all?: boolean;
      delete_transaction?: boolean;
    }>(request);
    const result = await bulkDeleteInboundEvents(env.DB, {
      ids: body?.ids,
      channel: body?.channel,
      status: body?.status,
      all: body?.all,
      deleteTransaction: Boolean(body?.delete_transaction),
    });
    return json({
      ok: true,
      deleted: result.deleted,
      deleted_transactions: result.deletedTransactions,
    });
  }

  const inboundReadMatch = path.match(/^\/api\/inbound-events\/(\d+)$/);
  if (inboundReadMatch) {
    const evId = Number(inboundReadMatch[1]);
    if (method === 'GET') {
      const row = await getInboundEvent(env.DB, evId);
      if (!row) return json({ error: 'Không tìm thấy tin đến' }, 404);
      const mail = row.channel === 'email' ? parseStoredMail(row.payload_json) : null;
      let webhook_payload: string | null = null;
      if (row.channel !== 'email' && row.payload_json) {
        try {
          webhook_payload = JSON.stringify(JSON.parse(row.payload_json), null, 2);
        } catch {
          webhook_payload = row.payload_json;
        }
      }
      return json({ data: row, mail, webhook_payload });
    }
    if (method === 'DELETE') {
      const deleteTransaction = url.searchParams.get('delete_transaction') === '1' || url.searchParams.get('delete_transaction') === 'true';
      const result = await deleteInboundEvent(env.DB, evId, { deleteTransaction });
      if (!result.deleted) return json({ error: 'Không tìm thấy tin đến' }, 404);
      return json({ ok: true, deleted_transactions: result.deletedTransactions });
    }
  }

  const markSpamMatch = path.match(/^\/api\/inbound-events\/(\d+)\/mark-spam$/);
  if (method === 'POST' && markSpamMatch) {
    const evId = Number(markSpamMatch[1]);
    await env.DB
      .prepare(
        "UPDATE inbound_events SET status = 'skipped', error_message = 'Đã chuyển vào hộp thư Spam' WHERE id = ? AND transaction_id IS NULL",
      )
      .bind(evId)
      .run();
    return json({ ok: true });
  }

  const reparseMatch = path.match(/^\/api\/inbound-events\/(\d+)\/reparse$/);
  if (method === 'POST' && reparseMatch) {
    try {
      const body = await readJsonBody<{ force?: boolean }>(request).catch(() => null);
      const res = await reparseInboundEventWithAi({
        db: env.DB,
        env,
        eventId: Number(reparseMatch[1]),
        forceOverrideDuplicate: Boolean(body?.force),
        waitUntil,
      });
      return json(res);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không phân tích lại được tin này' }, 400);
    }
  }

  const dismissMatch = path.match(/^\/api\/inbound-events\/(\d+)\/dismiss$/);
  if (method === 'POST' && dismissMatch) {
    await env.DB
      .prepare("UPDATE inbound_events SET status = 'confirmed' WHERE id = ?")
      .bind(Number(dismissMatch[1]))
      .run();
    return json({ ok: true });
  }

  // Outbound Webhooks CRUD, Live Test & Deliveries
  const webhooksRes = await handleWebhooksRoutes({
    request,
    env,
    url,
    method,
    path,
    allowLocal,
    json,
    readJsonBody,
  });
  if (webhooksRes) return webhooksRes;

  // Bank Accounts (for VietQR)
  if (method === 'GET' && path === '/api/precious/overview') {
    return json({ data: await listPreciousOverview(env.DB, env) });
  }

  if (method === 'POST' && path === '/api/precious/telegram-test') {
    const res = await sendPreciousTelegramAlertIfDue(env.DB, env, Date.now(), true);
    if (!res.sent) {
      return json({ error: res.reason || 'Không gửi được tin nhắn Telegram' }, 400);
    }
    return json({ data: res });
  }

  if (method === 'POST' && path === '/api/precious/sync') {
    const syncRes = await syncPreciousMarketPrices(env.DB, env);
    const overview = await listPreciousOverview(env.DB, env);
    return json({ data: { ...overview, sync_result: syncRes } });
  }

  if (method === 'POST' && path === '/api/precious/quotes') {
    const body = await readJsonBody<{
      code?: string;
      asset_type: 'gold' | 'silver' | 'fx' | 'world';
      name: string;
      unit: string;
      buy_price: number;
      sell_price: number;
    }>(request);
    try {
      const saved = await upsertManualPreciousQuote(env.DB, body);
      return json({ data: saved }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi lưu giá thủ công' }, 400);
    }
  }

  if (method === 'DELETE' && path.startsWith('/api/precious/quotes/')) {
    const code = decodeURIComponent(path.slice('/api/precious/quotes/'.length));
    await deletePreciousQuote(env.DB, code);
    return json({ data: { ok: true } });
  }

  if (method === 'POST' && path === '/api/precious/holdings/bulk-brand') {
    const body = await readJsonBody<{
      ids?: number[];
      quote_code?: string;
      brand_name?: string;
      update_brand_name?: boolean;
    }>(request);
    try {
      const result = await bulkAssignPreciousHoldingBrand(env.DB, {
        ids: Array.isArray(body.ids) ? body.ids : [],
        quote_code: body.quote_code,
        brand_name: body.brand_name,
        update_brand_name: body.update_brand_name,
      });
      return json({ data: result });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi gắn thương hiệu hàng loạt' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/precious/holdings/import.csv') {
    const body = await readJsonBody<{ csv?: string }>(request);
    try {
      const result = await importPreciousHoldingsCsv(env.DB, String(body.csv || ''));
      return json({ data: result }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi nhập CSV Sổ Vàng & Bạc' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/precious/holdings') {
    const body = await readJsonBody<{
      asset_type: 'gold' | 'silver' | 'fx';
      action?: 'buy' | 'sell';
      quote_code: string;
      brand_name: string;
      quantity: number;
      unit: string;
      unit_price: number;
      trade_date: string;
      note?: string | null;
      image_data_url?: string | null;
      is_hidden?: boolean;
    }>(request);
    try {
      const created = await createPreciousHolding(env.DB, body);
      return json({ data: created }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi lưu giao dịch tích lũy' }, 400);
    }
  }

  const holdingMatch = path.match(/^\/api\/precious\/holdings\/(\d+)$/);
  if (holdingMatch) {
    const holdingId = Number(holdingMatch[1]);
    if (method === 'PATCH') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const updated = await updatePreciousHolding(env.DB, holdingId, body);
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Lỗi cập nhật giao dịch' }, 400);
      }
    }
    if (method === 'DELETE') {
      await deletePreciousHolding(env.DB, holdingId);
      return json({ data: { ok: true } });
    }
  }

  if (method === 'POST' && path === '/api/precious/sources') {
    const body = await readJsonBody<{
      name: string;
      asset_type: 'gold' | 'silver' | 'fx' | 'world';
      url: string;
      config?: Record<string, unknown>;
    }>(request);
    try {
      const created = await createCustomPreciousSource(env.DB, body);
      return json({ data: created }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi thêm nguồn giá' }, 400);
    }
  }

  const sourceTestMatch = path.match(/^\/api\/precious\/sources\/(\d+)\/test$/);
  if (sourceTestMatch && method === 'POST') {
    const srcId = Number(sourceTestMatch[1]);
    try {
      const res = await testPreciousSource(env.DB, srcId);
      return json({ data: res });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Test nguồn thất bại' }, 400);
    }
  }

  const sourceMatch = path.match(/^\/api\/precious\/sources\/(\d+)$/);
  if (sourceMatch) {
    const srcId = Number(sourceMatch[1]);
    if (method === 'PATCH') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const updated = await updatePreciousSource(env.DB, srcId, body);
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Lỗi cập nhật nguồn' }, 400);
      }
    }
    if (method === 'DELETE') {
      try {
        await deletePreciousSource(env.DB, srcId);
        return json({ data: { ok: true } });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể xóa nguồn' }, 400);
      }
    }
  }

  if (method === 'GET' && path === '/api/known-accounts') {
    const accounts = await listKnownAccounts(env.DB);
    const filtered = adminAuth.user?.allowed_banks?.length
      ? accounts.filter((acc) => canViewBankAccount(adminAuth.user, acc.bank_code, acc.account_number))
      : accounts;
    return json({ data: filtered });
  }

  if (path === '/api/bank-accounts') {
    if (method === 'GET') {
      const accounts = await listBankAccounts(env.DB);
      const filtered = adminAuth.user?.allowed_banks?.length
        ? accounts.filter((acc) => canViewBankAccount(adminAuth.user, acc.bank_code, acc.account_number))
        : accounts;
      return json({ data: filtered });
    }
    if (method === 'POST') {
      const body = await readJsonBody<{
        bank_code?: string;
        bank_name?: string;
        bank_bin?: string;
        account_number?: string;
        account_holder?: string;
        default_prefix?: string;
        aliases?: string[] | string;
        account_type?: string;
        credit_limit?: number;
        statement_day?: number | null;
        payment_due_day?: number | null;
        cashback_rate_pct?: number;
        cashback_cap_monthly?: number;
        due_reminder_enabled?: boolean;
        due_reminder_days_before?: number;
        is_default?: boolean;
        initial_balance?: number | null;
      }>(request);
      const matchedBank = findBank(body.bank_code);
      const customCode = String(body.bank_code || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      const bank = matchedBank || (customCode ? {
        code: customCode,
        bin: String(body.bank_bin || '').trim(),
        shortName: String(body.bank_name || '').trim() || customCode,
      } : null);
      const accNum = normalizeAccountNumber(body.account_number);
      if (!bank || !accNum || !body.account_holder?.trim()) {
        return json({ error: 'Vui lòng nhập ngân hàng/tổ chức phát hành, số tài khoản và tên chủ tài khoản' }, 400);
      }
      const accType =
        body.account_type === 'credit_card' || body.account_type === 'ewallet' ? body.account_type : 'bank';
      const creditLimit =
        accType === 'credit_card' ? Math.max(0, Math.round(Number(body.credit_limit || 0))) : 0;
      const clampDay = (val: unknown): number | null => {
        if (val === null || val === undefined || val === '') return null;
        const n = Math.trunc(Number(val));
        return Number.isFinite(n) && n >= 1 && n <= 31 ? n : null;
      };
      const stmtDay = accType === 'credit_card' ? clampDay(body.statement_day) ?? 25 : null;
      const dueDay = accType === 'credit_card' ? clampDay(body.payment_due_day) ?? 10 : null;
      const cashbackRate = accType === 'credit_card' ? Math.max(0, Math.min(100, Number(body.cashback_rate_pct || 0))) : 0;
      const cashbackCap = accType === 'credit_card' ? Math.max(0, Math.round(Number(body.cashback_cap_monthly || 0))) : 0;
      const dueRemEnabled = accType === 'credit_card' && Boolean(body.due_reminder_enabled) ? 1 : 0;
      const dueRemDays = accType === 'credit_card' && body.due_reminder_days_before !== undefined
        ? Math.max(0, Math.min(30, Math.round(Number(body.due_reminder_days_before))))
        : 3;
      const aliases = parseAccountAliases(body.aliases);
      const nowIso = new Date().toISOString();
      const bankDisplayName = body.bank_name?.trim() || bank.shortName;
      const insertStmt = env.DB
        .prepare(
          `INSERT INTO bank_accounts (
            bank_code, bank_bin, bank_name, account_number, account_holder, default_prefix,
            aliases_json, account_type, credit_limit, statement_day, payment_due_day, cashback_rate_pct, cashback_cap_monthly, due_reminder_enabled, due_reminder_days_before, is_default, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          bank.code,
          bank.bin,
          bankDisplayName,
          accNum,
          body.account_holder.trim().toUpperCase(),
          (body.default_prefix || 'DH').trim().toUpperCase(),
          JSON.stringify(aliases),
          accType,
          creditLimit,
          stmtDay,
          dueDay,
          cashbackRate,
          cashbackCap,
          dueRemEnabled,
          dueRemDays,
          body.is_default ? 1 : 0,
          nowIso,
        );
      if (body.is_default) {
        await env.DB.batch([
          env.DB.prepare('UPDATE bank_accounts SET is_default = 0'),
          insertStmt,
        ]);
      } else {
        await insertStmt.run();
      }
      if (
        accType !== 'credit_card' &&
        body.initial_balance !== undefined &&
        body.initial_balance !== null &&
        String(body.initial_balance).trim() !== '' &&
        Number.isFinite(Number(body.initial_balance))
      ) {
        const initBal = Math.round(Number(body.initial_balance));
        await env.DB
          .prepare(
            `INSERT INTO transactions (
              order_id, reference_code, amount, bank_code, bank_name, account_number,
              sender_name, transaction_type, transaction_date, description, balance_after,
              source, webhook_status, exclude_from_report, raw_data, created_at
            ) VALUES (NULL, NULL, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 'manual', 'no_endpoint', 1, '', ?)`,
          )
          .bind(
            Math.abs(initBal),
            bank.code,
            bankDisplayName,
            accNum,
            initBal >= 0 ? 'credit' : 'debit',
            nowIso,
            'Số dư ban đầu khi tạo tài khoản',
            initBal,
            nowIso,
          )
          .run();
        invalidateTransactionCaches(env.DB);
      }
      invalidateBankAccountsCache(env.DB);
      return json({ data: await listBankAccounts(env.DB) }, 201);
    }
  }

  const bankAccMatch = path.match(/^\/api\/bank-accounts\/(\d+)(?:\/(default))?$/);
  if (bankAccMatch && bankAccMatch[2] === 'default' && method === 'POST') {
    const id = Number(bankAccMatch[1]);
    const exists = await env.DB.prepare('SELECT id FROM bank_accounts WHERE id = ?').bind(id).first<{ id: number }>();
    if (!exists) return json({ error: 'Không tìm thấy tài khoản ngân hàng' }, 404);
    await env.DB.batch([
      env.DB.prepare('UPDATE bank_accounts SET is_default = 0'),
      env.DB.prepare('UPDATE bank_accounts SET is_default = 1 WHERE id = ?').bind(id),
    ]);
    invalidateBankAccountsCache(env.DB);
    return json({ data: await listBankAccounts(env.DB) });
  }
  if (method === 'PUT' && bankAccMatch && !bankAccMatch[2]) {
    const id = Number(bankAccMatch[1]);
    const existing = await env.DB
      .prepare(
        'SELECT id, bank_code, bank_name, account_number, account_holder, default_prefix, aliases_json, account_type, credit_limit, statement_day, payment_due_day, cashback_rate_pct, cashback_cap_monthly, due_reminder_enabled, due_reminder_days_before FROM bank_accounts WHERE id = ?',
      )
      .bind(id)
      .first<{
        id: number;
        bank_code: string;
        bank_name: string;
        account_number: string;
        account_holder: string;
        default_prefix: string;
        aliases_json?: string;
        account_type?: string;
        credit_limit?: number;
        statement_day?: number | null;
        payment_due_day?: number | null;
        cashback_rate_pct?: number;
        cashback_cap_monthly?: number;
        due_reminder_enabled?: number;
        due_reminder_days_before?: number;
      }>();
    if (!existing) return json({ error: 'Không tìm thấy tài khoản ngân hàng' }, 404);
    const body = await readJsonBody<{
      account_number?: string;
      migrate_transactions?: boolean;
      aliases?: string[] | string;
      account_holder?: string;
      default_prefix?: string;
      account_type?: string;
      credit_limit?: number;
      statement_day?: number | null;
      payment_due_day?: number | null;
      cashback_rate_pct?: number;
      cashback_cap_monthly?: number;
      due_reminder_enabled?: boolean;
      due_reminder_days_before?: number;
      latest_balance?: number | null;
    }>(request);
    let nextAccountNumber = existing.account_number;
    let accountNumberChanged = false;
    if (body.account_number !== undefined) {
      const normalizedAcc = normalizeAccountNumber(body.account_number);
      if (!normalizedAcc || normalizedAcc.length < 3) {
        return json({ error: 'Số tài khoản không hợp lệ (tối thiểu 3 ký tự)' }, 400);
      }
      if (normalizedAcc !== existing.account_number) {
        const duplicate = await env.DB
          .prepare('SELECT id FROM bank_accounts WHERE UPPER(bank_code) = UPPER(?) AND account_number = ? AND id != ? LIMIT 1')
          .bind(existing.bank_code, normalizedAcc, id)
          .first<{ id: number }>();
        if (duplicate) {
          return json({ error: `Số tài khoản ${normalizedAcc} đã tồn tại ở ${existing.bank_name}` }, 409);
        }
        nextAccountNumber = normalizedAcc;
        accountNumberChanged = true;
      }
    }
    const nextHolder =
      body.account_holder !== undefined && body.account_holder.trim()
        ? body.account_holder.trim().toUpperCase()
        : existing.account_holder;
    const nextPrefix =
      body.default_prefix !== undefined && body.default_prefix.trim()
        ? body.default_prefix.trim().toUpperCase()
        : existing.default_prefix;
    const nextAliases =
      body.aliases !== undefined ? JSON.stringify(parseAccountAliases(body.aliases)) : existing.aliases_json || '[]';
    const nextType =
      body.account_type !== undefined
        ? body.account_type === 'credit_card' || body.account_type === 'ewallet'
          ? body.account_type
          : 'bank'
        : existing.account_type || 'bank';
    const clampDay = (val: unknown): number | null => {
      if (val === null || val === undefined || val === '') return null;
      const n = Math.trunc(Number(val));
      return Number.isFinite(n) && n >= 1 && n <= 31 ? n : null;
    };
    const nextLimit =
      nextType === 'credit_card'
        ? body.credit_limit !== undefined
          ? Math.max(0, Math.round(Number(body.credit_limit || 0)))
          : Math.max(0, Number(existing.credit_limit || 0))
        : 0;
    const nextStmtDay =
      nextType === 'credit_card'
        ? body.statement_day !== undefined
          ? clampDay(body.statement_day)
          : existing.statement_day ?? 25
        : null;
    const nextDueDay =
      nextType === 'credit_card'
        ? body.payment_due_day !== undefined
          ? clampDay(body.payment_due_day)
          : existing.payment_due_day ?? 10
        : null;
    const nextCashbackRate =
      nextType === 'credit_card'
        ? body.cashback_rate_pct !== undefined
          ? Math.max(0, Math.min(100, Number(body.cashback_rate_pct || 0)))
          : Math.max(0, Number(existing.cashback_rate_pct || 0))
        : 0;
    const nextCashbackCap =
      nextType === 'credit_card'
        ? body.cashback_cap_monthly !== undefined
          ? Math.max(0, Math.round(Number(body.cashback_cap_monthly || 0)))
          : Math.max(0, Number(existing.cashback_cap_monthly || 0))
        : 0;
    const nextDueRemEnabled =
      nextType === 'credit_card'
        ? body.due_reminder_enabled !== undefined
          ? body.due_reminder_enabled ? 1 : 0
          : Number(existing.due_reminder_enabled || 0)
        : 0;
    const nextDueRemDays =
      nextType === 'credit_card'
        ? body.due_reminder_days_before !== undefined
          ? Math.max(0, Math.min(30, Math.round(Number(body.due_reminder_days_before))))
          : Number(existing.due_reminder_days_before ?? 3)
        : 3;
    await env.DB
      .prepare(
        'UPDATE bank_accounts SET account_number = ?, account_holder = ?, default_prefix = ?, aliases_json = ?, account_type = ?, credit_limit = ?, statement_day = ?, payment_due_day = ?, cashback_rate_pct = ?, cashback_cap_monthly = ?, due_reminder_enabled = ?, due_reminder_days_before = ? WHERE id = ?',
      )
      .bind(nextAccountNumber, nextHolder, nextPrefix, nextAliases, nextType, nextLimit, nextStmtDay, nextDueDay, nextCashbackRate, nextCashbackCap, nextDueRemEnabled, nextDueRemDays, id)
      .run();
    let migratedTxCount = 0;
    if (accountNumberChanged) {
      if (body.migrate_transactions !== false) {
        const txRes = await env.DB
          .prepare('UPDATE transactions SET account_number = ? WHERE UPPER(bank_code) = UPPER(?) AND account_number = ?')
          .bind(nextAccountNumber, existing.bank_code, existing.account_number)
          .run();
        migratedTxCount = Number(txRes.meta?.changes || 0);
        await env.DB
          .prepare('UPDATE payment_links SET account_number = ? WHERE UPPER(bank_code) = UPPER(?) AND account_number = ?')
          .bind(nextAccountNumber, existing.bank_code, existing.account_number)
          .run();
      }
      await env.DB.batch([
        env.DB
          .prepare('DELETE FROM account_balance_snapshots WHERE UPPER(bank_code) = UPPER(?) AND account_number IN (?, ?)')
          .bind(existing.bank_code, existing.account_number, nextAccountNumber),
        env.DB
          .prepare(
            `INSERT OR REPLACE INTO account_balance_snapshots (
               bank_code, account_number, bank_name, last_tx_at, latest_balance, latest_balance_at, latest_balance_tx_id
             )
             WITH latest_tx AS (
               SELECT COALESCE(bank_code, '') AS bank_code, COALESCE(account_number, '') AS account_number,
                 bank_name, transaction_date AS last_tx_at,
                 ROW_NUMBER() OVER (PARTITION BY COALESCE(bank_code, ''), COALESCE(account_number, '') ORDER BY transaction_date DESC, id DESC) AS rn
               FROM transactions
               WHERE UPPER(COALESCE(bank_code, '')) = UPPER(?) AND COALESCE(account_number, '') IN (?, ?)
             ),
             latest_bal AS (
               SELECT COALESCE(bank_code, '') AS bank_code, COALESCE(account_number, '') AS account_number,
                 bank_name, balance_after, transaction_date AS latest_balance_at, id AS latest_balance_tx_id,
                 ROW_NUMBER() OVER (PARTITION BY COALESCE(bank_code, ''), COALESCE(account_number, '') ORDER BY transaction_date DESC, id DESC) AS rn
               FROM transactions
               WHERE balance_after IS NOT NULL
                 AND UPPER(COALESCE(bank_code, '')) = UPPER(?) AND COALESCE(account_number, '') IN (?, ?)
             )
             SELECT
               t.bank_code,
               t.account_number,
               COALESCE(b.bank_name, t.bank_name),
               t.last_tx_at,
               b.balance_after,
               b.latest_balance_at,
               b.latest_balance_tx_id
             FROM latest_tx t
             LEFT JOIN latest_bal b ON b.bank_code = t.bank_code AND b.account_number = t.account_number AND b.rn = 1
             WHERE t.rn = 1`,
          )
          .bind(
            existing.bank_code,
            existing.account_number,
            nextAccountNumber,
            existing.bank_code,
            existing.account_number,
            nextAccountNumber,
          ),
      ]);
      invalidateTransactionCaches(env.DB);
    }
    if (
      nextType !== 'credit_card' &&
      body.latest_balance !== undefined &&
      body.latest_balance !== null &&
      String(body.latest_balance).trim() !== '' &&
      Number.isFinite(Number(body.latest_balance))
    ) {
      const targetBal = Math.round(Number(body.latest_balance));
      const snap = await env.DB
        .prepare(
          `SELECT
             s.latest_balance,
             CASE
               WHEN s.latest_balance IS NOT NULL AND s.latest_balance_at IS NOT NULL THEN
                 COALESCE((
                   SELECT SUM(CASE WHEN t.transaction_type = 'debit' THEN -t.amount ELSE t.amount END)
                   FROM transactions t
                   WHERE COALESCE(t.bank_code, '') = s.bank_code
                     AND COALESCE(t.account_number, '') = s.account_number
                     AND t.balance_after IS NULL
                     AND (
                       t.transaction_date > s.latest_balance_at
                       OR (t.transaction_date = s.latest_balance_at AND t.id > COALESCE(s.latest_balance_tx_id, 0))
                     )
                 ), 0)
               ELSE 0
             END AS post_anchor_delta
           FROM account_balance_snapshots s
           WHERE s.bank_code = ? AND s.account_number = ?
           LIMIT 1`,
        )
        .bind(existing.bank_code, nextAccountNumber)
        .first<{ latest_balance: number | null; post_anchor_delta?: number | null }>();
      const prevBal =
        snap && snap.latest_balance !== null && snap.latest_balance !== undefined
          ? Math.round(Number(snap.latest_balance) + Number(snap.post_anchor_delta || 0))
          : null;
      if (prevBal === null || targetBal !== prevBal) {
        const diff = prevBal === null ? targetBal : targetBal - prevBal;
        const nowIso = new Date().toISOString();
        await env.DB
          .prepare(
            `INSERT INTO transactions (
              order_id, reference_code, amount, bank_code, bank_name, account_number,
              sender_name, transaction_type, transaction_date, description, balance_after,
              source, webhook_status, exclude_from_report, raw_data, created_at
            ) VALUES (NULL, NULL, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 'manual', 'no_endpoint', 1, '', ?)`,
          )
          .bind(
            Math.abs(diff),
            existing.bank_code,
            existing.bank_name,
            nextAccountNumber,
            diff >= 0 ? 'credit' : 'debit',
            nowIso,
            prevBal === null ? 'Cập nhật số dư ban đầu' : 'Điều chỉnh số dư gần nhất / đối soát',
            targetBal,
            nowIso,
          )
          .run();
        invalidateTransactionCaches(env.DB);
      }
    }
    invalidateBankAccountsCache(env.DB);
    return json({ data: await listBankAccounts(env.DB), migrated_transactions: migratedTxCount });
  }
  if (method === 'DELETE' && bankAccMatch && !bankAccMatch[2]) {
    const qDelTx = url.searchParams.get('delete_transactions');
    let deleteTransactions = qDelTx === '1' || qDelTx === 'true';
    if (!deleteTransactions) {
      const body = await readJsonBody<{ delete_transactions?: boolean }>(request).catch(() => ({}));
      if (body && typeof body === 'object' && 'delete_transactions' in body && body.delete_transactions) {
        deleteTransactions = true;
      }
    }
    const out = await deleteBankAccountWithOptions(env.DB, Number(bankAccMatch[1]), {
      deleteTransactions,
    });
    return json({ ok: true, data: out });
  }


  const txPreciousMatch = path.match(/^\/api\/transactions\/(\d+)\/precious$/);
  if (txPreciousMatch && method === 'GET') {
    const holding = await getPreciousHoldingByTransactionId(env.DB, Number(txPreciousMatch[1]));
    return json({ data: holding });
  }

  const txToPreciousMatch = path.match(/^\/api\/transactions\/(\d+)\/to-precious$/);
  if (txToPreciousMatch && method === 'POST') {
    const transactionId = Number(txToPreciousMatch[1]);
    const body = await readJsonBody<{
      asset_type?: 'gold' | 'silver' | 'fx';
      quote_code?: string;
      brand_name?: string;
      unit?: string;
      quantity?: number;
      unit_price?: number;
      note?: string | null;
      exclude_from_report?: boolean;
    }>(request);
    try {
      const out = await convertTransactionToPreciousHolding(env.DB, {
        transactionId,
        asset_type: body.asset_type === 'silver' ? 'silver' : body.asset_type === 'fx' ? 'fx' : 'gold',
        quote_code: String(body.quote_code || ''),
        brand_name: String(body.brand_name || ''),
        unit: String(body.unit || (body.asset_type === 'silver' ? 'lượng' : body.asset_type === 'fx' ? 'VND' : 'chỉ')),
        quantity: body.quantity !== undefined ? Number(body.quantity) : undefined,
        unit_price: body.unit_price !== undefined ? Number(body.unit_price) : undefined,
        note: body.note ?? null,
        exclude_from_report: Boolean(body.exclude_from_report),
      });
      return json({ data: out }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi liên kết giao dịch sang Sổ Vàng & Bạc' }, 400);
    }
  }

  const txCcRepayMatch = path.match(/^\/api\/transactions\/(\d+)\/credit-card-repay$/);
  if (txCcRepayMatch && method === 'POST') {
    const transactionId = Number(txCcRepayMatch[1]);
    const body = await readJsonBody<{ card_id?: number; note?: string }>(request);
    try {
      const out = await convertTransactionToCreditCardRepayment(env.DB, {
        transactionId,
        cardId: Number(body.card_id || 0),
        note: body.note,
      });
      return json({ data: out }, 201);
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Lỗi chuyển giao dịch thành thanh toán thẻ' },
        400,
      );
    }
  }


  // Wallets & Internal Transfers (Quản lý ví & điều chuyển)
  if (path === '/api/wallets') {
    if (method === 'GET') {
      return json({ data: await listWalletsOverview(env.DB) });
    }
    if (method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const created = await createWallet(env.DB, body as never);
        return json({ data: created }, 201);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể tạo ví' }, 400);
      }
    }
  }
  if (path === '/api/wallets/transfers' && method === 'POST') {
    const body = await readJsonBody<Record<string, unknown>>(request);
    try {
      const transfer = await createWalletTransfer(env.DB, body as never);
      return json({ data: transfer }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Điều chuyển thất bại' }, 400);
    }
  }
  const walletTransferDelMatch = path.match(/^\/api\/wallets\/transfers\/(\d+)$/);
  if (walletTransferDelMatch && method === 'DELETE') {
    const transferId = Number(walletTransferDelMatch[1]);
    const delTx = url.searchParams.get('delete_transactions') !== '0';
    try {
      const out = await deleteWalletTransfer(env.DB, transferId, delTx);
      return json(out);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Xoá lệnh điều chuyển thất bại' }, 400);
    }
  }
  const walletMatch = path.match(/^\/api\/wallets\/(\d+)(?:\/(transactions|link-transactions))?$/);
  if (walletMatch) {
    const walletId = Number(walletMatch[1]);
    const action = walletMatch[2];
    if (!action && method === 'PUT') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const updated = await updateWallet(env.DB, walletId, body as never);
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể cập nhật ví' }, 400);
      }
    }
    if (!action && method === 'DELETE') {
      await deleteWallet(env.DB, walletId);
      return json({ ok: true });
    }
    if (action === 'transactions' && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') || 40);
      return json({ data: await listWalletTransactions(env.DB, walletId, limit) });
    }
    if (action === 'transactions' && method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const out = await createWalletTransaction(env.DB, walletId, body as never);
        return json({ data: out }, 201);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể ghi giao dịch ví' }, 400);
      }
    }
    if (action === 'link-transactions' && method === 'POST') {
      const body = await readJsonBody<{ tx_ids?: number[]; action?: 'link' | 'unlink' }>(request);
      try {
        const out = await linkTransactionsToWallet(
          env.DB,
          walletId,
          Array.isArray(body?.tx_ids) ? body.tx_ids : [],
          body?.action === 'unlink' ? 'unlink' : 'link',
        );
        return json({ data: out });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Liên kết giao dịch thất bại' }, 400);
      }
    }
  }

  // Savings Books (Sổ tiết kiệm)
  if (path === '/api/savings') {
    if (method === 'GET') {
      return json({ data: await listSavingsOverview(env.DB) });
    }
    if (method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const created = await createSavingsBook(env.DB, body as never);
        return json({ data: created }, 201);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể tạo sổ tiết kiệm' }, 400);
      }
    }
  }
  const savingsMatch = path.match(/^\/api\/savings\/(\d+)(?:\/(settle|rollover))?$/);
  if (savingsMatch) {
    const savingsId = Number(savingsMatch[1]);
    const action = savingsMatch[2];
    if (!action && method === 'GET') {
      try {
        return json({ data: await getSavingsBookSummary(env.DB, savingsId) });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không tìm thấy sổ tiết kiệm' }, 404);
      }
    }
    if (!action && method === 'PUT') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const updated = await updateSavingsBook(env.DB, savingsId, body as never);
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể cập nhật sổ tiết kiệm' }, 400);
      }
    }
    if (!action && method === 'DELETE') {
      await deleteSavingsBook(env.DB, savingsId);
      return json({ ok: true });
    }
    if (action === 'settle' && method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const settled = await settleSavingsBook(env.DB, savingsId, body as never);
        return json({ data: settled });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Tất toán sổ tiết kiệm thất bại' }, 400);
      }
    }
    if (action === 'rollover' && method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const out = await rolloverSavingsBook(env.DB, savingsId, body as never);
        return json({ data: out }, 201);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Tái tục sổ tiết kiệm thất bại' }, 400);
      }
    }
  }

  if (method === 'GET' && path === '/api/credit-cards') {
    return json({ data: await listCreditCardSummaries(env.DB) });
  }
  if (method === 'POST' && path === '/api/credit-cards/scan') {
    const result = await scanAndAutoCreateCreditCards(env.DB);
    return json({ ok: true, data: result });
  }
  const ccRepayMatch = path.match(/^\/api\/credit-cards\/(\d+)\/repay$/);
  if (ccRepayMatch && method === 'POST') {
    const cardId = Number(ccRepayMatch[1]);
    const body = await readJsonBody<{
      amount?: number;
      from_account_id?: number | null;
      note?: string;
      paid_at?: string;
    }>(request);
    try {
      const out = await repayCreditCard(env.DB, {
        cardId,
        amount: Number(body.amount || 0),
        fromAccountId: body.from_account_id ? Number(body.from_account_id) : null,
        note: body.note,
        paidAt: body.paid_at,
      });
      return json({ data: out }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi thanh toán thẻ tín dụng' }, 400);
    }
  }

  const ccInstCreateMatch = path.match(/^\/api\/credit-cards\/(\d+)\/installments$/);
  if (ccInstCreateMatch && method === 'POST') {
    const cardId = Number(ccInstCreateMatch[1]);
    const body = await readJsonBody<{
      title?: string;
      total_amount?: number;
      total_months?: number;
      paid_months?: number;
      start_date?: string;
      interest_rate_pct?: number;
      fee_amount?: number;
      purchase_date?: string;
      converted_date?: string;
      origin_transaction_id?: number | null;
      refund_transaction_id?: number | null;
      note?: string;
    }>(request);
    try {
      const created = await createCreditCardInstallment(env.DB, {
        cardId,
        title: String(body.title || ''),
        totalAmount: Number(body.total_amount || 0),
        totalMonths: Number(body.total_months || 0),
        paidMonths: body.paid_months !== undefined ? Number(body.paid_months) : 0,
        startDate: body.start_date,
        interestRatePct: body.interest_rate_pct !== undefined ? Number(body.interest_rate_pct) : 0,
        feeAmount: body.fee_amount !== undefined ? Number(body.fee_amount) : 0,
        purchaseDate: body.purchase_date,
        convertedDate: body.converted_date,
        originTransactionId: body.origin_transaction_id ?? null,
        refundTransactionId: body.refund_transaction_id ?? null,
        note: body.note,
      });
      return json({ data: created }, 201);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi tạo kế hoạch trả góp' }, 400);
    }
  }
  const ccInstPaymentDeleteMatch = path.match(/^\/api\/credit-cards\/installments\/payments\/(\d+)$/);
  if (ccInstPaymentDeleteMatch && method === 'DELETE') {
    try {
      const out = await unlinkCreditCardInstallmentPayment(env.DB, Number(ccInstPaymentDeleteMatch[1]));
      return json({ data: out });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi hoàn tác kỳ trả góp' }, 400);
    }
  }
  const ccInstActionMatch = path.match(/^\/api\/credit-cards\/installments\/(\d+)(?:\/(advance))?$/);
  if (ccInstActionMatch && ccInstActionMatch[2] === 'advance' && method === 'POST') {
    const planId = Number(ccInstActionMatch[1]);
    const body = await readJsonBody<{
      record_transaction?: boolean;
      transaction_id?: number | null;
      paid_at?: string;
      note?: string;
      amount?: number;
      exclude_from_report?: boolean;
    }>(request);
    try {
      const out = await advanceCreditCardInstallment(env.DB, planId, Boolean(body.record_transaction), {
        transactionId: body.transaction_id ?? null,
        paidAt: body.paid_at,
        note: body.note,
        amount: body.amount,
        excludeFromReport: body.exclude_from_report,
      });
      return json({ data: out });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi cập nhật kỳ trả góp' }, 400);
    }
  }
  if (ccInstActionMatch && !ccInstActionMatch[2] && method === 'PATCH') {
    const planId = Number(ccInstActionMatch[1]);
    const body = await readJsonBody<{
      title?: string;
      interest_rate_pct?: number;
      fee_amount?: number;
      purchase_date?: string;
      converted_date?: string;
      origin_transaction_id?: number | null;
      refund_transaction_id?: number | null;
      note?: string;
    }>(request);
    try {
      const out = await updateCreditCardInstallment(env.DB, planId, {
        title: body.title,
        interestRatePct: body.interest_rate_pct,
        feeAmount: body.fee_amount,
        purchaseDate: body.purchase_date,
        convertedDate: body.converted_date,
        originTransactionId: body.origin_transaction_id,
        refundTransactionId: body.refund_transaction_id,
        note: body.note,
      });
      return json({ data: out });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Lỗi cập nhật kế hoạch trả góp' }, 400);
    }
  }
  if (ccInstActionMatch && !ccInstActionMatch[2] && method === 'DELETE') {
    await deleteCreditCardInstallment(env.DB, Number(ccInstActionMatch[1]));
    return json({ ok: true });
  }

  // Payment Links & Order Reconciliation
  const paymentLinksRes = await handlePaymentLinksRoutes({
    request,
    env,
    url,
    method,
    path,
    user: adminAuth.user,
    json,
    readJsonBody,
  });
  if (paymentLinksRes) return paymentLinksRes;

  if (method === 'POST' && path === '/api/halftone/preset') {
    const body = await readJsonBody<Record<string, unknown>>(request);
    const sanitized = sanitizeHalftonePreset(body);
    if (!sanitized) {
      return json({ error: 'Dữ liệu Halftone Preset không hợp lệ' }, 400);
    }
    const settings = await getSettings(env.DB, env);
    const nextList = [
      sanitized,
      ...settings.halftone_presets.filter((p) => p.preset_id !== sanitized.preset_id),
    ].slice(0, 20);
    const updated = await updateSettings(env.DB, { halftone_presets: nextList }, env);
    return json({ ok: true, preset: sanitized, presets: updated.halftone_presets });
  }

  const halftoneDeleteMatch = path.match(/^\/api\/halftone\/preset\/([A-Za-z0-9_-]{1,48})$/);
  if (method === 'DELETE' && halftoneDeleteMatch) {
    const id = halftoneDeleteMatch[1];
    const settings = await getSettings(env.DB, env);
    const nextList = settings.halftone_presets.filter((p) => p.preset_id !== id);
    const updated = await updateSettings(env.DB, { halftone_presets: nextList }, env);
    return json({ ok: true, presets: updated.halftone_presets });
  }

  // Settings
  if (path === '/api/settings') {
    if (method === 'GET') {
      return json({ data: redactSettingsForClient(await getSettings(env.DB, env, { bypassCache: true })) });
    }
    if (method === 'PUT') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        if (typeof body.expected_revision === 'string' && body.expected_revision.trim()) {
          const currentForRev = await getSettings(env.DB, env);
          if (currentForRev.settings_revision && currentForRev.settings_revision !== body.expected_revision.trim()) {
            return json(
              {
                error: 'Cài đặt vừa được cập nhật từ tab hoặc thiết bị khác. Vui lòng bấm Làm mới trước khi lưu.',
                code: 'SETTINGS_CONFLICT',
              },
              409,
            );
          }
        }
        if (body.domain_lock_enabled !== undefined || body.allowed_domains !== undefined) {
          const current = await getSettings(env.DB, env);
          const nextEnabled =
            body.domain_lock_enabled !== undefined
              ? Boolean(body.domain_lock_enabled)
              : current.domain_lock_enabled;
          const nextDomains =
            body.allowed_domains !== undefined
              ? parseAllowedDomains(body.allowed_domains)
              : current.allowed_domains;
          const check = validateDomainLockConfig({
            enabled: nextEnabled,
            allowedDomains: nextDomains,
            currentHost: url.hostname,
          });
          if (!check.ok) {
            return json({ error: check.error }, 400);
          }
        }
        const updated = await updateSettings(env.DB, body, env);
        if (body.telegram_miniapp_enabled !== undefined && updated.telegram_bot_token.trim()) {
          await telegramApiCall(updated.telegram_bot_token.trim(), 'setChatMenuButton', {
            menu_button:
              updated.telegram_miniapp_enabled === false
                ? { type: 'commands' }
                : { type: 'web_app', text: 'Mở Web', web_app: { url: url.origin } },
          }).catch(() => {});
        }
        if (
          body.staff_viewer_enabled === false ||
          body.staff_viewer_token !== undefined ||
          body.staff_allowed_banks !== undefined
        ) {
          await revokeStaffRealtimeSockets(env);
          await deleteStaffPushSubscriptions(env.DB);
        }
        if (body.google_auth_enabled === false) {
          const revokedSids = await revokeGoogleAdminSessions(env.DB, null);
          if (revokedSids.length > 0) {
            await deletePushSubscriptionsForSessions(env.DB, revokedSids);
            await revokeAdminRealtimeSockets(env, { onlySessionIds: revokedSids });
          }
        } else if (body.admin_allowed_emails !== undefined && updated.google_auth_enabled) {
          const revokedSids = await revokeGoogleAdminSessions(
            env.DB,
            resolveAllowedAdminEmails(updated, env),
          );
          if (revokedSids.length > 0) {
            await deletePushSubscriptionsForSessions(env.DB, revokedSids);
            await revokeAdminRealtimeSockets(env, { onlySessionIds: revokedSids });
          }
        }
        return json({ data: redactSettingsForClient(updated) });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Cập nhật cài đặt không hợp lệ' }, 400);
      }
    }
  }

  if (method === 'GET' && path === '/api/backup') {
    const includeSecrets = url.searchParams.get('include_secrets') === '1' || url.searchParams.get('include_secrets') === 'true';
    const format = (url.searchParams.get('format') || 'json').toLowerCase() === 'sql' ? 'sql' : 'json';
    const compress = url.searchParams.get('compress') === '1' || url.searchParams.get('compress') === 'true';
    const backup = await exportFullBackup(env.DB, { includeSecrets });
    const dateStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    if (format === 'sql' || url.searchParams.get('download') === '1') {
      const artifact = await buildBackupArtifact({
        backup,
        prefix: 'finmark-backup',
        timestamp: dateStr,
        format,
        compress,
      });
      return new Response(artifact.body, {
        status: 200,
        headers: {
          'Content-Type': artifact.contentType,
          'Content-Disposition': `attachment; filename="${artifact.fileName}"`,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        },
      });
    }
    return json({ data: backup });
  }

  if (method === 'GET' && path === '/api/backup/s3/list') {
    try {
      const settings = await getSettings(env.DB, env);
      const items = await s3ListBackupObjects({
        endpoint: settings.backup_s3_endpoint,
        region: settings.backup_s3_region,
        bucket: settings.backup_s3_bucket,
        prefix: settings.backup_s3_prefix,
        accessKeyId: settings.backup_s3_access_key,
        secretAccessKey: settings.backup_s3_secret_key,
        allowLocal,
      });
      return json({ data: items });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không tải được danh sách sao lưu từ S3/R2' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/backup/s3/upload') {
    try {
      const body = await readJsonBody<{
        include_secrets?: boolean;
        password?: string;
        format?: 'json' | 'sql';
        compress?: boolean;
      }>(request).catch(
        () => ({} as { include_secrets?: boolean; password?: string; format?: 'json' | 'sql'; compress?: boolean }),
      );
      const includeSecrets = body.include_secrets === true;
      const password = typeof body.password === 'string' ? body.password.trim() : '';
      const settings = await getSettings(env.DB, env);
      const format = body.format === 'sql' ? 'sql' : body.format === 'json' ? 'json' : (settings.backup_auto_format || 'json');
      const compress = body.compress !== undefined ? Boolean(body.compress) : settings.backup_auto_compress !== false;
      const backup = await exportFullBackup(env.DB, { includeSecrets });
      const ts = new Date(Date.now() + 7 * 3600 * 1000).toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const artifact = await buildBackupArtifact({
        backup,
        prefix: 'finmark-backup',
        timestamp: ts,
        format,
        compress,
        password,
      });
      const uploaded = await s3PutBackupObject(
        {
          endpoint: settings.backup_s3_endpoint,
          region: settings.backup_s3_region,
          bucket: settings.backup_s3_bucket,
          prefix: settings.backup_s3_prefix,
          accessKeyId: settings.backup_s3_access_key,
          secretAccessKey: settings.backup_s3_secret_key,
          allowLocal,
        },
        artifact.fileName,
        artifact.body,
        artifact.contentType,
      );
      const prunedCount = await pruneS3BackupsIfConfigured(
        {
          endpoint: settings.backup_s3_endpoint,
          region: settings.backup_s3_region,
          bucket: settings.backup_s3_bucket,
          prefix: settings.backup_s3_prefix,
          accessKeyId: settings.backup_s3_access_key,
          secretAccessKey: settings.backup_s3_secret_key,
          allowLocal,
        },
        settings,
      ).catch(() => 0);
      return json({
        ok: true,
        data: {
          key: uploaded.key,
          size: uploaded.size,
          encrypted: Boolean(password),
          exported_at: backup.exported_at,
          counts: backup.counts,
          pruned_count: prunedCount,
        },
      });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không thể tải bản sao lưu lên S3/R2' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/backup/s3/restore') {
    try {
      const body = await readJsonBody<{ key?: string; password?: string }>(request);
      const key = String(body.key || '').trim();
      const password = typeof body.password === 'string' ? body.password.trim() : '';
      if (!key) return json({ error: 'Thiếu key file sao lưu trên S3/R2' }, 400);
      const settings = await getSettings(env.DB, env);
      const rawBytes = await s3GetBackupObjectBytes(
        {
          endpoint: settings.backup_s3_endpoint,
          region: settings.backup_s3_region,
          bucket: settings.backup_s3_bucket,
          prefix: settings.backup_s3_prefix,
          accessKeyId: settings.backup_s3_access_key,
          secretAccessKey: settings.backup_s3_secret_key,
          allowLocal,
        },
        key,
      );
      const plainBackup = await decodeBackupBytes(rawBytes, key, password);
      const reauthErr = await checkRestoreCredentialReauth(request, env, plainBackup);
      if (reauthErr) return reauthErr;
      const result = await restoreFullBackup(env.DB, plainBackup);
      return json({ ok: true, data: result });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Khôi phục dữ liệu từ S3/R2 thất bại' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/backup/r2/list') {
    if (!env.BACKUP_BUCKET) {
      return json({ error: 'Chưa gắn Cloudflare R2 binding (BACKUP_BUCKET) trong wrangler.jsonc' }, 400);
    }
    const listed = await env.BACKUP_BUCKET.list({ prefix: 'backups/', limit: 50 });
    const items = (listed.objects || [])
      .map((obj) => ({
        key: obj.key,
        size: obj.size,
        lastModified: obj.uploaded ? obj.uploaded.toISOString() : '',
      }))
      .sort((a, b) => b.lastModified.localeCompare(a.lastModified));
    return json({ ok: true, data: items });
  }

  if (method === 'POST' && path === '/api/backup/r2/upload') {
    if (!env.BACKUP_BUCKET) {
      return json({ error: 'Chưa gắn Cloudflare R2 binding (BACKUP_BUCKET) trong wrangler.jsonc' }, 400);
    }
    try {
      const body = await readJsonBody<{
        include_secrets?: boolean;
        password?: string;
        format?: 'json' | 'sql';
        compress?: boolean;
      }>(request).catch(
        () => ({} as { include_secrets?: boolean; password?: string; format?: 'json' | 'sql'; compress?: boolean }),
      );
      const includeSecrets = Boolean(body?.include_secrets);
      const password = typeof body?.password === 'string' ? body.password.trim() : '';
      const r2Settings = await getSettings(env.DB, env);
      const format = body?.format === 'sql' ? 'sql' : body?.format === 'json' ? 'json' : (r2Settings.backup_auto_format || 'json');
      const compress = body?.compress !== undefined ? Boolean(body.compress) : r2Settings.backup_auto_compress !== false;
      const backup = await exportFullBackup(env.DB, { includeSecrets });
      const ts = new Date(Date.now() + 7 * 3600 * 1000).toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const artifact = await buildBackupArtifact({
        backup,
        prefix: 'finmark-backup',
        timestamp: ts,
        format,
        compress,
        password,
      });
      const key = `backups/${artifact.fileName}`;
      await env.BACKUP_BUCKET.put(key, artifact.body, {
        httpMetadata: { contentType: artifact.contentType },
      });
      const prunedCount = await pruneR2BackupsIfConfigured(env.BACKUP_BUCKET, r2Settings).catch(() => 0);
      return json({
        ok: true,
        data: {
          key,
          size: artifact.size,
          encrypted: Boolean(password),
          exported_at: backup.exported_at,
          checksum: backup.checksum,
          counts: backup.counts,
          pruned_count: prunedCount,
        },
      });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Đẩy sao lưu lên R2 thất bại' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/backup/r2/restore') {
    if (!env.BACKUP_BUCKET) {
      return json({ error: 'Chưa gắn Cloudflare R2 binding (BACKUP_BUCKET) trong wrangler.jsonc' }, 400);
    }
    try {
      const body = await readJsonBody<{ key?: string; password?: string }>(request);
      const key = String(body?.key || '').trim();
      const password = typeof body?.password === 'string' ? body.password.trim() : '';
      if (!key || !key.startsWith('backups/')) {
        return json({ error: 'Key sao lưu R2 không hợp lệ' }, 400);
      }
      const obj = await env.BACKUP_BUCKET.get(key);
      if (!obj) return json({ error: 'Không tìm thấy bản sao lưu trên R2' }, 404);
      const rawBytes = new Uint8Array(await obj.arrayBuffer());
      const plainBackup = await decodeBackupBytes(rawBytes, key, password);
      const reauthErr = await checkRestoreCredentialReauth(request, env, plainBackup);
      if (reauthErr) return reauthErr;
      const result = await restoreFullBackup(env.DB, plainBackup);
      return json({ ok: true, data: result });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Khôi phục từ R2 thất bại' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/backup/r2/auto-setup') {
    try {
      const body = await readJsonBody<{ api_token?: string; bucket?: string; prefix?: string }>(request);
      const apiToken = String(body?.api_token || '').trim();
      const bucketName = typeof body?.bucket === 'string' ? body.bucket.trim() : '';
      const prefix = typeof body?.prefix === 'string' ? body.prefix.trim() : 'finmark/';
      const result = await autoSetupCloudflareR2({
        apiToken,
        bucketName: bucketName || undefined,
        prefix,
      });
      await updateSettings(env.DB, {
        backup_s3_endpoint: result.endpoint,
        backup_s3_region: result.region,
        backup_s3_bucket: result.bucket,
        backup_s3_prefix: result.prefix,
        ...(result.access_key_id && result.secret_access_key
          ? {
              backup_s3_access_key: result.access_key_id,
              backup_s3_secret_key: result.secret_access_key,
            }
          : {}),
      }, env);
      return json({
        ok: true,
        data: {
          account_id: result.account_id,
          account_name: result.account_name,
          endpoint: result.endpoint,
          region: result.region,
          bucket: result.bucket,
          prefix: result.prefix,
          access_key_id: result.access_key_id,
          has_secret: Boolean(result.secret_access_key),
          bucket_created: result.bucket_created,
          verified: result.verified,
          warning: result.warning,
        },
      });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Tự động cấu hình R2 thất bại' }, 400);
    }
  }

  const MAX_BACKUP_BYTES = 25 * 1024 * 1024;

  if (method === 'POST' && path === '/api/backup/validate') {
    try {
      const body = await readJsonBody<{ backup?: unknown; sql?: string; password?: string }>(request, MAX_BACKUP_BYTES);
      let plainBackup: unknown;
      if (body && typeof body === 'object' && typeof body.sql === 'string') {
        plainBackup = parseSqlBackupToPayload(body.sql);
      } else {
        const raw = body && typeof body === 'object' && 'backup' in body ? body.backup : body;
        const password = typeof body?.password === 'string' ? body.password.trim() : '';
        plainBackup = isEncryptedBackupEnvelope(raw)
          ? await decryptBackupPayload(raw, password)
          : raw;
      }
      const validation = await validateBackupPayload(plainBackup);
      return json({ ok: validation.valid, data: validation });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Kiểm tra file sao lưu thất bại' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/restore') {
    try {
      const contentType = (request.headers.get('content-type') || '').toLowerCase();
      let plainBackup: unknown;
      if (contentType.includes('application/sql') || contentType.includes('text/plain')) {
        const sqlText = await readBoundedText(request, MAX_BACKUP_BYTES);
        plainBackup = parseSqlBackupToPayload(sqlText);
      } else {
        const body = await readJsonBody<{ backup?: unknown; sql?: string; password?: string }>(request, MAX_BACKUP_BYTES);
        if (body && typeof body === 'object' && typeof body.sql === 'string') {
          plainBackup = parseSqlBackupToPayload(body.sql);
        } else {
          const raw = body && typeof body === 'object' && 'backup' in body ? body.backup : body;
          const password = typeof body?.password === 'string' ? body.password.trim() : '';
          plainBackup = isEncryptedBackupEnvelope(raw)
            ? await decryptBackupPayload(raw, password)
            : raw;
        }
      }
      const reauthErr = await checkRestoreCredentialReauth(request, env, plainBackup);
      if (reauthErr) return reauthErr;
      const result = await restoreFullBackup(env.DB, plainBackup);
      return json({ ok: true, data: result });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Khôi phục dữ liệu thất bại' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/settings/reveal-ai-key') {
    const settings = await getSettings(env.DB, env);
    return json({
      ok: true,
      data: {
        ai_custom_api_key: settings.ai_custom_api_key || '',
        catalog_api_key: settings.catalog_api_key || '',
      },
    });
  }

  if (method === 'POST' && path === '/api/settings/reset-data') {
    const body = await readJsonBody<{
      scopes?: string[];
      reset_sequence?: boolean;
      password?: string;
      passkey?: { challenge?: string; credential?: unknown };
    }>(request, 65536);
    const suppliedPassword = String(body?.password || '');
    const suppliedPasskey =
      body?.passkey && typeof body.passkey === 'object' ? (body.passkey as Record<string, unknown>) : null;
    if (!suppliedPassword && !suppliedPasskey) {
      return json({ error: 'Vui lòng xác thực bằng Passkey hoặc nhập mật khẩu quản trị để reset dữ liệu' }, 400);
    }
    const clientIp = getClientIp(request);
    const rateKey = `reset:${clientIp}`;
    const rateCheck = await checkLoginRateLimit(env.DB, rateKey);
    if (!rateCheck.allowed) {
      return json(
        { error: `Xác thực sai quá nhiều lần. Vui lòng thử lại sau ${rateCheck.retryAfterSec} giây.` },
        429,
      );
    }
    if (suppliedPasskey) {
      const [pkStatus, pkData] = await passkeyRequest(env.DB, {
        path: '/api/auth/passkeys/login/verify',
        method: 'POST',
        origin: url.origin,
        appTitle: resolveAppTitle(await getSettings(env.DB, env), env),
        body: suppliedPasskey,
      });
      if (pkStatus !== 200 || !('verified' in pkData) || (pkData as { verified?: boolean }).verified !== true) {
        await recordLoginFailure(env.DB, rateKey);
        return json({ error: 'Xác thực Passkey thất bại hoặc đã hết hạn. Vui lòng thử lại hoặc dùng mật khẩu.' }, 403);
      }
    } else {
      const adminSecrets = await resolveRuntimeSecrets(env.DB, env);
      if (!(await verifyAdminPasswordInput(suppliedPassword, adminSecrets))) {
        await recordLoginFailure(env.DB, rateKey);
        return json({ error: 'Mật khẩu quản trị không chính xác' }, 403);
      }
    }
    await clearLoginFailures(env.DB, rateKey);

    const scopes = Array.isArray(body?.scopes) ? body.scopes : [];
    try {
      const result = await resetSelectedData(env.DB, {
        scopes,
        resetSequence: body?.reset_sequence !== false,
      });
      return json({ ok: true, data: result });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Reset dữ liệu thất bại' }, 400);
    }
  }

  if (method === 'GET' && path === '/api/settings/reveal-telegram-webhook-secret') {
    const settings = await getSettings(env.DB, env);
    let secret = (settings.telegram_webhook_secret || '').trim();
    if (!secret) {
      secret = generateRandomSecret('tgwh_', 20).replace(/[^A-Za-z0-9_-]/g, '');
      await updateSettings(env.DB, { telegram_webhook_secret: secret }, env);
    }
    return json({
      ok: true,
      data: {
        telegram_webhook_secret: secret,
      },
    });
  }

  if (method === 'POST' && path === '/api/settings/rotate-keys') {
    const body = await readJsonBody<{ target?: 'api_key' | 'hmac' | 'both' | 'staff_token' | 'mcp_key' }>(request);
    const target = body.target || 'both';
    const patch: Record<string, string> = {};
    if (target === 'api_key' || target === 'both') patch.ingest_api_key = generateRandomSecret('pp_live_', 16);
    if (target === 'hmac' || target === 'both') patch.ingest_hmac_secret = generateRandomSecret('whsec_', 16);
    if (target === 'staff_token') patch.staff_viewer_token = generateRandomSecret('stf_', 16);
    if (target === 'mcp_key') patch.mcp_api_key = generateRandomSecret('mcp_live_', 16);
    const updated = await updateSettings(env.DB, patch, env);
    if (target === 'staff_token') {
      await revokeStaffRealtimeSockets(env);
      await deleteStaffPushSubscriptions(env.DB);
    }
    return json({ data: redactSettingsForClient(updated) });
  }

  if (method === 'POST' && path === '/api/push/test') {
    const settings = await getSettings(env.DB, env);
    const res = await sendTestWebPush(env.DB, settings, allowLocal);
    return json({ data: res });
  }

  if (method === 'POST' && path === '/api/settings/report-exclude-apply') {
    const settings = await getSettings(env.DB, env);
    const body = await readJsonBody<{ rules?: unknown }>(request).catch(() => ({} as { rules?: unknown }));
    const rules = Array.isArray(body?.rules) ? body.rules : (settings.report_exclude_rules || []);
    const res = await applyReportExcludeRulesToExistingTransactions(env.DB, rules as never);
    return json({ ok: true, data: res });
  }

  if (method === 'POST' && path === '/api/settings/test-telegram') {
    const settings = await getSettings(env.DB, env);
    const sampleTx = {
      id: 999999,
      order_id: `${settings.order_prefixes[0] || 'DH'}8888`,
      reference_code: 'FT260000111222',
      amount: 150000,
      bank_code: 'ACB',
      bank_name: 'ACB',
      account_number: '1234567890',
      sender_name: 'TEST FINMARK',
      transaction_type: 'credit' as const,
      transaction_date: new Date().toISOString(),
      description: `${settings.order_prefixes[0] || 'DH'}8888 kiem tra ket noi Telegram`,
      balance_after: 5000000,
      source: 'webhook',
      webhook_status: 'success',
      raw_data: null,
      created_at: new Date().toISOString(),
    };
    const res = await sendTelegramTransactionAlert(settings, sampleTx);
    return json({ data: res }, res.ok ? 200 : 400);
  }

  if (method === 'GET' && path === '/api/telegram/webhook-info') {
    try {
      const info = await getTelegramWebhookInfo(env.DB, env);
      return json({ data: info });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không lấy được thông tin Webhook' }, 400);
    }
  }

  if (method === 'POST' && path === '/api/telegram/setup-webhook') {
    try {
      const res = await setupTelegramBotWebhook({
        db: env.DB,
        env,
        origin: url.origin,
      });
      return json({ data: res }, res.ok ? 200 : 400);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Không cài đặt được Telegram Webhook' }, 400);
    }
  }

  // Product / Service Catalog API (SSRF-protected remote sync + JSON mapping + saved preset menu)
  if (method === 'GET' && path === '/api/catalog/items') {
    const settings = await getSettings(env.DB, env);
    return json({ data: await loadMergedCatalog(settings, allowLocal) });
  }

  if (method === 'POST' && path === '/api/catalog/test') {
    const catRate = await consumeActionRateLimit(env.DB, `cat_test:${getClientIp(request)}`, 15, 60);
    if (!catRate.allowed) {
      return json(
        { error: `Kiểm tra API danh mục quá nhanh. Vui lòng thử lại sau ${catRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(catRate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{
      url?: string;
      api_key?: string;
      mapping?: Partial<CatalogFieldMapping>;
      raw_json?: string;
    }>(request, 256 * 1024);
    try {
      let rawPayload: unknown;
      if (typeof body.raw_json === 'string' && body.raw_json.trim()) {
        try {
          rawPayload = JSON.parse(body.raw_json);
        } catch {
          return json({ error: 'Nội dung JSON dán vào chưa đúng định dạng JSON hợp lệ' }, 400);
        }
      } else {
        const cleanUrl = String(body.url || '').trim();
        const settings = await getSettings(env.DB, env);
        const keyRes = resolveOriginBoundSecret({
          storedUrl: settings.catalog_api_url,
          storedSecret: settings.catalog_api_key,
          targetUrl: cleanUrl,
          submittedSecret: typeof body.api_key === 'string' ? body.api_key : undefined,
          allowLocal,
          secretLabel: 'API Key nguồn sản phẩm',
        });
        rawPayload = await fetchRemoteCatalogPayload(cleanUrl, keyRes.secret, allowLocal);
      }
      const report = inspectCatalogPayload(rawPayload, body.mapping);
      return json({ data: report });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Không kết nối được API danh sách sản phẩm' },
        400,
      );
    }
  }

  if (method === 'POST' && path === '/api/settings/fetch-logo') {
    const logoRate = await consumeActionRateLimit(env.DB, `logo_fetch:${getClientIp(request)}`, 12, 60);
    if (!logoRate.allowed) {
      return json(
        { error: `Tải ảnh logo quá nhanh. Vui lòng thử lại sau ${logoRate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(logoRate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{ url?: string }>(request, 8 * 1024);
    const cleanUrl = String(body.url || '').trim();
    if (!cleanUrl) {
      return json({ error: 'Vui lòng nhập đường dẫn ảnh logo (https://...)' }, 400);
    }
    try {
      assertAllowedWebhookUrl(cleanUrl, allowLocal);
      const res = await fetch(cleanUrl, {
        method: 'GET',
        headers: {
          Accept: 'image/png,image/jpeg,image/webp,image/*',
          'User-Agent': 'Finmark-LogoFetcher/1.0',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
      if (res.status >= 300 && res.status < 400) {
        return json({ error: 'Không hỗ trợ chuyển hướng (redirect) khi tải logo' }, 400);
      }
      if (!res.ok) {
        return json({ error: `Không tải được ảnh (mã lỗi ${res.status})` }, 400);
      }
      const rawMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp' && mime !== 'image/gif') {
        return json({ error: 'Chỉ hỗ trợ ảnh PNG, JPG, WebP hoặc GIF trực tiếp' }, 400);
      }
      const bytes = await readResponseBytesBounded(
        res,
        1.5 * 1024 * 1024,
        'Ảnh logo phải nhỏ hơn 1.5 MB',
      );
      if (bytes.byteLength === 0) {
        return json({ error: 'Ảnh logo phải nhỏ hơn 1.5 MB' }, 400);
      }
      if (!matchesImageMagicBytes(mime, bytes)) {
        return json({ error: 'Nội dung tải về không khớp chữ ký nhị phân của định dạng ảnh' }, 400);
      }
      return json({ data: { data_url: `data:${mime};base64,${bytesToBase64(bytes)}` } });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Không tải được ảnh logo từ đường dẫn này' },
        400,
      );
    }
  }

  if (method === 'POST' && path === '/api/settings/ai-models') {
    const rate = await consumeActionRateLimit(env.DB, `ai_models:${getClientIp(request)}`, 12, 60);
    if (!rate.allowed) {
      return json(
        { error: `Thao tác lấy danh sách model quá nhanh. Thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }
    const settings = await getSettings(env.DB, env);
    const body = await readJsonBody<{ base_url?: string; api_key?: string }>(request, 16 * 1024);
    const targetBaseUrl = (typeof body.base_url === 'string' ? body.base_url : settings.ai_custom_base_url).trim();
    if (!targetBaseUrl) {
      return json({ error: 'Vui lòng nhập Base URL trước khi lấy danh sách model' }, 400);
    }

    let resolvedKey: string;
    try {
      resolveOpenAiEndpoints(targetBaseUrl, allowLocal);
      resolvedKey = resolveSubmittedAiApiKey({
        storedBaseUrl: settings.ai_custom_base_url,
        storedApiKey: settings.ai_custom_api_key,
        targetBaseUrl,
        submittedApiKey: typeof body.api_key === 'string' ? body.api_key : undefined,
        allowLocal,
      }).apiKey;
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Base URL hoặc API Key không hợp lệ' }, 400);
    }

    try {
      const list = await fetchOpenAiCompatibleModels({
        baseUrl: targetBaseUrl,
        apiKey: resolvedKey,
        allowLocal,
      });
      return json({ data: list });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Không lấy được danh sách model từ máy chủ AI' },
        502,
      );
    }
  }

  if (method === 'POST' && path === '/api/settings/test-ai') {
    const rate = await consumeActionRateLimit(env.DB, `ai_test:${getClientIp(request)}`, 15, 60);
    if (!rate.allowed) {
      return json(
        { error: `Thử nghiệm AI quá nhanh. Thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }
    const settings = await getSettings(env.DB, env);
    const body = await readJsonBody<{
      text?: string;
      sender?: string;
      subject?: string;
      draft_ai?: {
        ai_provider?: AiProviderMode;
        ai_model?: string;
        ai_custom_base_url?: string;
        ai_custom_api_key?: string;
        ai_custom_text_model?: string;
        ai_custom_vision_model?: string;
        ai_workers_fallback?: boolean;
        ai_fallback_telegram_notify?: boolean;
        ai_classifier_prompt?: string;
        ai_classifier_user_prompt?: string;
      };
    }>(request, 32 * 1024);

    const draft = body.draft_ai;
    let effectiveSettings = settings;
    if (draft && typeof draft === 'object') {
      const nextProvider: AiProviderMode =
        draft.ai_provider === 'openai_compatible'
          ? 'openai_compatible'
          : draft.ai_provider === 'workers_ai'
            ? 'workers_ai'
            : settings.ai_provider;
      const nextBaseUrl =
        typeof draft.ai_custom_base_url === 'string'
          ? draft.ai_custom_base_url.trim().slice(0, 400)
          : settings.ai_custom_base_url;
      const nextTextModel =
        typeof draft.ai_custom_text_model === 'string'
          ? draft.ai_custom_text_model.trim().slice(0, 160)
          : settings.ai_custom_text_model;
      const nextVisionModel =
        typeof draft.ai_custom_vision_model === 'string'
          ? draft.ai_custom_vision_model.trim().slice(0, 160)
          : settings.ai_custom_vision_model;
      let resolvedKey = settings.ai_custom_api_key;
      try {
        if (nextBaseUrl) {
          resolveOpenAiEndpoints(nextBaseUrl, allowLocal);
        }
        resolvedKey = resolveSubmittedAiApiKey({
          storedBaseUrl: settings.ai_custom_base_url,
          storedApiKey: settings.ai_custom_api_key,
          targetBaseUrl: nextBaseUrl,
          submittedApiKey: typeof draft.ai_custom_api_key === 'string' ? draft.ai_custom_api_key : undefined,
          allowLocal,
        }).apiKey;
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Cấu hình API AI không hợp lệ' }, 400);
      }
      if (nextProvider === 'openai_compatible' && (!nextBaseUrl || !nextTextModel)) {
        return json({ error: 'Vui lòng nhập đủ Base URL và Tên Model trước khi chạy thử API AI riêng' }, 400);
      }
      effectiveSettings = {
        ...settings,
        ai_provider: nextProvider,
        ai_model: typeof draft.ai_model === 'string' && draft.ai_model.trim() ? draft.ai_model.trim() : settings.ai_model,
        ai_custom_base_url: nextBaseUrl,
        ai_custom_api_key: resolvedKey,
        ai_custom_text_model: nextTextModel,
        ai_custom_vision_model: nextVisionModel,
        ai_workers_fallback:
          typeof draft.ai_workers_fallback === 'boolean' ? draft.ai_workers_fallback : settings.ai_workers_fallback,
        ai_fallback_telegram_notify:
          typeof draft.ai_fallback_telegram_notify === 'boolean'
            ? draft.ai_fallback_telegram_notify
            : settings.ai_fallback_telegram_notify,
        ai_classifier_prompt:
          typeof draft.ai_classifier_prompt === 'string'
            ? draft.ai_classifier_prompt
            : settings.ai_classifier_prompt,
        ai_classifier_user_prompt:
          typeof draft.ai_classifier_user_prompt === 'string'
            ? draft.ai_classifier_user_prompt
            : settings.ai_classifier_user_prompt,
      };
    }

    const sampleText =
      body.text?.trim() ||
      'MoMo: Bạn vừa nhận được 284.416đ từ PHAM VAN B. Lời nhắn: DH2026 thanh toan hoa don';
    const sampleSender = body.sender?.trim() || 'MoMo';
    const sampleSubject = body.subject?.trim() || '';
    const regexParsed = parseBankNotification({
      sender: sampleSender,
      subject: sampleSubject,
      text: sampleText,
      customPrefixes: effectiveSettings.order_prefixes,
    });

    if (!isAiRuntimeAvailable(env, effectiveSettings)) {
      return json({
        data: {
          ok: false,
          ai_bound: false,
          provider: 'none',
          model: effectiveSettings.ai_model,
          used_ai: false,
          ai_reason: 'Workers AI binding chưa khả dụng ở môi trường hiện tại',
          parsed: regexParsed,
        },
      });
    }

    const t0 = Date.now();
    const aiRes = await classifyWithWorkersAi({
      waitUntil,
      ai: env.AI,
      model: effectiveSettings.ai_model,
      settings: effectiveSettings,
      allowLocal,
      sender: sampleSender,
      subject: sampleSubject,
      text: sampleText,
      customPrefixes: effectiveSettings.order_prefixes,
      fallback: regexParsed,
    });
    return json({
      data: {
        ok: aiRes.usedAi || (effectiveSettings.ai_provider === 'workers_ai' && Boolean(env.AI)),
        ai_bound: isAiRuntimeAvailable(env, effectiveSettings),
        provider: aiRes.providerUsed,
        model: aiRes.modelUsed,
        used_ai: aiRes.usedAi,
        ai_reason: aiRes.aiReason,
        ai_error: aiRes.aiError,
        latency_ms: Math.max(1, Date.now() - t0),
        endpoint_used: aiRes.endpointUsed,
        parsed: aiRes.result,
      },
    });
  }

  // Admin Parser Sandbox & Simulator
  if (method === 'POST' && path === '/api/sandbox/simulate') {
    const contentType = (request.headers.get('content-type') || '').toLowerCase();
    const commit = url.searchParams.get('commit') === 'true';
    const settings = await getSettings(env.DB, env);

    if (!contentType.includes('application/json')) {
      const rawBuffer = await readBoundedBuffer(request, MAX_EMAIL_BYTES);
      if (commit) {
        const outcome = await ingestRawMimeEmail({ db: env.DB, env, rawBuffer, waitUntil });
        return json({ data: outcome });
      }
      // Dry-run parse .eml
      const PostalMime = (await import('postal-mime')).default;
      const mime = await new PostalMime().parse(rawBuffer);
      const parsed = parseBankEmail({
        from: mime.from?.address || '',
        subject: mime.subject || '',
        text: mime.text || '',
        html: mime.html || '',
        customPrefixes: settings.order_prefixes,
      });
      return json({ data: { status: 'dry_run', parsed } });
    }

    const body = await readJsonBody<{
      mode?: 'email' | 'webhook';
      commit?: boolean;
      from?: string;
      subject?: string;
      text?: string;
      html?: string;
      webhook_payload?: Record<string, unknown>;
    }>(request, MAX_EMAIL_BYTES);
    const shouldCommit = Boolean(body.commit || commit);

    if (body.mode === 'webhook' && body.webhook_payload) {
      if (shouldCommit) {
        const rawStr = JSON.stringify(body.webhook_payload);
        const outcome = await ingestWebhookJson({
          db: env.DB,
          env,
          rawBody: rawStr,
          body: body.webhook_payload,
          waitUntil,
        });
        return json({ data: outcome });
      }
      const wp = unwrapNestedNotificationJson(body.webhook_payload);
      const effectivePrefixes = await resolveMergedOrderPrefixes(env.DB, settings);
      const freeText = String(wp.message || wp.text || wp.body || wp.content || wp.description || '');
      const isBatchCandidate =
        !wp.transaction && wp.transferAmount === undefined && wp.gateway === undefined && wp.amount === undefined;
      const wpSource = typeof wp.source === 'string' && wp.source.trim() ? wp.source : 'webhook';
      const wpOwner =
        typeof wp.owner_id === 'string' ? wp.owner_id : typeof wp.owner === 'string' ? wp.owner : undefined;
      const segments = isBatchCandidate ? splitNotificationBatch(freeText) : [];
      if (segments.length > 1) {
        const titleHint = String(wp.title || wp.subject || '');
        const sender = String(wp.sender || wp.appName || wp.bank || wp.from || titleHint || 'Webhook');
        const batchParsed = await Promise.all(
          segments.map(async (seg) => {
            const segUni = await tryUniversalRulesOverride({
              db: env.DB,
              payload: { ...wp, message: seg, text: seg },
              source: wpSource,
              sender,
              ownerId: wpOwner,
              customPrefixes: effectivePrefixes,
            });
            if (segUni?.stop && segUni.parsed) return segUni.parsed;
            const segParsed = parseBankNotification({
              sender,
              subject: titleHint,
              text: seg,
              customPrefixes: effectivePrefixes,
            });
            if ((!segParsed.is_transaction || segParsed.amount <= 0) && segUni?.validationErrorFallback) {
              return {
                ...segParsed,
                raw_fields: { ...segParsed.raw_fields, _validation_error: segUni.validationErrorFallback },
              };
            }
            return segParsed;
          }),
        );
        return json({
          data: {
            status: 'dry_run',
            message: `Tách được ${batchParsed.length} thông báo từ chuỗi gộp`,
            parsed: batchParsed[0],
            batch_count: batchParsed.length,
            batch_parsed: batchParsed,
          },
        });
      }
      const singleUni = await tryUniversalRulesOverride({
        db: env.DB,
        payload: wp,
        source: wpSource,
        sender: typeof wp.sender === 'string' ? wp.sender : typeof wp.from === 'string' ? wp.from : '',
        ownerId: wpOwner,
        customPrefixes: effectivePrefixes,
      });
      const { parsed: initialParsed, sender: wpSender, subject: wpSubject } = parseWebhookPayload(
        wp,
        effectivePrefixes,
      );
      let parsed: ParsedTransactionResult;
      if (singleUni?.stop && singleUni.parsed) {
        parsed = singleUni.parsed;
      } else {
        parsed =
          isBatchCandidate &&
          settings.ai_fallback_enabled &&
          isAiRuntimeAvailable(env, settings) &&
          shouldInvokeAiFallback(initialParsed, wpSubject || '', freeText)
            ? (
                await classifyWithWorkersAi({
                  ai: env.AI,
                  model: settings.ai_model,
                  settings,
                  allowLocal,
                  sender: wpSender,
                  subject: wpSubject || '',
                  text: freeText,
                  customPrefixes: effectivePrefixes,
                  fallback: initialParsed,
                })
              ).result
            : initialParsed;
        if ((!parsed.is_transaction || parsed.amount <= 0) && singleUni?.validationErrorFallback) {
          parsed = {
            ...parsed,
            raw_fields: { ...parsed.raw_fields, _validation_error: singleUni.validationErrorFallback },
          };
        }
      }
      return json({ data: { status: 'dry_run', parsed, batch_count: 1 } });
    }

    if (shouldCommit) {
      const outcome = await ingestJsonEmail({
        db: env.DB,
        env,
        body: {
          from: body.from,
          subject: body.subject,
          text: body.text,
          html: body.html,
        },
        waitUntil,
      });
      return json({ data: outcome });
    }

    const parsed = parseBankEmail({
      from: body.from || '',
      subject: body.subject || '',
      text: body.text || htmlToCleanText(body.html || ''),
      html: body.html || '',
      customPrefixes: settings.order_prefixes,
    });
    return json({ data: { status: 'dry_run', parsed } });
  }

  // Universal Notification Parser Rules, Testing & Logs
  if (path === '/api/parser/config' && method === 'GET') {
    const ownerId = resolveParserOwner(adminAuth, url);
    const [cfg, settings] = await Promise.all([
      getUniversalParserConfig(env.DB),
      getSettings(env.DB, env),
    ]);
    return json({
      data: filterConfigForOwner(cfg, ownerId),
      presets: UNIVERSAL_PARSER_PRESETS,
      owner_id: ownerId,
      ai_status: buildParserAiStatus(env, settings),
    });
  }

  if (path === '/api/parser/config' && method === 'PUT') {
    const body = await readJsonBody<{
      owner_id?: string;
      builtin_fallback_enabled?: boolean;
      rules?: Array<Record<string, unknown>>;
      saved_samples?: Array<Record<string, unknown>>;
    }>(request, 512 * 1024);
    const ownerId = resolveParserOwner(adminAuth, url, body.owner_id);
    const current = await getUniversalParserConfig(env.DB);
    const nowIso = new Date().toISOString();

    let nextRules = current.rules;
    if (Array.isArray(body.rules)) {
      const otherRules = current.rules.filter((r) => sanitizeOwnerId(r.owner_id) !== ownerId);
      const usedIds = new Set(otherRules.map((r) => r.id));
      const sanitizedOwnerRules: UniversalParserRule[] = [];
      for (const rawRule of body.rules.slice(0, 100)) {
        if (!rawRule || typeof rawRule !== 'object') {
          return json({ error: 'Quy tắc không hợp lệ' }, 400);
        }
        const existing =
          typeof rawRule.id === 'string'
            ? current.rules.find((r) => r.id === rawRule.id && sanitizeOwnerId(r.owner_id) === ownerId)
            : undefined;
        const res = sanitizeUniversalParserRuleInput(rawRule, existing, ownerId, nowIso);
        if (res.error || !res.rule) {
          return json({ error: res.error || 'Quy tắc không hợp lệ' }, 400);
        }
        let ruleObj = res.rule;
        if (usedIds.has(ruleObj.id)) {
          ruleObj = {
            ...ruleObj,
            id: `upr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          };
        }
        usedIds.add(ruleObj.id);
        sanitizedOwnerRules.push(ruleObj);
      }
      nextRules = [...otherRules, ...sanitizedOwnerRules];
    }

    let nextSamples = current.saved_samples;
    if (Array.isArray(body.saved_samples)) {
      const otherSamples = current.saved_samples.filter((s) => sanitizeOwnerId(s.owner_id) !== ownerId);
      const usedSampleIds = new Set(otherSamples.map((s) => s.id));
      const parsedTmp = parseUniversalParserConfigJson(
        JSON.stringify({ saved_samples: body.saved_samples }),
      );
      const ownerSamples: UniversalParserSample[] = parsedTmp.saved_samples.slice(0, 100).map((s) => {
        let sampleId = (s.id || '').trim();
        if (!sampleId || usedSampleIds.has(sampleId)) {
          sampleId = `ups_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        }
        usedSampleIds.add(sampleId);
        return {
          ...s,
          id: sampleId,
          owner_id: ownerId,
          created_at: s.created_at || nowIso,
        };
      });
      nextSamples = [...otherSamples, ...ownerSamples];
    }

    const nextConfig: UniversalParserConfig = {
      schema_version: current.schema_version,
      builtin_fallback_enabled:
        ownerId === 'default' && typeof body.builtin_fallback_enabled === 'boolean'
          ? body.builtin_fallback_enabled
          : current.builtin_fallback_enabled,
      rules: nextRules,
      saved_samples: nextSamples,
    };
    const saved = await saveUniversalParserConfig(env.DB, nextConfig);
    return json({ data: filterConfigForOwner(saved, ownerId) });
  }

  if (path === '/api/parser/rules' && method === 'POST') {
    const body = await readJsonBody<Record<string, unknown>>(request, 512 * 1024);
    const ownerId = resolveParserOwner(adminAuth, url, body.owner_id);
    const cfg = await getUniversalParserConfig(env.DB);
    const ownerCount = cfg.rules.filter((r) => sanitizeOwnerId(r.owner_id) === ownerId).length;
    if (ownerCount >= 100) {
      return json({ error: 'Đã đạt tối đa 100 quy tắc cho mỗi người dùng' }, 400);
    }
    const nowIso = new Date().toISOString();
    const res = sanitizeUniversalParserRuleInput(body, undefined, ownerId, nowIso);
    if (res.error || !res.rule) {
      return json({ error: res.error || 'Quy tắc không hợp lệ' }, 400);
    }
    if (cfg.rules.some((r) => sanitizeOwnerId(r.owner_id) === ownerId && r.id === res.rule!.id)) {
      return json({ error: 'ID quy tắc đã tồn tại' }, 409);
    }
    let createdRule = res.rule;
    if (cfg.rules.some((r) => r.id === createdRule.id)) {
      createdRule = {
        ...createdRule,
        id: `upr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      };
    }
    const next: UniversalParserConfig = { ...cfg, rules: [...cfg.rules, createdRule] };
    await saveUniversalParserConfig(env.DB, next);
    return json({ data: createdRule });
  }

  const parserRuleActionMatch = path.match(/^\/api\/parser\/rules\/([^/]+)\/(toggle|restore-version)$/);
  if (method === 'POST' && parserRuleActionMatch) {
    const ruleId = safeDecodePathSegment(parserRuleActionMatch[1]);
    if (ruleId === null) {
      return json({ error: 'ID quy tắc chứa ký tự URL không hợp lệ' }, 400);
    }
    const action = parserRuleActionMatch[2];
    const body = await readJsonBody<Record<string, unknown>>(request, 16 * 1024).catch(
      () => ({} as Record<string, unknown>),
    );
    const ownerId = resolveParserOwner(adminAuth, url, body.owner_id);
    const cfg = await getUniversalParserConfig(env.DB);
    const idx = cfg.rules.findIndex((r) => r.id === ruleId && sanitizeOwnerId(r.owner_id) === ownerId);
    if (idx < 0) {
      return json({ error: 'Không tìm thấy quy tắc' }, 404);
    }
    const existing = cfg.rules[idx];
    const nowIso = new Date().toISOString();

    if (action === 'toggle') {
      const updated: UniversalParserRule = {
        ...existing,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : !existing.enabled,
        updated_at: nowIso,
      };
      const rules = [...cfg.rules];
      rules[idx] = updated;
      await saveUniversalParserConfig(env.DB, { ...cfg, rules });
      return json({ data: updated });
    }

    const targetVer = Number(body.version);
    if (!Number.isFinite(targetVer)) {
      return json({ error: 'Thiếu số phiên bản cần khôi phục' }, 400);
    }
    const snap = existing.previous_versions.find((v) => v.version === targetVer);
    if (!snap) {
      return json({ error: 'Không tìm thấy phiên bản quy tắc' }, 404);
    }
    const currentSnapshot: UniversalParserRuleVersion = {
      version: existing.version,
      updated_at: nowIso,
      name: existing.name,
      mode: existing.mode,
      regex_pattern: existing.regex_pattern,
      template_pattern: existing.template_pattern,
      builder_fields: existing.builder_fields,
      field_mappings: existing.field_mappings,
      sources: existing.sources,
      sender_filter: existing.sender_filter,
      include_keywords: existing.include_keywords,
      exclude_keywords: existing.exclude_keywords,
      direction_mode: existing.direction_mode,
      currency: existing.currency,
      bank_code: existing.bank_code,
      bank_name: existing.bank_name,
      priority: existing.priority,
      case_insensitive: existing.case_insensitive,
      required_fields: existing.required_fields,
    };
    const restored: UniversalParserRule = {
      ...existing,
      version: existing.version + 1,
      updated_at: nowIso,
      name: snap.name,
      mode: snap.mode,
      regex_pattern: snap.regex_pattern,
      template_pattern: snap.template_pattern,
      builder_fields: snap.builder_fields,
      field_mappings: snap.field_mappings,
      sources: snap.sources,
      sender_filter: snap.sender_filter,
      include_keywords: snap.include_keywords,
      exclude_keywords: snap.exclude_keywords,
      direction_mode: snap.direction_mode,
      currency: snap.currency,
      bank_code: snap.bank_code,
      bank_name: snap.bank_name,
      priority: snap.priority,
      case_insensitive: snap.case_insensitive,
      required_fields: snap.required_fields,
      previous_versions: [currentSnapshot, ...existing.previous_versions].slice(0, MAX_PREVIOUS_RULE_VERSIONS),
    };
    const rules = [...cfg.rules];
    rules[idx] = restored;
    await saveUniversalParserConfig(env.DB, { ...cfg, rules });
    return json({ data: restored });
  }

  const parserRuleMatch = path.match(/^\/api\/parser\/rules\/([^/]+)$/);
  if (parserRuleMatch && (method === 'PUT' || method === 'DELETE')) {
    const ruleId = safeDecodePathSegment(parserRuleMatch[1]);
    if (ruleId === null) {
      return json({ error: 'ID quy tắc chứa ký tự URL không hợp lệ' }, 400);
    }
    if (method === 'PUT') {
      const body = await readJsonBody<Record<string, unknown>>(request, 512 * 1024);
      const ownerId = resolveParserOwner(adminAuth, url, body.owner_id);
      const cfg = await getUniversalParserConfig(env.DB);
      const idx = cfg.rules.findIndex((r) => r.id === ruleId && sanitizeOwnerId(r.owner_id) === ownerId);
      if (idx < 0) {
        return json({ error: 'Không tìm thấy quy tắc' }, 404);
      }
      const nowIso = new Date().toISOString();
      const res = sanitizeUniversalParserRuleInput(body, cfg.rules[idx], ownerId, nowIso);
      if (res.error || !res.rule) {
        return json({ error: res.error || 'Quy tắc không hợp lệ' }, 400);
      }
      const rules = [...cfg.rules];
      rules[idx] = res.rule;
      await saveUniversalParserConfig(env.DB, { ...cfg, rules });
      return json({ data: res.rule });
    } else {
      const ownerId = resolveParserOwner(adminAuth, url);
      const cfg = await getUniversalParserConfig(env.DB);
      const nextRules = cfg.rules.filter(
        (r) => !(r.id === ruleId && sanitizeOwnerId(r.owner_id) === ownerId),
      );
      if (nextRules.length === cfg.rules.length) {
        return json({ error: 'Không tìm thấy quy tắc' }, 404);
      }
      await saveUniversalParserConfig(env.DB, { ...cfg, rules: nextRules });
      return json({ success: true });
    }
  }

  if (path === '/api/parser/samples' && method === 'POST') {
    const body = await readJsonBody<Record<string, unknown>>(request, 512 * 1024);
    const ownerId = resolveParserOwner(adminAuth, url, body.owner_id);
    const rawMsg = String(body.rawMessage ?? body.raw_message ?? '').trim();
    if (!rawMsg) {
      return json({ error: 'Nội dung thông báo mẫu không được để trống' }, 400);
    }
    const cfg = await getUniversalParserConfig(env.DB);
    const ownerCount = cfg.saved_samples.filter((s) => sanitizeOwnerId(s.owner_id) === ownerId).length;
    if (ownerCount >= 100) {
      return json({ error: 'Đã đạt tối đa 100 mẫu kiểm thử cho mỗi người dùng' }, 400);
    }
    const rawExpAmt = body.expectedAmount ?? body.expected_amount;
    const expAmt =
      rawExpAmt !== null && rawExpAmt !== undefined && Number.isFinite(Number(rawExpAmt)) && Number(rawExpAmt) >= 0
        ? Number(rawExpAmt)
        : null;
    const nowIso = new Date().toISOString();
    const sample: UniversalParserSample = {
      id: `ups_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      owner_id: ownerId,
      name: String(body.name || 'Mẫu kiểm thử').trim().slice(0, 100) || 'Mẫu kiểm thử',
      source: sanitizeSourceName(typeof body.source === 'string' ? body.source : 'webhook'),
      sender: String(body.sender || '').trim().slice(0, 100),
      rawMessage: rawMsg.slice(0, 4096),
      expectedAmount: expAmt,
      created_at: nowIso,
    };
    await saveUniversalParserConfig(env.DB, {
      ...cfg,
      saved_samples: [sample, ...cfg.saved_samples],
    });
    return json({ data: sample });
  }

  const parserSampleMatch = path.match(/^\/api\/parser\/samples\/([^/]+)$/);
  if (method === 'DELETE' && parserSampleMatch) {
    const sampleId = safeDecodePathSegment(parserSampleMatch[1]);
    if (sampleId === null) {
      return json({ error: 'ID mẫu kiểm thử chứa ký tự URL không hợp lệ' }, 400);
    }
    const ownerId = resolveParserOwner(adminAuth, url);
    const cfg = await getUniversalParserConfig(env.DB);
    const nextSamples = cfg.saved_samples.filter(
      (s) => !(s.id === sampleId && sanitizeOwnerId(s.owner_id) === ownerId),
    );
    if (nextSamples.length === cfg.saved_samples.length) {
      return json({ error: 'Không tìm thấy mẫu kiểm thử' }, 404);
    }
    await saveUniversalParserConfig(env.DB, { ...cfg, saved_samples: nextSamples });
    return json({ success: true });
  }

  if (path === '/api/parser/test' && method === 'POST') {
    const body = await readJsonBody<{
      owner_id?: string;
      payload?: unknown;
      raw_message?: string;
      rawMessage?: string;
      source?: string;
      sender?: string;
      subject?: string;
      ai_mode?: AiTestMode;
      use_ai?: boolean;
      draft_rule?: Record<string, unknown> | null;
      commit?: boolean;
    }>(request, 512 * 1024);
    const ownerId = resolveParserOwner(adminAuth, url, body.owner_id);
    const settings = await getSettings(env.DB, env);
    const effectivePrefixes = await resolveMergedOrderPrefixes(env.DB, settings);
    const cfg = await getUniversalParserConfig(env.DB);
    const nowIso = new Date().toISOString();

    let draftRule: UniversalParserRule | null = null;
    if (body.draft_rule && typeof body.draft_rule === 'object') {
      const dr = sanitizeUniversalParserRuleInput(
        { id: 'draft_preview', ...body.draft_rule },
        undefined,
        ownerId,
        nowIso,
      );
      if (dr.error || !dr.rule) {
        return json({ error: dr.error || 'draft_rule không hợp lệ' }, 400);
      }
      draftRule = dr.rule;
    }

    const aiMode: AiTestMode =
      body.ai_mode === 'force' || body.ai_mode === 'auto' || body.ai_mode === 'off'
        ? body.ai_mode
        : typeof body.use_ai === 'boolean'
          ? body.use_ai
            ? 'force'
            : 'off'
          : 'auto';

    if (
      (aiMode === 'force' || (aiMode === 'auto' && settings.ai_fallback_enabled)) &&
      isAiRuntimeAvailable(env, settings)
    ) {
      const rate = await consumeActionRateLimit(env.DB, `parser_ai_test:${getClientIp(request)}`, 20, 60);
      if (!rate.allowed) {
        return json(
          { error: `Kiểm thử AI quá nhanh. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
          429,
          { 'Retry-After': String(rate.retryAfterSec) },
        );
      }
    }

    const payloadVal =
      body.payload !== undefined ? body.payload : String(body.raw_message ?? body.rawMessage ?? '');

    if (body.commit) {
      const overrideConfig = draftRule
        ? { ...cfg, builtin_fallback_enabled: false, rules: [draftRule] }
        : undefined;
      const outcome = await ingestUniversalPayload({
        db: env.DB,
        env,
        rawBody: JSON.stringify(payloadVal),
        payload: payloadVal,
        source: body.source,
        sender: body.sender,
        subject: body.subject,
        ownerId,
        draftRule,
        overrideConfig,
        aiMode,
        waitUntil,
      });
      const extractOrder = (desc: string | null) => extractOrderId(desc, effectivePrefixes);
      const legacy_parsed = outcome.parsed ?? universalToLegacyParsed(outcome.universal, extractOrder);
      return json({
        data: {
          ...outcome,
          engine: outcome.universal,
          normalized: outcome.universal.normalized,
          legacy_parsed,
        },
      });
    }

    const evalRes = await evaluateNotificationPipeline({
      db: env.DB,
      env,
      payload: payloadVal,
      source: body.source,
      sender: body.sender,
      subject: body.subject,
      ownerId,
      draftRule,
      aiMode,
      settings,
      config: cfg,
      overridePrefixes: effectivePrefixes,
    });
    return json({
      data: {
        status: 'dry_run',
        engine: evalRes.engine,
        normalized: evalRes.finalNormalized,
        legacy_parsed: evalRes.finalParsed,
        stages: evalRes.stages,
        ai_prompts: evalRes.aiPrompts,
      },
    });
  }

  if (path === '/api/parser/ai-generate' && method === 'POST') {
    const rate = await consumeActionRateLimit(env.DB, `parser_ai_gen:${getClientIp(request)}`, 12, 60);
    if (!rate.allowed) {
      return json(
        { error: `Tạo Regex bằng AI quá nhanh. Vui lòng thử lại sau ${rate.retryAfterSec} giây.` },
        429,
        { 'Retry-After': String(rate.retryAfterSec) },
      );
    }
    const body = await readJsonBody<{
      sample_text?: string;
      raw_message?: string;
      source?: string;
      sender?: string;
      owner_id?: string;
      save?: boolean;
    }>(request, 64 * 1024);
    const sampleText = String(body.sample_text ?? body.raw_message ?? '').trim();
    if (!sampleText) {
      return json({ error: 'Vui lòng nhập nội dung thông báo mẫu (sample_text)' }, 400);
    }
    const ownerId = resolveParserOwner(adminAuth, url, body.owner_id);
    const settings = await getSettings(env.DB, env);
    const gen = await generateRegexRuleWithWorkersAi({
      waitUntil,
      ai: env.AI,
      settings,
      allowLocal,
      sampleText,
      source: body.source,
      sender: body.sender,
      ownerId,
    });

    let saved = false;
    if (body.save === true && gen.ok && gen.rules.length > 0) {
      const cfg = await getUniversalParserConfig(env.DB);
      const ownerCount = cfg.rules.filter((r) => sanitizeOwnerId(r.owner_id) === ownerId).length;
      if (ownerCount + gen.rules.length > 100) {
        return json({ error: 'Đã đạt tối đa 100 quy tắc cho mỗi người dùng' }, 400);
      }
      const usedIds = new Set(cfg.rules.map((r) => r.id));
      const added = gen.rules.map((r) => {
        let nextRule = r;
        if (usedIds.has(nextRule.id)) {
          nextRule = {
            ...nextRule,
            id: `upr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          };
        }
        usedIds.add(nextRule.id);
        return nextRule;
      });
      await saveUniversalParserConfig(env.DB, { ...cfg, rules: [...cfg.rules, ...added] });
      saved = true;
    }

    return json({
      data: {
        ...gen,
        saved,
      },
    });
  }

  if (path === '/api/parser/logs' && method === 'GET') {
    const channel = url.searchParams.get('channel') || undefined;
    const status = url.searchParams.get('status') || undefined;
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)));
    const includePayloadParam = url.searchParams.get('include_payload');
    const includePayload = includePayloadParam === '1' || includePayloadParam?.toLowerCase() === 'true';
    const rows = await listInboundEvents(env.DB, {
      channel,
      status,
      limit,
      includePayload,
    });
    return json({ data: rows });
  }

  // Cloudflare Email Routing Auto-Bind for Fixed Domain
  if (method === 'POST' && path === '/api/email-routing/auto-bind') {
    const body = await readJsonBody<{
      domain?: string;
      local_part?: string;
      catch_all?: boolean;
      worker_name?: string;
      api_token?: string;
      backup_forward_to?: string;
    }>(request, 16 * 1024);

    const apiToken = (body.api_token || env.CF_API_TOKEN || '').trim();
    try {
      const bound = await autoBindCloudflareEmailDomain({
        domain: String(body.domain || ''),
        localPart: body.local_part,
        catchAll: Boolean(body.catch_all),
        workerName: body.worker_name?.trim() || env.WORKER_NAME?.trim() || 'finmark',
        apiToken,
      });
      const patch: Record<string, unknown> = {
        inbound_email_address: bound.email_address,
      };
      if (body.backup_forward_to !== undefined) {
        patch.email_backup_forward_to = String(body.backup_forward_to).trim();
      }
      const updatedSettings = await updateSettings(env.DB, patch, env);
      return json({
        data: {
          ...bound,
          settings: redactSettingsForClient(updatedSettings),
        },
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'Tự động gắn domain Email Routing thất bại' },
        400,
      );
    }
  }

  if (method === 'GET' && path === '/api/mcp/oauth/sessions') {
    return json({ data: await listMcpOauthSessions(env.DB) });
  }

  const oauthSessionMatch = path.match(/^\/api\/mcp\/oauth\/sessions\/(\d+)$/);
  if (method === 'DELETE' && oauthSessionMatch) {
    const sessionId = Number(oauthSessionMatch[1]);
    await revokeMcpOauthSession(env.DB, sessionId);
    return json({ ok: true, data: await listMcpOauthSessions(env.DB) });
  }

  if (path === '/api/mcp/oauth/clients') {
    if (method === 'GET') {
      return json({ data: await listMcpOauthClients(env.DB) });
    }
    if (method === 'POST') {
      const body = await readJsonBody<{
        client_name?: string;
        redirect_uris?: unknown;
        token_endpoint_auth_method?: string;
      }>(request, 32 * 1024);
      const clientName = typeof body.client_name === 'string' ? body.client_name.trim() : '';
      if (!clientName) {
        return json({ error: 'Tên OAuth Client không được để trống' }, 400);
      }
      if (!Array.isArray(body.redirect_uris) || body.redirect_uris.length === 0 || body.redirect_uris.length > 20) {
        return json({ error: 'redirect_uris phải là mảng gồm 1 đến 20 đường dẫn hợp lệ' }, 400);
      }
      const validatedUris: string[] = [];
      try {
        for (const item of body.redirect_uris) {
          validatedUris.push(validateOauthClientRedirectUri(String(item)));
        }
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'redirect_uri không hợp lệ' }, 400);
      }
      const authMethodRaw = body.token_endpoint_auth_method ? String(body.token_endpoint_auth_method).trim() : 'none';
      if (
        authMethodRaw !== 'none' &&
        authMethodRaw !== 'client_secret_post' &&
        authMethodRaw !== 'client_secret_basic'
      ) {
        return json({ error: 'token_endpoint_auth_method không hợp lệ' }, 400);
      }
      try {
        const created = await createManualMcpOauthClient(env.DB, {
          client_name: clientName,
          redirect_uris: validatedUris,
          token_endpoint_auth_method: authMethodRaw,
        });
        return json(
          {
            data: created.client,
            ...(created.clientSecret ? { client_secret: created.clientSecret } : {}),
          },
          201,
        );
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể tạo OAuth Client' }, 400);
      }
    }
  }

  const oauthClientMatch = path.match(/^\/api\/mcp\/oauth\/clients\/([^/]+)$/);
  if (method === 'DELETE' && oauthClientMatch) {
    let clientId: string;
    try {
      clientId = decodeURIComponent(oauthClientMatch[1]).trim();
    } catch {
      return json({ error: 'client_id không hợp lệ' }, 400);
    }
    const deleted = await deleteMcpOauthClient(env.DB, clientId);
    if (!deleted) {
      return json({ error: 'Không tìm thấy OAuth Client' }, 404);
    }
    return json({ ok: true });
  }

  // ─── Admin Open API Keys Management (/api/open-api/*) ───────────────────
  if (path === '/api/open-api/keys') {
    if (method === 'GET') {
      return json(await listOpenApiKeysAdmin(env, url.origin));
    }
    if (method === 'POST') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        return json(await createOpenApiKeyAdmin(env, body), 201);
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Không thể tạo API Key' }, 400);
      }
    }
  }

  const openApiKeyMatch = path.match(/^\/api\/open-api\/keys\/(\d+)(?:\/(test-event))?$/);
  if (openApiKeyMatch) {
    const keyId = Number(openApiKeyMatch[1]);
    const action = openApiKeyMatch[2];
    if (method === 'PATCH' && !action) {
      const body = await readJsonBody<Record<string, unknown>>(request);
      try {
        const updated = await updateOpenApiKeyAdmin(env, keyId, body);
        if (!updated) return json({ error: 'Không tìm thấy API Key' }, 404);
        return json({ data: updated });
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : 'Cấu hình API Key không hợp lệ' }, 400);
      }
    }
    if (method === 'DELETE' && !action) {
      const deleted = await deleteOpenApiKeyAdmin(env, keyId);
      if (!deleted) return json({ error: 'Không tìm thấy API Key' }, 404);
      return json({ ok: true });
    }
    if (method === 'POST' && action === 'test-event') {
      const body = await readJsonBody<Record<string, unknown>>(request);
      const res = await sendOpenApiTestEventAdmin(env, keyId, body);
      if (!res) return json({ error: 'Không tìm thấy API Key' }, 404);
      return json(res);
    }
  }

  return json({ error: 'API endpoint không tồn tại' }, 404);
}


async function sendSavingsMaturityReminders(
  env: Env,
  now: Date,
  preloadedSettings?: Awaited<ReturnType<typeof getSettings>>,
): Promise<void> {
  const settings = preloadedSettings ?? (await getSettings(env.DB, env));
  if (!settings.telegram_enabled || !settings.telegram_bot_token?.trim()) return;
  if (!isWithinReminderWindow(now, settings.credit_card_reminder_time, 5)) return;
  const chatIds = parseTelegramChatIds(settings.telegram_chat_id || '');
  if (chatIds.length === 0) return;

  const items = await listDueSavingsReminderCandidates(env.DB, now);
  const candidates = selectDueSavingsReminders(items);
  if (candidates.length === 0) return;

  const toNotify = candidates.filter((item) => {
    const tag = `${item.book.maturity_date || ''}:${item.days_until_maturity}`;
    return item.book.last_maturity_notified_date !== tag;
  });
  if (toNotify.length === 0) return;

  const msg = formatSavingsReminderMessage(toNotify);
  if (!msg) return;

  try {
    const results = await Promise.all(
      chatIds.map((cid) => sendTelegramMessage(settings.telegram_bot_token, cid, msg)),
    );
    if (!results.some((r) => r.ok)) return;
    await env.DB.batch(
      toNotify.map((item) =>
        env.DB
          .prepare('UPDATE savings_books SET last_maturity_notified_date = ? WHERE id = ?')
          .bind(`${item.book.maturity_date || ''}:${item.days_until_maturity}`, item.book.id),
      ),
    );
  } catch (err) {
    console.warn('[finmark] Savings maturity reminder failed:', err);
  }
}

async function sendCreditCardDueReminders(
  env: Env,
  now: Date,
  preloadedSettings?: Awaited<ReturnType<typeof getSettings>>,
): Promise<void> {
  const settings = preloadedSettings ?? (await getSettings(env.DB, env));
  if (!settings.telegram_enabled || !settings.telegram_bot_token?.trim()) return;
  if (!isWithinReminderWindow(now, settings.credit_card_reminder_time, 5)) return;
  const chatIds = parseTelegramChatIds(settings.telegram_chat_id || '');
  if (chatIds.length === 0) return;

  const { cards } = await listCreditCardSummaries(env.DB, now);
  const candidates = selectDueReminderCards(cards);
  if (candidates.length === 0) return;

  const dueCards: typeof candidates = [];
  for (const item of candidates) {
    const tag = `${item.cycle_key}:${item.days_until_due}`;
    const row = await env.DB
      .prepare('SELECT last_due_notified_cycle FROM bank_accounts WHERE id = ?')
      .bind(item.card.id)
      .first<{ last_due_notified_cycle?: string | null }>();
    if (row?.last_due_notified_cycle !== tag) {
      dueCards.push(item);
    }
  }
  if (dueCards.length === 0) return;

  const msg = formatCreditCardReminderMessage(dueCards);
  if (!msg) return;

  try {
    const results = await Promise.all(
      chatIds.map((cid) => sendTelegramMessage(settings.telegram_bot_token, cid, msg)),
    );
    if (!results.some((r) => r.ok)) return;
    const stmts = dueCards.map((item) =>
      env.DB
        .prepare('UPDATE bank_accounts SET last_due_notified_cycle = ? WHERE id = ?')
        .bind(`${item.cycle_key}:${item.days_until_due}`, item.card.id),
    );
    await env.DB.batch(stmts);
  } catch (err) {
    console.warn('[finmark] Credit card reminder failed:', err);
  }
}

const worker = {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      const reqMethod = request.method.toUpperCase();
      const isNavigateHtml =
        (request.headers.get('sec-fetch-mode') || '').toLowerCase() === 'navigate' &&
        isHtmlBrowserRequest(request);
      const waitUntil = ctx ? (p: Promise<unknown>) => ctx.waitUntil(p) : undefined;
      if (env?.DB) try {
        const domainSettings = await getDomainLockSettings(env.DB);
        if (!isRequestHostAllowed(url.hostname, domainSettings.allowed_domains, domainSettings.domain_lock_enabled)) {
          if (isHtmlBrowserRequest(request)) {
            return await themedErrorResponse(request, 403, 'Tên miền hiện tại chưa được phép truy cập hệ thống.', undefined, undefined, env);
          }
          return new Response('Forbidden: Host not allowed', {
            status: 403,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Robots-Tag': 'noindex, nofollow',
            },
          });
        }
      } catch {
        const p = url.pathname;
        const isSensitiveAdminOrAuthRoute =
          p !== '/api/health' &&
          (p.startsWith('/api/auth/') ||
            p.startsWith('/api/settings') ||
            p.startsWith('/oauth/') ||
            p === '/mcp' ||
            p.startsWith('/api/backup') ||
            p.startsWith('/api/restore') ||
            p.startsWith('/api/system/'));
        if (isSensitiveAdminOrAuthRoute) {
          return json(
            { error: 'Dịch vụ tạm thời không khả dụng (không thể kiểm tra cấu hình khóa tên miền).' },
            503,
          );
        }
      }

      if (url.pathname === '/error' || url.pathname === '/error/') {
        if (reqMethod !== 'GET' && reqMethod !== 'HEAD') {
          return isHtmlBrowserRequest(request)
            ? await themedErrorResponse(request, 405, undefined, { Allow: 'GET, HEAD' }, undefined, env)
            : json({ error: 'Method Not Allowed' }, 405, { Allow: 'GET, HEAD' });
        }
        const rawCode = Number(url.searchParams.get('code'));
        const status = Number.isInteger(rawCode) && rawCode >= 400 && rawCode <= 599 ? rawCode : 404;
        const errPath = url.searchParams.get('path') || `${url.pathname}${url.search}`;
        return await themedErrorResponse(request, status, undefined, undefined, errPath, env);
      }

      if (url.pathname === '/openapi.json') {
        const openApiCorsHeaders = {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept',
          'Access-Control-Max-Age': '86400',
        };
        if (reqMethod === 'OPTIONS') {
          return new Response(null, { status: 204, headers: { ...SECURITY_HEADERS, ...openApiCorsHeaders } });
        }
        if (reqMethod !== 'GET') {
          return isNavigateHtml
            ? await themedErrorResponse(request, 405, undefined, { Allow: 'GET, OPTIONS' }, undefined, env)
            : json({ error: 'Method Not Allowed' }, 405, { Allow: 'GET, OPTIONS', ...openApiCorsHeaders });
        }
        const settings = await getSettings(env.DB, env);
        const spec = buildOpenApiSpec(
          url.origin,
          settings.shop_name.trim() || resolveAppTitle(settings, env),
          settings,
        );
        return json(spec, 200, openApiCorsHeaders);
      }
      const gptActionMatch = url.pathname.match(/^\/api\/gpt\/actions\/([^/]+)$/);
      if (gptActionMatch) {
        try {
          const toolName = safeDecodePathSegment(gptActionMatch[1]);
          if (toolName === null) {
            return json({ ok: false, error: 'Tên action không hợp lệ (lỗi mã hoá URL)' }, 400);
          }
          const isSameOriginAdmin =
            reqMethod === 'POST'
              ? await isAdminAuthenticated(request, env, undefined, waitUntil)
              : false;
          return await handleGptActionRequest(request, env, toolName, ctx, isSameOriginAdmin);
        } catch (err) {
          console.error('[finmark] Unhandled GPT Action error:', formatErrorForLog(err));
          return json({ ok: false, error: 'Internal GPT Action error' }, 500);
        }
      }
      if (
        url.pathname.startsWith('/.well-known/oauth-') ||
        url.pathname === '/.well-known/openid-configuration' ||
        url.pathname.startsWith('/oauth/')
      ) {
        try {
          const isAdmin =
            url.pathname === '/oauth/authorize'
              ? await isAdminAuthenticated(request, env, undefined, waitUntil)
              : false;
          return await handleOauthRequest(request, env, isAdmin);
        } catch (err) {
          console.error('[finmark] Unhandled OAuth error:', formatErrorForLog(err));
          return isNavigateHtml
            ? await themedErrorResponse(request, 500, undefined, undefined, undefined, env)
            : json({ error: 'server_error', error_description: 'Internal OAuth error' }, 500);
        }
      }
      if (url.pathname === '/mcp' || url.pathname === '/api/mcp') {
        try {
          const isSameOriginAdmin =
            reqMethod === 'POST'
              ? await isAdminAuthenticated(request, env, undefined, waitUntil)
              : false;
          return await handleMcpRequest(request, env, ctx, isSameOriginAdmin);
        } catch (err) {
          console.error('[finmark] Unhandled MCP error:', formatErrorForLog(err));
          return isNavigateHtml
            ? await themedErrorResponse(request, 500, undefined, undefined, undefined, env)
            : json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal MCP error' } }, 500);
        }
      }
      if (
        url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/userapi/') ||
        url.pathname.startsWith('/calendar/') ||
        url.pathname === '/img' ||
        url.pathname === '/qr.png'
      ) {
        try {
          const apiRes = await handleApiRequest(request, env, ctx);
          if (isNavigateHtml && apiRes.status >= 400) {
            let apiMsg: string | undefined;
            try {
              const ct = apiRes.headers.get('content-type') || '';
              if (ct.includes('application/json')) {
                const payload = (await apiRes.clone().json()) as { error?: string };
                if (payload?.error) apiMsg = String(payload.error);
              }
            } catch {
              // ignore non-json body
            }
            return await themedErrorResponse(request, apiRes.status, apiMsg, undefined, undefined, env);
          }
          return apiRes;
        } catch (err) {
          if (err instanceof HttpError) {
            return isNavigateHtml
              ? await themedErrorResponse(request, err.status, err.message, err.extraHeaders, undefined, env)
              : json({ error: err.message }, err.status, err.extraHeaders);
          }
          console.error('[finmark] Unhandled API error:', formatErrorForLog(err));
          return isNavigateHtml
            ? await themedErrorResponse(request, 500, undefined, undefined, undefined, env)
            : json({ error: 'Lỗi máy chủ nội bộ' }, 500);
        }
      }

      if (!STANDARD_HTTP_METHODS.has(reqMethod)) {
        return isHtmlBrowserRequest(request)
          ? await themedErrorResponse(request, 501, undefined, undefined, undefined, env)
          : json({ error: 'Not Implemented' }, 501);
      }

      if (env.ASSETS) {
        if (reqMethod === 'POST') {
          return Response.redirect(url.toString(), 303);
        }
        if (reqMethod !== 'GET' && reqMethod !== 'HEAD') {
          return isHtmlBrowserRequest(request)
            ? await themedErrorResponse(request, 405, undefined, { Allow: 'GET, HEAD' }, undefined, env)
            : json({ error: 'Method Not Allowed' }, 405, { Allow: 'GET, HEAD' });
        }
        const assetRes = await env.ASSETS.fetch(request);
        const assetCt = (assetRes.headers.get('content-type') || '').toLowerCase();
        // Never allow SPA fallback to serve index.html as a JS/CSS asset (causes permanent white screen after deploy)
        if (url.pathname.startsWith('/assets/') && assetCt.includes('text/html')) {
          return new Response('Asset not found', {
            status: 404,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Cache-Control': 'no-store',
              ...SECURITY_HEADERS,
            },
          });
        }
        if (assetRes.status >= 400 && isHtmlBrowserRequest(request)) {
          return await themedErrorResponse(request, assetRes.status, undefined, undefined, undefined, env);
        }
        const secured = withSecurityHeaders(assetRes, url);
        if (url.pathname === '/sw.js') {
          const headers = new Headers(secured.headers);
          headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
          headers.set('Service-Worker-Allowed', '/');
          return new Response(secured.body, {
            status: secured.status,
            statusText: secured.statusText,
            headers,
          });
        }
        if (
          url.pathname === '/boot-guard.js' ||
          url.pathname === '/' ||
          url.pathname === '/index.html' ||
          assetCt.includes('text/html')
        ) {
          const headers = new Headers(secured.headers);
          headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
          return new Response(secured.body, {
            status: secured.status,
            statusText: secured.statusText,
            headers,
          });
        }
        if (url.pathname === '/manifest.webmanifest') {
          const headers = new Headers(secured.headers);
          headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
          return new Response(secured.body, {
            status: secured.status,
            statusText: secured.statusText,
            headers,
          });
        }
        return secured;
      }

      if (isHtmlBrowserRequest(request) && url.pathname !== '/') {
        return await themedErrorResponse(request, 404, undefined, undefined, undefined, env);
      }

      return json({
        service: 'finmark',
        message: 'Worker đang chạy. Biên dịch giao diện React bằng pnpm build để phục vụ Admin UI.',
      });
    } catch (err) {
      console.error('[finmark] Unhandled worker fetch error:', formatErrorForLog(err));
      return isHtmlBrowserRequest(request)
        ? await themedErrorResponse(request, 500, undefined, undefined, undefined, env)
        : json({ error: 'Lỗi máy chủ nội bộ' }, 500);
    }
  },

  async email(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext): Promise<void> {
    try {
      const rawBuffer = await new Response(message.raw).arrayBuffer();
      if (rawBuffer.byteLength > MAX_EMAIL_BYTES) {
        console.warn('[finmark] Rejected oversized inbound email:', rawBuffer.byteLength);
        return;
      }
      const outcome = await ingestRawMimeEmail({
        db: env.DB,
        env,
        rawBuffer,
        envelopeFrom: message.from,
        envelopeTo: message.to,
        trustedAuthResults: message.headers?.get('authentication-results') || undefined,
        isExternalSmtp: true,
        waitUntil: (p) => ctx?.waitUntil(p),
      });

      if (outcome.status === 'rejected_spoof') {
        message.setReject?.(outcome.message || 'SPF/DKIM/DMARC alignment failed');
        return;
      }

      const settings = await getSettings(env.DB, env);
      const backupTo = settings.email_backup_forward_to?.trim();
      const envelopeToLower = (message.to || '').trim().toLowerCase();
      if (
        backupTo &&
        backupTo.toLowerCase() !== envelopeToLower &&
        typeof message.forward === 'function'
      ) {
        const fwdPromise = Promise.resolve(message.forward(backupTo)).catch((err) => {
          console.warn('[finmark] Backup email forward failed:', err);
        });
        if (ctx?.waitUntil) ctx.waitUntil(fwdPromise);
        else await fwdPromise;
      }
    } catch (err) {
      console.error('[finmark] Error processing inbound email:', err);
    }
  },


  async scheduled(controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    await ensureSchema(env.DB);
    const allowLocal = env.ALLOW_LOCAL_WEBHOOKS === 'true';
    const schedDate = new Date(controller?.scheduledTime || Date.now());
    const scheduledMinute = schedDate.getUTCMinutes();
    const shouldPruneAuth = !controller?.scheduledTime || scheduledMinute < 5;
    const sharedSettingsPromise = getSettings(env.DB, env);
    const tasks: Array<{ name: string; run: () => Promise<unknown> }> = [
      {
        name: 'retryDueDeliveries',
        run: () =>
          retryDueDeliveries(env.DB, allowLocal, async (txId) => {
            const row = await env.DB
              .prepare(`SELECT ${TX_SUMMARY_COLUMNS} FROM transactions WHERE id = ?`)
              .bind(txId)
              .first<Record<string, unknown>>();
            if (row) {
              await broadcastRealtimeTransactionUpdate(env, { ...mapTransactionRow(row), deliveries: [] });
            }
          }),
      },
      {
        name: 'expireDuePaymentLinks',
        run: () =>
          expireDuePaymentLinks(env.DB).then(async (expired) => {
            if (expired.length > 0) {
              await Promise.allSettled(expired.map((link) => broadcastRealtimePaymentLink(env, link)));
            }
          }),
      },
      {
        name: 'pruneExpiredAuthArtifacts',
        run: () => (shouldPruneAuth ? pruneExpiredAuthArtifacts(env.DB) : Promise.resolve()),
      },
      {
        name: 'sendCreditCardDueReminders',
        run: async () => sendCreditCardDueReminders(env, schedDate, await sharedSettingsPromise),
      },
      {
        name: 'sendSavingsMaturityReminders',
        run: async () => sendSavingsMaturityReminders(env, schedDate, await sharedSettingsPromise),
      },
      {
        name: 'sendPersonalEventReminders',
        run: async () => sendPersonalEventReminders(env, schedDate, await sharedSettingsPromise),
      },
      {
        name: 'externalIcsCronSync',
        run: async () => syncExternalIcsUrlIfDue(env.DB, env, schedDate.getTime(), await sharedSettingsPromise),
      },
      {
        name: 'expireDueTelegramQrSessions',
        run: () => expireDueTelegramQrSessions(env.DB, env),
      },
      {
        name: 'preciousCronSync',
        run: async () => {
          const s = await sharedSettingsPromise;
          if (shouldRunPreciousCron(s.precious_cron_minutes, s.precious_last_sync_at, schedDate.getTime())) {
            await syncPreciousMarketPrices(env.DB, env);
          }
          if (s.precious_telegram_enabled) {
            await sendPreciousTelegramAlertIfDue(env.DB, env, schedDate.getTime(), false, s);
          }
        },
      },
      {
        name: 'autoBackup',
        run: async () => runAutoBackupIfDue(env, schedDate, await sharedSettingsPromise, allowLocal),
      },
    ];
    const results = await Promise.allSettled(tasks.map((t) => t.run()));
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status === 'rejected') {
        console.error(`[finmark] scheduled task "${tasks[i].name}" failed:`, r.reason);
      }
    }
    try {
      await syncRealtimeAlarmFromDb(env);
    } catch (err) {
      console.error('[finmark] scheduled syncRealtimeAlarmFromDb failed:', err);
    }
  },
} satisfies ExportedHandler<Env>;


async function pruneS3BackupsIfConfigured(
  cfg: Partial<S3BackupConfig>,
  settings: Awaited<ReturnType<typeof getSettings>>,
  nowMs = Date.now(),
): Promise<number> {
  const maxCount = Number(settings.backup_retention_count || 0) || 0;
  const maxDays = Number(settings.backup_retention_days || 0) || 0;
  if (maxCount <= 0 && maxDays <= 0) return 0;
  const listed = await s3ListBackupObjects(cfg, 1000);
  const toDelete = selectBackupsToPrune(listed, { maxCount, maxDays, nowMs });
  let deleted = 0;
  for (const key of toDelete) {
    await s3DeleteBackupObject(cfg, key);
    deleted++;
  }
  return deleted;
}

async function pruneR2BackupsIfConfigured(
  bucket: R2Bucket,
  settings: Awaited<ReturnType<typeof getSettings>>,
  nowMs = Date.now(),
): Promise<number> {
  const maxCount = Number(settings.backup_retention_count || 0) || 0;
  const maxDays = Number(settings.backup_retention_days || 0) || 0;
  if (maxCount <= 0 && maxDays <= 0) return 0;
  const listed = await bucket.list({ prefix: 'backups/', limit: 1000 });
  const items = (listed.objects || []).map((obj) => ({
    key: obj.key,
    lastModified: obj.uploaded ? obj.uploaded.toISOString() : '',
  }));
  const toDelete = selectBackupsToPrune(items, { maxCount, maxDays, nowMs });
  if (toDelete.length > 0) {
    await bucket.delete(toDelete);
  }
  return toDelete.length;
}

async function buildBackupArtifact(params: {
  backup: Awaited<ReturnType<typeof exportFullBackup>>;
  prefix: string;
  timestamp: string;
  format: 'json' | 'sql';
  compress: boolean;
  password?: string;
}): Promise<{ fileName: string; body: string | Uint8Array; contentType: string; size: number }> {
  const cleanPass = (params.password || '').trim();
  if (cleanPass) {
    const envelope = await encryptBackupPayload(params.backup, cleanPass, { compress: params.compress });
    const body = JSON.stringify(envelope);
    return {
      fileName: `${params.prefix}-${params.timestamp}.enc.json`,
      body,
      contentType: 'application/json; charset=utf-8',
      size: new TextEncoder().encode(body).byteLength,
    };
  }
  const rawText =
    params.format === 'sql'
      ? serializeBackupToSql(params.backup)
      : JSON.stringify(params.backup, null, params.compress ? undefined : 2);
  if (params.compress && typeof CompressionStream !== 'undefined') {
    const gz = await gzipCompress(rawText);
    return {
      fileName: `${params.prefix}-${params.timestamp}.${params.format}.gz`,
      body: gz,
      contentType: 'application/gzip',
      size: gz.byteLength,
    };
  }
  return {
    fileName: `${params.prefix}-${params.timestamp}.${params.format}`,
    body: rawText,
    contentType: params.format === 'sql' ? 'application/sql; charset=utf-8' : 'application/json; charset=utf-8',
    size: new TextEncoder().encode(rawText).byteLength,
  };
}

async function decodeBackupBytes(
  bytes: Uint8Array,
  keyName: string,
  password: string,
): Promise<unknown> {
  const text = isGzipBytes(bytes) ? await gzipDecompressText(bytes) : new TextDecoder().decode(bytes);
  const lower = keyName.toLowerCase().replace(/\.gz$/, '');
  if (lower.endsWith('.sql') || text.trimStart().startsWith('--')) {
    return parseSqlBackupToPayload(text);
  }
  const parsed = JSON.parse(text);
  return isEncryptedBackupEnvelope(parsed) ? await decryptBackupPayload(parsed, password) : parsed;
}


async function runAutoBackupIfDue(
  env: Env,
  schedDate: Date,
  settings: Awaited<ReturnType<typeof getSettings>>,
  allowLocal: boolean,
): Promise<void> {
  const due = shouldRunAutoBackup(
    {
      enabled: Boolean(settings.backup_auto_enabled),
      target: settings.backup_auto_target || 's3',
      mode: settings.backup_auto_mode || 'daily',
      interval: settings.backup_auto_interval || 1,
      timeHm: settings.backup_auto_time || '02:00',
      dayOfWeek: settings.backup_auto_dow ?? 1,
      dayOfMonth: settings.backup_auto_dom || 1,
      cronExpr: settings.backup_auto_cron || '0 2 * * *',
      lastRunAt: settings.backup_auto_last_run_at || null,
    },
    schedDate.getTime(),
  );
  if (!due) return;

  const target = settings.backup_auto_target || 's3';
  const wantS3 = target === 's3' || target === 'both';
  const wantR2 = target === 'r2' || target === 'both';

  const nowIso = schedDate.toISOString();
  const vnTs = new Date(schedDate.getTime() + 7 * 3600 * 1000).toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const autoPassword = (settings.backup_auto_password || '').trim();
  const autoFormat = settings.backup_auto_format === 'sql' ? 'sql' : 'json';
  const autoCompress = settings.backup_auto_compress !== false;
  const includeSecrets = settings.backup_auto_include_secrets === true;
  const backup = await exportFullBackup(env.DB, { includeSecrets });
  const artifact = await buildBackupArtifact({
    backup,
    prefix: 'finmark-auto',
    timestamp: vnTs,
    format: autoFormat,
    compress: autoCompress,
    password: autoPassword,
  });
  const fileName = artifact.fileName;

  const outcomes: string[] = [];
  const errors: string[] = [];

  if (wantS3) {
    if (!settings.backup_s3_bucket?.trim()) {
      errors.push('S3 chưa cấu hình bucket');
    } else {
      try {
        const s3Cfg: Partial<S3BackupConfig> = {
          endpoint: settings.backup_s3_endpoint,
          region: settings.backup_s3_region,
          bucket: settings.backup_s3_bucket,
          prefix: settings.backup_s3_prefix,
          accessKeyId: settings.backup_s3_access_key,
          secretAccessKey: settings.backup_s3_secret_key,
          allowLocal,
        };
        const up = await s3PutBackupObject(s3Cfg, fileName, artifact.body, artifact.contentType);
        const pruned = await pruneS3BackupsIfConfigured(s3Cfg, settings, schedDate.getTime()).catch(() => 0);
        outcomes.push(
          `S3 (${Math.max(1, Math.round(up.size / 1024))} KB)${pruned > 0 ? ` · đã xóa ${pruned} bản cũ` : ''}`,
        );
      } catch (err) {
        errors.push(`S3: ${err instanceof Error ? err.message : 'lỗi upload'}`);
      }
    }
  }

  if (wantR2) {
    if (!env.BACKUP_BUCKET) {
      errors.push('R2 chưa gắn BACKUP_BUCKET');
    } else {
      try {
        await env.BACKUP_BUCKET.put(`backups/${fileName}`, artifact.body, {
          httpMetadata: { contentType: artifact.contentType },
        });
        const pruned = await pruneR2BackupsIfConfigured(env.BACKUP_BUCKET, settings, schedDate.getTime()).catch(() => 0);
        outcomes.push(
          `R2 (${Math.max(1, Math.round(artifact.size / 1024))} KB)${pruned > 0 ? ` · đã xóa ${pruned} bản cũ` : ''}`,
        );
      } catch (err) {
        errors.push(`R2: ${err instanceof Error ? err.message : 'lỗi upload'}`);
      }
    }
  }

  const statusText =
    errors.length === 0
      ? `Thành công: ${outcomes.join(' + ')}`
      : outcomes.length > 0
        ? `Một phần (${outcomes.join(', ')}) · Lỗi: ${errors.join('; ')}`
        : `Lỗi: ${errors.join('; ')}`;

  await updateSettings(
    env.DB,
    {
      backup_auto_last_run_at: nowIso,
      backup_auto_last_status: statusText,
    },
    env,
  );
}


export default {
  ...worker,
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const response = await worker.fetch(request, env, ctx);
    if (!request.url.startsWith('https://') || response.status === 101 || response.headers.has('Strict-Transport-Security')) {
      return response;
    }
    const reqHost = (() => {
      try {
        return new URL(request.url).hostname.toLowerCase();
      } catch {
        return '';
      }
    })();
    if (reqHost === 'localhost' || reqHost === '127.0.0.1' || reqHost === '[::1]') {
      return response;
    }
    const secured = new Response(response.body, response);
    secured.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    return secured;
  },
} satisfies ExportedHandler<Env>;
