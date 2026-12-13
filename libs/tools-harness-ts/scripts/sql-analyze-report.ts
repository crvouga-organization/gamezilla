import type { SqlStatement } from './sql-resolve';

export const WALK_LIMIT = 20_000;

export const WALK_LIMIT_DETAIL =
  'This statement exceeded the analyzer walk limit. Fix: simplify the statement so the checker can finish.';

export type SqlDiagnostic = {
  readonly path: string;
  readonly line: number;
  readonly rule: string;
  readonly detail: string;
};

export class Report {
  readonly items: SqlDiagnostic[] = [];
  private readonly seen = new Set<string>();

  constructor(private readonly statement: SqlStatement) {}

  add(rule: string, detail: string): void {
    if (this.items.length >= 24) return;
    const key = `${rule}\n${detail}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.items.push({
      path: this.statement.path,
      line: this.statement.line,
      rule,
      detail,
    });
  }
}
