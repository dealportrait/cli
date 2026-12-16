import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  clearCredentials,
  loadCredentials,
  maskToken,
  resolveAuth,
  saveCredentials,
} from '../src/config/credentials.js';

test('maskToken redacts secrets cleanly', () => {
  assert.equal(maskToken('dpmcp_user_1234567890abcdef'), 'dpmcp_us...cdef');
  assert.equal(maskToken('short'), '***');
  assert.equal(maskToken(''), '');
});

test('credential store saves, loads, resolves env precedence, and clears cleanly', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dp-cli-creds-'));
  const fakeEnv: NodeJS.ProcessEnv = {
    DEALPORTRAIT_CONFIG_DIR: tmpDir,
  };

  try {
    assert.equal(await loadCredentials(fakeEnv), null);

    const savedPath = await saveCredentials(
      {
        version: 1,
        api_url: 'https://mcp.dealportrait.com/',
        auth_method: 'oauth',
        access_token: 'dpmcp_user_secret_token_abc1',
        refresh_token: 'dprft_secret_refresh_xyz9',
        client_id: 'dp_oauth_123',
        expires_at: Date.now() + 3600_000,
        saved_at: '2026-12-16T00:00:00.000Z',
      },
      fakeEnv
    );
    assert.equal(savedPath, path.join(tmpDir, 'credentials.json'));

    const loaded = await loadCredentials(fakeEnv);
    assert.ok(loaded);
    assert.equal(loaded.api_url, 'https://mcp.dealportrait.com');
    assert.equal(loaded.access_token, 'dpmcp_user_secret_token_abc1');
    assert.equal(loaded.refresh_token, 'dprft_secret_refresh_xyz9');

    const fileAuth = await resolveAuth(undefined, fakeEnv);
    assert.equal(fileAuth?.source, 'file');
    assert.equal(fileAuth?.token, 'dpmcp_user_secret_token_abc1');

    // DEALPORTRAIT_API_KEY overrides stored file credentials
    const envOverrideAuth = await resolveAuth(undefined, {
      ...fakeEnv,
      DEALPORTRAIT_API_KEY: 'csmcp_live_override_999',
    });
    assert.equal(envOverrideAuth?.source, 'env');
    assert.equal(envOverrideAuth?.token, 'csmcp_live_override_999');

    assert.equal(await clearCredentials(fakeEnv), true);
    assert.equal(await clearCredentials(fakeEnv), false);
    assert.equal(await loadCredentials(fakeEnv), null);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
