// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { specKeyPath } from '@platform/conformance-server/spec-locations';
import { slashPath } from '@platform/os-shared/slash-path';
import type { Environment } from './health-hosts';
import { hostSkips } from './health-hosts';
import { REPO_ROOT } from './health-paths';
import { allSpecs } from './health-scope';

export const RELEASE_ENVIRONMENT: Environment = {
  production: false,
  observability: false,
  deployment: false,
};

export function releaseSpecs(): readonly string[] {
  const disposable = [
    'app-shell/reopen-sokoban-position',
    'billing/open-provider-pages',
  ].map((name) => join(REPO_ROOT, specKeyPath(REPO_ROOT, `${name}.feature`)));
  return [...allSpecs(), ...disposable].filter((path) => {
    if (!path.endsWith('.feature')) return false;
    const uri = slashPath(relative(REPO_ROOT, path));
    return !hostSkips(RELEASE_ENVIRONMENT, uri).wholeFeature;
  });
}

export function parseReleasePart(
  argv: readonly string[]
): { readonly part: number; readonly parts: number } | null {
  const options = argv.filter(
    (arg) => arg === '--part' || arg.startsWith('--part=')
  );
  if (options.length === 0) return null;
  if (options.length > 1) throw new Error('Supply --part only once');
  const arg = options[0] ?? '';
  const match = /^--part=(\d+)\/(\d+)$/.exec(arg);
  if (!match) throw new Error('Expected --part=<index>/<count>');
  const part = Number(match[1]);
  const parts = Number(match[2]);
  if (!Number.isSafeInteger(parts) || parts < 1 || part >= parts)
    throw new Error(`${arg} is not a part of a split into ${parts}`);
  return { part, parts };
}

function scenarioCount(spec: string): number {
  return (readFileSync(spec, 'utf8').match(/^\s*Scenario/gm) ?? []).length;
}

export function splitReleaseSpecs(
  specs: readonly string[],
  parts: number,
  weigh: (spec: string) => number = scenarioCount
): string[][] {
  const shares = Array.from(
    { length: parts },
    (): { weight: number; specs: string[] } => ({ weight: 0, specs: [] })
  );
  const ordered = [...specs]
    .map((spec) => ({ spec, weight: Math.max(1, weigh(spec)) }))
    .sort(
      (a, b) =>
        b.weight - a.weight || (a.spec < b.spec ? -1 : a.spec > b.spec ? 1 : 0)
    );
  for (const { spec, weight } of ordered) {
    const lightest = shares.reduce((best, share) =>
      share.weight < best.weight ? share : best
    );
    lightest.specs.push(spec);
    lightest.weight += weight;
  }
  return shares.map((share) => share.specs.sort());
}
