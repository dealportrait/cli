import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DealPortraitClient } from '../src/api/client.js';
import { loadCredentials, saveCredentials } from '../src/config/credentials.js';
import { CliError, ExitCode } from '../src/output/errors.js';

test('DealPortraitClient refreshes on 401 and maps error statuses to semantic exit codes', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dp-cli-client-'));
  const fakeEnv: NodeJS.ProcessEnv = { DEALPORTRAIT_CONFIG_DIR: tmpDir };

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const body = rawBody ? JSON.parse(rawBody) : {};

    res.setHeader('Content-Type', 'application/json');
    const authHeader = req.headers.authorization || '';

    if (req.method === 'POST' && req.url === '/oauth/token') {
      assert.equal(body.grant_type, 'refresh_token');
      assert.equal(body.refresh_token, 'dprft_valid_refresh');
      res.end(
        JSON.stringify({
          access_token: 'dpmcp_user_refreshed',
          refresh_token: 'dprft_rotated_2',
          expires_in: 3600,
        })
      );
      return;
    }

    if (req.url === '/v1/me') {
      if (authHeader === 'Bearer dpmcp_user_stale') {
        res.statusCode = 401;
        res.end(JSON.stringify({ success: false, error: 'Token expired' }));
        return;
      }
      if (authHeader === 'Bearer dpmcp_user_refreshed') {
        res.end(JSON.stringify({ success: true, workspace_id: 'ws_demo', scopes: ['read'] }));
        return;
      }
    }

    if (req.url === '/v1/forbidden') {
      res.statusCode = 403;
      res.end(JSON.stringify({ success: false, error: 'Publish scope required' }));
      return;
    }

    if (req.url === '/v1/missing') {
      res.statusCode = 404;
      res.end(JSON.stringify({ success: false, error: 'Deck not found' }));
      return;
    }

    res.statusCode = 400;
    res.end(JSON.stringify({ success: false, error: 'Bad input' }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await saveCredentials(
      {
        version: 1,
        api_url: baseUrl,
        auth_method: 'oauth',
        access_token: 'dpmcp_user_stale',
        refresh_token: 'dprft_valid_refresh',
        client_id: 'dp_oauth_1',
        expires_at: Date.now() + 3600_000,
        saved_at: new Date().toISOString(),
      },
      fakeEnv
    );

    const client = new DealPortraitClient({ apiUrl: baseUrl, env: fakeEnv });
    const me = await client.request('/v1/me');
    assert.equal(me.workspace_id, 'ws_demo');

    const updated = await loadCredentials(fakeEnv);
    assert.equal(updated?.access_token, 'dpmcp_user_refreshed');
    assert.equal(updated?.refresh_token, 'dprft_rotated_2');

    await assert.rejects(
      () => client.request('/v1/forbidden'),
      (err) => err instanceof CliError && err.exitCode === ExitCode.FORBIDDEN
    );
    await assert.rejects(
      () => client.request('/v1/missing'),
      (err) => err instanceof CliError && err.exitCode === ExitCode.NOT_FOUND
    );
    await assert.rejects(
      () => client.request('/v1/bad'),
      (err) => err instanceof CliError && err.exitCode === ExitCode.USAGE
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
