export enum ExitCode {
  OK = 0,
  ERROR = 1,
  USAGE = 2,
  AUTH = 3,
  FORBIDDEN = 4,
  NOT_FOUND = 5,
}

export interface CliErrorOptions {
  exitCode?: ExitCode;
  hint?: string;
  status?: number;
  details?: unknown;
}

/**
 * Structured CLI error carrying a deterministic process exit code and optional recovery hint.
 */
export class CliError extends Error {
  public readonly exitCode: ExitCode;
  public readonly hint?: string;
  public readonly status?: number;
  public readonly details?: unknown;

  constructor(message: string, options: CliErrorOptions = {}) {
    super(message);
    this.name = 'CliError';
    this.exitCode = options.exitCode ?? ExitCode.ERROR;
    this.hint = options.hint;
    this.status = options.status;
    this.details = options.details;
  }
}

export function mapHttpStatusToExitCode(status: number): ExitCode {
  if (status === 401) return ExitCode.AUTH;
  if (status === 403) return ExitCode.FORBIDDEN;
  if (status === 404) return ExitCode.NOT_FOUND;
  if (status === 400 || status === 422) return ExitCode.USAGE;
  return ExitCode.ERROR;
}
