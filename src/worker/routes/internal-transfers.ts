import { canViewBankAccount, type AuthUserProfile } from '../../shared/rbac';
import { recordAuditLog } from '../audit-log';
import {
  bulkTagTransactions,
  createTransactionTag,
  ensureSchema,
  getTransactionDetail,
  updateTransaction,
} from '../db';
import type { Env } from '../env';

export interface InternalTransfersRouteContext {
  request: Request;
  env: Env;
  method: string;
  path: string;
  user: AuthUserProfile | null;
  checkTxIdsAllowed: (ids: number[]) => Promise<boolean>;
  json: (data: unknown, status?: number, extraHeaders?: Record<string, string>) => Response;
  readJsonBody: <T = Record<string, unknown>>(request: Request) => Promise<T | null>;
}

const INTERNAL_TRANSFER_TAG_NAME = 'Chuyển nội bộ';
const INTERNAL_TRANSFER_TAG_COLOR = '#6366f1';

/**
 * Handles:
 * - `GET /api/transactions/:id/internal-transfer-candidates`
 * - `POST /api/transactions/mark-internal-transfer`
 */
export async function handleInternalTransfersRoutes(
  ctx: InternalTransfersRouteContext,
): Promise<Response | null> {
  const { request, env, method, path, user, checkTxIdsAllowed, json, readJsonBody } = ctx;

  const candidateMatch = path.match(/^\/api\/transactions\/(\d+)\/internal-transfer-candidates$/);
  if (method === 'GET' && candidateMatch) {
    const txId = Number(candidateMatch[1]);
    await ensureSchema(env.DB);
    const baseTx = await getTransactionDetail(env.DB, txId);
    if (!baseTx) return json({ error: 'Không tìm thấy giao dịch' }, 404);
    if (!canViewBankAccount(user, baseTx.bank_code, baseTx.account_number)) {
      return json({ error: 'Bạn không có quyền xem giao dịch của tài khoản ngân hàng này' }, 403);
    }

    const oppositeType = baseTx.transaction_type === 'debit' ? 'credit' : 'debit';
    const baseTimeMs = Date.parse(baseTx.transaction_date || baseTx.created_at || '');
    const { results } = await env.DB
      .prepare(
        `SELECT id, bank_code, bank_name, account_number, amount,
                transaction_type, transaction_date, created_at, description, exclude_from_report
         FROM transactions
         WHERE id != ?
           AND transaction_type = ?
           AND amount = ?
         ORDER BY ABS(julianday(COALESCE(transaction_date, created_at)) - julianday(COALESCE(?, ?))) ASC, id DESC
         LIMIT 20`,
      )
      .bind(
        txId,
        oppositeType,
        baseTx.amount,
        baseTx.transaction_date || null,
        baseTx.created_at,
      )
      .all<Record<string, unknown>>();

    const MAX_DIFF_MS = 24 * 60 * 60 * 1000; // ±24 hours
    const candidates = (results || [])
      .filter((row) =>
        canViewBankAccount(
          user,
          String(row.bank_code || ''),
          row.account_number == null ? null : String(row.account_number),
        ),
      )
      .map((row) => {
        const candTimeMs = Date.parse(String(row.transaction_date || row.created_at || ''));
        const diffMs =
          Number.isFinite(baseTimeMs) && Number.isFinite(candTimeMs)
            ? Math.abs(candTimeMs - baseTimeMs)
            : Number.POSITIVE_INFINITY;
        return { row, diffMs };
      })
      .filter((item) => item.diffMs <= MAX_DIFF_MS || !Number.isFinite(baseTimeMs))
      .slice(0, 5)
      .map(({ row, diffMs }) => ({
        id: Number(row.id),
        transaction_code: null,
        bank_code: String(row.bank_code || ''),
        bank_name: String(row.bank_name || ''),
        account_number: row.account_number == null ? null : String(row.account_number),
        amount: Number(row.amount || 0),
        transaction_type: String(row.transaction_type || ''),
        transaction_date: row.transaction_date == null ? null : String(row.transaction_date),
        created_at: String(row.created_at || ''),
        description: row.description == null ? null : String(row.description),
        exclude_from_report: Number(row.exclude_from_report || 0) === 1,
        diff_minutes: Number.isFinite(diffMs) ? Math.round(diffMs / 60000) : null,
      }));

    return json({ ok: true, data: candidates });
  }

  if (method === 'POST' && path === '/api/transactions/mark-internal-transfer') {
    const body = await readJsonBody<{ ids?: number[] }>(request);
    const ids = Array.from(
      new Set((Array.isArray(body?.ids) ? body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0)),
    ).slice(0, 50);
    if (ids.length === 0) {
      return json({ error: 'Vui lòng chọn ít nhất 1 giao dịch' }, 400);
    }
    if (!(await checkTxIdsAllowed(ids))) {
      return json({ error: 'Một hoặc nhiều giao dịch nằm ngoài phạm vi tài khoản ngân hàng được phép' }, 403);
    }

    await ensureSchema(env.DB);
    const found: NonNullable<Awaited<ReturnType<typeof getTransactionDetail>>>[] = [];
    for (const id of ids) {
      const detail = await getTransactionDetail(env.DB, id);
      if (detail) found.push(detail);
    }
    if (found.length === 0) {
      return json({ error: 'Không tìm thấy giao dịch hợp lệ' }, 404);
    }
    if (ids.length === 2 && found.length !== 2) {
      return json({ error: 'Không tìm thấy đủ 2 giao dịch để ghép cặp chuyển nội bộ' }, 404);
    }

    const isPair = ids.length === 2 && found.length === 2;
    if (isPair) {
      if (found[0].transaction_type === found[1].transaction_type) {
        const dirLabel = found[0].transaction_type === 'debit' ? 'Chi (-)' : 'Thu (+)';
        return json(
          { error: `Không thể ghép 2 giao dịch cùng loại ${dirLabel}. Chuyển nội bộ phải gồm 1 giao dịch Chi (-) và 1 giao dịch Thu (+).` },
          400,
        );
      }
      if (found[0].amount !== found[1].amount) {
        return json(
          {
            error: `Không thể ghép 2 giao dịch chênh lệch số tiền (#${found[0].id}: ${found[0].amount.toLocaleString('vi-VN')}₫ ≠ #${found[1].id}: ${found[1].amount.toLocaleString('vi-VN')}₫).`,
          },
          400,
        );
      }
    }

    const tag = await createTransactionTag(env.DB, {
      name: INTERNAL_TRANSFER_TAG_NAME,
      color: INTERNAL_TRANSFER_TAG_COLOR,
    });

    const amountMatch = isPair && found[0].amount === found[1].amount;

    for (let i = 0; i < found.length; i++) {
      const tx = found[i];
      const patch: { exclude_from_report: boolean; note?: string | null } = {
        exclude_from_report: true,
      };
      if (isPair && !(tx.note && tx.note.trim())) {
        const other = found[i === 0 ? 1 : 0];
        const otherLabel = other.bank_name || other.bank_code || 'TK khác';
        patch.note = `Chuyển nội bộ ↔ #${other.id} (${otherLabel})`;
      }
      await updateTransaction(env.DB, tx.id, patch);
    }

    await bulkTagTransactions(
      env.DB,
      found.map((t) => t.id),
      tag.id,
      'add',
    );

    await recordAuditLog({
      db: env.DB,
      actor: user,
      action: isPair ? 'transaction.internal_transfer_pair' : 'transaction.internal_transfer_mark',
      targetType: 'transaction',
      targetId: found.map((t) => t.id).join(','),
      detail: {
        ids: found.map((t) => t.id),
        paired: isPair,
        amount_match: amountMatch,
      },
      ipAddress: request.headers.get('CF-Connecting-IP'),
    });

    return json({
      ok: true,
      updated: found.length,
      paired: isPair,
      amount_match: amountMatch,
      tag,
    });
  }

  return null;
}
