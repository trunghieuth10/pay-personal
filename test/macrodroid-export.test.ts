import { describe, expect, it } from 'vitest';
import {
  MACRODROID_NOTIF_BODY,
  MACRODROID_VIETNAM_BANK_APPS,
  buildMacroDroidFilename,
  buildMacroDroidMacroJson,
} from '../src/shared/macrodroid-export';

describe('macrodroid-export', () => {
  it('generates valid MacroDroid v1 JSON with 27 VN bank/wallet apps, regex, and 3-attempt retry', () => {
    const out = buildMacroDroidMacroJson({
      webhookUrl: 'https://pay.example.com/api/ingest/webhook',
      apiKey: 'pp_live_test_key_123',
      macroName: 'Finmark • pay.example.com',
      excludeRegex: '(?is).*(otp|voucher).*',
      includeRetry: true,
      includeBotVerifyHeader: true,
      nowMs: 1_766_590_000_000,
    }) as {
      globalVariables: unknown[];
      macroExportVersion: number;
      macro: {
        m_name: string;
        m_isOrCondition: boolean;
        m_triggerList: Array<{
          m_classType: string;
          enableRegex: boolean;
          m_applicationNameList: string[];
          m_packageNameList: string[];
          titleContent: string;
          messageContent: string;
          matchOptionTitle: number;
          matchOptionMessage: number;
        }>;
        m_actionList: Array<{
          m_classType: string;
          m_delayInSeconds?: number;
          requestConfig?: {
            urlToOpen: string;
            contentType: string;
            contentBodyText: string;
            blockNextAction: boolean;
            allowAnyCertificate: boolean;
            headerParams: Array<{ paramName: string; paramValue: string }>;
          };
        }>;
        m_constraintList: Array<{ m_classType: string }>;
      };
    };

    expect(out.macroExportVersion).toBe(1);
    expect(out.globalVariables).toEqual([]);
    expect(out.macro.m_isOrCondition).toBe(true);
    expect(out.macro.m_constraintList.map((c) => c.m_classType)).toEqual([
      'DataOnOffConstraint',
      'WifiConstraint',
    ]);

    const trigger = out.macro.m_triggerList[0];
    expect(trigger.m_classType).toBe('NotificationTrigger');
    expect(trigger.enableRegex).toBe(true);
    expect(trigger.matchOptionTitle).toBe(3);
    expect(trigger.matchOptionMessage).toBe(3);
    expect(trigger.titleContent).toBe('(?is).*(otp|voucher).*');
    expect(trigger.messageContent).toBe('(?is).*(otp|voucher).*');
    expect(trigger.m_packageNameList.length).toBeGreaterThanOrEqual(25);
    expect(trigger.m_packageNameList.length).toBe(MACRODROID_VIETNAM_BANK_APPS.length);
    expect(trigger.m_packageNameList).toContain('com.VCB');
    expect(trigger.m_packageNameList).toContain('vn.com.techcombank.bb.app');
    expect(trigger.m_packageNameList).toContain('com.mservice.momotransfer');

    // Retry sequence: HTTP -> Pause(10s) -> HTTP -> Pause(30s) -> HTTP
    expect(out.macro.m_actionList.map((a) => a.m_classType)).toEqual([
      'HttpRequestAction',
      'PauseAction',
      'HttpRequestAction',
      'PauseAction',
      'HttpRequestAction',
    ]);
    expect(out.macro.m_actionList[1].m_delayInSeconds).toBe(10);
    expect(out.macro.m_actionList[3].m_delayInSeconds).toBe(30);

    const firstHttp = out.macro.m_actionList[0].requestConfig!;
    expect(firstHttp.urlToOpen).toBe('https://pay.example.com/api/ingest/webhook');
    expect(firstHttp.contentType).toBe('text/plain');
    expect(firstHttp.contentBodyText).toBe(MACRODROID_NOTIF_BODY);
    expect(firstHttp.blockNextAction).toBe(true);
    expect(firstHttp.allowAnyCertificate).toBe(false);
    expect(firstHttp.headerParams).toEqual([
      { paramName: 'bot-verify', paramValue: 'skiped' },
      { paramName: 'X-Api-Key', paramValue: 'pp_live_test_key_123' },
    ]);

    // Never leaks any Telegram Bot API URL
    expect(JSON.stringify(out)).not.toContain('api.telegram.org');
  });

  it('supports single-attempt mode without retry pauses and generates clean filenames', () => {
    const out = buildMacroDroidMacroJson({
      webhookUrl: 'https://pay.example.com/api/ingest/webhook',
      apiKey: 'test_key',
      includeRetry: false,
    }) as { macro: { m_actionList: Array<{ m_classType: string }> } };
    expect(out.macro.m_actionList.map((a) => a.m_classType)).toEqual(['HttpRequestAction']);
    expect(buildMacroDroidFilename('Finmark • pay.digicshare.net')).toBe('finmark-pay-digicshare-net.macro');
  });
});
