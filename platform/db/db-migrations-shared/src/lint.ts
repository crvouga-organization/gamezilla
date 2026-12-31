import { classifyStatement } from './phases';
import { stripSqlComments } from './statements';
import type {
  LintDiagnostic,
  LintSeverity,
  Migration,
  MigrationEngine,
} from './types';

export type LintOptions = {
  readonly engine: MigrationEngine;
  readonly strictLocks?: boolean;
};

type Push = (
  code: string,
  severity: LintSeverity,
  message: string,
  statementIndex?: number,
  statement?: string
) => void;

type LintContext = {
  readonly engine: MigrationEngine;
  readonly strictLocks: boolean;
  readonly transactional: boolean;
  at: (code: string, severity: LintSeverity, message: string) => void;
};

function lintAddColumn(upper: string, at: LintContext['at']): void {
  const addColumn = upper.slice(upper.indexOf('ADD COLUMN'));
  if (!/\bNOT\s+NULL\b/.test(addColumn)) return;
  if (!/\bDEFAULT\b/.test(addColumn)) {
    at(
      'BC001',
      'error',
      'adding a NOT NULL column without a DEFAULT fails on a non-empty table'
    );
    at(
      'DT001',
      'error',
      'adding a NOT NULL column without a DEFAULT requires a data-dependent rewrite'
    );
  } else {
    at(
      'DT001',
      'warning',
      'adding a NOT NULL column with a DEFAULT still requires a rewrite on some engines'
    );
  }
}

function lintAddConstraint(upper: string, at: LintContext['at']): void {
  if (
    /\bADD\s+(UNIQUE|PRIMARY\s+KEY)\b/.test(upper) ||
    (/\bADD\s+CONSTRAINT\b/.test(upper) &&
      /\b(UNIQUE|PRIMARY\s+KEY)\b/.test(upper))
  ) {
    at(
      'BC002',
      'error',
      'adding a UNIQUE / PRIMARY KEY constraint on an existing table can fail on existing rows and breaks older binaries'
    );
    at(
      'DT002',
      'error',
      'adding a UNIQUE / PRIMARY KEY constraint scans and validates existing rows'
    );
  }
  if (
    /\bADD\s+FOREIGN\s+KEY\b/.test(upper) ||
    (/\bADD\s+CONSTRAINT\b/.test(upper) && /\bFOREIGN\s+KEY\b/.test(upper))
  ) {
    if (!/\bNOT\s+VALID\b/.test(upper)) {
      at(
        'DT003',
        'error',
        'adding a foreign key validates existing rows and takes a lock — add it NOT VALID first'
      );
    }
  }
  if (
    /\bADD\s+(CHECK|CONSTRAINT\b[^;]*\bCHECK\b)/.test(upper) &&
    !/\bNOT\s+VALID\b/.test(upper)
  ) {
    at(
      'DT004',
      'error',
      'adding a CHECK constraint validates existing rows — add it NOT VALID first on PostgreSQL'
    );
  }
}

function lintAlterTable(upper: string, at: LintContext['at']): void {
  if (/\bDROP\s+COLUMN\b/.test(upper)) {
    at(
      'DS002',
      'error',
      'DROP COLUMN destroys data and breaks older binaries — keep a retiredColumns tombstone instead'
    );
  }
  if (/\bDROP\s+CONSTRAINT\b/.test(upper)) {
    at(
      'DS005',
      'error',
      'dropping a constraint can admit data older binaries assume is impossible'
    );
  }
  if (/\bADD\s+COLUMN\b/.test(upper)) lintAddColumn(upper, at);
  lintAddConstraint(upper, at);
  if (/\bALTER\s+COLUMN\b[^;]*\bTYPE\b/.test(upper)) {
    const widening = /\bTYPE\s+BIGINT\b/.test(upper);
    at(
      'DT005',
      widening ? 'warning' : 'error',
      widening
        ? 'ALTER COLUMN TYPE rewrites the table even for a widening to bigint'
        : 'ALTER COLUMN TYPE rewrites the table and can lose data — use a new column plus backfill instead'
    );
  }
  if (/\bSET\s+NOT\s+NULL\b/.test(upper)) {
    at(
      'BC003',
      'error',
      'SET NOT NULL fails when existing rows contain NULL and breaks older binaries that insert NULL'
    );
  }
}

function lintCreateIndex(upper: string, ctx: LintContext): void {
  const concurrent = /\bCONCURRENTLY\b/.test(upper);
  if (ctx.engine === 'sqlite' && concurrent) {
    ctx.at(
      'LK003',
      'error',
      'SQLite does not support CREATE INDEX CONCURRENTLY'
    );
    return;
  }
  if (ctx.engine !== 'postgres') return;
  if (concurrent) {
    if (ctx.transactional) {
      ctx.at(
        'LK002',
        'error',
        'CREATE INDEX CONCURRENTLY cannot run inside a transaction block — mark the file non-transactional'
      );
    }
    return;
  }
  ctx.at(
    'LK001',
    ctx.strictLocks ? 'error' : 'warning',
    'non-concurrent CREATE INDEX takes a lock that blocks writes on PostgreSQL'
  );
}

