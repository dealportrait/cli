import fs from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import type { DealPortraitClient } from '../api/client.js';
import { CliError, ExitCode } from '../output/errors.js';
import { getCommandRuntime } from './context.js';

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const TEXT_MIMES = new Set(['text/markdown', 'text/plain', 'text/csv', 'application/json']);

export function detectMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export async function loadLocalDocumentPayload(filePath: string): Promise<{
  filename: string;
  mime_type: string;
  content_text?: string;
  content_base64?: string;
}> {
  const resolved = path.resolve(filePath);
  const raw = await fs.readFile(resolved);
  const filename = path.basename(resolved);
  const mimeType = detectMimeType(resolved);
  if (TEXT_MIMES.has(mimeType)) {
    return {
      filename,
      mime_type: mimeType,
      content_text: raw.toString('utf8'),
    };
  }
  return {
    filename,
    mime_type: mimeType,
    content_base64: raw.toString('base64'),
  };
}

export async function uploadLocalImageForBrandKit(
  client: DealPortraitClient,
  filePath: string,
  companyId: string,
  title: string
): Promise<string> {
  const fileData = await loadLocalDocumentPayload(filePath);
  const res = await client.request<Record<string, any>>('/v1/documents', {
    method: 'POST',
    body: {
      scope: 'company',
      company_id: companyId,
      title,
      ...fileData,
    },
    includeWorkspaceBody: true,
  });

  const saved = Array.isArray(res.saved_documents) ? res.saved_documents[0] : undefined;
  const embedUrl =
    saved?.public_embed_url ||
    res.public_embed_url ||
    saved?.url ||
    res.url ||
    '';
  if (!embedUrl || typeof embedUrl !== 'string') {
    throw new CliError(
      `Uploaded "${fileData.filename}" but the API did not return a public_embed_url.`,
      { exitCode: ExitCode.ERROR }
    );
  }
  return embedUrl;
}

