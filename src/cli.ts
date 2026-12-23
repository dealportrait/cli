import { Command } from 'commander';
import { registerAuthCommands } from './commands/auth.js';
import { registerBatchCommands } from './commands/batches.js';
import { registerBlueprintCommands } from './commands/blueprints.js';
import { registerDeckCommands } from './commands/decks.js';
import { registerDoctorCommand } from './commands/doctor.js';
import { registerDocumentCommands } from './commands/documents.js';
import { registerPlaybookCommands } from './commands/playbook.js';
import { registerProspectCommands } from './commands/prospects.js';

export const CLI_VERSION = '1.1.1';

export function buildProgram(): Command {
  const program = new Command();

  program
    .name('dealportrait')
    .description(
      'Official CLI for DealPortrait: build, lint, publish, and track co-branded B2B sales proposals and digital sales rooms.'
    )
    .version(CLI_VERSION)
    .option('--json', 'Output machine-readable JSON on stdout (diagnostics stay on stderr)')
    .option('--workspace <id>', 'Target workspace ID for multi-workspace sessions')
    .option('--api-url <url>', 'Override API base URL (default: https://mcp.dealportrait.com)')
    .option('--no-color', 'Disable ANSI colors in terminal output')
    .showHelpAfterError('(add --help for usage examples)')
    .addHelpText(
      'after',
      `
Quickstart:
  dealportrait login                                 # Browser OAuth 2.1 login (recommended)
  dealportrait doctor                                # Verify gateway, auth, and workspace scopes
  dealportrait decks create --example > offer.json   # Print starter JSON schema
  dealportrait decks create --file offer.json        # Create draft proposal room
  dealportrait decks lint 456                        # Check copy, contrast, and leaks
  dealportrait decks publish 456                     # Publish live buyer link

Environment variables:
  DEALPORTRAIT_API_KEY       Use a dpmcp_user_... or csmcp_live_... key instead of browser login
  DEALPORTRAIT_API_URL       Override hosted API gateway (default https://mcp.dealportrait.com)
  DEALPORTRAIT_CONFIG_DIR    Override credential storage directory
`
    );

  registerAuthCommands(program);
  registerDoctorCommand(program);
  registerPlaybookCommands(program);
  registerDocumentCommands(program);
  registerProspectCommands(program);
  registerDeckCommands(program);
  registerBlueprintCommands(program);
  registerBatchCommands(program);

  return program;
}
