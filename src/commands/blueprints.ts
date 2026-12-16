import type { Command } from 'commander';
import type { BlueprintSchemaResponse, DeckSummary } from '../api/types.js';
import { readJsonPayload } from '../input/payload.js';
import { CliError, ExitCode } from '../output/errors.js';
import { getCommandRuntime, parsePositiveIntId } from './context.js';

function ensureBpId(raw: string): number {
  try {
    return parsePositiveIntId(raw, 'blueprint_id');
  } catch (err: any) {
    throw new CliError(err?.message || 'Invalid blueprint_id', { exitCode: ExitCode.USAGE });
  }
}

export function registerBlueprintCommands(program: Command): void {
  const blueprints = program
    .command('blueprints')
    .description('Discover Reusable Blueprints, inspect {{slot}} schemas, and batch-render ABM rooms');

  blueprints
    .command('list')
    .description('List decks enabled as Reusable Batch Blueprints')
    .action(async function (this: Command) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request<{ workspace_id: string; count: number; decks: DeckSummary[] }>(
        '/v1/decks',
        {
          method: 'GET',
          query: { blueprints_only: true },
          includeWorkspaceQuery: true,
        }
      );

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.table(
        (res.decks || []).map((d) => ({
          id: d.project_id,
          name: d.name,
          status: d.status,
          language: d.language || 'en',
        })),
        [
          { key: 'id', label: 'BLUEPRINT ID' },
          { key: 'name', label: 'NAME', maxWidth: 40 },
          { key: 'status', label: 'STATUS' },
          { key: 'language', label: 'LANG' },
        ],
        'No Reusable Blueprints found in this workspace.'
      );
    });

  blueprints
    .command('schema <blueprint_id>')
    .description('Inspect detected {{slot_name}} placeholders and get a ready-to-render JSON payload')
    .action(async function (this: Command, blueprintIdRaw: string) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureBpId(blueprintIdRaw);
      const res = await client.request<BlueprintSchemaResponse>(`/v1/blueprints/${id}/schema`, {
        method: 'GET',
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.keyValue([
        ['Blueprint ID', res.blueprint_id],
        ['Title', res.title],
        ['Language', res.language],
        ['Theme Mode', res.theme_mode],
        ['Slots Detected', Array.isArray(res.slots) ? res.slots.length : 0],
      ]);
      if (res.example_payload) {
        out.info('');
        out.info('Example payload:');
        out.writeJson(res.example_payload);
      }
    });

  blueprints
    .command('render <blueprint_id>')
    .description('Deterministically render 1 to 25 co-branded Buyer Rooms from a Blueprint JSON file/stdin')
    .requiredOption('--file <path>', 'JSON file path or `-` for stdin')
    .option('--batch-name <name>', 'Human-readable Contact Sheet batch name')
    .option('--publish', 'Publish rendered rooms immediately (defaults to draft)')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait blueprints schema 123 --json
  dealportrait blueprints render 123 --file abm-batch.json --batch-name "Q2 Outbound"
  cat account.json | dealportrait blueprints render 123 --file - --json
`
    )
    .action(async function (
      this: Command,
      blueprintIdRaw: string,
      cmdOpts: { file: string; batchName?: string; publish?: boolean }
    ) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureBpId(blueprintIdRaw);
      const payload = await readJsonPayload(cmdOpts.file);
      if (cmdOpts.batchName && typeof payload.batch_name !== 'string') {
        payload.batch_name = cmdOpts.batchName;
      }
      if (cmdOpts.publish) {
        payload.auto_publish = true;
      } else if (payload.auto_publish === undefined) {
        payload.auto_publish = false;
      }

      const res = await client.request(`/v1/blueprints/${id}/render`, {
        method: 'POST',
        body: payload,
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      if (Array.isArray(res.results)) {
        out.info(out.ok(`Rendered ${res.results.length} Buyer Room(s) (batch ${res.batch_id}).`));
        out.table(
          res.results.map((r: any) => ({
            id: r.project_id,
            company: r.company_name,
            status: r.status,
            url: r.tracked_url || r.public_url || r.preview_url || '',
          })),
          [
            { key: 'id', label: 'ID' },
            { key: 'company', label: 'COMPANY' },
            { key: 'status', label: 'STATUS' },
            { key: 'url', label: 'TRACKED URL', maxWidth: 50 },
          ],
          'No rooms rendered.'
        );
      } else {
        out.info(out.ok(`Rendered Buyer Room ${res.project_id} for ${res.company_name || 'prospect'}.`));
        out.keyValue([
          ['Batch ID', res.batch_id],
          ['Status', res.status],
          ['Tracked URL', res.tracked_url || res.public_url],
        ]);
      }
    });
}
