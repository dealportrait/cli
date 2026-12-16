import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  normalizeApiUrl,
  saveCredentials,
  type StoredCredentials,
} from '../config/credentials.js';
import { getCredentialsPath } from '../config/paths.js';
import { CliError, ExitCode } from '../output/errors.js';
import { openUrlInBrowser } from './browser.js';

export interface OAuthMetadata {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint: string;
}

export interface PkcePair {
  verifier: string;
  challenge: string;
  state: string;
}

export interface LoginWithOAuthOptions {
  apiUrl?: string;
  openBrowser?: boolean;
  timeoutSeconds?: number;
  clientName?: string;
  env?: NodeJS.ProcessEnv;
  onAuthUrl?: (url: string, browserOpened: boolean) => void;
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generatePkcePair(): PkcePair {
  const verifier = toBase64Url(crypto.randomBytes(32));
  const challenge = toBase64Url(crypto.createHash('sha256').update(verifier).digest());
  const state = toBase64Url(crypto.randomBytes(24));
  return { verifier, challenge, state };
}

export async function discoverOAuthMetadata(apiUrl: string): Promise<OAuthMetadata> {
  const base = normalizeApiUrl(apiUrl);
  const fallbackApp =
    /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(base)
      ? base
      : 'https://app.dealportrait.com';

  const fallback: OAuthMetadata = {
    authorization_endpoint: `${fallbackApp}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
  };

  try {
    const res = await fetch(`${base}/.well-known/oauth-authorization-server`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as Partial<OAuthMetadata>;
    return {
      authorization_endpoint: data.authorization_endpoint || fallback.authorization_endpoint,
      token_endpoint: data.token_endpoint || fallback.token_endpoint,
      registration_endpoint: data.registration_endpoint || fallback.registration_endpoint,
    };
  } catch {
    return fallback;
  }
}

function renderCallbackHtml(title: string, body: string, ok: boolean): string {
  const badgeColor = ok ? '#0F766E' : '#B42318';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${title} | DealPortrait CLI</title>
<style>
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; background:#FFFFFF; color:#0F1012; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
  .card { max-width:460px; width:100%; border:1px solid #E4E7EC; border-radius:8px; padding:32px; }
  .tag { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:11px; letter-spacing:0.12em; text-transform:uppercase; color:${badgeColor}; margin-bottom:10px; }
  h1 { margin:0 0 10px; font-size:20px; font-weight:600; letter-spacing:-0.01em; }
  p { margin:0; font-size:14px; line-height:1.6; color:#555B66; }
</style>
</head>
<body>
  <div class="card">
    <div class="tag">${ok ? 'Connected' : 'Authorization Error'}</div>
    <h1>${title}</h1>
    <p>${body}</p>
  </div>
</body>
</html>`;
}

/**
 * Run OAuth 2.1 Authorization Code + PKCE S256 login against a local loopback server.
 */
export async function loginWithOAuth(options: LoginWithOAuthOptions = {}): Promise<{
  credentials: StoredCredentials;
  credentialsPath: string;
}> {
  const env = options.env || process.env;
  const apiUrl = normalizeApiUrl(options.apiUrl || env.DEALPORTRAIT_API_URL);
  const timeoutMs = Math.max(15, Math.min(600, options.timeoutSeconds ?? 180)) * 1000;
  const meta = await discoverOAuthMetadata(apiUrl);
  const pkce = generatePkcePair();

  let resolveCallback!: (result: { code: string; state: string }) => void;
  let rejectCallback!: (err: Error) => void;
  const callbackPromise = new Promise<{ code: string; state: string }>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname !== '/callback') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const oauthErr = reqUrl.searchParams.get('error');
    if (oauthErr) {
      const desc = reqUrl.searchParams.get('error_description') || oauthErr;
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackHtml(
          'Sign-in cancelled',
          `DealPortrait authorization was declined (${desc}). Return to your terminal to try again.`,
          false
        )
      );
      rejectCallback(
        new CliError(`Authorization declined: ${desc}`, {
          exitCode: ExitCode.AUTH,
          hint: 'Run `dealportrait login` again and click Authorize.',
        })
      );
      return;
    }

