import { parseDirectives } from './directives';
import { formatMigrationFilename, parseMigrationFilename } from './filename';
import { migrationHash } from './hash';
import { classifyStatements } from './phases';
import { splitSqlStatements } from './statements';
import type { Migration, MigrationDirective, MigrationEngine } from './types';

export type CreateMigrationArgs = {
  readonly version: string;
  readonly name: string;
  readonly engine: MigrationEngine;
  readonly statements: readonly string[];
  readonly directive?: Partial<MigrationDirective>;
};

function directiveHeaderLines(
  directive: Partial<MigrationDirective> | undefined
): readonly string[] {
  if (directive === undefined) return [];
  const lines: string[] = [];
  if (directive.transactional === false)
    lines.push('-- db-migrations:transactional false');
  if (directive.phase !== undefined)
    lines.push(`-- db-migrations:phase ${directive.phase}`);
  if (directive.nolint !== undefined && directive.nolint.length > 0) {
    lines.push(`-- db-migrations:nolint ${directive.nolint.join(',')}`);
  }
  if (directive.description !== undefined) {
    lines.push(`-- db-migrations:description ${directive.description}`);
  }
  return lines;
}

export function createMigration(args: CreateMigrationArgs): Migration {
  const filename = formatMigrationFilename(args.version, args.name);
  const header = directiveHeaderLines(args.directive);
  const body = `${args.statements.join(';\n')};\n`;
  return loadMigration(
    filename,
    header.length > 0 ? `${header.join('\n')}\n\n${body}` : body
  );
}

export function loadMigration(filename: string, contents: string): Migration {
  const { version, name } = parseMigrationFilename(filename);
  const statements = splitSqlStatements(contents);
  return {
    filename,
    version,
    name,
    contents,
    hash: migrationHash(contents),
    statements,
    directive: parseDirectives(contents),
    phase: classifyStatements(statements),
  };
}

export function sortMigrations(
  migrations: readonly Migration[]
): readonly Migration[] {
  return [...migrations].sort((a, b) =>
    a.version < b.version ? -1 : a.version > b.version ? 1 : 0
  );
}

export function assertUniqueVersions(migrations: readonly Migration[]): void {
  const seen = new Set<string>();
  for (const migration of migrations) {
    if (seen.has(migration.version)) {
      throw new Error(
        `db-migrations: duplicate migration version ${migration.version} (${migration.filename})`
      );
    }
    seen.add(migration.version);
  }
}
