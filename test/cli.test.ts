import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

const BIN_PATH = path.resolve(import.meta.dirname, '../../dist/bin.js');

function runCli(
  args: string[],
  options: { env?: NodeJS.ProcessEnv; stdin?: string } = {}
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN_PATH, ...args], {
      env: { ...process.env, ...options.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => outChunks.push(c));
    child.stderr.on('data', (c: Buffer) => errChunks.push(c));
    child.once('close', (code) => {
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      });
    });
    if (options.stdin !== undefined) {
      child.stdin.write(options.stdin);
    }
    child.stdin.end();
  });
}

test('CLI E2E workflows: help, example, auth, prospects, decks lifecycle, screenshots, and exit codes', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dp-cli-e2e-'));
  const capturesDir = path.join(tmpDir, 'captures');
  const tinyPngB64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';

  const mockServer = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const body = rawBody ? JSON.parse(rawBody) : {};

    const url = new URL(req.url || '/', 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');

    if (req.method === 'GET' && url.pathname === '/health') {
      res.end(JSON.stringify({ status: 'ok', version: '1.5.2' }));
      return;
    }

    const authHeader = req.headers.authorization || '';
    if (authHeader !== 'Bearer dpmcp_user_e2e_secret') {
      res.statusCode = 401;
      res.end(JSON.stringify({ success: false, error: 'Unauthorized' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/me') {
      res.end(
        JSON.stringify({
          success: true,
          auth_type: 'mcp_token',
          scope_type: 'account',
          role: 'publisher',
          scopes: ['read', 'write', 'publish'],
          workspace_id: 'ws_100',
          workspace_name: 'Formwerk Studio',
          workspaces: [{ id: 'ws_100', name: 'Formwerk Studio' }],
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/decks') {
      res.statusCode = 201;
      res.end(
        JSON.stringify({
          success: true,
          project_id: 456,
          slug: 'acme-proposal-456',
          status: body.auto_publish ? 'published' : 'draft',
          preview_url: 'https://app.dealportrait.com/preview/456',
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/decks/456/lint') {
      res.end(
        JSON.stringify({
          success: true,
          project_id: 456,
          valid: true,
          errors: [],
          warnings: [],
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/decks/456/screenshot') {
      res.end(
        JSON.stringify({
          success: true,
          project_id: 456,
          captures_count: 1,
          captures: [{ viewport_preset: 'desktop', dimensions: '1440x900', layout_anomalies: [], console_errors: [] }],
          images: [{ mime_type: 'image/png', data_base64: tinyPngB64 }],
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/decks/456/publish') {
      res.end(
        JSON.stringify({
          success: true,
          slug: body.slug || 'acme-proposal-456',
          full_url: `https://dealportrait.com/${body.slug || 'acme-proposal-456'}`,
        })
      );
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ success: false, error: `Not found: ${url.pathname}` }));
  });

  await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const addr = mockServer.address() as AddressInfo;
  const apiUrl = `http://127.0.0.1:${addr.port}`;

  const baseEnv: NodeJS.ProcessEnv = {
    DEALPORTRAIT_CONFIG_DIR: tmpDir,
    DEALPORTRAIT_API_URL: apiUrl,
    DEALPORTRAIT_API_KEY: '',
  };

  try {
    // 1. Help contains zero em dashes and exits 0
    const helpRes = await runCli(['--help'], { env: baseEnv });
    assert.equal(helpRes.code, 0);
    assert.equal(helpRes.stdout.includes('\u2014'), false);

    // 2. Unauthenticated whoami fails with exit code 3
    const unauthRes = await runCli(['whoami', '--json'], { env: baseEnv });
    assert.equal(unauthRes.code, 3);
    const unauthErr = JSON.parse(unauthRes.stderr);
    assert.equal(unauthErr.exit_code, 3);

    // 3. login --api-key-stdin persists key cleanly and masks token
    const loginRes = await runCli(['login', '--api-key-stdin', '--json'], {
      env: baseEnv,
      stdin: 'dpmcp_user_e2e_secret\n',
    });
    assert.equal(loginRes.code, 0);
    const loginJson = JSON.parse(loginRes.stdout);
    assert.equal(loginJson.workspace_id, 'ws_100');
    assert.equal(loginRes.stdout.includes('dpmcp_user_e2e_secret'), false);

    // 4. doctor --json passes all checks
    const docRes = await runCli(['doctor', '--json'], { env: baseEnv });
    assert.equal(docRes.code, 0);
    const docJson = JSON.parse(docRes.stdout);
    assert.equal(docJson.success, true);

    // 5. decks create --example piped into decks create --file - --json
    const exRes = await runCli(['decks', 'create', '--example', 'swiss_editorial_proposal'], { env: baseEnv });
    assert.equal(exRes.code, 0);
    const createRes = await runCli(['decks', 'create', '--file', '-', '--json'], {
      env: baseEnv,
      stdin: exRes.stdout,
    });
    assert.equal(createRes.code, 0);
    const created = JSON.parse(createRes.stdout);
    assert.equal(created.project_id, 456);
    assert.equal(created.status, 'draft');

    // 6. lint + screenshot --out + publish
    const lintRes = await runCli(['decks', 'lint', '456', '--json'], { env: baseEnv });
    assert.equal(lintRes.code, 0);

    const shotRes = await runCli(['decks', 'screenshot', '456', '--out', capturesDir, '--json'], {
      env: baseEnv,
    });
    assert.equal(shotRes.code, 0);
    const shotJson = JSON.parse(shotRes.stdout);
    assert.equal(shotJson.saved_files.length, 1);
    const pngBytes = await fs.readFile(shotJson.saved_files[0]);
    assert.ok(pngBytes.length > 10);

    const pubRes = await runCli(['decks', 'publish', '456', '--slug', 'acme-q2', '--json'], { env: baseEnv });
    assert.equal(pubRes.code, 0);
    const pubJson = JSON.parse(pubRes.stdout);
    assert.equal(pubJson.full_url, 'https://dealportrait.com/acme-q2');

    // 7. Usage error exit code 2 on missing required option
    const badCli = await runCli(['decks', 'lint', 'not-a-number', '--json'], { env: baseEnv });
    assert.equal(badCli.code, 2);
  } finally {
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
