import {
  DEFAULT_API_URL,
  normalizeApiUrl,
  resolveAuth,
  type ResolvedAuth,
} from '../config/credentials.js';
import { refreshOAuthToken } from '../auth/oauth.js';
import { CliError, ExitCode, mapHttpStatusToExitCode } from '../output/errors.js';

export interface ClientOptions {
  apiUrl?: string;
  workspaceId?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  requireAuth?: boolean;
  includeWorkspaceQuery?: boolean;
  includeWorkspaceBody?: boolean;
}

const EXPIRY_REFRESH_BUFFER_MS = 5 * 60 * 1000;

/**
 * Typed HTTP client for DealPortrait's REST v1 gateway with automatic OAuth token refresh.
 */
export class DealPortraitClient {
  public readonly apiUrlOverride?: string;
  public readonly workspaceId?: string;
  public readonly timeoutMs: number;
  public readonly env: NodeJS.ProcessEnv;

  constructor(options: ClientOptions = {}) {
    this.apiUrlOverride = options.apiUrl ? normalizeApiUrl(options.apiUrl) : undefined;
    this.workspaceId = options.workspaceId?.trim() || undefined;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.env = options.env || process.env;
  }

  public getBaseUrl(resolved?: ResolvedAuth | null): string {
    return normalizeApiUrl(this.apiUrlOverride || resolved?.apiUrl || this.env.DEALPORTRAIT_API_URL || DEFAULT_API_URL);
  }

  private async getFreshAuth(): Promise<ResolvedAuth> {
    const auth = await resolveAuth(this.apiUrlOverride, this.env);
    if (!auth) {
      throw new CliError('Not authenticated with DealPortrait.', {
        exitCode: ExitCode.AUTH,
        hint: 'Run `dealportrait login` (or set DEALPORTRAIT_API_KEY in your environment).',
      });
    }

    if (
      auth.source === 'file' &&
      auth.credentials?.auth_method === 'oauth' &&
      auth.credentials.refresh_token &&
      auth.credentials.expires_at &&
      auth.credentials.expires_at - Date.now() < EXPIRY_REFRESH_BUFFER_MS
    ) {
      const refreshed = await refreshOAuthToken(auth.credentials, this.env);
      return {
        ...auth,
        token: refreshed.access_token,
        credentials: refreshed,
      };
    }

    return auth;
  }

  public async request<T = any>(path: string, opts: RequestOptions = {}): Promise<T> {
    const method = opts.method || 'GET';
    const requireAuth = opts.requireAuth !== false;

    let auth: ResolvedAuth | null = requireAuth ? await this.getFreshAuth() : await resolveAuth(this.apiUrlOverride, this.env);
    const baseUrl = this.getBaseUrl(auth);

    const buildUrl = (): string => {
      const url = new URL(path.startsWith('/') ? path : `/${path}`, baseUrl);
      if (opts.query) {
        for (const [k, v] of Object.entries(opts.query)) {
          if (v !== undefined && v !== '') {
            url.searchParams.set(k, String(v));
          }
        }
      }
      if (this.workspaceId && opts.includeWorkspaceQuery && !url.searchParams.has('workspace_id')) {
        url.searchParams.set('workspace_id', this.workspaceId);
      }
      return url.toString();
    };

    const buildBody = (): string | undefined => {
      if (method === 'GET' || method === 'DELETE') return undefined;
      const baseBody =
        opts.body && typeof opts.body === 'object' && !Array.isArray(opts.body)
          ? { ...(opts.body as Record<string, unknown>) }
          : {};
      if (
        this.workspaceId &&
        opts.includeWorkspaceBody &&
        typeof baseBody.workspace_id !== 'string'
      ) {
        baseBody.workspace_id = this.workspaceId;
      }
      if (opts.body === undefined && !this.workspaceId) {
        return JSON.stringify({});
      }
      return JSON.stringify(baseBody);
    };

    const sendOnce = async (token?: string) => {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'User-Agent': 'dealportrait-cli/1.0.0',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const bodyStr = buildBody();
      if (bodyStr !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      let res: Response;
      try {
        res = await fetch(buildUrl(), {
          method,
          headers,
          body: bodyStr,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err: any) {
        throw new CliError(`Network request failed (${err?.message || 'connection error'})`, {
          exitCode: ExitCode.ERROR,
          hint: `Verify connectivity to ${baseUrl} or check \`dealportrait doctor\`.`,
        });
      }

      const text = await res.text();
      let parsed: any = null;
      if (text.trim()) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = { raw: text };
        }
      }
      return { res, parsed };
    };

    let attempt = await sendOnce(auth?.token);

    // Retry once if an OAuth access token was revoked/expired server-side before local expiry
    if (
      attempt.res.status === 401 &&
      requireAuth &&
      auth?.source === 'file' &&
      auth.credentials?.auth_method === 'oauth' &&
      auth.credentials.refresh_token
    ) {
      const refreshed = await refreshOAuthToken(auth.credentials, this.env);
      auth = { ...auth, token: refreshed.access_token, credentials: refreshed };
      attempt = await sendOnce(auth.token);
    }

    if (!attempt.res.ok) {
      const msg =
        (attempt.parsed && (attempt.parsed.error || attempt.parsed.message)) ||
        `HTTP ${attempt.res.status} from ${path}`;
      const exitCode = mapHttpStatusToExitCode(attempt.res.status);
      const hint =
        attempt.res.status === 401
          ? auth?.source === 'env'
            ? 'Check DEALPORTRAIT_API_KEY in your environment.'
            : 'Run `dealportrait login` to refresh your session.'
          : attempt.res.status === 403
            ? 'Check your token role/scopes or remove --workspace if using a workspace-pinned key.'
            : undefined;
      throw new CliError(String(msg), {
        exitCode,
        status: attempt.res.status,
        hint,
        details: attempt.parsed?.details,
      });
    }

    return (attempt.parsed ?? {}) as T;
  }
}
