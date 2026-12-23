// @io-wall-ok filesystem

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Glob } from 'bun';
import { changedFiles } from './compare';
import type {
  Coverage,
  Feedback,
  Manifest,
  Scenario,
  Step,
  Version,
} from './contracts';
import { affects } from './impact';
import { limitations } from './limitations';
import { checkpoints } from './observations';

const root = resolve(import.meta.dir, '../../..');
function readSource(path: string) {
  return readFileSync(resolve(root, path), 'utf8');
}

function changedSince(run: Manifest, v: Version) {
  return changedFiles(run.version, v).filter((p) => affects(run.scenario, p));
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
function routesToReview(specs: Scenario[]) {
  const rows: Coverage[] = [];
  const routes = new Set<string>();
  for (const path of new Glob(
    'libs/*-client-ts/src/{sub-client,spaces-client-factory,route-table}.ts{,x}'
  ).scanSync(root)) {
    const code = readSource(path);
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
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function specificationOwners() {
  const owners = new Map<string, string>();
  for (const path of new Glob('{apps,libs,pkgs}/*/package.json').scanSync(
    root
  )) {
    const pkg: unknown = JSON.parse(readSource(path));
    if (!isRecord(pkg)) continue;
    const domains = pkg['specDomains'];
    const scripts = pkg['scripts'];
    const name = pkg['name'];
    if (
      !Array.isArray(domains) ||
      !isRecord(scripts) ||
      !scripts['test:spec'] ||
      typeof name !== 'string'
    )
      continue;
    for (const domain of domains) {
      if (typeof domain === 'string') owners.set(domain, name);
    }
  }
  return owners;
}
function specificationStatus(kind: Coverage['gapKind']): Coverage['status'] {
  return kind === 'deployment' || kind === 'security' || kind === 'service'
    ? 'unsupported'
    : 'missing';
}
function specifications(specs: Scenario[]) {
  const owners = specificationOwners();
  const rows: Coverage[] = [];
  for (const path of [...new Glob('specs/*/*.feature').scanSync(root)].sort()) {
    const domain = path.split('/')[1] ?? '';
    if (
      [
        'db-indexes',
        'sync-engine',
        'synthetic-population',
        'developer-tools',
        'observatory',
        'room',
      ].includes(domain)
    )
      continue;
    const file = path.slice(6, -8);
    const related = specs
      .filter((s) => s.sources.includes(file))
      .map((s) => s.id);
    rows.push(specificationRow(path, domain, owners.get(domain), related));
  }
  return rows;
}
function specificationRow(
  path: string,
  domain: string,
  owner: string | undefined,
  related: string[]
): Coverage {
  const file = path.slice(6, -8);
  const target = checkpoints[file];
  const gapInfo = limitations[file];
  const cases = [
    ...readSource(path).matchAll(/^\s*Scenario(?: Outline)?:\s*(.+)$/gm),
  ];
  const reason = related.length
    ? `${
        'Related footage (' + related.join(', ') + '). Audit each of the '
      }${cases.length}` + ' cases independently.'
    : (gapInfo?.reason ??
      `No mapped journey for ${cases.length}` + ' specification cases');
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
export function discover(specs: Scenario[]) {
  const rows = [...routesToReview(specs), ...specifications(specs)];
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
  specs: Scenario[],
  runs: Manifest[],
  v: Version,
  notes: Feedback[] = []
): Coverage[] {
  const items = specs.map((s): Coverage => {
    const m = runs.find((r) => r.scenario.id === s.id);
    const changed = m ? changedSince(m, v) : [];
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
  const inventory = discover(specs);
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
    : `${m.timeline.length} verified steps`;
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
  checks: readonly Pick<Step['checks'][number], 'passed'>[];
  shots: readonly unknown[];
};
export function stepEvidence(
  status: Coverage['status'] | undefined,
  step: StepProof | undefined
): NonNullable<Coverage['focus']>['evidence'] {
  if (status === 'failed') return 'failed';
  if (status !== 'verified' && status !== 'stale') return 'pending';
  if (!step?.shots.length || !step.checks.length) return 'unavailable';
  if (!step.passed || step.checks.some((check) => !check.passed))
    return 'failed';
  return status;
}
