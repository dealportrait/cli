import type { Command } from 'commander';
import type { ProspectSummary } from '../api/types.js';
import { readJsonValue } from '../input/payload.js';
import { CliError, ExitCode } from '../output/errors.js';
import { getCommandRuntime } from './context.js';
import { uploadLocalImageForBrandKit } from './documents.js';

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
    .description('Create a target prospect company and optionally extract or override its Brand Kit')
    .requiredOption('--name <name>', 'Prospect company name')
    .option('--website <url>', 'Public company website URL for Brand Kit extraction')
    .option('--industry <industry>', 'Industry label')
    .option('--description <text>', 'Short company summary')
    .option('--notes <text>', 'Discovery notes')
    .option('--logo-url <url>', 'Manual light-canvas logo URL override')
    .option('--logo-dark-url <url>', 'Manual dark-canvas logo URL override')
    .option('--icon-url <url>', 'Manual icon/favicon URL override')
    .option('--logo-file <path>', 'Upload a local logo image and attach it to the prospect Brand Kit')
    .option('--accent-hex <hex>', 'Manual brand accent hex override (e.g. #5E6AD2)')
    .option('--heading-font <font>', 'Manual heading font family override')
    .option('--body-font <font>', 'Manual body font family override')
    .option('--wait', 'Wait for website enrichment and Brand Kit extraction to finish')
    .option('--no-enrich', 'Skip automatic website Brand Kit extraction')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait prospects create --name "Linear" --website https://linear.app --wait
  dealportrait prospects create --name "Acme Corp" --no-enrich --accent-hex "#2563EB" --logo-file ./acme-logo.png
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
        logoUrl?: string;
        logoDarkUrl?: string;
        iconUrl?: string;
        logoFile?: string;
        accentHex?: string;
        headingFont?: string;
        bodyFont?: string;
        wait?: boolean;
        enrich?: boolean;
      }
    ) {
      const { out, client } = getCommandRuntime(this);
      let res = await client.request<Record<string, any>>('/v1/prospects', {
        method: 'POST',
        body: {
          name: cmdOpts.name,
          ...(cmdOpts.website ? { website: cmdOpts.website } : {}),
          ...(cmdOpts.industry ? { industry: cmdOpts.industry } : {}),
          ...(cmdOpts.description ? { description: cmdOpts.description } : {}),
          ...(cmdOpts.notes ? { notes: cmdOpts.notes } : {}),
          ...(cmdOpts.logoUrl ? { logo_url: cmdOpts.logoUrl } : {}),
          ...(cmdOpts.logoDarkUrl ? { logo_dark_url: cmdOpts.logoDarkUrl } : {}),
          ...(cmdOpts.iconUrl ? { icon_url: cmdOpts.iconUrl } : {}),
          ...(cmdOpts.accentHex ? { accent_hex: cmdOpts.accentHex } : {}),
          ...(cmdOpts.headingFont ? { heading_font: cmdOpts.headingFont } : {}),
          ...(cmdOpts.bodyFont ? { body_font: cmdOpts.bodyFont } : {}),
          auto_enrich: cmdOpts.enrich !== false,
          ...(cmdOpts.wait ? { wait_for_completion: true } : {}),
        },
        includeWorkspaceBody: true,
      });

      const comp = res.company || {};
      if (cmdOpts.logoFile && comp.id) {
        const embedUrl = await uploadLocalImageForBrandKit(
          client,
          cmdOpts.logoFile,
          String(comp.id),
          `${comp.name || cmdOpts.name} Logo`
        );
        res = await client.request<Record<string, any>>(`/v1/prospects/${encodeURIComponent(String(comp.id))}`, {
          method: 'PATCH',
          body: {
            logo_url: embedUrl,
            auto_enrich: false,
          },
          includeWorkspaceBody: true,
        });
      }

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const finalComp = res.company || comp;
      out.info(out.ok(`Prospect ready: ${finalComp.name || cmdOpts.name} (${finalComp.id || 'created'})`));
      out.keyValue([
        ['Website', finalComp.website || cmdOpts.website],
        ['Brand Accent', res.brand_kit?.accent_color || cmdOpts.accentHex],
        ['Enrichment', res.enrichment?.status || (res.enrichment?.async ? 'queued' : 'done')],
      ]);
    });

  prospects
    .command('update <company_id>')
    .description('Update prospect details or manually override Brand Kit assets (safe no-scrape default)')
    .option('--name <name>', 'Prospect company name')
    .option('--website <url>', 'Public company website URL')
    .option('--industry <industry>', 'Industry label')
    .option('--description <text>', 'Short company summary')
    .option('--notes <text>', 'Discovery notes')
    .option('--logo-url <url>', 'Light-canvas logo URL')
    .option('--logo-dark-url <url>', 'Dark-canvas logo URL')
    .option('--icon-url <url>', 'Icon/favicon URL')
    .option('--logo-file <path>', 'Upload a local logo file and bind it as logo_url')
    .option('--accent-hex <hex>', 'Brand accent hex color (e.g. #5E6AD2)')
    .option('--heading-font <font>', 'Heading font family')
    .option('--body-font <font>', 'Body font family')
    .option('--enrich', 'Also re-run website enrichment')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait prospects update comp_42 --logo-file ./logo.png --accent-hex "#0F766E"
  dealportrait prospects update comp_42 --logo-dark-url https://cdn.example/logo-dark.svg --json
