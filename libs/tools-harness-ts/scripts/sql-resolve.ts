import { loadModule } from './sql-resolve-load';
import { createSession } from './sql-resolve-session';
import type {
  DiscoverInput,
  SqlIssue,
  SqlStatement,
} from './sql-resolve-types';
import { walkSource } from './sql-resolve-walk';

export type { DiscoverInput, SqlIssue, SqlStatement };

export function discoverSql(input: DiscoverInput): {
  readonly statements: readonly SqlStatement[];
  readonly issues: readonly SqlIssue[];
} {
  const session = createSession(input);
  for (const source of input.sources) loadModule(session, source.path);
  for (const source of input.sources) walkSource(session, source.path);
  return { statements: session.statements, issues: session.issues };
}
