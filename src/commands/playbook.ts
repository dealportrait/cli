import type { Command } from 'commander';
import type { PlaybookResponse } from '../api/types.js';
import { readJsonPayload } from '../input/payload.js';
import { CliError, ExitCode } from '../output/errors.js';
import { getCommandRuntime } from './context.js';

export function registerPlaybookCommands(program: Command): void {
  const playbook = program
    .command('playbook')
    .description('Read and update the workspace Seller Offer Playbook');

  playbook
    .command('get')
    .description('Read the localized Seller Offer Playbook and offer vault document list')
    .option('--lang <iso>', 'ISO language code (e.g. en, cs, de, sk)')
    .option('--offer <slug>', 'Offer Playbook slug for multi-offer workspaces')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait playbook get
  dealportrait playbook get --offer gtm-agencies --lang en --json
`
    )
    .action(async function (this: Command, cmdOpts: { lang?: string; offer?: string }) {
      const { out, client } = getCommandRuntime(this);
      const query: Record<string, string> = {};
      if (cmdOpts.lang) query.language = cmdOpts.lang;
      if (cmdOpts.offer) query.offer_id = cmdOpts.offer;
      const res = await client.request<PlaybookResponse>('/v1/playbook', {
        method: 'GET',
        query: Object.keys(query).length > 0 ? query : undefined,
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      const sp = res.seller_profile || {};
      out.keyValue([
        ['Workspace', res.workspace_id],
        ['Active Offer', res.active_offer_id || 'default'],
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

      if (Array.isArray(res.offers) && res.offers.length > 0) {
        out.info('');
        out.info('Saved Offer Playbooks:');
        out.table(
          res.offers.map((o) => ({
            id: o.offer_id,
            name: o.offer_name || '',
            icp: o.target_icp || '',
            default: o.is_default ? 'yes' : '',
          })),
          [
            { key: 'id', label: 'OFFER ID' },
            { key: 'name', label: 'NAME', maxWidth: 28 },
            { key: 'icp', label: 'TARGET ICP', maxWidth: 36 },
            { key: 'default', label: 'DEFAULT' },
          ],
          'No Offer Playbooks configured.'
        );
      }
    });

  playbook
    .command('set')
    .description('Update Seller Offer Playbook fields, offers, or translations')
    .option('--file <path>', 'JSON file path or `-` for stdin')
    .option('--offer <slug>', 'Offer Playbook slug to create, update, or delete')
    .option('--offer-name <name>', 'Human-readable Offer Playbook name')
    .option('--icp <text>', 'Target ICP summary for this Offer Playbook')
    .option('--set-default', 'Mark this Offer Playbook as the workspace default')
    .option('--delete-offer', 'Delete the Offer Playbook named by --offer')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait playbook set --file playbook.json
  dealportrait playbook set --offer gtm-agencies --offer-name "GTM Agencies" --icp "3-30 person Clay/RevOps shops" --file offer.json
  dealportrait playbook set --offer old-cohort --delete-offer
`
    )
    .action(async function (
      this: Command,
      cmdOpts: {
        file?: string;
        offer?: string;
        offerName?: string;
        icp?: string;
        setDefault?: boolean;
        deleteOffer?: boolean;
      }
    ) {
      const { out, client } = getCommandRuntime(this);
      const payload: Record<string, any> = cmdOpts.file ? await readJsonPayload(cmdOpts.file) : {};
      if (cmdOpts.offer) payload.offer_id = cmdOpts.offer;
      if (cmdOpts.offerName) payload.offer_name = cmdOpts.offerName;
      if (cmdOpts.icp) payload.target_icp = cmdOpts.icp;
      if (cmdOpts.setDefault) payload.set_default_offer = true;
      if (cmdOpts.deleteOffer) payload.delete_offer = true;

      if (Object.keys(payload).length === 0) {
        throw new CliError(
          'Provide --file <path|-> or offer flags (--offer, --offer-name, --icp, --delete-offer).',
          { exitCode: ExitCode.USAGE }
        );
      }

      const res = await client.request('/v1/playbook', {
        method: 'PUT',
        body: payload,
        includeWorkspaceBody: true,
      });

      if (out.json) {
        out.writeJson(res);
      } else {
        out.info(out.ok(cmdOpts.deleteOffer ? `Deleted offer "${cmdOpts.offer || payload.offer_id}".` : 'Updated Seller Offer Playbook.'));
      }
    });
}
