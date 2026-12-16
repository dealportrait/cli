import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { generatePkcePair, loginWithOAuth, refreshOAuthToken } from '../src/auth/oauth.js';
import { loadCredentials } from '../src/config/credentials.js';

function sha256B64Url(input: string): string {
  return crypto
    .createHash('sha256')
    .update(input)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

test('generatePkcePair produces RFC 7636 S256 verifier and challenge', () => {
  const pair = generatePkcePair();
  assert.ok(pair.verifier.length >= 43);
  assert.equal(pair.challenge, sha256B64Url(pair.verifier));
  assert.ok(pair.state.length >= 20);
});

test('loginWithOAuth completes DCR + PKCE loopback login and refreshOAuthToken rotates tokens', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dp-cli-oauth-'));
  const fakeEnv: NodeJS.ProcessEnv = { DEALPORTRAIT_CONFIG_DIR: tmpDir };

  let storedChallenge = '';
  let storedRedirectUri = '';
  let issuedCode = 'code_test_123';
  let refreshCount = 0;

  const mockOAuthServer = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const body = rawBody ? JSON.parse(rawBody) : {};

    res.setHeader('Content-Type', 'application/json');

    if (req.method === 'GET' && req.url === '/.well-known/oauth-authorization-server') {
      const addr = mockOAuthServer.address() as AddressInfo;
      const origin = `http://127.0.0.1:${addr.port}`;
      res.end(
        JSON.stringify({
          authorization_endpoint: `${origin}/oauth/authorize`,
          token_endpoint: `${origin}/oauth/token`,
          registration_endpoint: `${origin}/oauth/register`,
        })
      );
      return;
    }

    if (req.method === 'POST' && req.url === '/oauth/register') {
      storedRedirectUri = body.redirect_uris?.[0] || '';
      res.statusCode = 201;
      res.end(
        JSON.stringify({
          client_id: 'dp_oauth_mock_client',
          redirect_uris: body.redirect_uris,
        })
      );
      return;
    }

    if (req.method === 'POST' && req.url === '/oauth/token') {
      if (body.grant_type === 'authorization_code') {
        assert.equal(body.code, issuedCode);
        assert.equal(body.redirect_uri, storedRedirectUri);
        assert.equal(sha256B64Url(body.code_verifier), storedChallenge);
        res.end(
          JSON.stringify({
            access_token: 'dpmcp_user_initial_access',
            refresh_token: 'dprft_initial_refresh',
            token_type: 'Bearer',
            expires_in: 3600,
            scope: 'mcp:tools offline_access',
          })
        );
        return;
      }

      if (body.grant_type === 'refresh_token') {
        refreshCount++;
        assert.equal(body.refresh_token, 'dprft_initial_refresh');
        res.end(
          JSON.stringify({
            access_token: 'dpmcp_user_rotated_access',
            refresh_token: 'dprft_rotated_refresh',
            token_type: 'Bearer',
            expires_in: 7200,
            scope: 'mcp:tools offline_access',
          })
        );
        return;
      }
    }

    res.statusCode = 400;
    res.end(JSON.stringify({ error: 'unexpected_request' }));
  });

  await new Promise<void>((resolve) => mockOAuthServer.listen(0, '127.0.0.1', resolve));
  const addr = mockOAuthServer.address() as AddressInfo;
  const mockApiUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const loginRes = await loginWithOAuth({
      apiUrl: mockApiUrl,
      openBrowser: false,
      timeoutSeconds: 15,
      env: fakeEnv,
      onAuthUrl: (rawUrl) => {
        const parsed = new URL(rawUrl);
        storedChallenge = parsed.searchParams.get('code_challenge') || '';
        const redir = new URL(parsed.searchParams.get('redirect_uri') || '');
        redir.searchParams.set('code', issuedCode);
        redir.searchParams.set('state', parsed.searchParams.get('state') || '');
        void fetch(redir.toString());
      },
    });

    assert.equal(loginRes.credentials.access_token, 'dpmcp_user_initial_access');
    assert.equal(loginRes.credentials.refresh_token, 'dprft_initial_refresh');

    // Concurrent refresh calls serialize cleanly without replaying the rotating token
    const [r1, r2] = await Promise.all([
      refreshOAuthToken(loginRes.credentials, fakeEnv),
      refreshOAuthToken(loginRes.credentials, fakeEnv),
    ]);
    assert.equal(refreshCount, 1);
    assert.equal(r1.access_token, 'dpmcp_user_rotated_access');
    assert.equal(r2.access_token, 'dpmcp_user_rotated_access');

    const persisted = await loadCredentials(fakeEnv);
    assert.equal(persisted?.refresh_token, 'dprft_rotated_refresh');
  } finally {
    await new Promise<void>((resolve) => mockOAuthServer.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
