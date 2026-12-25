import { expect, test, type Page } from '@playwright/test';

const MOCK_SETTINGS = {
  store_name: 'Finmark E2E Test',
  currency: 'VND',
  inbound_enabled: true,
  outbound_enabled: false,
  telegram_enabled: false,
  telegram_chat_id: '',
  telegram_hidden_mode: 'same',
  telegram_hidden_chat_id: '',
  telegram_allowed_users: '',
  telegram_qr_ttl_minutes: 10,
  telegram_webhook_secret_configured: false,
  telegram_menu_buttons: ['balance', 'today', 'qr'],
  telegram_menu_columns: 3,
  chart_image_scale: 2,
  ai_fallback_enabled: true,
  ai_provider: 'workers_ai',
  ai_model: '@cf/meta/llama-3.1-8b-instruct-fp8',
  ai_workers_fallback: true,
  ai_fallback_telegram_notify: false,
  ai_system_prompts: {},
  staff_viewer_enabled: false,
  staff_viewer_token: 'e2e-staff-token',
  staff_allowed_banks: [],
  mfa_totp_enabled: false,
  enabled_modules: [],
  auto_backup_enabled: false,
};

async function attachMockApi(page: Page, authenticated: boolean) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;

    if (p === '/api/auth/status' || p === '/api/auth/me') {
      if (!authenticated) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: false,
            password_configured: true,
            access_enabled: false,
            google_auth_enabled: false,
            mfa_totp_enabled: false,
            passkeys_count: 0,
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          authenticated: true,
          password_configured: true,
          access_enabled: false,
          auth_method: 'password',
          mfa_totp_enabled: false,
          user: {
            id: 1,
            username: 'owner',
            display_name: 'Chủ sở hữu',
            role: 'owner',
            is_owner: true,
            permissions: ['*'],
          },
        }),
      });
    }

    if (p === '/api/system/version') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ version: '1.0.0-e2e', build: 'e2e' }),
      });
    }

    if (p === '/api/settings') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: MOCK_SETTINGS }),
      });
    }

    if (p === '/api/audit-logs') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [
            {
              id: 1,
              actor_user_id: 1,
              actor_username: 'owner',
              action: 'transaction.internal_transfer_pair',
              target_type: 'transaction_pair',
              target_id: '10-11',
              detail_json: JSON.stringify({ amount: 500000 }),
              ip_address: '127.0.0.1',
              created_at: new Date().toISOString(),
            },
          ],
        }),
      });
    }

    if (p === '/api/dashboard') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            summary: { total_in: 12500000, total_out: 3200000, net: 9300000, count: 12 },
            daily: [],
            by_bank: [],
            by_category: [],
            recent: [],
          },
        }),
      });
    }

    if (p === '/api/bank-accounts' || p === '/api/transactions' || p === '/api/users' || p === '/api/webhooks' || p === '/api/auth/sessions' || p === '/api/auth/passkeys') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: [] }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, data: [] }),
    });
  });
}

test('unauthenticated login page renders cleanly without white screen or horizontal overflow', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await attachMockApi(page, false);
  await page.goto('/');

  await expect(page.locator('#root')).not.toBeEmpty();
  await expect(page.locator('input[type="password"]')).toBeVisible({ timeout: 10_000 });

  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(hasOverflow, 'login page horizontal overflow').toBe(false);
  expect(pageErrors, 'uncaught page errors').toEqual([]);
});

test('authenticated shell and extracted SettingsView tabs render without runtime errors', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await attachMockApi(page, true);
  await page.goto('/');

  await expect(page.locator('#root')).not.toBeEmpty();
  await page.waitForTimeout(800);

  const shellOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(shellOverflow, 'authenticated shell horizontal overflow').toBe(false);

  // On mobile viewports, open the slide-out navigation drawer first
  const mobileMenuBtn = page.getByRole('button', { name: 'Mở menu điều hướng' });
  if (await mobileMenuBtn.isVisible().catch(() => false)) {
    await mobileMenuBtn.click();
    await page.waitForTimeout(250);
  }

  const settingsBtn = page.getByRole('button', { name: /Cài đặt/i }).first();
  await expect(settingsBtn).toBeVisible({ timeout: 10_000 });
  await settingsBtn.click();
  await page.waitForTimeout(600);
  await expect(page.locator('#root')).not.toBeEmpty();

  const settingsOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(settingsOverflow, 'settings view horizontal overflow').toBe(false);

  expect(pageErrors, 'uncaught page errors in authenticated flow').toEqual([]);
});
