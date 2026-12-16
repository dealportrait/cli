import { CliError } from './errors.js';

export interface TableColumn {
  key: string;
  label: string;
  maxWidth?: number;
}

export class OutputWriter {
  public readonly json: boolean;
  public readonly color: boolean;

  constructor(options: { json?: boolean; noColor?: boolean } = {}) {
    this.json = Boolean(options.json);
    const envNoColor = Boolean(process.env.NO_COLOR || process.env.CI);
    this.color = !this.json && !options.noColor && !envNoColor && Boolean(process.stdout.isTTY);
  }

  public accent(text: string): string {
    return this.color ? `\x1b[1m${text}\x1b[0m` : text;
  }

  public dim(text: string): string {
    return this.color ? `\x1b[2m${text}\x1b[0m` : text;
  }

  public ok(text: string): string {
    return this.color ? `\x1b[32m${text}\x1b[0m` : text;
  }

  public warn(text: string): string {
    return this.color ? `\x1b[33m${text}\x1b[0m` : text;
  }

  public err(text: string): string {
    return this.color ? `\x1b[31m${text}\x1b[0m` : text;
  }

  public writeJson(data: unknown): void {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  }

  public info(line: string): void {
    if (!this.json) {
      process.stdout.write(`${line}\n`);
    }
  }

  public stderr(line: string): void {
    process.stderr.write(`${line}\n`);
  }

  public keyValue(rows: Array<[string, string | number | boolean | null | undefined]>): void {
    const labelWidth = Math.max(...rows.map(([k]) => k.length), 8);
    for (const [k, v] of rows) {
      if (v === undefined || v === null || v === '') continue;
      process.stdout.write(`${this.dim(k.padEnd(labelWidth + 2))}${String(v)}\n`);
    }
  }

  public table(rows: Array<Record<string, unknown>>, columns: TableColumn[], emptyMessage: string): void {
    if (rows.length === 0) {
      this.info(emptyMessage);
      return;
    }

    const fmtCell = (val: unknown, maxWidth?: number): string => {
      const s = String(val ?? '').replace(/\s+/g, ' ').trim();
      if (maxWidth && s.length > maxWidth) {
        return `${s.slice(0, Math.max(1, maxWidth - 3))}...`;
      }
      return s;
    };

    const widths = columns.map((col) => {
      const cellMax = Math.max(...rows.map((r) => fmtCell(r[col.key], col.maxWidth).length), 0);
      return Math.max(col.label.length, cellMax);
    });

    const header = columns
      .map((col, idx) => col.label.padEnd(widths[idx] ?? col.label.length))
      .join('  ');
    const rule = widths.map((w) => '-'.repeat(w)).join('  ');

    process.stdout.write(`${this.accent(header)}\n${this.dim(rule)}\n`);
    for (const row of rows) {
      const line = columns
        .map((col, idx) => fmtCell(row[col.key], col.maxWidth).padEnd(widths[idx] ?? col.label.length))
        .join('  ');
      process.stdout.write(`${line}\n`);
    }
  }

  public printError(err: unknown): number {
    if (err instanceof CliError) {
      if (this.json) {
        process.stderr.write(
          `${JSON.stringify({
            success: false,
            error: err.message,
            exit_code: err.exitCode,
            ...(err.status ? { status: err.status } : {}),
            ...(err.hint ? { hint: err.hint } : {}),
            ...(err.details ? { details: err.details } : {}),
          })}\n`
        );
      } else {
        process.stderr.write(`${this.err('Error:')} ${err.message}\n`);
        if (err.hint) {
          process.stderr.write(`${this.dim('Hint:')}  ${err.hint}\n`);
        }
      }
      return err.exitCode;
    }

    const msg = err instanceof Error ? err.message : String(err);
    if (this.json) {
      process.stderr.write(`${JSON.stringify({ success: false, error: msg, exit_code: 1 })}\n`);
    } else {
      process.stderr.write(`${this.err('Error:')} ${msg}\n`);
    }
    return 1;
  }
}
