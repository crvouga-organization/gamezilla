// @io-wall-ok process
import { listFiles, readSources } from './lint-package-inputs';
import { applicationSource, semanticFindings } from './semantic-boundary';

export function semanticAudit() {
  const paths = listFiles(['--', 'apps', 'libs', 'pkgs']);
  if (!paths) throw new Error('Cannot enumerate workspace source');
  const files = paths.filter(applicationSource).sort();
  const findings = readSources('.', files).flatMap(semanticFindings);
  const counts: Record<string, number> = {};
  for (const finding of findings)
    counts[finding.kind] = (counts[finding.kind] ?? 0) + 1;
  return {
    files: files.length,
    affected: new Set(findings.map((f) => f.path)).size,
    total: findings.length,
    counts,
    findings,
  };
}

if (import.meta.main) {
  const result = semanticAudit();
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (result.total !== 0) process.exitCode = 1;
}