export function registerDocumentCommands(program: Command): void {
  const docs = program
    .command('documents')
    .description('List and upload Offer Vault or Company Document Vault files and image assets');

  docs
    .command('list')
    .description('List stored documents and embeddable images in the workspace Vault')
    .option('--scope <scope>', 'Filter scope: all, offer, or company', 'all')
    .option('--offer <slug>', 'Filter by Offer Playbook slug (offer-scoped docs)')
    .option('--company-id <id>', 'Filter by prospect company_id')
    .option('--document-id <id>', 'Fetch full extracted text and metadata for one document')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait documents list --scope offer --offer gtm-agencies
  dealportrait documents list --company-id comp_42 --json
  dealportrait documents list --document-id doc_123
`
    )
    .action(async function (
      this: Command,
      cmdOpts: { scope?: string; offer?: string; companyId?: string; documentId?: string }
    ) {
      const { out, client } = getCommandRuntime(this);
      const scope = (cmdOpts.scope || 'all').toLowerCase();
      if (!['all', 'offer', 'company'].includes(scope)) {
        throw new CliError('Invalid --scope value. Use "all", "offer", or "company".', {
          exitCode: ExitCode.USAGE,
        });
      }

      const res = await client.request<Record<string, any>>('/v1/documents', {
        method: 'GET',
        query: {
          scope,
          ...(cmdOpts.offer ? { offer_id: cmdOpts.offer } : {}),
          ...(cmdOpts.companyId ? { company_id: cmdOpts.companyId } : {}),
          ...(cmdOpts.documentId ? { document_id: cmdOpts.documentId } : {}),
        },
        includeWorkspaceQuery: true,
      });

      if (out.json) {
        out.writeJson(res);
        return;
      }

      if (cmdOpts.documentId && res.document) {
        const d = res.document;
        out.keyValue([
          ['Document ID', d.id || cmdOpts.documentId],
          ['Title', d.title],
          ['Scope', d.scope],
          ['Offer ID', d.offer_id],
          ['Company ID', d.company_id],
          ['MIME', d.mime_type],
          ['Embed URL', d.public_embed_url],
        ]);
        if (d.extracted_text) {
          out.info('');
          out.info(String(d.extracted_text));
        }
        return;
      }

      const rows: any[] = Array.isArray(res.documents) ? res.documents : [];
      out.table(
        rows.map((d) => ({
          id: d.id,
          scope: d.scope,
          offer: d.offer_id || '',
          title: d.title || d.filename || '',
          mime: d.mime_type || '',
          embed: d.public_embed_url || '',
        })),
        [
          { key: 'id', label: 'ID' },
          { key: 'scope', label: 'SCOPE' },
          { key: 'offer', label: 'OFFER', maxWidth: 20 },
          { key: 'title', label: 'TITLE', maxWidth: 32 },
          { key: 'mime', label: 'MIME', maxWidth: 22 },
          { key: 'embed', label: 'EMBED URL', maxWidth: 40 },
        ],
        'No documents found.'
      );
    });

  docs
    .command('upload')
    .description('Upload a local PDF, DOCX, Markdown, CSV, or image asset to the Vault')
    .requiredOption('--scope <scope>', 'Vault scope: offer or company')
    .requiredOption('--file <path>', 'Local file path to upload')
    .option('--title <title>', 'Display title (defaults to filename)')
    .option('--offer <slug>', 'Offer Playbook slug for offer-scoped documents')
    .option('--company-id <id>', 'Target prospect company_id (required when --scope company)')
    .option('--notes <text>', 'Optional description or context note')
    .addHelpText(
      'after',
      `
Examples:
  dealportrait documents upload --scope offer --offer gtm-agencies --file ./case-studies.md
  dealportrait documents upload --scope company --company-id comp_42 --file ./logo.png --title "Acme Logo"
`
    )
    .action(async function (
      this: Command,
      cmdOpts: {
        scope: string;
        file: string;
        title?: string;
        offer?: string;
        companyId?: string;
        notes?: string;
      }
    ) {
      const { out, client } = getCommandRuntime(this);
      const scope = cmdOpts.scope.toLowerCase();
      if (scope !== 'offer' && scope !== 'company') {
        throw new CliError('Invalid --scope value. Use "offer" or "company".', {
          exitCode: ExitCode.USAGE,
        });
      }
      if (scope === 'company' && !cmdOpts.companyId) {
        throw new CliError('--company-id is required when --scope company.', {
          exitCode: ExitCode.USAGE,
        });
      }

      const fileData = await loadLocalDocumentPayload(cmdOpts.file);
      const title = cmdOpts.title || fileData.filename;
      const res = await client.request<Record<string, any>>('/v1/documents', {
        method: 'POST',
        body: {
          scope,
          title,
          ...fileData,
          ...(cmdOpts.offer ? { offer_id: cmdOpts.offer } : {}),
          ...(cmdOpts.companyId ? { company_id: cmdOpts.companyId } : {}),
          ...(cmdOpts.notes ? { notes: cmdOpts.notes } : {}),
        },
        includeWorkspaceBody: true,
      });

      const saved = Array.isArray(res.saved_documents) ? res.saved_documents[0] : res;
      const topEmbedUrl = res.public_embed_url || saved?.public_embed_url;
      if (out.json) {
        out.writeJson({
          ...res,
          ...(topEmbedUrl ? { public_embed_url: topEmbedUrl } : {}),
        });
        return;
      }

      out.info(out.ok(`Uploaded "${title}" (${fileData.mime_type}) to ${scope} vault.`));
      out.keyValue([
        ['Document ID', saved?.id],
        ['Offer ID', saved?.offer_id || cmdOpts.offer],
        ['Company ID', saved?.company_id || cmdOpts.companyId],
        ['Embed URL', topEmbedUrl],
      ]);
    });
}
