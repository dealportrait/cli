import fs from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import type { DeckSummary } from '../api/types.js';
import { openUrlInBrowser } from '../auth/browser.js';
import { getDeckCreateExample, readJsonPayload } from '../input/payload.js';
import { CliError, ExitCode } from '../output/errors.js';
import { getCommandRuntime, parsePositiveIntId } from './context.js';

function ensureValidId(raw: string, label: string): number {
  try {
    return parsePositiveIntId(raw, label);
  } catch (err: any) {
    throw new CliError(err?.message || `Invalid ${label}`, { exitCode: ExitCode.USAGE });
  }
}

export function registerDeckCommands(program: Command): void {
  const decks = program
    .command('decks')
    .description('Create, inspect, edit, lint, screenshot, publish, and track proposal decks');

  decks
    .command('list')
    .description('List sales proposals and Blueprint decks in the active workspace')
    .option('--blueprints', 'Return only decks marked as Reusable Batch Blueprints')
    .option('--status <status>', 'Filter by status: draft or published')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks list
  dealportrait decks list --status published --json
  dealportrait decks list --blueprints
`
    )
    .action(async function (this: Command, cmdOpts: { blueprints?: boolean; status?: string }) {
      const { out, client } = getCommandRuntime(this);
      if (cmdOpts.status && cmdOpts.status !== 'draft' && cmdOpts.status !== 'published') {
        throw new CliError('Invalid --status filter. Use "draft" or "published".', {
          exitCode: ExitCode.USAGE,
        });
      }

      const res = await client.request<{ workspace_id: string; count: number; decks: DeckSummary[] }>(
        '/v1/decks',
        {
          method: 'GET',
          query: {
            ...(cmdOpts.blueprints ? { blueprints_only: true } : {}),
            ...(cmdOpts.status ? { status: cmdOpts.status } : {}),
          },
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
          status: d.is_blueprint ? `${d.status} (bp)` : d.status,
          company: d.company_name || '',
          views: d.views ?? 0,
          url: d.status === 'published' ? d.public_url : d.preview_url,
        })),
        [
          { key: 'id', label: 'ID' },
          { key: 'name', label: 'TITLE', maxWidth: 32 },
          { key: 'status', label: 'STATUS' },
          { key: 'company', label: 'PROSPECT', maxWidth: 20 },
          { key: 'views', label: 'VIEWS' },
          { key: 'url', label: 'URL', maxWidth: 46 },
        ],
        'No proposal decks found.'
      );
    });

  decks
    .command('get <deck_id>')
    .description('Inspect a deck, its pages, section outline, single section markup, or Blueprint schema')
    .option('--route <route>', 'Target sub-page route (defaults to root page)')
    .option('--outline', 'Include structural section and element outline')
    .option('--section <name>', 'Fetch markup for a single named section or CSS selector')
    .option('--search <query>', 'Search text or selectors inside the deck')
    .option('--blueprint-schema', 'Include Blueprint {{slot_name}} schema')
    .option('--markup', 'Include full Lexicon HTML markup')
    .option('--styles', 'Include full global CSS stylesheet')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks get 456
  dealportrait decks get 456 --outline --json
  dealportrait decks get 456 --section hero_section
`
    )
    .action(async function (
      this: Command,
      deckIdRaw: string,
      cmdOpts: {
        route?: string;
        outline?: boolean;
        section?: string;
        search?: string;
        blueprintSchema?: boolean;
        markup?: boolean;
        styles?: boolean;
      }
    ) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureValidId(deckIdRaw, 'deck_id');
      const res = await client.request(`/v1/decks/${id}`, {
        method: 'GET',
        query: {
          ...(cmdOpts.route !== undefined ? { route: cmdOpts.route } : {}),
          ...(cmdOpts.outline ? { outline: true } : {}),
          ...(cmdOpts.section ? { section: cmdOpts.section } : {}),
          ...(cmdOpts.search ? { search: cmdOpts.search } : {}),
          ...(cmdOpts.blueprintSchema ? { include_blueprint_schema: true } : {}),
          ...(cmdOpts.markup ? { include_markup: true } : {}),
          ...(cmdOpts.styles ? { include_styles: true } : {}),
        },
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const d = res.deck || res;
      const resolvedId = d.id || id;
      out.keyValue([
        ['Project ID', resolvedId],
        ['Title', d.name || res.name],
        ['Status', d.status || res.status],
        ['Preview URL', res.preview_url || d.preview_url],
        ['Editor URL', res.edit_url || d.edit_url || `https://app.dealportrait.com/editor/${resolvedId}`],
        ['Public URL', res.public_url || d.public_url],
        ['Pages', Array.isArray(res.pages) ? res.pages.map((p: any) => p.route || '/').join(', ') : undefined],
      ]);
      if (res.outline) {
        out.info('');
        out.writeJson(res.outline);
      }
      if (res.section) {
        out.info('');
        out.writeJson(res.section);
      }
    });

  decks
    .command('create')
    .description('Create a co-branded proposal draft from a JSON file/stdin or print a starter template')
    .option('--file <path>', 'JSON file path or `-` for stdin')
    .option('--example [template_id]', 'Print a starter JSON payload instead of calling the API')
    .option('--publish', 'Publish immediately after creation (requires publish scope)')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks create --example swiss_editorial_proposal > proposal.json
  dealportrait decks create --file proposal.json --json
  cat proposal.json | dealportrait decks create --file -
`
    )
    .action(async function (
      this: Command,
      cmdOpts: { file?: string; example?: string | boolean; publish?: boolean }
    ) {
      const { out, client } = getCommandRuntime(this);

      if (cmdOpts.example !== undefined) {
        const tpl = typeof cmdOpts.example === 'string' ? cmdOpts.example : 'swiss_editorial_proposal';
        out.writeJson(getDeckCreateExample(tpl));
        return;
      }

      if (!cmdOpts.file) {
        throw new CliError('Provide --file <path|-> (or run `--example` to print a starter payload).', {
          exitCode: ExitCode.USAGE,
          hint: 'Run: dealportrait decks create --example > proposal.json',
        });
      }

      const payload = await readJsonPayload(cmdOpts.file);
      if (cmdOpts.publish) {
        payload.auto_publish = true;
      } else if (payload.auto_publish === undefined) {
        payload.auto_publish = false;
      }

      const res = await client.request('/v1/decks', {
        method: 'POST',
        body: payload,
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.info(out.ok(`Created proposal deck ${res.project_id} (${res.status || 'draft'}).`));
      out.keyValue([
        ['Project ID', res.project_id],
        ['Status', res.status],
        ['Preview URL', res.preview_url],
        ['Editor URL', res.edit_url || `https://app.dealportrait.com/editor/${res.project_id}`],
        ['Public URL', res.public_url],
      ]);
    });

  decks
    .command('clone <source_id>')
    .description('70/30 clone an existing Master Offer deck for a new prospect')
    .requiredOption('--company-name <name>', 'Target prospect company name')
    .requiredOption('--title <title>', 'Title for the new cloned deck')
    .option('--company-id <id>', 'Existing prospect company_id to bind Brand Kit and logo')
    .option('--publish', 'Publish immediately after cloning')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks clone 123 --company-name "Linear" --title "Linear - Q2 Proposal" --company-id comp_42
