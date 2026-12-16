import type { Command } from 'commander';
import type { SessionInfoResponse } from '../api/types.js';
import { maskToken, resolveAuth } from '../config/credentials.js';
import { getCredentialsPath } from '../config/paths.js';
import { ExitCode } from '../output/errors.js';
import { getCommandRuntime } from './context.js';

interface DoctorCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export function registerDoctorCommand(program: Command): void {
  program
    .command('doctor')
    .description('Verify Node version, gateway reachability, credentials, workspace access, and scopes')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait doctor
  dealportrait doctor --json
`
    )
    .action(async function (this: Command) {
      const { opts, out, client } = getCommandRuntime(this);
      const auth = await resolveAuth(opts.apiUrl);
      const baseUrl = client.getBaseUrl(auth);
      const checks: DoctorCheck[] = [];

      const majorNode = Number(process.versions.node.split('.')[0] || '0');
      checks.push({
        name: 'node_runtime',
        ok: majorNode >= 20,
        detail: `Node ${process.versions.node} (requires >=20)`,
      });

      let serverHealthy = false;
      try {
        const res = await fetch(`${baseUrl}/health`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        const health = (await res.json().catch(() => ({}))) as { version?: string; status?: string };
        serverHealthy = res.ok && health.status === 'ok';
        checks.push({
          name: 'api_gateway',
          ok: serverHealthy,
          detail: serverHealthy
            ? `${baseUrl} reachable (version ${health.version || 'unknown'})`
            : `${baseUrl}/health returned HTTP ${res.status}`,
        });
      } catch (err: any) {
        checks.push({
          name: 'api_gateway',
          ok: false,
          detail: `Cannot reach ${baseUrl}/health: ${err?.message || 'network error'}`,
        });
      }

      checks.push({
        name: 'credentials',
        ok: Boolean(auth),
        detail: auth
          ? `${auth.source === 'env' ? 'DEALPORTRAIT_API_KEY' : getCredentialsPath()} (${maskToken(auth.token)})`
          : `No credentials found. Run \`dealportrait login\` or set DEALPORTRAIT_API_KEY.`,
      });

      let session: SessionInfoResponse | null = null;
      if (auth) {
        try {
          session = await client.request<SessionInfoResponse>('/v1/me');
          checks.push({
            name: 'session_auth',
            ok: true,
            detail: `Authenticated (${session.auth_type}, role=${session.role}, workspace=${session.workspace_id || 'none'})`,
          });
        } catch (err: any) {
          checks.push({
            name: 'session_auth',
            ok: false,
            detail: err?.message || 'Authentication check failed',
          });
        }
      }

      const allOk = checks.every((c) => c.ok);
      const report = {
        success: allOk,
        api_url: baseUrl,
        checks,
        ...(session ? { workspace_id: session.workspace_id, scopes: session.scopes } : {}),
      };

      if (out.json) {
        out.writeJson(report);
      } else {
        for (const c of checks) {
          const badge = c.ok ? out.ok('PASS') : out.err('FAIL');
          out.info(`[${badge}] ${c.name}: ${c.detail}`);
        }
      }

      if (!allOk) {
        process.exitCode = auth ? (serverHealthy ? ExitCode.AUTH : ExitCode.ERROR) : ExitCode.AUTH;
      }
    });
}
