import type { Command } from 'commander';
import type { SessionInfoResponse } from '../api/types.js';
import { loginWithOAuth } from '../auth/oauth.js';
import {
  clearCredentials,
  maskToken,
  normalizeApiUrl,
  resolveAuth,
  saveCredentials,
} from '../config/credentials.js';
import { getCredentialsPath } from '../config/paths.js';
import { CliError, ExitCode } from '../output/errors.js';
import { getCommandRuntime } from './context.js';

async function readSecretFromStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new CliError('No API key piped on stdin.', {
      exitCode: ExitCode.USAGE,
      hint: 'Pipe your key cleanly: printf "%s" "$DEALPORTRAIT_API_KEY" | dealportrait login --api-key-stdin',
    });
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const key = Buffer.concat(chunks).toString('utf8').trim();
  if (!key) {
    throw new CliError('Stdin API key was empty.', { exitCode: ExitCode.USAGE });
  }
  return key;
}

export function registerAuthCommands(program: Command): void {
  program
    .command('login')
    .description('Sign in via browser OAuth 2.1 (PKCE) or store an API key read from stdin')
    .option('--api-key-stdin', 'Read a dpmcp_user_... or csmcp_live_... key from stdin (headless setup)')
    .option('--no-browser', 'Print the authorization URL to stderr instead of launching a browser')
    .option('--timeout <seconds>', 'Seconds to wait for OAuth browser callback (default 180)', '180')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait login
  dealportrait login --no-browser
  printf "%s" "$MY_KEY" | dealportrait login --api-key-stdin
`
    )
    .action(async function (this: Command, cmdOpts: { apiKeyStdin?: boolean; browser?: boolean; timeout?: string }) {
      const { opts, out, client } = getCommandRuntime(this);
      const apiUrl = normalizeApiUrl(opts.apiUrl || process.env.DEALPORTRAIT_API_URL);

      if (cmdOpts.apiKeyStdin) {
        const key = await readSecretFromStdin();
        // Verify before persisting
        const res = await fetch(`${apiUrl}/v1/me`, {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${key}`,
          },
          signal: AbortSignal.timeout(10000),
        });
        const session = (await res.json().catch(() => ({}))) as Partial<SessionInfoResponse> & { error?: string };
        if (!res.ok || !session.success) {
          throw new CliError(session.error || `API key rejected (${res.status}).`, {
            exitCode: ExitCode.AUTH,
            status: res.status,
          });
        }

        const credPath = await saveCredentials({
          version: 1,
          api_url: apiUrl,
          auth_method: 'api_key',
          access_token: key,
          token_type: 'Bearer',
          scope: Array.isArray(session.scopes) ? session.scopes.join(' ') : undefined,
          saved_at: new Date().toISOString(),
        });

        const payload = {
          success: true,
          auth_method: 'api_key',
          api_url: apiUrl,
          credentials_path: credPath,
          token_masked: maskToken(key),
          workspace_id: session.workspace_id,
          workspace_name: session.workspace_name,
          role: session.role,
          scopes: session.scopes,
        };
        if (out.json) {
          out.writeJson(payload);
        } else {
          out.info(out.ok('Authenticated via API key.'));
          out.keyValue([
            ['Workspace', `${session.workspace_name || ''} (${session.workspace_id || ''})`],
            ['Role', session.role],
            ['Scopes', Array.isArray(session.scopes) ? session.scopes.join(', ') : ''],
            ['Saved to', credPath],
          ]);
        }
        return;
      }

      const timeoutSec = Number(cmdOpts.timeout || '180');
      const { credentials, credentialsPath } = await loginWithOAuth({
        apiUrl,
        openBrowser: cmdOpts.browser !== false,
        timeoutSeconds: Number.isFinite(timeoutSec) ? timeoutSec : 180,
        onAuthUrl: (url, opened) => {
          out.stderr(
            opened
              ? `Opened browser for DealPortrait OAuth login. If needed, open:\n${url}`
              : `Open this URL in your browser to authorize DealPortrait CLI:\n${url}`
          );
        },
      });

      const session = await client.request<SessionInfoResponse>('/v1/me').catch(() => null);
      const summary = {
        success: true,
        auth_method: 'oauth',
        api_url: credentials.api_url,
        credentials_path: credentialsPath,
        token_masked: maskToken(credentials.access_token),
        expires_at: credentials.expires_at ? new Date(credentials.expires_at).toISOString() : undefined,
        workspace_id: session?.workspace_id || null,
        workspace_name: session?.workspace_name || null,
        role: session?.role || null,
        scopes: session?.scopes || [],
      };

      if (out.json) {
        out.writeJson(summary);
      } else {
        out.info(out.ok('Signed in to DealPortrait via OAuth 2.1.'));
        out.keyValue([
          ['Workspace', session?.workspace_id ? `${session.workspace_name || ''} (${session.workspace_id})` : 'Ready'],
          ['Role', session?.role],
          ['Scopes', session?.scopes?.join(', ')],
          ['Credentials', credentialsPath],
        ]);
      }
    });

  program
    .command('logout')
    .description('Remove locally stored DealPortrait CLI credentials')
    .action(async function (this: Command) {
      const { out } = getCommandRuntime(this);
      const credPath = getCredentialsPath();
      const removed = await clearCredentials();
      const hasEnvKey = Boolean((process.env.DEALPORTRAIT_API_KEY || '').trim());

      if (out.json) {
        out.writeJson({
          success: true,
          removed,
          credentials_path: credPath,
          env_key_still_set: hasEnvKey,
        });
      } else {
        out.info(removed ? `Removed credentials at ${credPath}.` : 'No local credentials file found.');
        if (hasEnvKey) {
          out.stderr('Note: DEALPORTRAIT_API_KEY is still set in your environment.');
        }
      }
    });

  program
    .command('whoami')
    .description('Show authenticated user session, active workspace, accessible workspaces, and scopes')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait whoami
  dealportrait whoami --json
`
    )
    .action(async function (this: Command) {
      const { opts, out, client } = getCommandRuntime(this);
      const auth = await resolveAuth(opts.apiUrl);
      const session = await client.request<SessionInfoResponse>('/v1/me');
      const result = {
        ...session,
        auth_source: auth?.source || 'unknown',
        token_masked: auth ? maskToken(auth.token) : '',
        api_url: client.getBaseUrl(auth),
      };

      if (out.json) {
        out.writeJson(result);
        return;
      }

      out.keyValue([
        ['API URL', result.api_url],
        ['Auth Source', `${result.auth_source} (${result.auth_type})`],
        ['Scope Type', result.scope_type],
        ['Role', result.role],
        ['Scopes', result.scopes.join(', ')],
        ['Active Workspace', `${result.workspace_name || ''} (${result.workspace_id || ''})`],
      ]);
      if (Array.isArray(result.workspaces) && result.workspaces.length > 0) {
        out.info('');
        out.table(
          result.workspaces.map((w) => ({
            id: w.id,
            name: w.name,
            active: w.id === result.workspace_id ? '*' : '',
          })),
          [
            { key: 'id', label: 'WORKSPACE ID' },
            { key: 'name', label: 'NAME' },
            { key: 'active', label: 'ACTIVE' },
          ],
          'No workspaces.'
        );
      }
    });
}