`
    )
    .action(async function (
      this: Command,
      sourceIdRaw: string,
      cmdOpts: { companyName: string; title: string; companyId?: string; publish?: boolean }
    ) {
      const { out, client } = getCommandRuntime(this);
      const sourceId = ensureValidId(sourceIdRaw, 'source_id');
      const res = await client.request(`/v1/decks/${sourceId}/clone`, {
        method: 'POST',
        body: {
          title: cmdOpts.title,
          company_name: cmdOpts.companyName,
          ...(cmdOpts.companyId ? { company_id: cmdOpts.companyId } : {}),
          auto_publish: Boolean(cmdOpts.publish),
        },
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.info(out.ok(`Cloned deck ${sourceId} -> ${res.project_id} (${res.status || 'draft'}).`));
      out.keyValue([
        ['Project ID', res.project_id],
        ['Status', res.status],
        ['Preview URL', res.preview_url],
        ['Editor URL', res.edit_url || `https://app.dealportrait.com/editor/${res.project_id}`],
        ['Public URL', res.public_url],
      ]);
    });

  decks
    .command('edit <deck_id>')
    .description('Surgically edit sections, elements, copy, styles, or metadata from JSON')
    .requiredOption('--file <path>', 'JSON edit instruction file or `-` for stdin')
    .addHelpText(
      'after',
      `
Examples:
  echo '{"action":"copy","updates":{"hero_headline":"New Headline"}}' | dealportrait decks edit 456 --file -
`
    )
    .action(async function (this: Command, deckIdRaw: string, cmdOpts: { file: string }) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureValidId(deckIdRaw, 'deck_id');
      const payload = await readJsonPayload(cmdOpts.file);
      const res = await client.request(`/v1/decks/${id}`, {
        method: 'PATCH',
        body: payload,
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
      } else {
        out.info(out.ok(`Updated deck ${id}.`));
      }
    });

  decks
    .command('lint <deck_id>')
    .description('Run Lexicon, WCAG contrast, F5 slide density, and source-leak checks')
    .option('--route <route>', 'Target page route (defaults to root page)')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks lint 456
  dealportrait decks lint 456 --json