`
    )
    .action(async function (
      this: Command,
      companyId: string,
      cmdOpts: {
        name?: string;
        website?: string;
        industry?: string;
        description?: string;
        notes?: string;
        logoUrl?: string;
        logoDarkUrl?: string;
        iconUrl?: string;
        logoFile?: string;
        accentHex?: string;
        headingFont?: string;
        bodyFont?: string;
        enrich?: boolean;
      }
    ) {
      const { out, client } = getCommandRuntime(this);
      let logoUrl = cmdOpts.logoUrl;
      if (cmdOpts.logoFile) {
        logoUrl = await uploadLocalImageForBrandKit(
          client,
          cmdOpts.logoFile,
          companyId,
          `${cmdOpts.name || companyId} Logo`
        );
      }

      const body: Record<string, any> = {
        auto_enrich: Boolean(cmdOpts.enrich),
        ...(cmdOpts.name ? { name: cmdOpts.name } : {}),
        ...(cmdOpts.website ? { website: cmdOpts.website } : {}),
        ...(cmdOpts.industry ? { industry: cmdOpts.industry } : {}),
        ...(cmdOpts.description ? { description: cmdOpts.description } : {}),
        ...(cmdOpts.notes ? { notes: cmdOpts.notes } : {}),
        ...(logoUrl ? { logo_url: logoUrl } : {}),
        ...(cmdOpts.logoDarkUrl ? { logo_dark_url: cmdOpts.logoDarkUrl } : {}),
        ...(cmdOpts.iconUrl ? { icon_url: cmdOpts.iconUrl } : {}),
        ...(cmdOpts.accentHex ? { accent_hex: cmdOpts.accentHex } : {}),
        ...(cmdOpts.headingFont ? { heading_font: cmdOpts.headingFont } : {}),
        ...(cmdOpts.bodyFont ? { body_font: cmdOpts.bodyFont } : {}),
      };

      const res = await client.request<Record<string, any>>(
        `/v1/prospects/${encodeURIComponent(companyId)}`,
        {
          method: 'PATCH',
          body,
          includeWorkspaceBody: true,
        }
      );

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.info(out.ok(`Updated prospect ${companyId}.`));
      if (logoUrl) out.keyValue([['Logo URL', logoUrl]]);
    });

  prospects
    .command('note <company_id>')
    .description('Append a verified discovery or research note to a prospect account')
    .requiredOption('--text <note>', 'Note text')
    .option('--type <note_type>', 'Note type label (e.g. discovery, research, call)', 'discovery')
    .action(async function (this: Command, companyId: string, cmdOpts: { text: string; type?: string }) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request<Record<string, any>>(
        `/v1/prospects/${encodeURIComponent(companyId)}/notes`,
        {
          method: 'POST',
          body: {
            note: cmdOpts.text,
            note_type: cmdOpts.type || 'discovery',
          },
          includeWorkspaceBody: true,
        }
      );

      if (out.json) {
        out.writeJson(res);
      } else {
        out.info(out.ok(`Added note to prospect ${companyId}.`));
      }
    });

  prospects
    .command('add-stakeholders <company_id>')
    .description('Save buying-committee stakeholders from a JSON array/object file or stdin')
    .requiredOption('--file <path>', 'JSON file path or `-` for stdin')
    .action(async function (this: Command, companyId: string, cmdOpts: { file: string }) {
      const { out, client } = getCommandRuntime(this);
      const raw = await readJsonValue(cmdOpts.file);
      const stakeholders = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).stakeholders)
          ? ((raw as Record<string, unknown>).stakeholders as unknown[])
          : [raw];
      const res = await client.request<Record<string, any>>(
        `/v1/prospects/${encodeURIComponent(companyId)}/stakeholders`,
        {
          method: 'POST',
          body: { stakeholders },
          includeWorkspaceBody: true,
        }
      );

      if (out.json) {
        out.writeJson(res);
      } else {
        out.info(out.ok(`Saved ${stakeholders.length} stakeholder(s) for ${companyId}.`));
      }
    });
}
