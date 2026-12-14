import { readResponseBytesBounded } from './catalog-fetcher';
import { s3ListBackupObjects } from './s3-backup';

interface CfEnvelope<T> {
  success: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: T;
}

export interface AutoSetupR2Result {
  account_id: string;
  account_name: string;
  endpoint: string;
  region: 'auto';
  bucket: string;
  prefix: string;
  access_key_id: string;
  secret_access_key: string;
  bucket_created: boolean;
  verified: boolean;
  warning?: string;
}

async function cfR2Request<T>(
  path: string,
  apiToken: string,
  init: RequestInit = {},
): Promise<{ status: number; data: CfEnvelope<T> }> {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(15_000),
  });
  const bytes = await readResponseBytesBounded(res, 256 * 1024, 'Phản hồi từ Cloudflare API vượt quá 256 KB');
  let data: CfEnvelope<T>;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes)) as CfEnvelope<T>;
  } catch {
    throw new Error(`Cloudflare API trả về dữ liệu không hợp lệ (HTTP ${res.status})`);
  }
  return { status: res.status, data };
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeR2BucketName(raw?: string): string {
  const clean = String(raw || 'pay-personal-backups')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 63);
  if (clean.length < 3) return 'pay-personal-backups';
  return clean;
}

export async function autoSetupCloudflareR2(params: {
  apiToken: string;
  bucketName?: string;
  prefix?: string;
}): Promise<AutoSetupR2Result> {
  const apiToken = params.apiToken.trim();
  if (!apiToken || apiToken.length < 16) {
    throw new Error('Vui lòng nhập Cloudflare API Token hợp lệ');
  }
  const bucket = normalizeR2BucketName(params.bucketName);
  const prefix = String(params.prefix ?? 'pay-personal/').trim().replace(/^\/+/, '').slice(0, 120);

  // 1. Discover Account IDs and pick the account with R2 enabled
  const accRes = await cfR2Request<Array<{ id: string; name?: string }>>('/accounts?per_page=20', apiToken);
  const accounts = accRes.data.result || [];
  if (!accRes.data.success || accounts.length === 0) {
    const errMsg = (accRes.data.errors || []).map((e) => e.message).filter(Boolean).join('; ');
    throw new Error(errMsg || 'Không tìm thấy Cloudflare Account từ API Token này (kiểm tra quyền Account / R2)');
  }

  let selectedAccount: { id: string; name?: string } | null = null;
  let existingBuckets: Array<{ name: string }> = [];
  let lastListError = '';

  for (const acc of accounts) {
    const listRes = await cfR2Request<{ buckets?: Array<{ name: string }> }>(
      `/accounts/${encodeURIComponent(acc.id)}/r2/buckets`,
      apiToken,
    );
    if (listRes.data.success) {
      const buckets = listRes.data.result?.buckets || [];
      if (!selectedAccount) {
        selectedAccount = acc;
        existingBuckets = buckets;
      }
      // Prefer an account that already owns the target bucket or already has R2 buckets
      if (buckets.some((b) => b.name === bucket)) {
        selectedAccount = acc;
        existingBuckets = buckets;
        break;
      }
      if (buckets.length > 0 && existingBuckets.length === 0) {
        selectedAccount = acc;
        existingBuckets = buckets;
      }
    } else {
      const msg = (listRes.data.errors || []).map((e) => e.message).filter(Boolean).join('; ');
      if (msg) lastListError = msg;
    }
  }

  if (!selectedAccount) {
    throw new Error(
      lastListError ||
        `Đã kiểm tra ${accounts.length} tài khoản Cloudflare nhưng chưa có tài khoản nào bật R2 hoặc token thiếu quyền Workers R2 Storage:Edit.`,
    );
  }

  const accountId = selectedAccount.id;
  const accountName = selectedAccount.name || accountId;
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com`;

  // 2. Ensure R2 Bucket exists (create automatically if missing)
  let bucketCreated = false;
  const exists = existingBuckets.some((b) => b.name === bucket);
  if (!exists) {
    const createRes = await cfR2Request<{ name?: string }>(
      `/accounts/${encodeURIComponent(accountId)}/r2/buckets`,
      apiToken,
      {
        method: 'POST',
        body: JSON.stringify({ name: bucket }),
      },
    );
    if (!createRes.data.success) {
      const errMsg = (createRes.data.errors || []).map((e) => e.message).filter(Boolean).join('; ');
      throw new Error(errMsg || `Không tạo được R2 Bucket "${bucket}" (kiểm tra quyền Workers R2 Storage:Edit)`);
    }
    bucketCreated = true;
  }

  // 3. Derive R2 S3-compatible credentials from User API Token (Access Key = token.id, Secret = sha256(token))
  let accessKeyId = '';
  let secretAccessKey = '';
  let verified = false;
  let warning: string | undefined;

  const verifyRes = await cfR2Request<{ id?: string; status?: string }>('/user/tokens/verify', apiToken);
  if (verifyRes.data.success && verifyRes.data.result?.id) {
    accessKeyId = verifyRes.data.result.id;
    secretAccessKey = await sha256Hex(apiToken);
    try {
      await s3ListBackupObjects({
        endpoint,
        region: 'auto',
        bucket,
        prefix,
        accessKeyId,
        secretAccessKey,
      });
      verified = true;
    } catch (err) {
      warning = `Đã tự động điền Endpoint & tạo Bucket "${bucket}", nhưng chưa xác thực được S3 key tự động (${err instanceof Error ? err.message : 'Signature lỗi'}). Nếu dùng Account Token, hãy nhập thêm Access Key & Secret Key R2 bên dưới.`;
      accessKeyId = '';
      secretAccessKey = '';
    }
  } else {
    warning = `Đã tự động điền Endpoint & Bucket "${bucket}". Token này không hỗ trợ /user/tokens/verify, vui lòng dùng User API Token có quyền Workers R2 Storage:Edit hoặc nhập Access Key / Secret Key R2 bên dưới.`;
  }

  return {
    account_id: accountId,
    account_name: accountName,
    endpoint,
    region: 'auto',
    bucket,
    prefix,
    access_key_id: accessKeyId,
    secret_access_key: secretAccessKey,
    bucket_created: bucketCreated,
    verified,
    warning,
  };
}
