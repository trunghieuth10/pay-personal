export interface MacroDroidBankApp {
  name: string;
  packageName: string;
  group: 'bank' | 'ewallet';
}

/**
 * Curated list of popular Vietnamese banking & e-wallet Android apps
 * with verified Google Play package IDs.
 */
export const MACRODROID_VIETNAM_BANK_APPS: readonly MacroDroidBankApp[] = [
  // Core apps from user's working MacroDroid export
  { name: 'VCB Digibank', packageName: 'com.VCB', group: 'bank' },
  { name: 'VPBank NEO', packageName: 'com.vnpay.vpbankonline', group: 'bank' },
  { name: 'HSBC Vietnam', packageName: 'vn.hsbc.hsbcvietnam', group: 'bank' },
  { name: 'TPBank Mobile', packageName: 'com.tpb.mb.gprsandroid', group: 'bank' },
  { name: 'SHB SAHA', packageName: 'vn.shb.saha.mbanking', group: 'bank' },
  { name: 'Timo', packageName: 'io.lifestyle.plus', group: 'bank' },
  { name: 'MyVIB', packageName: 'com.vib.myvib2', group: 'bank' },
  { name: 'MB Bank', packageName: 'com.mbmobile', group: 'bank' },
  { name: 'Vikki', packageName: 'com.finx.vikki', group: 'bank' },
  // Major Vietnamese banks
  { name: 'Techcombank Mobile', packageName: 'vn.com.techcombank.bb.app', group: 'bank' },
  { name: 'VietinBank iPay', packageName: 'com.vietinbank.ipay', group: 'bank' },
  { name: 'BIDV SmartBanking', packageName: 'com.vnpay.bidv', group: 'bank' },
  { name: 'ACB ONE', packageName: 'mobile.acb.com.vn', group: 'bank' },
  { name: 'Agribank Plus', packageName: 'com.vnpay.Agribank3g', group: 'bank' },
  { name: 'Sacombank Pay', packageName: 'com.sacombank.ewallet', group: 'bank' },
  { name: 'HDBank', packageName: 'com.vnpay.hdbank', group: 'bank' },
  { name: 'OCB OMNI', packageName: 'vn.com.ocb.awe', group: 'bank' },
  { name: 'MSB mBank', packageName: 'vn.com.msb.smartBanking', group: 'bank' },
  { name: 'SeAMobile', packageName: 'vn.com.seabank.mb1', group: 'bank' },
  { name: 'CAKE by VPBank', packageName: 'xyz.be.cake', group: 'bank' },
  { name: 'LPBank', packageName: 'vn.com.lpb.lienviet24h', group: 'bank' },
  { name: 'Eximbank EDigi', packageName: 'com.vnpay.EximbankOmni', group: 'bank' },
  // Popular Vietnamese e-wallets
  { name: 'MoMo', packageName: 'com.mservice.momotransfer', group: 'ewallet' },
  { name: 'Viettel Money', packageName: 'com.bplus.vtpay', group: 'ewallet' },
  { name: 'ZaloPay', packageName: 'vn.com.vng.zalopay', group: 'ewallet' },
  { name: 'VNPAY', packageName: 'com.vnpay.app', group: 'ewallet' },
  { name: 'ShopeePay', packageName: 'com.airpay.vn', group: 'ewallet' },
] as const;

export const MACRODROID_NOTIF_BODY =
  'APP: [not_app_name]\nTITLE: [not_title]\nBIG: [not_text_big]\nTEXT: [notification]';

export interface BuildMacroDroidOptions {
  /** Full ingest webhook URL, e.g. https://pay.example.com/api/ingest/webhook */
  webhookUrl: string;
  /** Value for X-Api-Key header (user's configured ingest_api_key) */
  apiKey: string;
  /** Display name inside MacroDroid */
  macroName?: string;
  /** MacroDroid category name */
  category?: string;
  /** Regex built by buildMacroDroidExcludeRegex() */
  excludeRegex?: string;
  /** Apps to listen for; defaults to all MACRODROID_VIETNAM_BANK_APPS */
  apps?: readonly MacroDroidBankApp[];
  /** Include 3-attempt network retry sequence (immediate -> 10s -> 30s) */
  includeRetry?: boolean;
  /** Optional extra header bot-verify: skiped for Cloudflare WAF rules */
  includeBotVerifyHeader?: boolean;
  /** Optional deterministic seed for tests */
  nowMs?: number;
}