    const code = (reqUrl.searchParams.get('code') || '').trim();
    const state = (reqUrl.searchParams.get('state') || '').trim();
    if (!code || state !== pkce.state) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackHtml(
          'Invalid callback state',
          'The authorization callback failed state verification. Please close this tab and run `dealportrait login` again.',
          false
        )
      );
      rejectCallback(
        new CliError('OAuth state verification failed.', {
          exitCode: ExitCode.AUTH,
        })
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      renderCallbackHtml(
        'DealPortrait CLI connected',
        'Authentication succeeded and your credentials were stored securely. You can close this window and return to your terminal.',
        true
      )
    );
    resolveCallback({ code, state });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const redirectUri = `http://127.0.0.1:${addr.port}/callback`;

  let timer: NodeJS.Timeout | undefined;
  try {
    // 1. Dynamic Client Registration (RFC 7591)
    const regRes = await fetch(meta.registration_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_name: options.clientName || 'DealPortrait CLI',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_method: 'none',
        scope: 'mcp:tools offline_access',
      }),
      signal: AbortSignal.timeout(10000),
    });
    const regData = (await regRes.json().catch(() => ({}))) as { client_id?: string; error_description?: string };
    if (!regRes.ok || !regData.client_id) {
      throw new CliError(
        `Failed to register OAuth client (${regRes.status}): ${regData.error_description || 'registration failed'}`,
        { exitCode: ExitCode.AUTH }
      );
    }

    // 2. Launch interactive consent in browser
    const authUrl = new URL(meta.authorization_endpoint);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', regData.client_id);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('code_challenge', pkce.challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('state', pkce.state);
    authUrl.searchParams.set('scope', 'mcp:tools offline_access');
    authUrl.searchParams.set('resource', `${apiUrl}/mcp`);

    const shouldOpen = options.openBrowser !== false;
    const browserOpened = shouldOpen ? await openUrlInBrowser(authUrl.toString()) : false;
    options.onAuthUrl?.(authUrl.toString(), browserOpened);

    const { code } = await Promise.race([
      callbackPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new CliError(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for browser authorization.`, {
              exitCode: ExitCode.AUTH,
              hint: 'Re-run `dealportrait login` or use `dealportrait login --api-key-stdin` in headless environments.',
            })
          );
        }, timeoutMs);
      }),
    ]);

    // 3. Exchange authorization code + PKCE verifier for access + refresh tokens
    const tokenRes = await fetch(meta.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: regData.client_id,
        code_verifier: pkce.verifier,
        resource: `${apiUrl}/mcp`,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const tokenData = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      token_type?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenData.access_token) {
      throw new CliError(
        `Token exchange failed (${tokenRes.status}): ${tokenData.error_description || tokenData.error || 'unknown error'}`,
        { exitCode: ExitCode.AUTH }
      );
    }

    const expiresInSec = Number(tokenData.expires_in || 86400);
    const credentials: StoredCredentials = {
      version: 1,
      api_url: apiUrl,
      auth_method: 'oauth',
      access_token: tokenData.access_token,
      refresh_token: tokenData.refresh_token,
      client_id: regData.client_id,
      token_endpoint: meta.token_endpoint,
      token_type: tokenData.token_type || 'Bearer',
      expires_at: Date.now() + expiresInSec * 1000,
      scope: tokenData.scope,
      saved_at: new Date().toISOString(),
    };

    const credentialsPath = await saveCredentials(credentials, env);
    return { credentials, credentialsPath };
  } finally {
    if (timer) clearTimeout(timer);
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const inFlightRefreshes = new Map<string, Promise<StoredCredentials>>();

/**
 * Refresh an OAuth access token using a serialized per-profile promise lock so rotating refresh tokens are never replayed.
 */
export async function refreshOAuthToken(
  creds: StoredCredentials,
  env: NodeJS.ProcessEnv = process.env
): Promise<StoredCredentials> {
  if (!creds.refresh_token) {
    throw new CliError('Stored credentials have no refresh_token.', {
      exitCode: ExitCode.AUTH,
      hint: 'Run `dealportrait login` to re-authenticate.',
    });
  }

  const lockKey = getCredentialsPath(env);
  const existing = inFlightRefreshes.get(lockKey);
  if (existing) return existing;

  const task = (async () => {
    const tokenEndpoint = creds.token_endpoint || `${normalizeApiUrl(creds.api_url)}/oauth/token`;
    const res = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: creds.refresh_token,
        ...(creds.client_id ? { client_id: creds.client_id } : {}),
        resource: `${normalizeApiUrl(creds.api_url)}/mcp`,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      token_type?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      throw new CliError(
        `Session refresh failed (${res.status}): ${data.error_description || data.error || 'refresh_token expired'}`,
        {
          exitCode: ExitCode.AUTH,
          hint: 'Run `dealportrait login` to sign in again.',
        }
      );
    }

    const updated: StoredCredentials = {
      ...creds,
      access_token: data.access_token,
      refresh_token: data.refresh_token || creds.refresh_token,
      token_type: data.token_type || creds.token_type || 'Bearer',
      expires_at: Date.now() + Number(data.expires_in || 86400) * 1000,
      scope: data.scope || creds.scope,
      saved_at: new Date().toISOString(),
    };
    await saveCredentials(updated, env);
    return updated;
  })();

  inFlightRefreshes.set(lockKey, task);
  try {
    return await task;
  } finally {
    inFlightRefreshes.delete(lockKey);
  }
}
