import fs from 'node:fs/promises';
import { CliError, ExitCode } from '../output/errors.js';

async function readStdinUtf8(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new CliError('No JSON payload piped on stdin.', {
      exitCode: ExitCode.USAGE,
      hint: 'Pipe JSON into stdin (e.g. `cat deck.json | dealportrait decks create --file -`) or pass `--file path/to/deck.json`.',
    });
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Load and parse any JSON object or array payload from a file path or `-` (stdin).
 */
export async function readJsonValue(fileArg: string): Promise<unknown> {
  const clean = (fileArg || '').trim();
  if (!clean) {
    throw new CliError('Missing --file path (or pass `--file -` to read JSON from stdin).', {
      exitCode: ExitCode.USAGE,
    });
  }

  let raw: string;
  try {
    raw = clean === '-' ? await readStdinUtf8() : await fs.readFile(clean, 'utf8');
  } catch (err: any) {
    if (err instanceof CliError) throw err;
    throw new CliError(`Could not read JSON payload from "${clean}": ${err?.message || err}`, {
      exitCode: ExitCode.USAGE,
    });
  }

  // Strip UTF-8 BOM (common on Windows PowerShell 5.1 Set-Content -Encoding UTF8)
  raw = raw.replace(/^\uFEFF/, '');

  if (!raw.trim()) {
    throw new CliError(`JSON payload from "${clean}" is empty.`, { exitCode: ExitCode.USAGE });
  }

  try {
    return JSON.parse(raw);
  } catch (err: any) {
    throw new CliError(`Invalid JSON in "${clean}": ${err?.message || err}`, {
      exitCode: ExitCode.USAGE,
    });
  }
}

/**
 * Load and parse a JSON object payload from a file path or `-` (stdin).
 */
export async function readJsonPayload(fileArg: string): Promise<Record<string, unknown>> {
  const parsed = await readJsonValue(fileArg);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CliError(`JSON payload in "${(fileArg || '').trim()}" must be a JSON object.`, {
      exitCode: ExitCode.USAGE,
    });
  }
  return parsed as Record<string, unknown>;
}

const SUPPORTED_TEMPLATES = new Set([
  'swiss_editorial_proposal',
  'diagnostic_audit_brief',
  'executive_monograph',
  'modern_saas_room',
  'obsidian_telemetry',
]);

/**
 * Return a clean starter JSON payload for `dealportrait decks create --example [template_id]`.
 */
export function getDeckCreateExample(templateId = 'swiss_editorial_proposal'): Record<string, unknown> {
  const tpl = SUPPORTED_TEMPLATES.has(templateId) ? templateId : 'swiss_editorial_proposal';
  return {
    title: 'Acme Corp - Q1 Automation & Delivery Proposal',
    company_name: 'Acme Corp',
    template_id: tpl,
    language: 'en',
    auto_publish: false,
    content: {
      hero_eyebrow: 'Prepared for Acme Corp',
      hero_headline: 'Cut manual onboarding cycle time by 45% in 90 days',
      hero_subheadline:
        'A phased rollout anchored to your existing stack with fixed weekly deliverables and measurable SLA milestones.',
      kpis: [
        { value: '45%', label: 'Cycle-time reduction target' },
        { value: '6 wks', label: 'Time to first live workflow' },
        { value: '3.2x', label: 'Projected first-year payback' },
      ],
      before_after: {
        before_title: 'Current manual handoffs',
        before_items: [
          'Spreadsheet intake re-keyed across three systems',
          'Weekly status delays with zero client visibility',
        ],
        after_title: 'Target automated workflow',
        after_items: [
          'Single-pass intake synced directly to delivery',
          'Shared buyer room with live milestone sign-off',
        ],
      },
      include_roi_calculator: true,
      include_scope_builder: true,
      tiers: [
        {
          name: 'Pilot Sprint',
          price: '$8,500',
          cadence: '4 weeks',
          description: 'Core workflow audit, integration prototype, and QA.',
          features: ['Workflow architecture', 'Sandbox integration', 'Executive readout'],
        },
        {
          name: 'Full Rollout',
          price: '$24,000',
          cadence: 'fixed',
          recommended: true,
          description: 'Production deployment, team training, and 60-day SLA support.',
          features: ['Production automation', 'Team enablement', 'Monitoring and runbooks'],
        },
      ],
      cta_label: 'Approve Pilot Scope',
    },
  };
}
