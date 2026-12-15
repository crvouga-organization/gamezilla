// @io-wall-ok process

import { DESIGN_SYSTEM_PACKAGES } from './design-vocabulary';
import { listFiles, readSources } from './lint-package-inputs';
import {
  applicationSource,
  fixtureSource,
  forbiddenFixtureAccess,
  inspectSemanticSource,
  isViolation,
  semanticFindings,
  sourcePackage,
  toolScript,
  UI_ASSET,
} from './semantic-boundary';
import { domainRenderer } from './semantic-composition';

type Scope = 'production' | 'fixtures' | 'examples' | 'support';

function selected(path: string, scope: Scope) {
  if (scope === 'fixtures') return fixtureSource(path);
  if (scope === 'production')
    return applicationSource(path) || domainRenderer(path) || toolScript(path);
  const pkg = path.split('/').slice(0, 2).join('/');
  if (
    DESIGN_SYSTEM_PACKAGES.has(pkg) ||
    (scope === 'support' && applicationSource(path)) ||
    !(/\.[cm]?[jt]sx?$/.test(path) || UI_ASSET.test(path))
  )
    return false;
  const example =
    /\.(?:stories|example)\.[cm]?[jt]sx?$/.test(path) ||
    path.includes('/storybook/');
  return example === (scope === 'examples');
}

export function semanticAudit(scope: Scope = 'production', inventory = false) {
  const paths = listFiles([]);
  if (!paths) throw new Error('Cannot enumerate workspace source');
  const files = paths.filter((path) => selected(path, scope)).sort();
  const observations = readSources('.', files).flatMap(
    scope === 'production' ? semanticFindings : inspectSemanticSource
  );
  const issues = observations.filter(
    scope === 'fixtures' ? forbiddenFixtureAccess : isViolation
  );
  const findings = inventory ? observations : issues;
  const counts: Record<string, number> = {};
  for (const finding of findings)
    counts[finding.kind] = (counts[finding.kind] ?? 0) + 1;
  return {
    scope,
    packages: new Set(files.map(sourcePackage).filter(Boolean)).size,
    files: files.length,
    violations: issues.length,
    observations: observations.length,
    affected: new Set(findings.map((f) => f.path)).size,
    total: findings.length,
    counts,
    findings,
  };
}

if (import.meta.main) {
  const result = semanticAudit(
    process.argv.includes('--fixtures')
      ? 'fixtures'
      : process.argv.includes('--examples')
        ? 'examples'
        : process.argv.includes('--support')
          ? 'support'
          : 'production',
    process.argv.includes('--inventory')
  );
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (result.violations !== 0) process.exitCode = 1;
}
