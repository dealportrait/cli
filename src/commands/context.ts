import type { Command } from 'commander';
import { DealPortraitClient } from '../api/client.js';
import { OutputWriter } from '../output/format.js';

export interface GlobalCliOptions {
  json?: boolean;
  workspace?: string;
  apiUrl?: string;
  noColor?: boolean;
}

export interface CommandRuntime {
  opts: GlobalCliOptions;
  out: OutputWriter;
  client: DealPortraitClient;
}

export function getCommandRuntime(cmd: Command): CommandRuntime {
  const opts = cmd.optsWithGlobals<GlobalCliOptions>();
  const out = new OutputWriter({
    json: opts.json,
    noColor: opts.noColor,
  });
  const client = new DealPortraitClient({
    apiUrl: opts.apiUrl,
    workspaceId: opts.workspace,
  });
  return { opts, out, client };
}

export function parsePositiveIntId(raw: string, label: string): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${label}: "${raw}". Expected a positive integer ID.`);
  }
  return parsed;
}
