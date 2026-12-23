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
    .command('enable <deck_id>')
    .description('Enable or disable Reusable Batch Blueprint mode on an approved draft deck')
    .option('--disable', 'Disable Blueprint mode instead of enabling it')
    .option('--schema-file <path>', 'Optional JSON file or `-` defining custom {{slot_name}} rules')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait blueprints enable 123
  dealportrait blueprints enable 123 --schema-file slots.json --json
  dealportrait blueprints enable 123 --disable
`
    )
    .action(async function (
      this: Command,
      deckIdRaw: string,
      cmdOpts: { disable?: boolean; schemaFile?: string }
    ) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureBpId(deckIdRaw);
      const schemaPayload = cmdOpts.schemaFile ? await readJsonPayload(cmdOpts.schemaFile) : undefined;
      const res = await client.request<Record<string, any>>(`/v1/blueprints/${id}/enable`, {
        method: 'POST',
        body: {
          is_blueprint: !cmdOpts.disable,
          ...(schemaPayload !== undefined ? { blueprint_schema: schemaPayload } : {}),
        },
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.info(
        out.ok(
          cmdOpts.disable
            ? `Disabled Blueprint mode on deck ${id}.`
            : `Enabled Blueprint mode on deck ${id}.`
        )
      );
      if (res.edit_url || res.preview_url) {
        out.keyValue([
          ['Preview URL', res.preview_url],
          ['Editor URL', res.edit_url],
        ]);
      }
    });

  blueprints
    .command('dry-run <blueprint_id>')
    .description('Validate 1 to 250 batch rows in memory without creating draft decks')
    .requiredOption('--file <path>', 'JSON file path or `-` for stdin')
    .option('--strict', 'Exit with code 2 when any row has warnings (not just errors)')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait blueprints dry-run 123 --file abm-batch.json
  dealportrait blueprints dry-run 123 --file abm-batch.json --strict --json
  cat abm-batch.json | dealportrait blueprints dry-run 123 --file -
`
    )
    .action(async function (
      this: Command,
      blueprintIdRaw: string,
      cmdOpts: { file: string; strict?: boolean }
    ) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureBpId(blueprintIdRaw);
      const payload = await readJsonPayload(cmdOpts.file);
      const res = await client.request<Record<string, any>>(`/v1/blueprints/${id}/dry-run`, {
        method: 'POST',
        body: payload,
        includeWorkspaceBody: true,
      });

      const hasErrors = Number(res.rows_with_errors || 0) > 0;
      const hasWarnings = Number(res.rows_with_warnings || 0) > 0;

      if (out.json) {
        out.writeJson(res);
        if (hasErrors || (cmdOpts.strict && hasWarnings)) {
          process.exitCode = ExitCode.USAGE;
        }
        return;
      }

      out.keyValue([
        ['Blueprint ID', res.blueprint_id ?? id],
        ['Total rows', res.total_rows ?? 0],
        ['Ready', res.ready_rows ?? 0],
        ['With warnings', res.rows_with_warnings ?? 0],
        ['With errors', res.rows_with_errors ?? 0],
      ]);

      const rows: any[] = Array.isArray(res.results) ? res.results : [];
      out.table(
        rows.map((r) => {
          const errs: any[] = Array.isArray(r.errors) ? r.errors : [];
          const warns: any[] = Array.isArray(r.warnings) ? r.warnings : [];
          const topIssue = errs[0]?.code || warns[0]?.code || '-';
          return {
            row: r.row,
            company: r.company_name || '(missing)',
            status: r.status,
            errors: errs.length,
            warnings: warns.length,
            top: topIssue,
          };
        }),
        [
          { key: 'row', label: 'ROW' },
          { key: 'company', label: 'COMPANY', maxWidth: 28 },
          { key: 'status', label: 'STATUS' },
          { key: 'errors', label: 'ERR' },
          { key: 'warnings', label: 'WARN' },
          { key: 'top', label: 'TOP ISSUE', maxWidth: 26 },
        ],
        'No rows evaluated.'
      );

      if (hasErrors || (cmdOpts.strict && hasWarnings)) {
        process.exitCode = ExitCode.USAGE;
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
        const warningsCount = res.results.reduce(
          (sum: number, r: any) => sum + (Array.isArray(r.warnings) ? r.warnings.length : 0),
          0
        );
        out.info(out.ok(`Rendered ${res.results.length} Buyer Room(s) (batch ${res.batch_id}).`));
        if (res.contact_sheet_url) {
          out.info(`Contact Sheet: ${res.contact_sheet_url}`);
        }
        if (warningsCount > 0) {
          out.info(`Warnings: ${warningsCount} (inspect with: dealportrait batches get ${res.batch_id})`);
        }
        out.table(
          res.results.map((r: any) => ({
            id: r.project_id,
            company: r.company_name,
            status: r.status,
            warns: Array.isArray(r.warnings) ? r.warnings.length : 0,
            url: r.tracked_url || r.public_url || r.preview_url || '',
          })),
          [
            { key: 'id', label: 'ID' },
            { key: 'company', label: 'COMPANY' },
            { key: 'status', label: 'STATUS' },
            { key: 'warns', label: 'WARN' },
            { key: 'url', label: 'TRACKED URL', maxWidth: 50 },
          ],
          'No rooms rendered.'
        );
      } else {
        out.info(out.ok(`Rendered Buyer Room ${res.project_id} for ${res.company_name || 'prospect'}.`));
        out.keyValue([
          ['Batch ID', res.batch_id],
          ['Status', res.status],
          ['Warnings', Array.isArray(res.warnings) ? res.warnings.length : 0],
          ['Contact Sheet URL', res.contact_sheet_url],
          ['Tracked URL', res.tracked_url || res.public_url],
        ]);
      }
    });
}
