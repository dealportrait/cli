import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getCredentialsPath } from './paths.js';

export const DEFAULT_API_URL = 'https://mcp.dealportrait.com';

export interface StoredCredentials {
  version: 1;
  api_url: string;
  auth_method: 'oauth' | 'api_key';
  access_token: string;
  refresh_token?: string;
  client_id?: string;
  token_endpoint?: string;
  token_type?: string;
  expires_at?: number;
  scope?: string;
  saved_at: string;
}

export interface ResolvedAuth {
  source: 'env' | 'file';
  apiUrl: string;
  token: string;
  credentials?: StoredCredentials;
}

export function normalizeApiUrl(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_API_URL;
}

/**
 * Mask any API key or OAuth token before writing human or JSON diagnostics.
 */
export function maskToken(token: string): string {
  const clean = token.trim();
  if (!clean) return '';
  if (clean.length <= 12) return '***';
  return `${clean.slice(0, 8)}...${clean.slice(-4)}`;
}

export async function loadCredentials(env: NodeJS.ProcessEnv = process.env): Promise<StoredCredentials | null> {
  const filePath = getCredentialsPath(env);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCredentials>;
    if (!parsed || typeof parsed.access_token !== 'string' || !parsed.access_token.trim()) {
      return null;
    }
    return {
      version: 1,
      api_url: normalizeApiUrl(parsed.api_url),
      auth_method: parsed.auth_method === 'api_key' ? 'api_key' : 'oauth',
      access_token: parsed.access_token.trim(),
      refresh_token: typeof parsed.refresh_token === 'string' ? parsed.refresh_token : undefined,
      client_id: typeof parsed.client_id === 'string' ? parsed.client_id : undefined,
      token_endpoint: typeof parsed.token_endpoint === 'string' ? parsed.token_endpoint : undefined,
      token_type: typeof parsed.token_type === 'string' ? parsed.token_type : 'Bearer',
      expires_at: typeof parsed.expires_at === 'number' ? parsed.expires_at : undefined,
      scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
      saved_at: typeof parsed.saved_at === 'string' ? parsed.saved_at : new Date().toISOString(),
    };
  } catch (err: any) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

/**
 * Atomically persist CLI credentials with restrictive user-only permissions (0600 on POSIX).
 */
export async function saveCredentials(
  creds: StoredCredentials,
  env: NodeJS.ProcessEnv = process.env
): Promise<string> {
  const filePath = getCredentialsPath(env);
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const payload = JSON.stringify(
    {
      ...creds,
      version: 1,
      api_url: normalizeApiUrl(creds.api_url),
      saved_at: creds.saved_at || new Date().toISOString(),
    },
    null,
    2
  );

  await fs.writeFile(tmpPath, `${payload}\n`, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(tmpPath, filePath);
  if (process.platform !== 'win32') {
    await fs.chmod(filePath, 0o600).catch(() => {});
  }
  return filePath;
}

export async function clearCredentials(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const filePath = getCredentialsPath(env);
  try {
    await fs.unlink(filePath);
    return true;
  } catch (err: any) {
    if (err?.code === 'ENOENT') return false;
    throw err;
  }
}

export async function resolveAuth(
  explicitApiUrl?: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<ResolvedAuth | null> {
  const envKey = (env.DEALPORTRAIT_API_KEY || '').trim();
  const envApiUrl = (env.DEALPORTRAIT_API_URL || '').trim();
  if (envKey) {
    return {
      source: 'env',
      apiUrl: normalizeApiUrl(explicitApiUrl || envApiUrl),
      token: envKey,
    };
  }

  const stored = await loadCredentials(env);
  if (!stored) return null;

  return {
    source: 'file',
    apiUrl: normalizeApiUrl(explicitApiUrl || envApiUrl || stored.api_url),
    token: stored.access_token,
    credentials: stored,
  };
}
