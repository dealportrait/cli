import fs from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { openUrlInBrowser } from '../auth/browser.js';
import { CliError, ExitCode } from '../output/errors.js';
import { getCommandRuntime } from './context.js';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function registerBatchCommands(program: Command): void {
  const batches = program
    .command('batches')
    .description('List, inspect, open, publish, and export Contact-Sheet ABM batches');

  batches
    .command('list')
    .description('List rendered ABM Blueprint batches and Contact Sheet URLs')
    .action(async function (this: Command) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request<Record<string, any>>('/v1/batches', {
        method: 'GET',
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const rows: any[] = Array.isArray(res.batches) ? res.batches : [];
      out.table(
        rows.map((b) => ({
          id: b.batch_id || b.id,
          name: b.batch_name || b.name || '',
          count: b.room_count ?? b.count ?? (Array.isArray(b.rooms) ? b.rooms.length : 0),
          status: b.status || '',
          sheet: b.contact_sheet_url || '',
        })),
        [
          { key: 'id', label: 'BATCH ID' },
          { key: 'name', label: 'NAME', maxWidth: 28 },
          { key: 'count', label: 'ROOMS' },
          { key: 'status', label: 'STATUS' },
          { key: 'sheet', label: 'CONTACT SHEET', maxWidth: 48 },
        ],
        'No ABM batches found in this workspace.'
      );
    });

  batches
    .command('get <batch_id>')
    .description('Inspect rooms, thumbnail readiness, warnings, and Contact Sheet URL for a batch')
    .action(async function (this: Command, batchId: string) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request<Record<string, any>>(
        `/v1/batches/${encodeURIComponent(batchId)}`,
        {
          method: 'GET',
          includeWorkspaceQuery: true,
        }
      );

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const rooms: any[] = Array.isArray(res.rooms)
        ? res.rooms
        : Array.isArray(res.results)
          ? res.results
          : [];
      const thumbsReady = rooms.filter((r) => Boolean(r.thumbnail_url)).length;
      const warningsCount = rooms.reduce(
        (sum, r) => sum + (Array.isArray(r.warnings) ? r.warnings.length : 0),
        0
      );

      out.keyValue([
        ['Batch ID', res.batch_id || batchId],
        ['Name', res.batch_name || res.name],
        ['Rooms', rooms.length],
        ['Thumbnails Ready', `${thumbsReady}/${rooms.length}`],
        ['Warnings', warningsCount],
        ['Contact Sheet URL', res.contact_sheet_url],
      ]);

      out.table(
        rooms.map((r) => ({
          id: r.project_id,
          company: r.company_name || '',
          status: r.status || '',
          warns: Array.isArray(r.warnings) ? r.warnings.length : 0,
          url: r.tracked_url || r.public_url || r.preview_url || '',
        })),
        [
          { key: 'id', label: 'ID' },
          { key: 'company', label: 'COMPANY', maxWidth: 26 },
          { key: 'status', label: 'STATUS' },
          { key: 'warns', label: 'WARN' },
          { key: 'url', label: 'URL', maxWidth: 48 },
        ],
        'No rooms found in this batch.'
      );
    });

  batches
    .command('open <batch_id>')
    .description('Open the Contact Sheet URL for a batch in your browser')
    .action(async function (this: Command, batchId: string) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request<Record<string, any>>(
        `/v1/batches/${encodeURIComponent(batchId)}`,
        {
          method: 'GET',
          includeWorkspaceQuery: true,
        }
      );

      const url = res.contact_sheet_url;
      if (!url || typeof url !== 'string') {
        throw new CliError(`No contact_sheet_url available for batch ${batchId}.`, {
          exitCode: ExitCode.NOT_FOUND,
        });
      }

      const opened = await openUrlInBrowser(url);
      if (out.json) {
        out.writeJson({ success: true, batch_id: batchId, url, opened });
      } else {
        out.info(opened ? `Opened ${url}` : url);
      }
    });

  batches
    .command('publish <batch_id>')
    .description('Publish all draft rooms (or a selected subset of IDs) in an approved batch')
    .option('--ids <list>', 'Comma-separated project IDs to publish (defaults to all drafts)')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait batches publish batch_abc123
  dealportrait batches publish batch_abc123 --ids 101,102,103 --json
`
    )
    .action(async function (this: Command, batchId: string, cmdOpts: { ids?: string }) {
      const { out, client } = getCommandRuntime(this);
      let projectIds: number[] | undefined;
      if (cmdOpts.ids) {
        projectIds = cmdOpts.ids
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n) && n > 0);
        if (projectIds.length === 0) {
          throw new CliError('Invalid --ids list. Provide comma-separated positive integers.', {
            exitCode: ExitCode.USAGE,
          });
        }
      }

      const res = await client.request<Record<string, any>>(
        `/v1/batches/${encodeURIComponent(batchId)}/publish`,
        {
          method: 'POST',
          body: projectIds ? { project_ids: projectIds } : {},
          includeWorkspaceBody: true,
        }
      );

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.info(
        out.ok(
          `Published ${res.published_count ?? res.published ?? 0} Buyer Room(s) from batch ${batchId}.`
        )
      );
      if (res.contact_sheet_url) {
        out.keyValue([['Contact Sheet URL', res.contact_sheet_url]]);
      }
    });

  batches
    .command('export <batch_id>')
    .description('Export a batch to an RFC-4180 CSV file for sequencers (Clay, Smartlead, Instantly)')
    .requiredOption('--out <csv_path>', 'Output CSV file path')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait batches export batch_abc123 --out ./prospects/batch-links.csv
`
    )
    .action(async function (this: Command, batchId: string, cmdOpts: { out: string }) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request<Record<string, any>>(
        `/v1/batches/${encodeURIComponent(batchId)}`,
        {
          method: 'GET',
          includeWorkspaceQuery: true,
        }
      );

      const rooms: any[] = Array.isArray(res.rooms)
        ? res.rooms
        : Array.isArray(res.results)
          ? res.results
          : [];
      const header = [
        'project_id',
        'company_name',
        'status',
        'tracked_url',
        'public_url',
        'preview_url',
        'warnings',
      ];
      const lines = [header.join(',')];
      for (const r of rooms) {
        const warns = Array.isArray(r.warnings)
          ? r.warnings.map((w: any) => (typeof w === 'string' ? w : w?.message || w?.code || '')).join('; ')
          : '';
        lines.push(
          [
            r.project_id,
            r.company_name,
            r.status,
            r.tracked_url,
            r.public_url,
            r.preview_url,
            warns,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }

      const outPath = path.resolve(cmdOpts.out);
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, `${lines.join('\r\n')}\r\n`, 'utf8');

      if (out.json) {
        out.writeJson({
          success: true,
          batch_id: batchId,
          rows: rooms.length,
          out_path: outPath,
        });
        return;
      }

      out.info(out.ok(`Exported ${rooms.length} row(s) to ${outPath}`));
    });
}