`
    )
    .action(async function (this: Command, deckIdRaw: string, cmdOpts: { route?: string }) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureValidId(deckIdRaw, 'deck_id');
      const res = await client.request(`/v1/decks/${id}/lint`, {
        method: 'POST',
        body: cmdOpts.route ? { route: cmdOpts.route } : {},
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
      } else {
        const errs: string[] = Array.isArray(res.errors) ? res.errors : [];
        const warns: string[] = Array.isArray(res.warnings) ? res.warnings : [];
        const statusBadge = res.valid ? out.ok('VALID') : out.err('INVALID');
        out.info(`Deck ${id} lint: ${statusBadge} (${errs.length} errors, ${warns.length} warnings)`);
        for (const e of errs) out.info(`  [error] ${e}`);
        for (const w of warns) out.info(`  [warn]  ${w}`);
      }

      if (res.valid === false) {
        process.exitCode = ExitCode.USAGE;
      }
    });

  decks
    .command('publish <deck_id>')
    .description('Publish an approved proposal deck snapshot to its live buyer URL')
    .option('--slug <slug>', 'Custom shortlink slug')
    .option('--strict-slug', 'Fail instead of auto-appending -project_id if slug is taken')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks publish 456
  dealportrait decks publish 456 --slug acme-q1 --strict-slug --json
`
    )
    .action(async function (
      this: Command,
      deckIdRaw: string,
      cmdOpts: { slug?: string; strictSlug?: boolean }
    ) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureValidId(deckIdRaw, 'deck_id');
      const res = await client.request(`/v1/decks/${id}/publish`, {
        method: 'POST',
        body: {
          ...(cmdOpts.slug ? { slug: cmdOpts.slug } : {}),
          ...(cmdOpts.strictSlug ? { strict_slug: true } : {}),
        },
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      out.info(out.ok(`Published deck ${id}.`));
      out.keyValue([
        ['Slug', res.slug],
        ['Live URL', res.full_url || res.public_url],
      ]);
    });

  decks
    .command('screenshot <deck_id>')
    .description('Capture headless desktop, mobile, or F5 slide screenshots and layout audits')
    .option('--out <dir>', 'Save PNG files into directory (e.g. ./captures)')
    .option('--viewports <list>', 'Comma-separated viewports: desktop,mobile,tablet,laptop', 'desktop,mobile')
    .option('--slides <list>', 'Comma-separated 1-based F5 slide numbers (enables presentation mode)')
    .option('--full-page', 'Capture full scrollable height')
    .option('--include-base64', 'Include raw base64 PNG strings in --json output')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks screenshot 456 --out ./captures
  dealportrait decks screenshot 456 --slides 1,2 --out ./captures --json
`
    )
    .action(async function (
      this: Command,
      deckIdRaw: string,
      cmdOpts: {
        out?: string;
        viewports?: string;
        slides?: string;
        fullPage?: boolean;
        includeBase64?: boolean;
      }
    ) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureValidId(deckIdRaw, 'deck_id');
      const viewports = (cmdOpts.viewports || 'desktop,mobile')
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      const slides = cmdOpts.slides
        ? cmdOpts.slides
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && n > 0)
        : undefined;

      const res = await client.request(`/v1/decks/${id}/screenshot`, {
        method: 'POST',
        body: {
          ...(slides && slides.length > 0 ? { slides, presentation_mode: true } : { viewports }),
          full_page: Boolean(cmdOpts.fullPage),
        },
        includeWorkspaceBody: true,
      });

      const images: Array<{ mime_type?: string; data_base64?: string }> = Array.isArray(res.images)
        ? res.images
        : [];
      const savedFiles: string[] = [];

      if (cmdOpts.out && images.length > 0) {
        const outDir = path.resolve(cmdOpts.out);
        await fs.mkdir(outDir, { recursive: true });
        for (let i = 0; i < images.length; i++) {
          const img = images[i];
          if (!img?.data_base64) continue;
          const meta = Array.isArray(res.captures) ? res.captures[i] : res;
          const suffix = meta?.slide_index
            ? `slide-${meta.slide_index}`
            : meta?.viewport_preset || String(i + 1);
          const filePath = path.join(outDir, `deck-${id}-${suffix}.png`);
          await fs.writeFile(filePath, Buffer.from(img.data_base64, 'base64'));
          savedFiles.push(filePath);
        }
      }

      const outputPayload = {
        ...res,
        images_count: images.length,
        ...(savedFiles.length > 0 ? { saved_files: savedFiles } : {}),
        ...(cmdOpts.includeBase64 ? { images } : { images: undefined }),
      };

      if (out.json) {
        out.writeJson(outputPayload);
        return;
      }

      out.info(out.ok(`Captured ${images.length} screenshot(s) for deck ${id}.`));
      for (const f of savedFiles) out.info(`  saved: ${f}`);
      if (Array.isArray(res.captures)) {
        for (const c of res.captures) {
          const issues = (c.layout_anomalies?.length || 0) + (c.console_errors?.length || 0);
          out.info(`  - ${c.viewport_preset} (${c.dimensions}): ${issues} audit issues`);
        }
      }
    });

  decks
    .command('signals <deck_id>')
    .description('Read privacy-redacted buyer views, section dwell times, ?u= forwards, and Q&A')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks signals 456
  dealportrait decks signals 456 --json
`
    )
    .action(async function (this: Command, deckIdRaw: string) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureValidId(deckIdRaw, 'deck_id');
      const res = await client.request(`/v1/decks/${id}/signals`, {
        method: 'GET',
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const analytics = res.analytics || {};
      const comments = Array.isArray(res.comments) ? res.comments : [];
      out.keyValue([
        ['Project ID', id],
        ['Views', analytics.views ?? 0],
        ['CTA Clicks', analytics.cta_clicks ?? 0],
        ['Comments / Q&A', comments.length],
      ]);
    });

  decks
    .command('open <deck_id>')
    .description('Open the live public URL (or draft preview URL) of a deck in your browser')
    .option('--preview', 'Open the Studio draft preview URL instead of the public buyer URL')
    .action(async function (this: Command, deckIdRaw: string, cmdOpts: { preview?: boolean }) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureValidId(deckIdRaw, 'deck_id');
      const res = await client.request<{ decks: DeckSummary[] }>('/v1/decks', {
        method: 'GET',
        includeWorkspaceQuery: true,
      });
      const match = (res.decks || []).find((d) => Number(d.project_id) === id);
      if (!match) {
        throw new CliError(`Deck ${id} not found in the active workspace.`, {
          exitCode: ExitCode.NOT_FOUND,
        });
      }

      const targetUrl =
        cmdOpts.preview || match.status !== 'published'
          ? match.preview_url || match.public_url
          : match.public_url || match.preview_url;

      if (!targetUrl) {
        throw new CliError(`No URL available for deck ${id}.`, { exitCode: ExitCode.ERROR });
      }

      const opened = await openUrlInBrowser(targetUrl);
      if (out.json) {
        out.writeJson({ success: true, project_id: id, url: targetUrl, opened });
      } else {
        out.info(opened ? `Opened ${targetUrl}` : targetUrl);
      }
    });

  decks
    .command('delete <deck_id>')
    .description('Permanently delete a sales deck draft or project (requires admin scope)')
    .option('-y, --yes', 'Confirm permanent deletion')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait decks delete 47 --yes
  dealportrait decks delete 47 --yes --json
`
    )
    .action(async function (this: Command, deckIdRaw: string, cmdOpts: { yes?: boolean }) {
      const { out, client } = getCommandRuntime(this);
      const id = ensureValidId(deckIdRaw, 'deck_id');
      if (!cmdOpts.yes) {
        throw new CliError(`Refusing to delete deck ${id} without confirmation.`, {
          exitCode: ExitCode.USAGE,
          hint: `Re-run with --yes to permanently delete deck ${id}.`,
        });
      }
      const res = await client.request<Record<string, any>>(`/v1/decks/${id}`, {
        method: 'DELETE',
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }
      out.info(out.ok(`Deleted deck ${id}.`));
    });
}