function makeSignedGuid(seed: number): number {
  // MacroDroid stores Java signed 64-bit longs (negative integers in exported JSON)
  const rand = Math.floor(Math.abs(Math.sin(seed * 12.9898) * 43758.5453) * 1e14);
  return -Math.abs(rand + 1_000_000_000_000);
}

function buildHttpRequestAction(params: {
  webhookUrl: string;
  apiKey: string;
  blockNextAction: boolean;
  includeBotVerifyHeader: boolean;
  returnCodeVariableName?: string;
  comment: string;
  siguid: number;
}) {
  const headerParams: Array<{ paramName: string; paramValue: string }> = [];
  if (params.includeBotVerifyHeader) {
    headerParams.push({ paramName: 'bot-verify', paramValue: 'skiped' });
  }
  headerParams.push({ paramName: 'X-Api-Key', paramValue: params.apiKey });

  const requestConfig: Record<string, unknown> = {
    allFilesAccessPath: '',
    allowAnyCertificate: false,
    basicAuthEnabled: false,
    basicAuthPassword: '',
    basicAuthUsername: '',
    blockNextAction: params.blockNextAction,
    clientCertEnabled: false,
    clientCertKeyStoreDisplayName: '',
    clientCertKeyStoreUri: '',
    clientCertPassword: '',
    contentBodyDynamicFileName: '',
    contentBodyFileDisplayName: '',
    contentBodyFileUri: '',
    contentBodyFolderDisplayName: '',
    contentBodyFolderUri: '',
    contentBodySource: 0,
    contentBodyText: MACRODROID_NOTIF_BODY,
    contentType: 'text/plain',
    followRedirects: true,
    headerParams,
    localFileUri: '',
    maxTotalDurationSeconds: 3600,
    prettifyJson: false,
    proxyEnabled: false,
    proxyHost: '',
    proxyPort: 8080,
    proxyType: 0,
    queryParams: [],
    requestTimeOutSeconds: 30,
    requestType: 1,
    saveResponseAllFilesAccessPath: '',
    saveResponseFileName: '',
    saveResponseFolderPathDisplayName: '',
    saveResponseFolderPathUri: '',
    saveResponseType: 0,
    saveResponseUseAllFilesAccess: false,
    saveReturnCodeToVariable: Boolean(params.returnCodeVariableName),
    saveReturnHeadersToVariable: false,
    urlToOpen: params.webhookUrl,
    useAllFilesAccess: false,
    useLocalFileUri: false,
    useStaticContentBodyFile: true,
  };
  if (params.returnCodeVariableName) {
    requestConfig.returnCodeVariableName = params.returnCodeVariableName;
  }

  return {
    requestConfig,
    constraintsCollapsed: false,
    disableLogging: false,
    m_SIGUID: params.siguid,
    m_classType: 'HttpRequestAction',
    m_comment: params.comment,
    m_constraintList: [],
    m_isDisabled: false,
    m_isOrCondition: false,
  };
}

function buildHttpCodeLocalVar(supportsInput: boolean, initialValue = 0) {
  return {
    dictionary: {
      entries: [],
      isArray: false,
      variableType: 4,
      type: 'Dictionary',
    },
    isActionBlockWorkingVar: false,
    isLocalVar: true,
    isSecure: false,
    m_booleanValue: false,
    m_decimalValue: initialValue,
    m_intValue: initialValue,
    m_name: 'http_code',
    m_stringValue: '',
    m_type: 1,
    supportsInput,
    supportsOutput: true,
  };
}

