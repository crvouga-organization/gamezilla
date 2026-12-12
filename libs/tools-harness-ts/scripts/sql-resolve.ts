import type ts from 'typescript';
import { isFixtureSqlPath } from './sql-boundary';
import { standaloneStatements } from './sql-composed';
import { type Candidate, discoverModule, type Sink } from './sql-discover';
import { importIssues, lineOf, type SqlIssue } from './sql-discover-rules';
import { resolveValue } from './sql-eval';
import type { Host, Scope } from './sql-eval-base';
import { builtinOf } from './sql-eval-calls';
import { createLocalTables, type LocalTables } from './sql-local-tables';
import { type ModuleEvaluator, SqlModules } from './sql-modules';
import { createTypeOracle } from './sql-types';

export type { SqlIssue } from './sql-discover-rules';

export type SqlStatement = {
  readonly path: string;
  readonly line: number;
  readonly sql: string;
  readonly engine: boolean;
  readonly tables?: LocalTables;
};

export type DiscoverInput = {
  readonly sources: readonly {
    readonly path: string;
    readonly text: string;
  }[];
  readonly read: (path: string) => string | null;
  readonly engine: (path: string) => boolean;
};

type Found = Candidate & {
  readonly path: string;
  readonly env: Scope['env'];
};

export function discoverSql(input: DiscoverInput): {
  readonly statements: readonly SqlStatement[];
  readonly issues: readonly SqlIssue[];
} {
  const texts = new Map(input.sources.map((item) => [item.path, item.text]));
  const modules = new SqlModules({ texts, read: input.read });
  const host: Host = { modules, types: createTypeOracle(texts) };
  const scopeFor = (path: string, env: Scope['env']): Scope => ({
    host,
    env,
    loops: new Map(),
    engine: input.engine(path),
    path,
    frame: '',
    inlined: [],
  });
  const evaluate: ModuleEvaluator = (node, path, env) =>
    resolveValue(node, scopeFor(path, env));
  for (const source of input.sources) modules.load(source.path, evaluate);
  const found: Found[] = [];
  const issues: SqlIssue[] = [];
  for (const { path } of input.sources) {
    const facts = modules.facts(path);
    if (facts === null) continue;
    const scope = scopeFor(path, new Map(facts.env));
    const sink: Sink = { candidates: [], issues: [] };
    discoverModule(facts.source, scope, sink);
    issues.push(...sink.issues, ...importIssues(facts, scope));
    const own = sink.candidates.map((item) => ({
      ...item,
      path,
      env: scope.env,
    }));
    found.push(...own);
  }
  const localTables = createLocalTables(modules, [...texts.keys()]);
  const isSqlTag = (item: Found, tag: ts.Expression) =>
    builtinOf(tag, item.env) === 'sql';
  const statements = standaloneStatements(found, isSqlTag).map((item) => ({
    path: item.path,
    line: lineOf(item.node),
    sql: item.sql,
    engine: input.engine(item.path),
    ...(isFixtureSqlPath(item.path) ? { tables: localTables(item.path) } : {}),
  }));
  return { statements, issues };
}
