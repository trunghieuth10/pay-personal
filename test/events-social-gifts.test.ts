import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureSchema } from '../src/worker/db';
import type { Env } from '../src/worker/env';
import worker from '../src/worker/index';
import { sendPersonalEventReminders } from '../src/worker/events-db';
import { computePreciousSummary } from '../src/shared/precious-assets';
import type { EventsOverviewResponse, PreciousQuoteRecord } from '../src/shared/types';
import { createMemoryD1 } from './helpers/d1-sqlite';

function extractCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') || '';
  const m = raw.match(/pp_session=([^;]+)/);
  if (!m) throw new Error(`Missing pp_session cookie (status ${res.status})`);
  return `pp_session=${m[1]}`;
}

async function apiReq<T>(env: Env, cookie: string, path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const res = await worker.fetch(
    new Request(`http://localhost${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        ...(init?.headers || {}),
      },
    }),
    env,
  );
  const body = (await res.json()) as T;
  return { status: res.status, body };
}

describe('Events, Social Gifts (Hiếu Hỉ) & Unbranded Gold Integration', () => {
  let env: Env;
  let cookie: string;

  beforeEach(async () => {
    env = {
      DB: createMemoryD1(),
      ADMIN_PASSWORD: 'owner-events-test-2026!',
      SESSION_SECRET: 'events-test-session-secret',
    } as Env;
    await ensureSchema(env.DB);
    const loginRes = await worker.fetch(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
      }),
      env,
    );
    expect(loginRes.status).toBe(200);
    cookie = extractCookie(loginRes);
  });

  it('creates lunar/solar personal events and deduplicates Telegram reminders', async () => {
    // Enable Telegram settings and reminder window matching 07:30 VN (00:30 UTC)
    const settingsRes = await apiReq(env, cookie, '/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        telegram_enabled: true,
        telegram_bot_token: '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef',
        telegram_chat_id: '999888',
        event_reminder_enabled: true,
        event_reminder_time: '07:30',
      }),
    });
    expect(settingsRes.status).toBe(200);

    const createEv = await apiReq<{ data: { id: number; solar_date: string } }>(env, cookie, '/api/events/items', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Giỗ Ông Nội',
        event_type: 'death_anniversary',
        calendar_type: 'lunar',
        lunar_day: 1,
        lunar_month: 1,
        lunar_year: 2020,
        recurrence: 'yearly_lunar',
        remind_enabled: true,
        remind_days_before: [3, 1, 0],
      }),
    });
    expect(createEv.status).toBe(201);

    // 2026-02-16 VN is 1 day before Tết 2026-02-17 (1/1/2026 ÂL)
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }),
    );
    try {
      const now = new Date('2026-02-16T00:30:00Z'); // 07:30 UTC+7
      const first = await sendPersonalEventReminders(env, now);
      expect(first.sent).toBe(true);
      expect(first.count).toBe(1);

      const second = await sendPersonalEventReminders(env, now);
      expect(second.sent).toBe(false);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('tracks initial → return (with Đi thêm split) → one_way lifecycle and wallet transactions', async () => {
    const initialRes = await apiReq<{ data: { id: number; contact_id: number; linked_transaction_id: number | null } }>(
      env,
      cookie,
      '/api/events/gifts',
      {
        method: 'POST',
        body: JSON.stringify({
          new_contact_name: 'Anh Nam',
          new_contact_relation_group: 'friend',
          event_type: 'wedding',
          event_title: 'Cưới nhà mình',
          direction: 'received',
          reciprocity_type: 'initial',
          gift_form: 'cash',
          amount_vnd: 500_000,
          gift_date: '2024-05-10',
          create_transaction: true,
          exclude_from_report: true,
        }),
      },
    );
    expect(initialRes.status).toBe(201);
    expect(initialRes.body.data.linked_transaction_id).toBeTruthy();

    let ov = (await apiReq<{ data: EventsOverviewResponse }>(env, cookie, '/api/events/overview')).body.data;
    const nam1 = ov.contacts.find((c) => c.contact.name === 'Anh Nam')!;
    expect(nam1.status).toBe('waiting_us');
    expect(nam1.open_received_initial_count).toBe(1);

    // Return gift 1,000,000 -> base_return_vnd = 500,000, extra_topup_vnd = 500,000
    const returnRes = await apiReq<{ data: { id: number } }>(env, cookie, '/api/events/gifts', {
      method: 'POST',
      body: JSON.stringify({
        contact_id: initialRes.body.data.contact_id,
        event_type: 'wedding',
        event_title: 'Cưới Anh Nam',
        direction: 'given',
        reciprocity_type: 'return',
        reply_to_gift_id: initialRes.body.data.id,
        gift_form: 'cash',
        amount_vnd: 1_000_000,
        gift_date: '2026-06-15',
        create_transaction: true,
        exclude_from_report: false,
      }),
    });
    expect(returnRes.status).toBe(201);

    // One-way Tết lì xì should not break balanced status
    await apiReq(env, cookie, '/api/events/gifts', {
      method: 'POST',
      body: JSON.stringify({
        contact_id: initialRes.body.data.contact_id,
        event_type: 'tet',
        event_title: 'Lì xì bé nhà Anh Nam',
        direction: 'given',
        reciprocity_type: 'one_way',
        gift_form: 'cash',
        amount_vnd: 200_000,
        gift_date: '2026-02-18',
      }),
    });

    ov = (await apiReq<{ data: EventsOverviewResponse }>(env, cookie, '/api/events/overview')).body.data;
    const nam2 = ov.contacts.find((c) => c.contact.name === 'Anh Nam')!;
    expect(nam2.status).toBe('balanced');
    const retGift = ov.gifts.find((g) => g.id === returnRes.body.data.id)!;
    expect(retGift.base_return_vnd).toBe(500_000);
    expect(retGift.extra_topup_vnd).toBe(500_000);

    // Convert an existing transaction into a social gift
    const txRes = await apiReq<{ data: { id: number } }>(env, cookie, '/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        transaction_type: 'debit',
        amount: 300_000,
        bank_code: 'CASH',
        description: 'Thăm ốm chú Bảy',
      }),
    });
    expect(txRes.status).toBe(201);
    const convRes = await apiReq<{ data: { gift: { id: number }; transaction_excluded: boolean } }>(
      env,
      cookie,
      `/api/transactions/${txRes.body.data.id}/to-social-gift`,
      {
        method: 'POST',
        body: JSON.stringify({
          new_contact_name: 'Chú Bảy',
          new_contact_relation_group: 'relative',
          event_type: 'sickness',
          reciprocity_type: 'one_way',
          exclude_from_report: true,
        }),
      },
    );
    expect(convRes.status).toBe(201);
    expect(convRes.body.data.transaction_excluded).toBe(true);
  });

  it('syncs unbranded gold to precious_holdings and revalues against ring/jewelry quote (not SJC bar)', async () => {
    const nowIso = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO precious_quotes (code, asset_type, name, unit, buy_price, sell_price, change_buy, change_sell, source_name, is_manual, updated_at)
         VALUES ('SJL1L10', 'gold', 'Vàng miếng SJC 1L-10L', 'chỉ', 13500000, 13800000, 0, 0, 'Test', 0, ?)`,
      ).bind(nowIso),
      env.DB.prepare(
        `INSERT INTO precious_quotes (code, asset_type, name, unit, buy_price, sell_price, change_buy, change_sell, source_name, is_manual, updated_at)
         VALUES ('GOLD:SJC_NT9999', 'gold', 'Vàng nữ trang SJC 99,99%', 'chỉ', 10000000, 10200000, 0, 0, 'Test', 0, ?)`,
      ).bind(nowIso),
    ]);

    const goldGift = await apiReq<{ data: { id: number; linked_precious_holding_id: number | null } }>(
      env,
      cookie,
      '/api/events/gifts',
      {
        method: 'POST',
        body: JSON.stringify({
          new_contact_name: 'Bác Hai',
          new_contact_relation_group: 'family_paternal',
          event_type: 'wedding',
          event_title: 'Quà cưới vàng',
          direction: 'received',
          reciprocity_type: 'initial',
          gift_form: 'gold',
          asset_quantity: 1,
          asset_unit: 'chỉ',
          asset_quote_code: 'UNBRANDED:GOLD_9999',
          asset_label: 'Nhẫn trơn tiệm vàng',
          amount_vnd: 8_000_000,
          gift_date: '2025-05-01',
          sync_precious_holding: true,
        }),
      },
    );
    expect(goldGift.status).toBe(201);
    expect(goldGift.body.data.linked_precious_holding_id).toBeTruthy();

    const ov = (await apiReq<{ data: EventsOverviewResponse }>(env, cookie, '/api/events/overview')).body.data;
    const gv = ov.gifts.find((g) => g.id === goldGift.body.data.id)!;
    // Must use GOLD:SJC_NT9999 (10M), NOT SJL1L10 (13.5M)
    expect(gv.current_estimated_vnd).toBe(10_000_000);
    expect(gv.asset_revalued).toBe(true);

    // Confirm precious summary agrees on ring benchmark valuation
    const quotes: PreciousQuoteRecord[] = ov.quotes;
    const summary = computePreciousSummary(
      'gold',
      [
        {
          id: 1,
          asset_type: 'gold',
          action: 'buy',
          quote_code: 'UNBRANDED:GOLD_9999',
          brand_name: 'Nhẫn trơn tiệm vàng',
          quantity: 1,
          unit: 'chỉ',
          unit_price: 8_000_000,
          total_amount: 8_000_000,
          trade_date: '2025-05-01',
          note: null,
          is_hidden: false,
          linked_transaction_id: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
        {
          id: 2,
          asset_type: 'gold',
          action: 'buy',
          quote_code: 'GOLD:MANUAL',
          brand_name: 'Vàng kỷ niệm',
          quantity: 1,
          unit: 'chỉ',
          unit_price: 7_000_000,
          total_amount: 7_000_000,
          trade_date: '2025-05-01',
          note: null,
          is_hidden: false,
          linked_transaction_id: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      quotes,
    );
    // 10M (unbranded 9999) + 7M (manual stays at entered cost) = 17M
    expect(summary.current_value).toBe(17_000_000);

    // Batch envelope entry
    const batchRes = await apiReq<{ data: { created_count: number; total_amount_vnd: number; summary_transaction_id: number | null } }>(
      env,
      cookie,
      '/api/events/gifts/batch',
      {
        method: 'POST',
        body: JSON.stringify({
          event_type: 'housewarming',
          event_title: 'Tân gia',
          direction: 'received',
          gift_date: '2026-07-01',
          create_summary_transaction: true,
          exclude_from_report: true,
          items: [
            { contact_name: 'Chị Hoa', relation_group: 'colleague', gift_form: 'cash', amount_vnd: 500_000 },
            { contact_name: 'Anh Minh', relation_group: 'friend', gift_form: 'transfer', amount_vnd: 1_000_000 },
          ],
        }),
      },
    );
    expect(batchRes.status).toBe(201);
    expect(batchRes.body.data.created_count).toBe(2);
    expect(batchRes.body.data.total_amount_vnd).toBe(1_500_000);
    expect(batchRes.body.data.summary_transaction_id).toBeTruthy();
  });

  it('exports RFC 5545 .ics calendar for Google/Samsung sync with session and rotated token auth', async () => {
    const createEv = await apiReq<{ data: { id: number } }>(env, cookie, '/api/events/items', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Giỗ Cụ Ngoại',
        event_type: 'death_anniversary',
        calendar_type: 'lunar',
        lunar_day: 15,
        lunar_month: 8,
        lunar_year: 2019,
        recurrence: 'yearly_lunar',
        remind_enabled: true,
        remind_days_before: [3, 1, 0],
      }),
    });
    expect(createEv.status).toBe(201);

    const ov = (await apiReq<{ data: EventsOverviewResponse }>(env, cookie, '/api/events/overview')).body.data;
    const token = ov.reminder_settings.ical_token;
    expect(token).toBeTruthy();

    // Authenticated download
    const authedRes = await worker.fetch(
      new Request('http://localhost/api/events/calendar.ics', {
        headers: { Cookie: cookie },
      }),
      env,
    );
    expect(authedRes.status).toBe(200);
    expect(authedRes.headers.get('content-type')).toContain('text/calendar');
    const icsText = await authedRes.text();
    expect(icsText).toContain('BEGIN:VCALENDAR');
    expect(icsText).toContain('END:VCALENDAR');
    expect(icsText).toContain('BEGIN:VTIMEZONE');
    expect(icsText).toContain('TZID:Asia/Ho_Chi_Minh');
    expect(icsText).toContain('TZOFFSETTO:+0700');
    expect(icsText).toContain('X-WR-TIMEZONE:Asia/Ho_Chi_Minh');
    expect(icsText).toContain('NAME:');
    expect(icsText).toContain('BEGIN:VEVENT');
    expect(icsText).toContain('Giỗ Cụ Ngoại');
    expect(icsText).toContain('BEGIN:VALARM');

    // Every physical line in the exported .ics must satisfy RFC 5545 <= 75 UTF-8 octets
    const utf8 = new TextEncoder();
    for (const physicalLine of icsText.split('\r\n')) {
      expect(utf8.encode(physicalLine).length).toBeLessThanOrEqual(75);
    }

    // Public token subscription access (legacy /api/...?token= AND clean /calendar/<token>.ics)
    const tokenRes = await worker.fetch(
      new Request(`http://localhost/api/events/calendar.ics?token=${encodeURIComponent(token)}`),
      env,
    );
    expect(tokenRes.status).toBe(200);
    const tokenIcs = await tokenRes.text();
    expect(tokenIcs).toContain('Giỗ Cụ Ngoại');

    const cleanCalRes = await worker.fetch(
      new Request(`http://localhost/calendar/${encodeURIComponent(token)}.ics`),
      env,
    );
    expect(cleanCalRes.status).toBe(200);
    expect(cleanCalRes.headers.get('content-type')).toContain('text/calendar');
    expect(await cleanCalRes.text()).toContain('Giỗ Cụ Ngoại');

    const headCalRes = await worker.fetch(
      new Request(`http://localhost/calendar/${encodeURIComponent(token)}.ics`, { method: 'HEAD' }),
      env,
    );
    expect(headCalRes.status).toBe(200);
    expect(headCalRes.headers.get('content-type')).toContain('text/calendar');

    // Wrong token rejected on both routes
    const badRes = await worker.fetch(
      new Request('http://localhost/api/events/calendar.ics?token=wrong-token-value'),
      env,
    );
    expect(badRes.status).toBe(401);
    const badCleanRes = await worker.fetch(
      new Request('http://localhost/calendar/wrong-token-value.ics'),
      env,
    );
    expect(badCleanRes.status).toBe(401);

    // Rotate token invalidates old token
    const rotateRes = await apiReq<{ data: { token: string } }>(
      env,
      cookie,
      '/api/events/calendar-token/rotate',
      { method: 'POST' },
    );
    expect(rotateRes.status).toBe(200);
    expect(rotateRes.body.data.token).toBeTruthy();
    expect(rotateRes.body.data.token).not.toBe(token);

    const oldTokenRes = await worker.fetch(
      new Request(`http://localhost/calendar/${encodeURIComponent(token)}.ics`),
      env,
    );
    expect(oldTokenRes.status).toBe(401);
  });

  it('imports external Google/Samsung .ics files, skips Finmark UIDs, and syncs secret iCal URL safely', async () => {
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:google-bday-001@google.com',
      'DTSTART;VALUE=DATE:20260520',
      'RRULE:FREQ=YEARLY',
      'SUMMARY:Sinh nhật Minh',
      'LOCATION:Hà Nội',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:finmark-event-99-20260520@pay-personal',
      'DTSTART;VALUE=DATE:20260520',
      'SUMMARY:Giỗ đã xuất từ Finmark',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:samsung-wedding-002',
      'DTSTART;VALUE=DATE:20260812',
      'SUMMARY:Đám cưới bạn Hùng',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const imp1 = await apiReq<{
      data: { total_parsed: number; created: number; updated: number; skipped_finmark: number; skipped_duplicate: number };
    }>(env, cookie, '/api/events/import-ics', {
      method: 'POST',
      body: JSON.stringify({ ics_text: sampleIcs }),
    });
    expect(imp1.status).toBe(200);
    expect(imp1.body.data.created).toBe(2);
    expect(imp1.body.data.skipped_finmark).toBe(1);

    // Re-importing same file should dedupe cleanly
    const imp2 = await apiReq<{ data: { created: number; updated: number; skipped_duplicate: number } }>(
      env,
      cookie,
      '/api/events/import-ics',
      { method: 'POST', body: JSON.stringify({ ics_text: sampleIcs }) },
    );
    expect(imp2.body.data.created).toBe(0);
    expect(imp2.body.data.skipped_duplicate).toBe(2);

    // Verify keyword-inferred event_type & recurrence
    const ov1 = (await apiReq<{ data: EventsOverviewResponse }>(env, cookie, '/api/events/overview')).body.data;
    const bday = ov1.events.find((e) => e.title === 'Sinh nhật Minh');
    expect(bday?.event_type).toBe('birthday');
    expect(bday?.recurrence).toBe('yearly_solar');
    expect(bday?.external_source).toBe('ics_import');

    // SSRF guard rejects localhost
    const ssrfRes = await apiReq<{ error: string }>(env, cookie, '/api/events/sync-ics', {
      method: 'POST',
      body: JSON.stringify({ url: 'http://127.0.0.1:8080/cal.ics' }),
    });
    expect(ssrfRes.status).toBe(400);

    // Mock external Google iCal fetch with updated title
    const updatedIcs = sampleIcs.replace('SUMMARY:Sinh nhật Minh', 'SUMMARY:Sinh nhật Anh Minh');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(updatedIcs, { status: 200, headers: { 'Content-Type': 'text/calendar' } }),
    );
    try {
      const syncRes = await apiReq<{ data: { updated: number; masked_url: string } }>(
        env,
        cookie,
        '/api/events/sync-ics',
        {
          method: 'POST',
          body: JSON.stringify({ url: 'https://calendar.google.com/calendar/ical/example/private-abcdef123456/basic.ics' }),
        },
      );
      expect(syncRes.status).toBe(200);
      expect(syncRes.body.data.updated).toBe(1);
      expect(syncRes.body.data.masked_url).toContain('calendar.google.com');
    } finally {
      fetchMock.mockRestore();
    }

    // Create a native Finmark event alongside the imported Google/ICS events
    await apiReq(env, cookie, '/api/events/items', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Giỗ cụ Bảo',
        event_type: 'death_anniversary',
        calendar_type: 'lunar',
        lunar_day: 18,
        lunar_month: 11,
        lunar_year: 2020,
        recurrence: 'yearly_lunar',
      }),
    });

    const token = ov1.reminder_settings.ical_token!;
    // By default, 2-way sync anti-duplicate excludes imported events from outgoing .ics
    const defaultFeed = await (
      await worker.fetch(new Request(`http://localhost/calendar/${encodeURIComponent(token)}.ics`), env)
    ).text();
    expect(defaultFeed).toContain('Giỗ cụ Bảo');
    expect(defaultFeed).not.toContain('Sinh nhật Anh Minh');
    expect(defaultFeed).not.toContain('Đám cưới bạn Hùng');

    // Enabling events_ical_include_imported exports both native and imported events
    await apiReq(env, cookie, '/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ events_ical_include_imported: true }),
    });
    const fullFeed = await (
      await worker.fetch(new Request(`http://localhost/calendar/${encodeURIComponent(token)}.ics`), env)
    ).text();
    expect(fullFeed).toContain('Giỗ cụ Bảo');
    expect(fullFeed).toContain('Sinh nhật Anh Minh');

    const delRes = await apiReq<{ ok: boolean }>(env, cookie, '/api/events/sync-ics', { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    const ov2 = (await apiReq<{ data: EventsOverviewResponse }>(env, cookie, '/api/events/overview')).body.data;
    expect(ov2.reminder_settings.external_ical_configured).toBe(false);
    expect(ov2.reminder_settings.ical_include_imported).toBe(true);
  });

  it('exports and imports full Hiếu Hỉ bundle (contacts, events, gifts with reply_to chain) and contacts CSV', async () => {
    // Seed a contact, lunar event, and initial -> return gift chain
    const evRes = await apiReq<{ data: { id: number } }>(env, cookie, '/api/events/items', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Giỗ Bà Ngoại',
        event_type: 'death_anniversary',
        calendar_type: 'lunar',
        lunar_day: 20,
        lunar_month: 7,
        lunar_year: 2018,
        recurrence: 'yearly_lunar',
      }),
    });
    expect(evRes.status).toBe(201);

    const g1 = await apiReq<{ data: { id: number; contact_id: number } }>(env, cookie, '/api/events/gifts', {
      method: 'POST',
      body: JSON.stringify({
        new_contact_name: 'Chị Lan',
        new_contact_relation_group: 'colleague',
        event_type: 'wedding',
        event_title: 'Cưới mình',
        direction: 'received',
        reciprocity_type: 'initial',
        gift_form: 'cash',
        amount_vnd: 500_000,
        gift_date: '2025-03-10',
      }),
    });
    expect(g1.status).toBe(201);

    const g2 = await apiReq<{ data: { id: number } }>(env, cookie, '/api/events/gifts', {
      method: 'POST',
      body: JSON.stringify({
        contact_id: g1.body.data.contact_id,
        event_id: evRes.body.data.id,
        event_type: 'wedding',
        event_title: 'Cưới em Chị Lan',
        direction: 'given',
        reciprocity_type: 'return',
        reply_to_gift_id: g1.body.data.id,
        gift_form: 'cash',
        amount_vnd: 1_000_000,
        gift_date: '2026-04-12',
      }),
    });
    expect(g2.status).toBe(201);

    // Export JSON bundle
    const expRes = await worker.fetch(
      new Request('http://localhost/api/events/export?format=json', { headers: { Cookie: cookie } }),
      env,
    );
    expect(expRes.status).toBe(200);
    const expText = await expRes.text();
    const expJson = JSON.parse(expText) as { schema: string; contacts: unknown[]; events: unknown[]; gifts: Array<{ reply_to_key: string | null }> };
    expect(expJson.schema).toBe('finmark-events-v1');
    expect(expJson.contacts.length).toBe(1);
    expect(expJson.events.length).toBe(1);
    expect(expJson.gifts.length).toBe(2);
    expect(expJson.gifts.some((g) => Boolean(g.reply_to_key))).toBe(true);

    // Export Contacts CSV
    const csvRes = await worker.fetch(
      new Request('http://localhost/api/events/contacts/export.csv', { headers: { Cookie: cookie } }),
      env,
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    const csvText = await csvRes.text();
    expect(csvText).toContain('Chị Lan');

    // Replace import preserves full chain
    const repRes = await apiReq<{
      ok: boolean;
      data: { contacts_created: number; events_created: number; gifts_created: number; gifts_skipped: number };
    }>(env, cookie, '/api/events/import', {
      method: 'POST',
      body: JSON.stringify({ format: 'json', content: expText, mode: 'replace' }),
    });
    expect(repRes.status).toBe(200);
    expect(repRes.body.data.contacts_created).toBe(1);
    expect(repRes.body.data.events_created).toBe(1);
    expect(repRes.body.data.gifts_created).toBe(2);

    const ovAfter = (await apiReq<{ data: EventsOverviewResponse }>(env, cookie, '/api/events/overview')).body.data;
    const lanAfter = ovAfter.contacts.find((c) => c.contact.name === 'Chị Lan')!;
    expect(lanAfter.status).toBe('balanced');
    expect(ovAfter.gifts.some((g) => g.reply_to_gift_id != null)).toBe(true);

    // Merge import skips duplicates cleanly
    const mergeRes = await apiReq<{
      ok: boolean;
      data: { contacts_created: number; events_created: number; gifts_created: number; gifts_skipped: number };
    }>(env, cookie, '/api/events/import', {
      method: 'POST',
      body: JSON.stringify({ format: 'json', content: expText, mode: 'merge' }),
    });
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.data.contacts_created).toBe(0);
    expect(mergeRes.body.data.events_created).toBe(0);
    expect(mergeRes.body.data.gifts_created).toBe(0);
    expect(mergeRes.body.data.gifts_skipped).toBe(2);

    // Import Contacts CSV
    const newCsv = 'name,relation_group,household_note,phone\nBác Tư,neighbor,Nhà đối diện,0901234567';
    const csvImp = await apiReq<{ ok: boolean; data: { contacts_created: number } }>(
      env,
      cookie,
      '/api/events/import',
      { method: 'POST', body: JSON.stringify({ format: 'contacts_csv', content: newCsv, mode: 'merge' }) },
    );
    expect(csvImp.status).toBe(200);
    expect(csvImp.body.data.contacts_created).toBe(1);
  });
});