function buildIfHttpNot200Action(siguid: number, constraintSiguid: number) {
  return {
    childrenCollapsed: false,
    dontLogIfConditionIsFalse: false,
    constraintsCollapsed: false,
    disableLogging: false,
    m_SIGUID: siguid,
    m_classType: 'IfConditionAction',
    m_constraintList: [
      {
        checkCase: false,
        dictionaryKeys: { keys: [] },
        dictionaryType: 1,
        enableRegex: false,
        m_booleanValue: false,
        m_doubleValue: 0,
        m_intCompareVariable: false,
        m_intGreaterThan: false,
        m_intLessThan: false,
        m_intNotEqual: true,
        m_intValue: 200,
        m_stringComparisonType: 0,
        m_stringEqual: true,
        m_variable: buildHttpCodeLocalVar(true, 0),
        constraintsCollapsed: false,
        disableLogging: false,
        m_SIGUID: constraintSiguid,
        m_classType: 'MacroDroidVariableConstraint',
        m_constraintList: [],
        m_isDisabled: false,
        m_isOrCondition: false,
      },
    ],
    m_isDisabled: false,
    m_isOrCondition: false,
  };
}

function buildEndIfAction(siguid: number) {
  return {
    constraintsCollapsed: false,
    disableLogging: false,
    m_SIGUID: siguid,
    m_classType: 'EndIfAction',
    m_constraintList: [],
    m_isDisabled: false,
    m_isOrCondition: false,
  };
}

function buildPauseAction(delaySeconds: number, comment: string, siguid: number) {
  return {
    m_delayInMilliSeconds: 0,
    m_delayInSeconds: delaySeconds,
    m_useAlarm: false,
    unitForVariables: 0,
    constraintsCollapsed: false,
    disableLogging: false,
    m_SIGUID: siguid,
    m_classType: 'PauseAction',
    m_comment: comment,
    m_constraintList: [],
    m_isDisabled: false,
    m_isOrCondition: false,
  };
}

/**
 * Generates a MacroDroid v1 `.macro` JSON payload matching the exact format exported by MacroDroid.
 * Note: Never embeds Telegram Bot Tokens — Finmark server dispatches Telegram alerts directly.
 * Smart retry checks local variable `http_code` (initialized to 0) and stops immediately on HTTP 200.
 */