const KEYWORDS = new Set([
  'ADD',
  'ALTER',
  'AND',
  'AS',
  'BIGINT',
  'BOOLEAN',
  'BY',
  'CHARACTER',
  'CHECK',
  'COLLATE',
  'CONCURRENTLY',
  'CONSTRAINT',
  'CREATE',
  'CURRENT_TIMESTAMP',
  'DEFAULT',
  'DELETE',
  'DESC',
  'DISTINCT',
  'DROP',
  'ELSE',
  'END',
  'EXISTS',
  'EXTENSION',
  'FALSE',
  'FROM',
  'FUNCTION',
  'IF',
  'INDEX',
  'INSERT',
  'INTO',
  'INTEGER',
  'INT',
  'IS',
  'JOIN',
  'LIMIT',
  'NOT',
  'NULL',
  'ON',
  'OR',
  'ORDER',
  'PRIMARY',
  'REFERENCES',
  'RETURNING',
  'SELECT',
  'SET',
  'TEXT',
  'THEN',
  'TO',
  'TRUE',
  'TYPE',
  'UNIQUE',
  'UPDATE',
  'USING',
  'VALUES',
  'VARCHAR',
  'VIEW',
  'WHERE',
  'WHEN',
  'WITH',
  'CASCADE',
  'RESTRICT',
  'STRICT',
  'FOREIGN',
]);

const IDENTIFIER_PATTERNS: readonly RegExp[] = [
  /\b(?:CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?)([A-Za-z_][A-Za-z0-9_]*)/,
  /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)/,
  /\bALTER\s+TABLE\s+(?:ONLY\s+)?([A-Za-z_][A-Za-z0-9_]*)/,
  /\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)/,
  /\bADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)/,
];

function lintIdentifiers(statement: string, at: LintContext['at']): void {
  for (const pattern of IDENTIFIER_PATTERNS) {
    const name = pattern.exec(statement)?.[1];
    if (name === undefined || KEYWORDS.has(name.toUpperCase())) continue;
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      at('NM001', 'error', `identifier '${name}' is not snake_case`);
    }
  }
}

function lintDml(upper: string, at: LintContext['at']): void {
  if (/^UPDATE\b/.test(upper) && !/\bWHERE\b/.test(upper)) {
    at('BC005', 'warning', 'UPDATE without WHERE rewrites every row');
  }
  if (/^DELETE\b/.test(upper) && !/\bWHERE\b/.test(upper)) {
    at('BC005', 'error', 'DELETE without WHERE removes every row');
  }
}

function lintStatement(
  statement: string,
  upper: string,
  index: number,
  ctx: LintContext,
  push: Push
): void {
  ctx.at = (code, severity, message) =>
    push(code, severity, message, index, statement);
  if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE\s+SAVEPOINT)\b/.test(upper)) {
    ctx.at(
      'TX001',
      'error',
      'explicit transaction control is not allowed inside a migration file'
    );
    return;
  }
  if (/^DROP\s+TABLE\b/.test(upper)) {
    ctx.at('DS001', 'error', 'DROP TABLE destroys all data in the table');
  } else if (
    /^DROP\s+(INDEX|VIEW|CONSTRAINT|TYPE|SEQUENCE|FUNCTION|SCHEMA)\b/.test(
      upper
    )
  ) {
    ctx.at(
      'DS005',
      'error',
      'destructive DROP — retire via a tombstone instead of dropping live objects'
    );
  } else if (/^TRUNCATE\b/.test(upper)) {
    ctx.at('DS003', 'error', 'TRUNCATE destroys all rows');
  }
  if (/^ALTER\s+TABLE\b/.test(upper)) lintAlterTable(upper, ctx.at);
  if (/^CREATE\s+(UNIQUE\s+)?INDEX\b/.test(upper)) lintCreateIndex(upper, ctx);
  if (/^RENAME\b/.test(upper) || /\bRENAME\s+TO\b/.test(upper)) {
    ctx.at(
      'BC004',
      'error',
      'RENAME breaks older binaries that still use the old name — add the new name first, backfill, then retire the old one'
    );
  }
  lintDml(upper, ctx.at);
  lintIdentifiers(statement, ctx.at);
}

function lintPhaseCoherence(migration: Migration, push: Push): void {
  const phases = new Set(migration.statements.map(classifyStatement));
  if (phases.has('expand') && phases.has('contract')) {
    push(
      'PH001',
      'error',
      'migration mixes expand and contract statements — ship the expand phase first, then a separate contract migration'
    );
  }
  if (
    migration.directive.phase !== undefined &&
    migration.directive.phase !== migration.phase
  ) {
    push(
      'PH002',
      'error',
      `declared phase '${migration.directive.phase}' does not match computed phase '${migration.phase}'`
    );
  }
}

export function lintMigration(
  migration: Migration,
  options: LintOptions
): readonly LintDiagnostic[] {
  const diagnostics: LintDiagnostic[] = [];
  const push: Push = (code, severity, message, statementIndex, statement) => {
    if (migration.directive.nolint.includes(code)) return;
    diagnostics.push({
      code,
      severity,
      message,
      migration: migration.filename,
      ...(statementIndex !== undefined ? { statementIndex } : {}),
      ...(statement !== undefined ? { statement } : {}),
    });
  };
  if (migration.statements.length === 0) {
    push('EM001', 'error', 'migration contains no statements');
    return diagnostics;
  }
  const baseCtx: Omit<LintContext, 'at'> = {
    engine: options.engine,
    strictLocks: options.strictLocks ?? false,
    transactional: migration.directive.transactional,
  };
  for (const [index, raw] of migration.statements.entries()) {
    const statement = stripSqlComments(raw);
    lintStatement(
      statement,
      statement.toUpperCase(),
      index,
      { ...baseCtx, at: () => undefined },
      push
    );
  }
  lintPhaseCoherence(migration, push);
  return diagnostics;
}
