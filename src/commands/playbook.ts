import type { Command } from 'commander';
import type { PlaybookResponse } from '../api/types.js';
import { readJsonPayload } from '../input/payload.js';
import { getCommandRuntime } from './context.js';

export function registerPlaybookCommands(program: Command): void {
  const playbook = program
    .command('playbook')
    .description('Read and update the workspace Seller Offer Playbook');

  playbook
    .command('get')
    .description('Read the localized Seller Offer Playbook and offer vault document list')
    .option('--lang <iso>', 'ISO language code (e.g. en, cs, de, sk)')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait playbook get
  dealportrait playbook get --lang en --json
`
    )
    .action(async function (this: Command, cmdOpts: { lang?: string }) {
      const { out, client } = getCommandRuntime(this);
      const res = await client.request<PlaybookResponse>('/v1/playbook', {
        method: 'GET',
        query: cmdOpts.lang ? { language: cmdOpts.lang } : undefined,
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const sp = res.seller_profile || {};
      out.keyValue([
        ['Workspace', res.workspace_id],
        ['Company', sp.company_name],
        ['Contact', sp.contact_name],
        ['Website', sp.website],
        ['Booking URL', sp.booking_url],
        ['Language', `${sp.active_language || 'en'} (available: ${(sp.available_languages || []).join(', ')})`],
        ['Currency', sp.default_currency],
        ['Offer Summary', sp.offer_summary],
        ['Pricing', sp.pricing_summary],
        ['Case Studies', sp.case_studies],
        ['Offer Docs', Array.isArray(res.stored_documents) ? res.stored_documents.length : 0],
      ]);
    });

  playbook
    .command('set')
    .description('Update Seller Offer Playbook fields or translations from a JSON file or stdin')
    .requiredOption('--file <path>', 'JSON file path or `-` for stdin')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait playbook set --file playbook.json
  cat playbook.json | dealportrait playbook set --file - --json
`
    )
    .action(async function (this: Command, cmdOpts: { file: string }) {
      const { out, client } = getCommandRuntime(this);
      const payload = await readJsonPayload(cmdOpts.file);
      const res = await client.request('/v1/playbook', {
        method: 'PUT',
        body: payload,
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
      } else {
        out.info(out.ok('Updated Seller Offer Playbook.'));
      }
    });
}