export function buildMacroDroidMacroJson(options: BuildMacroDroidOptions): Record<string, unknown> {
  const apps = options.apps && options.apps.length > 0 ? options.apps : MACRODROID_VIETNAM_BANK_APPS;
  const excludeRegex = (options.excludeRegex || '').trim();
  const includeRetry = options.includeRetry !== false;
  const includeBotVerifyHeader = Boolean(options.includeBotVerifyHeader);
  const nowMs = options.nowMs ?? Date.now();
  const macroName = (options.macroName || 'Finmark • Auto Bank Notifier').trim();
  const category = (options.category || 'Tài chính').trim();

  let seq = Math.floor(nowMs / 1000);
  const nextGuid = () => makeSignedGuid(++seq);

  const localVariables = includeRetry ? [buildHttpCodeLocalVar(false, 0)] : [];

  const actionList: Array<Record<string, unknown>> = [
    buildHttpRequestAction({
      webhookUrl: options.webhookUrl.trim(),
      apiKey: options.apiKey.trim(),
      blockNextAction: includeRetry,
      includeBotVerifyHeader,
      returnCodeVariableName: includeRetry ? 'http_code' : undefined,
      comment: 'Lần gửi 1 — chuyển thông báo ngân hàng về Finmark',
      siguid: nextGuid(),
    }),
  ];

  if (includeRetry) {
    actionList.push(
      buildIfHttpNot200Action(nextGuid(), nextGuid()),
      buildPauseAction(10, 'Chờ 10 giây trước khi gửi lại lần 2 (chống rớt mạng 4G/Wi-Fi)', nextGuid()),
      buildHttpRequestAction({
        webhookUrl: options.webhookUrl.trim(),
        apiKey: options.apiKey.trim(),
        blockNextAction: true,
        includeBotVerifyHeader,
        returnCodeVariableName: 'http_code',
        comment: 'Lần gửi 2 (retry khi http_code ≠ 200) — Finmark tự lọc trùng',
        siguid: nextGuid(),
      }),
      buildIfHttpNot200Action(nextGuid(), nextGuid()),
      buildPauseAction(30, 'Chờ 30 giây trước khi gửi lại lần 3', nextGuid()),
      buildHttpRequestAction({
        webhookUrl: options.webhookUrl.trim(),
        apiKey: options.apiKey.trim(),
        blockNextAction: false,
        includeBotVerifyHeader,
        comment: 'Lần gửi 3 (retry cuối khi http_code ≠ 200)',
        siguid: nextGuid(),
      }),
      buildEndIfAction(nextGuid()),
      buildEndIfAction(nextGuid()),
    );
  }

  return {
    globalVariables: [],
    macro: {
      aiGenerated: false,
      breakpoints: [],
      descriptionCollapsed: false,
      disabledTimestamp: 0,
      exportedActionBlocks: [],
      exportedSharedScenes: [],
      forceEvenIfNotEnabledTimestamp: 0,
      isActionBlock: false,
      isExtra: false,
      isFavourite: false,
      isPinned: false,
      lastEditedTimestamp: nowMs,
      localVariableSeparators: {},
      localVariables,
      localVarsAlphabetical: true,
      loggingLevel: 0,
      m_GUID: nextGuid(),
      m_actionList: actionList,
      m_category: category,
      m_completed: true,
      m_constraintList: [
        {
          m_dataOn: true,
          constraintsCollapsed: false,
          disableLogging: false,
          m_SIGUID: nextGuid(),
          m_classType: 'DataOnOffConstraint',
          m_comment: 'Cho phép chạy khi có 4G/5G',
          m_constraintList: [],
          m_isDisabled: false,
          m_isOrCondition: false,
        },
        {
          customAddedSSIDs: [],
          m_SSIDList: [],
          m_wifiState: 0,
          constraintsCollapsed: false,
          disableLogging: false,
          m_SIGUID: nextGuid(),
          m_classType: 'WifiConstraint',
          m_comment: 'Hoặc khi đang kết nối Wi-Fi',
          m_constraintList: [],
          m_isDisabled: false,
          m_isOrCondition: false,
        },
      ],
      m_description:
        `Tự động đồng bộ biến động số dư từ ${apps.length} app ngân hàng & ví điện tử Việt Nam về Finmark.` +
        (includeRetry ? ' Chỉ gửi lại khi lỗi mạng / HTTP ≠ 200 (tối đa 3 lần: ngay → 10s → 30s).' : ''),
      m_enabled: true,
      m_excludeLog: false,
      m_headingColor: 0,
      m_isOrCondition: true,
      m_name: macroName,
      m_triggerList: [
        {
          enableRegex: Boolean(excludeRegex),
          ignoreCase: true,
          m_applicationNameList: apps.map((a) => a.name),
          m_exactMatch: false,
          m_excludeApps: false,
          m_excludes: false,
          m_ignoreOngoing: true,
          m_option: 0,
          m_packageNameList: apps.map((a) => a.packageName),
          m_soundOption: 0,
          m_supressMultiples: true,
          m_textContent: '',
          matchOptionMessage: 3,
          matchOptionTitle: 3,
          messageContent: excludeRegex,
          separateTitleAndMessage: true,
          titleContent: excludeRegex,
          constraintsCollapsed: false,
          disableLogging: false,
          m_SIGUID: nextGuid(),
          m_classType: 'NotificationTrigger',
          m_comment: `Lắng nghe thông báo từ ${apps.length} ngân hàng & ví điện tử Việt Nam`,
          m_constraintList: [],
          m_isDisabled: false,
          m_isOrCondition: false,
        },
      ],
    },
    macroExportVersion: 1,
  };
}

export function buildMacroDroidFilename(macroName = 'finmark-bank-sync'): string {
  const slug = macroName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'finmark-bank-sync'}.macro`;
}
