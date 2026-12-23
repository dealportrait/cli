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

    if (req.method === 'GET' && url.pathname === '/v1/playbook') {
      res.end(
        JSON.stringify({
          success: true,
          workspace_id: 'ws_100',
          active_offer_id: url.searchParams.get('offer_id') || null,
          offers: [{ offer_id: 'gtm-agencies', offer_name: 'GTM Agency Offer', target_icp: '3-30 person agencies', is_default: true }],
          seller_profile: { company_name: 'Formwerk Studio', active_language: 'en', available_languages: ['en'] },
          stored_documents: [],
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/documents') {
      res.statusCode = 201;
      res.end(
        JSON.stringify({
          success: true,
          workspace_id: 'ws_100',
          saved_documents: [
            {
              id: 'doc_1',
              scope: body.scope,
              offer_id: body.offer_id || null,
              company_id: body.company_id || null,
              mime_type: body.mime_type,
              public_embed_url: 'https://app.dealportrait.com/media/logo-1.png',
            },
          ],
        })
      );
      return;
    }

    if (req.method === 'PATCH' && url.pathname === '/v1/prospects/comp_42') {
      res.end(
        JSON.stringify({
          success: true,
          workspace_id: 'ws_100',
          company: { id: 'comp_42', name: 'Acme' },
          received_body: body,
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/prospects/comp_42/notes') {
      res.statusCode = 201;
      res.end(JSON.stringify({ success: true, company_id: 'comp_42', note: body.note }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/prospects/comp_42/stakeholders') {
      res.statusCode = 201;
      res.end(JSON.stringify({ success: true, company_id: 'comp_42', count: body.stakeholders?.length || 0 }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/blueprints/456/enable') {
      res.end(
        JSON.stringify({
          success: true,
          project_id: 456,
          is_blueprint: Boolean(body.is_blueprint),
          edit_url: 'https://app.dealportrait.com/editor/456',
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/blueprints/456/dry-run') {
      const items = Array.isArray(body.items) ? body.items : [body];
      const hasMissing = items.some((r: any) => !String(r?.company_name || '').trim());
      const hasWarn = items.some((r: any) => Boolean(r?.warn));
      res.end(
        JSON.stringify({
          success: true,
          ok: !hasMissing,
          blueprint_id: 456,
          total_rows: items.length,
          ready_rows: hasMissing || hasWarn ? 0 : items.length,
          rows_with_warnings: hasWarn ? 1 : 0,
          rows_with_errors: hasMissing ? 1 : 0,
          warning_counts: hasWarn ? { empty_wrapper: 1 } : {},
          error_counts: hasMissing ? { missing_company_name: 1 } : {},
          results: items.map((r: any, idx: number) => ({
            row: idx + 1,
            company_name: r?.company_name || '',
            status: !String(r?.company_name || '').trim() ? 'error' : r?.warn ? 'warning' : 'ready',
            errors: !String(r?.company_name || '').trim() ? [{ code: 'missing_company_name', message: 'Missing company_name' }] : [],
            warnings: r?.warn ? [{ code: 'empty_wrapper', message: 'Empty () wrapper' }] : [],
          })),
        })
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/batches') {
      res.end(
        JSON.stringify({
          success: true,
          batches: [{ batch_id: 'batch_q2', batch_name: 'Q2 GTM', room_count: 1, status: 'draft', contact_sheet_url: 'https://app.dealportrait.com/decks/batches/batch_q2' }],
        })
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/batches/batch_q2') {
      res.end(
        JSON.stringify({
          success: true,
          batch_id: 'batch_q2',
          batch_name: 'Q2 GTM',
          contact_sheet_url: 'https://app.dealportrait.com/decks/batches/batch_q2',
          rooms: [
            {
              project_id: 701,
              company_name: 'Clay, Inc.',
              status: 'draft',
              tracked_url: 'https://dealportrait.com/clay-701?u=trk_1',
              public_url: 'https://dealportrait.com/clay-701',
              preview_url: 'https://app.dealportrait.com/preview/701',
              thumbnail_url: 'https://app.dealportrait.com/media/t-701.png',
              warnings: [{ code: 'slot_overflow', message: 'Long "hook"' }],
            },
          ],
        })
      );
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/batches/batch_q2/publish') {
      res.end(
        JSON.stringify({
          success: true,
          batch_id: 'batch_q2',
          published_count: Array.isArray(body.project_ids) ? body.project_ids.length : 1,
        })
      );
      return;
    }

    if (req.method === 'DELETE' && url.pathname === '/v1/decks/456') {
      res.end(JSON.stringify({ success: true, project_id: 456, deleted: true }));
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

    // 8. v1.1.0 multi-offer playbook, documents upload, prospect Brand Kit override, blueprint enable, batches CSV export
    const pbRes = await runCli(['playbook', 'get', '--offer', 'gtm-agencies', '--json'], { env: baseEnv });
    assert.equal(pbRes.code, 0);
    const pbJson = JSON.parse(pbRes.stdout);
    assert.equal(pbJson.active_offer_id, 'gtm-agencies');
    assert.equal(pbJson.offers.length, 1);

    const mdFile = path.join(tmpDir, 'offer.md');
    await fs.writeFile(mdFile, '# GTM Offer\nVerified proof.', 'utf8');
    const docUploadRes = await runCli(
      ['documents', 'upload', '--scope', 'offer', '--offer', 'gtm-agencies', '--file', mdFile, '--json'],
      { env: baseEnv }
    );
    assert.equal(docUploadRes.code, 0);
    const docUploadJson = JSON.parse(docUploadRes.stdout);
    assert.equal(docUploadJson.saved_documents[0].offer_id, 'gtm-agencies');
    assert.equal(docUploadJson.public_embed_url, 'https://app.dealportrait.com/media/logo-1.png');

    // UTF-8 BOM JSON payload (PowerShell 5.1 Set-Content -Encoding UTF8)
    const bomFile = path.join(tmpDir, 'bom-deck.json');
    await fs.writeFile(bomFile, '\uFEFF' + JSON.stringify({ title: 'BOM Deck', company_name: 'Acme', content: { hero_headline: 'Hi', hero_subheadline: 'Sub' } }), 'utf8');
    const bomCreateRes = await runCli(['decks', 'create', '--file', bomFile, '--json'], { env: baseEnv });
    assert.equal(bomCreateRes.code, 0);
    assert.equal(JSON.parse(bomCreateRes.stdout).project_id, 456);

    // decks delete requires --yes
    const delNoYes = await runCli(['decks', 'delete', '456', '--json'], { env: baseEnv });
    assert.equal(delNoYes.code, 2);
    const delYes = await runCli(['decks', 'delete', '456', '--yes', '--json'], { env: baseEnv });
    assert.equal(delYes.code, 0);
    assert.equal(JSON.parse(delYes.stdout).deleted, true);

    const logoFile = path.join(tmpDir, 'logo.png');
    await fs.writeFile(logoFile, Buffer.from(tinyPngB64, 'base64'));
    const pUpdRes = await runCli(
      ['prospects', 'update', 'comp_42', '--logo-file', logoFile, '--accent-hex', '#5E6AD2', '--json'],
      { env: baseEnv }
    );
    assert.equal(pUpdRes.code, 0);
    const pUpdJson = JSON.parse(pUpdRes.stdout);
    assert.equal(pUpdJson.received_body.auto_enrich, false);
    assert.equal(pUpdJson.received_body.logo_url, 'https://app.dealportrait.com/media/logo-1.png');
    assert.equal(pUpdJson.received_body.accent_hex, '#5E6AD2');

    const noteRes = await runCli(['prospects', 'note', 'comp_42', '--text', 'Uses Clay', '--json'], { env: baseEnv });
    assert.equal(noteRes.code, 0);

    const shRes = await runCli(['prospects', 'add-stakeholders', 'comp_42', '--file', '-', '--json'], {
      env: baseEnv,
      stdin: JSON.stringify([{ name: 'Jane Doe', role: 'Partner' }]),
    });
    assert.equal(shRes.code, 0);

    const bpEnRes = await runCli(['blueprints', 'enable', '456', '--json'], { env: baseEnv });
    assert.equal(bpEnRes.code, 0);
    assert.equal(JSON.parse(bpEnRes.stdout).is_blueprint, true);

    // blueprints dry-run: clean pass (0), --strict warning (2), error (2)
    const drPass = await runCli(['blueprints', 'dry-run', '456', '--file', '-', '--json'], {
      env: baseEnv,
      stdin: JSON.stringify({ items: [{ company_name: 'Linear' }] }),
    });
    assert.equal(drPass.code, 0);
    assert.equal(JSON.parse(drPass.stdout).ok, true);

    const drStrict = await runCli(['blueprints', 'dry-run', '456', '--file', '-', '--strict', '--json'], {
      env: baseEnv,
      stdin: JSON.stringify({ items: [{ company_name: 'Linear', warn: true }] }),
    });
    assert.equal(drStrict.code, 2);
    assert.equal(JSON.parse(drStrict.stdout).rows_with_warnings, 1);

    const drErr = await runCli(['blueprints', 'dry-run', '456', '--file', '-', '--json'], {
      env: baseEnv,
      stdin: JSON.stringify({ items: [{ company_name: '' }] }),
    });
    assert.equal(drErr.code, 2);
    assert.equal(JSON.parse(drErr.stdout).rows_with_errors, 1);

    const bListRes = await runCli(['batches', 'list', '--json'], { env: baseEnv });
    assert.equal(bListRes.code, 0);
    assert.equal(JSON.parse(bListRes.stdout).batches[0].batch_id, 'batch_q2');

    const bGetRes = await runCli(['batches', 'get', 'batch_q2', '--json'], { env: baseEnv });
    assert.equal(bGetRes.code, 0);
    assert.equal(JSON.parse(bGetRes.stdout).rooms.length, 1);

    const csvPath = path.join(tmpDir, 'out.csv');
    const bExpRes = await runCli(['batches', 'export', 'batch_q2', '--out', csvPath, '--json'], { env: baseEnv });
    assert.equal(bExpRes.code, 0);
    const csvText = await fs.readFile(csvPath, 'utf8');
    assert.match(csvText, /"Clay, Inc\."/);
    assert.match(csvText, /"Long ""hook"""/);

    const bPubRes = await runCli(['batches', 'publish', 'batch_q2', '--ids', '701', '--json'], { env: baseEnv });
    assert.equal(bPubRes.code, 0);
    assert.equal(JSON.parse(bPubRes.stdout).published_count, 1);
  } finally {
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
