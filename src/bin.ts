#!/usr/bin/env node

import { CommanderError } from 'commander';
import { buildProgram } from './cli.js';
import { CliError, ExitCode } from './output/errors.js';
import { OutputWriter } from './output/format.js';

async function main() {
  const jsonFlag = process.argv.includes('--json');
  const noColorFlag = process.argv.includes('--no-color');
  const program = buildProgram();

  program.exitOverride();
  if (jsonFlag) {
    program.configureOutput({
      writeErr: () => {},
    });
  }

  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    if (err instanceof CommanderError) {
      if (err.exitCode === 0) {
        process.exit(0);
      }
      if (jsonFlag) {
        const writer = new OutputWriter({ json: true, noColor: noColorFlag });
        const cliErr = new CliError(err.message.replace(/^error:\s*/i, ''), {
          exitCode: ExitCode.USAGE,
        });
        process.exit(writer.printError(cliErr));
      }
      process.exit(ExitCode.USAGE);
    }

    const writer = new OutputWriter({ json: jsonFlag, noColor: noColorFlag });
    const exitCode = writer.printError(err);
    process.exit(exitCode || ExitCode.ERROR);
  }
}

main();
