import type { Command } from 'commander';
import type { ProspectSummary } from '../api/types.js';
import { CliError, ExitCode } from '../output/errors.js';
import { getCommandRuntime } from './context.js';

export function registerProspectCommands(program: Command): void {
  const prospects = program
    .command('prospects')
    .description('Manage target B2B prospect companies and Brand Kits');

  prospects
    .command('list')
    .description('List prospect companies and compact Brand Kit summaries')
    .option('--limit <n>', 'Maximum records to return (1-200)', '50')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait prospects list
  dealportrait prospects list --limit 20 --json
`
    )
    .action(async function (this: Command, cmdOpts: { limit?: string }) {
      const { out, client } = getCommandRuntime(this);
      const limit = Number(cmdOpts.limit || '50');
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        throw new CliError('Invalid --limit value. Provide an integer between 1 and 200.', {
          exitCode: ExitCode.USAGE,
        });
      }

      const res = await client.request<{ workspace_id: string; count: number; prospects: ProspectSummary[] }>(
        '/v1/prospects',
        {
          method: 'GET',
          query: { limit },
          includeWorkspaceQuery: true,
        }
      );

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.table(
        (res.prospects || []).map((p) => ({
          id: p.id,
          name: p.name,
          website: p.website || '',
          accent: p.brand_kit?.accent_color || '',
          logo: p.brand_kit?.has_logo ? 'yes' : 'no',
          industry: p.industry || '',
        })),
        [
          { key: 'id', label: 'ID' },
          { key: 'name', label: 'COMPANY', maxWidth: 28 },
          { key: 'website', label: 'WEBSITE', maxWidth: 32 },
          { key: 'accent', label: 'ACCENT' },
          { key: 'logo', label: 'LOGO' },
          { key: 'industry', label: 'INDUSTRY', maxWidth: 24 },
        ],
        'No prospects found in this workspace.'
      );
    });

  prospects
    .command('get <company_id>')
    .description('Inspect prospect Brand Kit tokens, scraped signals, and stakeholders')
    .option('--full-scrape', 'Include full crawled page markdown')
    .option('--no-playbook', 'Omit Seller Offer Playbook context')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait prospects get comp_42
  dealportrait prospects get comp_42 --full-scrape --json
`
    )
    .action(async function (
      this: Command,
      companyId: string,
      cmdOpts: { fullScrape?: boolean; playbook?: boolean }
    ) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request(`/v1/prospects/${encodeURIComponent(companyId)}`, {
        method: 'GET',
        query: {
          include_seller_playbook: cmdOpts.playbook !== false,
          include_full_scrape: Boolean(cmdOpts.fullScrape),
        },
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const comp = res.company || {};
      const bk = res.brand_kit || comp.brand_kit || {};
      out.keyValue([
        ['Company ID', comp.id || companyId],
        ['Name', comp.name],
        ['Website', comp.website],
        ['Industry', comp.industry],
        ['Accent Color', bk.accent_color],
        ['Heading Font', bk.heading_font],
        ['Body Font', bk.body_font],
        ['Stakeholders', Array.isArray(res.stakeholders) ? res.stakeholders.length : 0],
      ]);
    });

  prospects
    .command('create')
    .description('Create a target prospect company and optionally extract its Brand Kit')
    .requiredOption('--name <name>', 'Prospect company name')
    .option('--website <url>', 'Public company website URL for Brand Kit extraction')
    .option('--industry <industry>', 'Industry label')
    .option('--description <text>', 'Short company summary')
    .option('--notes <text>', 'Discovery notes')
    .option('--wait', 'Wait for website enrichment and Brand Kit extraction to finish')
    .option('--no-enrich', 'Skip automatic website Brand Kit extraction')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait prospects create --name "Linear" --website https://linear.app --wait
  dealportrait prospects create --name "Acme Corp" --no-enrich --json
`
    )
    .action(async function (
      this: Command,
      cmdOpts: {
        name: string;
        website?: string;
        industry?: string;
        description?: string;
        notes?: string;
        wait?: boolean;
        enrich?: boolean;
      }
    ) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request('/v1/prospects', {
        method: 'POST',
        body: {
          name: cmdOpts.name,
          ...(cmdOpts.website ? { website: cmdOpts.website } : {}),
          ...(cmdOpts.industry ? { industry: cmdOpts.industry } : {}),
          ...(cmdOpts.description ? { description: cmdOpts.description } : {}),
          ...(cmdOpts.notes ? { notes: cmdOpts.notes } : {}),
          auto_enrich: cmdOpts.enrich !== false,
          ...(cmdOpts.wait ? { wait_for_completion: true } : {}),
        },
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const comp = res.company || {};
      out.info(out.ok(`Prospect ready: ${comp.name || cmdOpts.name} (${comp.id || 'created'})`));
      out.keyValue([
        ['Website', comp.website || cmdOpts.website],
        ['Brand Accent', res.brand_kit?.accent_color],
        ['Enrichment', res.enrichment?.status || (res.enrichment?.async ? 'queued' : 'done')],
      ]);
    });
}
