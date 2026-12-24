import { analyzeDbc } from './dbc-analyze';
import { analyzePackageTypes } from './dbc-program';
import { type DbcFinding, dbcRule } from './dbc-rules';
import { REPO_ROOT } from './lint-package-inputs';
import { clean } from './lint-package-source-rules';

export type DbcSource = { readonly path: string; readonly text: string };

const DBC_SOURCE_FILE = /\.[cm]?[jt]sx?$/;

function isDbcSource(
  path: string,
  excludedPrefixes: readonly string[] = []
): boolean {
  return (
    DBC_SOURCE_FILE.test(path) &&
    !excludedPrefixes.some((prefix) => path.startsWith(prefix))
  );
}

function describe(path: string, finding: DbcFinding): string {
  const rule = dbcRule(finding.rule);
  return `${path}:${String(finding.line)}: ${finding.rule} ${finding.message} (${rule.remedy})`;
}

export function dbcViolations(options: {
  readonly sources: readonly DbcSource[];
  readonly excludedPrefixes?: readonly string[];
}): string[] {
  const issues: string[] = [];
  for (const source of options.sources) {
    if (!isDbcSource(source.path, options.excludedPrefixes)) continue;
    for (const finding of analyzeDbc(source.path, source.text)) {
      issues.push(describe(source.path, finding));
    }
  }
  return issues;
}

export function dbcOk(
  pkg: string,
  sources: readonly { readonly path: string; readonly text: string }[]
): boolean {
  return clean(
    pkg === '' ? '(root)' : pkg,
    'Design by Contract engineering standard — canonical assertions, preconditions, postconditions, and invariants (platform/build/workspace-cli-harness/scripts/dbc-rules.ts)',
    dbcViolations({
      sources: sources.map((source) => ({
        path: pkg === '' ? source.path : `${pkg}/${source.path}`,
        text: source.text,
      })),
    })
  );
}

export function dbcTypesOk(pkg: string): boolean {
  return clean(
    pkg,
    'Type-aware Design by Contract standard — exhaustive union handling and sound narrowing (platform/build/workspace-cli-harness/scripts/dbc-type-check.ts)',
    analyzePackageTypes(REPO_ROOT, pkg).map(({ path, finding }) =>
      describe(path, finding)
    )
  );
}

export function measureDbc(
  sources: readonly DbcSource[],
  excludedPrefixes: readonly string[] = []
): Readonly<Record<string, Readonly<Record<string, number>>>> {
  const counts: Record<string, Record<string, number>> = {};
  for (const source of sources) {
    if (!isDbcSource(source.path, excludedPrefixes)) continue;
    for (const finding of analyzeDbc(source.path, source.text)) {
      const bucket = counts[finding.rule] ?? {};
      bucket[source.path] = (bucket[source.path] ?? 0) + 1;
      counts[finding.rule] = bucket;
    }
  }
  return counts;
}
