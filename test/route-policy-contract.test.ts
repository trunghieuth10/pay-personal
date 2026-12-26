import { describe, expect, it } from 'vitest';
import { resolveRoutePermission } from '../src/shared/rbac';

describe('Declarative Route Policy Contract', () => {
  it('enforces explicit RBAC permissions on all sensitive API route families', () => {
    const matrix: Array<[string, string, string]> = [
      // Users & RBAC
      ['GET', '/api/users', 'users.manage'],
      ['POST', '/api/users', 'users.manage'],
      ['PATCH', '/api/users/2', 'users.manage'],
      ['DELETE', '/api/users/2', 'users.manage'],
      ['POST', '/api/users/2/reset-password', 'users.manage'],
      ['POST', '/api/users/2/revoke-sessions', 'users.manage'],
      ['GET', '/api/telegram-users', 'users.manage'],
      ['PATCH', '/api/telegram-users/1', 'users.manage'],
      ['DELETE', '/api/telegram-users/1', 'users.manage'],
      // Auth passkeys / MFA (global owner/admin controls)
      ['GET', '/api/auth/passkeys', 'settings.manage'],
      ['POST', '/api/auth/mfa/enable', 'settings.manage'],
      // Dashboard & Transactions
      ['GET', '/api/dashboard', 'dashboard.view'],
      ['GET', '/api/transactions', 'transactions.view'],
      ['POST', '/api/transactions', 'transactions.create'],
      ['POST', '/api/transactions/mark-internal-transfer', 'transactions.edit'],
      ['GET', '/api/transactions/10/internal-transfer-candidates', 'transactions.view'],
      ['POST', '/api/transactions/bulk-delete', 'transactions.delete'],
      ['DELETE', '/api/transactions/10', 'transactions.delete'],
      ['GET', '/api/transactions/export.csv', 'transactions.export'],
      ['POST', '/api/transactions/import.csv', 'transactions.create'],
      // Categories & Tags
      ['GET', '/api/categories', 'transactions.view'],
      ['POST', '/api/categories', 'transactions.edit'],
      ['POST', '/api/transaction-tags', 'transactions.edit'],
      // Finance
      ['GET', '/api/bank-accounts', 'finance.view'],
      ['PUT', '/api/bank-accounts/1', 'finance.manage'],
      ['GET', '/api/credit-cards', 'finance.view'],
      ['POST', '/api/wallets', 'finance.manage'],
      ['GET', '/api/savings-books', 'finance.view'],
      ['POST', '/api/debts', 'finance.manage'],
      ['GET', '/api/precious/overview', 'finance.view'],
      // Orders & Payment Links
      ['GET', '/api/payment-links', 'orders.view'],
      ['POST', '/api/payment-links', 'orders.manage'],
      ['DELETE', '/api/payment-links/5', 'orders.manage'],
      // Inbound & Webhooks
      ['GET', '/api/webhooks', 'inbound.view'],
      ['POST', '/api/webhooks', 'inbound.manage'],
      ['POST', '/api/deliveries/9/retry', 'inbound.manage'],
      ['GET', '/api/inbound-events', 'inbound.view'],
      // Settings & Diagnostics
      ['GET', '/api/system/diagnostics', 'settings.view'],
      ['GET', '/api/audit-logs', 'settings.view'],
      ['POST', '/api/audit-logs', 'settings.manage'],
    ];

    for (const [method, path, expected] of matrix) {
      expect(resolveRoutePermission(method, path), `${method} ${path}`).toBe(expected);
    }
  });

  it('keeps self-service routes accessible to any authenticated user', () => {
    expect(resolveRoutePermission('POST', '/api/auth/password')).toBeNull();
    expect(resolveRoutePermission('GET', '/api/auth/sessions')).toBeNull();
    expect(resolveRoutePermission('DELETE', '/api/auth/sessions/1')).toBeNull();
    expect(resolveRoutePermission('GET', '/api/system/version')).toBeNull();
  });
});
