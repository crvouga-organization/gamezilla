// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { changedFiles } from './compare';
import type {
  Coverage,
  Feedback,
  Manifest,
  Scenario,
  SpecFeature,
  Step,
  Version,
} from './contracts';
import { affects } from './impact';
import { limitations } from './limitations';
import { checkpoints } from './observations';
import type { WalkthroughRepository } from './repository';

function readSource(root: string, path: string) {
  return readFileSync(resolve(root, path), 'utf8');
}

function changedSince(
  repository: WalkthroughRepository,
  run: Manifest,
  v: Version
) {
  return changedFiles(repository, run.version, v).filter((p) =>
    affects(repository, run.scenario, p)
  );
}
function gap(
  [source, feature, title]: [string, string, string],
  status: Coverage['status'],
  reason: string
): Coverage {
  return {
    schema: 1,
    id: source,
    title,
    feature,
    source,
    status,
    reason,
    changed: [],
  };
}
function routesToReview(repository: WalkthroughRepository, specs: Scenario[]) {
  const rows: Coverage[] = [];
  const routes = new Set<string>();
  for (const path of repository.routeSources()) {
    const code = readSource(repository.root, path);
    for (const [, route] of code.matchAll(/\bpath:\s*['"](\/[^'"]*)['"]/g))
      if (route) routes.add(route);
  }
  for (const route of [...routes].sort()) {
    const related = specs
      .filter((s) => s.routes.includes(route))
      .map((s) => s.id);
    const status = related.length
      ? 'discovered'
      : route.startsWith('/client/')
        ? 'unsupported'
        : 'missing';
    rows.push({
      ...gap(
        [route, 'navigation', route],
        status,
        related.length
          ? 'Mapped journey · ' + related.join(', ')
          : 'No dedicated route checkpoint in the registry'
      ),
      related,
    });
  }
  return rows;
}
function specificationStatus(kind: Coverage['gapKind']): Coverage['status'] {
  return kind === 'deployment' || kind === 'security' || kind === 'service'
    ? 'unsupported'
    : 'missing';
}
const UNREVIEWED_CONTEXTS: ReadonlySet<string> = new Set([
  'db',
  'sync-engine',
  'developer-tools',
  'observatory',
  'room',
]);
function specifications(
  root: string,
  specs: Scenario[],
  features: readonly SpecFeature[]
) {
  return features
    .filter(({ context }) => !UNREVIEWED_CONTEXTS.has(context))
    .map((feature) =>
      specificationRow(
        root,
        feature,
        specs.filter((s) => s.sources.includes(feature.key)).map((s) => s.id)
      )
    );
}
function specificationRow(
  root: string,
  { context: domain, key: file, owner, path }: SpecFeature,
  related: string[]
): Coverage {
  const target = checkpoints[file];
  const gapInfo = limitations[file];
  const cases = [
    ...readSource(root, path).matchAll(/^\s*Scenario(?: Outline)?:\s*(.+)$/gm),
  ];
  const reason = related.length
    ? 'Related footage (' +
      related.join(', ') +
      '). Audit each of the ' +
      cases.length +
      ' cases independently.'
    : (gapInfo?.reason ??
      'No mapped journey for ' + cases.length + ' specification cases');
  return {
    ...gap(
      [path, domain, file.slice(domain.length + 1)],
      related.length ? 'discovered' : specificationStatus(gapInfo?.kind),
      reason
    ),
    ...(owner ? { owner } : {}),
    ...(!related.length && gapInfo ? { gapKind: gapInfo.kind } : {}),
    ...(target && related.includes(target.scenario) ? { focus: target } : {}),
    cases: cases.map((c) => c[1] ?? ''),
    related,
  };
}
export function discover(
  repository: WalkthroughRepository,
  specs: Scenario[],
  features: readonly SpecFeature[]
) {
  const rows = [
    ...routesToReview(repository, specs),
    ...specifications(repository.root, specs, features),
  ];
  for (const [id, why] of Object.entries({
    'party-queue': 'Only hosts seek. Guests in a space watch the match.',
    'match-prompt':
      'Compatible players go directly to their game. No pre-game accept or decline prompt.',
    'host-migration':
      'Leaving as host stops the space. A dropped connection retains ownership.',
  }))
    rows.push(gap([id, 'rules', id], 'unsupported', why));
  return rows;
}
export function coverage(
  repository: WalkthroughRepository,
  specs: Scenario[],
  runs: Manifest[],
  {
    version,
    notes = [],
    features,
  }: { version: Version; notes?: Feedback[]; features: readonly SpecFeature[] }
): Coverage[] {
  const items = specs.map((s): Coverage => {
    const m = runs.find((r) => r.scenario.id === s.id);
    const changed = m ? changedSince(repository, m, version) : [];
    const status = statusFor(m, changed);
    return {
      schema: 1,
      id: s.id,
      title: s.title,
      ...(m ? { run: m.run, review: reviewOf(m, notes) } : {}),
      source: s.sources.join(', '),
      feature: s.features.join(' · '),
      status,
      changed,
      reason: reasonFor(m, changed),
    };
  });
  const inventory = discover(repository, specs, features);
  for (const row of inventory) {
    const target = row.focus;
    if (!target) continue;
    const status = items.find((item) => item.id === target.scenario)?.status;
    const run = runs.find((m) => m.scenario.id === target.scenario);
    const step = run?.timeline.find((s) => s.id === target.step);
    row.focus = { ...target, evidence: stepEvidence(status, step) };
  }
  return [...items, ...inventory];
}
function reasonFor(m: Manifest | undefined, changed: string[]) {
  if (!m) return 'Awaiting capture';
  if (m.status === 'running') return 'Recording or interrupted';
  if (m.status === 'failed')
    return (
      m.diagnostics.find((d) => !['console', 'request'].includes(d.kind))
        ?.message ?? 'Incomplete recording'
    );
  return changed.length
    ? 'Potential impact since capture'
    : m.timeline.length + ' verified steps';
}
function statusFor(
  m: Manifest | undefined,
  changed: string[]
): Coverage['status'] {
  if (!m) return 'implemented';
  if (m.status === 'failed') return 'failed';
  if (m.status === 'running')
    return m.media.length ? 'recorded' : 'implemented';
  return changed.length ? 'stale' : 'verified';
}
function reviewOf(m: Manifest, notes: Feedback[]) {
  const decision = notes.findLast(
    (n) => n.run === m.run && n.status !== 'comment'
  );
  if (!decision || decision.status === 'comment') return 'unreviewed' as const;
  return decision.status;
}

type StepProof = {
  passed: boolean;
  checks: ReadonlyArray<Pick<Step['checks'][number], 'passed'>>;
  shots: readonly unknown[];
};
export function stepEvidence(
  status: Coverage['status'] | undefined,
  step: StepProof | undefined
): NonNullable<Coverage['focus']>['evidence'] {
  if (status === 'failed') return 'failed';
  if (status !== 'verified' && status !== 'stale') return 'pending';
  if (!step || !step.shots.length || !step.checks.length) return 'unavailable';
  if (!step.passed || step.checks.some((check) => !check.passed))
    return 'failed';
  return status;
}
