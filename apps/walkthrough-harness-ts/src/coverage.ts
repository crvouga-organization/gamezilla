// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import type {
  Coverage,
  Feedback,
  Manifest,
  Scenario,
  Version,
} from '@pkgs/experience-harness-ts/contracts';
import { affects } from '@pkgs/experience-harness-ts/impact';
import { Glob } from 'bun';
import { changedFiles } from './compare';
export function changedSince(run: Manifest, v: Version) {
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
  ).scanSync('.')) {
    const code = readFileSync(path, 'utf8');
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
function specifications(specs: Scenario[]) {
  const rows: Coverage[] = [];
  for (const path of [...new Glob('specs/*/*.feature').scanSync('.')].sort()) {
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
    const cases = [
      ...readFileSync(path, 'utf8').matchAll(
        /^\s*Scenario(?: Outline)?:\s*(.+)$/gm
      ),
    ];
    const related = specs
      .filter((s) => s.sources.includes(file))
      .map((s) => s.id);
    rows.push({
      ...gap(
        [path, domain, file.split('/').at(-1) ?? file],
        related.length ? 'discovered' : 'missing',
        related.length
          ? 'Related footage (' +
              related.join(', ') +
              '). Audit each of the ' +
              cases.length +
              ' cases independently.'
          : 'No mapped journey for ' + cases.length + ' specification cases'
      ),
      cases: cases.map((c) => c[1] ?? ''),
      related,
    });
  }
  return rows;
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
  return [...items, ...discover(specs)];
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
