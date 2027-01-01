import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { specKeyPath } from '@platform/conformance-server/spec-locations';
import { coverage as row } from '@product/experience-harness/contracts';
import { stepEvidence } from '@product/experience-harness/coverage';
import { limitations } from '@product/experience-harness/limitations';
import { checkpoints } from '@product/experience-harness/observations';
import { localBillingClient } from '@product/test-world-harness/stack-billing';
import { plans } from '../../scripts/walkthroughs/plans';
import { productPath } from '../../scripts/walkthroughs/repository';
import { discover, select } from '../../scripts/walkthroughs/spec-coverage';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');
const featurePath = (file: string) => specKeyPath(REPO_ROOT, `${file}.feature`);
const specifications = discover(plans.map((p) => p.spec)).filter(
  (r) => r.cases
);
test('every product specification has a test owner and a journey or an explicit limitation', () => {
  for (const item of specifications) {
    expect(row.safeParse(item).success, item.id).toBe(true);
    expect(item.owner, item.id).toBeTruthy();
    if (item.related?.length) {
      expect(item.status).toBe('discovered');
      expect(item.gapKind).toBeUndefined();
    } else {
      expect(item.gapKind, item.id).toBeTruthy();
      expect(item.reason.length).toBeGreaterThan(32);
      expect(['missing', 'unsupported']).toContain(item.status);
    }
  }
});
test('focused coverage names real files, existing journeys, and reviewable observations', () => {
  for (const [file, focus] of Object.entries(checkpoints)) {
    const item = specifications.find((r) => r.source === featurePath(file));
    expect(item?.focus, file).toEqual(focus);
    expect(item?.related).toContain(focus.scenario);
    expect(focus.step.length).toBeGreaterThan(0);
    expect(focus.scope.length).toBeGreaterThan(10);
  }
});
test('a limitation cannot conceal a recording or point at an obsolete file', () => {
  for (const [file, entry] of Object.entries(limitations)) {
    const item = specifications.find((r) => r.id === featurePath(file));
    expect(item?.related, file).toEqual([]);
    expect(item?.gapKind, file).toBe(entry.kind);
  }
});

test('personal history follows the result of the two hosts’ match', () => {
  const history = specifications.find(
    (item) => item.source === 'product/app-shell/specs/personal-history.feature'
  );
  expect(history?.focus).toMatchObject({
    scenario: 'connect',
    step: 'find-win',
  });
  const screen = plans.find((plan) => plan.spec.id === 'connect');
  expect(screen?.spec.routes).toContain('/profile');
  expect(screen?.spec.routes).toContain('/profile/games');
});

test('watcher recovery and local review have distinct checkpoints across two spaces', () => {
  for (const [file, step] of [
    ['matched-game-watchers', 'caught-up'],
    ['matched-game-review', 'review'],
  ] as const) {
    const source = 'product/play/specs/' + file + '.feature';
    const row = specifications.find((r) => r.source === source);
    expect(row?.focus).toMatchObject({ scenario: 'watchers', step });
    expect(row?.related).toContain('watchers');
  }
});

test('only product changes invalidate product recordings', () => {
  expect(
    productPath(
      'product/developer-tools/test-world-harness/src/stack-billing.ts'
    )
  ).toBe(false);
  expect(
    productPath(
      'product/billing/billing-harness/src/billing-provider-driver.ts'
    )
  ).toBe(false);
  expect(
    productPath('apps/developer-console/scripts/walkthroughs/signals.ts')
  ).toBe(false);
  expect(
    productPath('product/billing/billing-client/src/billing-screen.tsx')
  ).toBe(true);
  expect(productPath('apps/stack/src/entry.ts')).toBe(true);
});
test('subscription controls only accept a bare isolated simulator origin', () => {
  for (const value of [
    'https://example.org',
    'http://127.0.0.1',
    'http://localhost:1234',
    'http://127.0.0.1:1234/path',
    'http://127.0.0.1:1234?config=test',
  ]) {
    expect(() => localBillingClient(value)).toThrow(
      'isolated billing simulator'
    );
  }
});

test('a step needs a current recording, screenshots and passing checks', () => {
  const step = { passed: true, checks: [{ passed: true }], shots: ['A.jpg'] };
  expect(stepEvidence('verified', step)).toBe('verified');
  expect(stepEvidence('stale', step)).toBe('stale');
  expect(stepEvidence('failed', step)).toBe('failed');
  expect(stepEvidence('implemented', step)).toBe('pending');
  expect(stepEvidence('verified', undefined)).toBe('unavailable');
  expect(stepEvidence('verified', { ...step, checks: [] })).toBe('unavailable');
  expect(stepEvidence('verified', { ...step, shots: [] })).toBe('unavailable');
  expect(stepEvidence('verified', { ...step, passed: false })).toBe('failed');
  expect(
    stepEvidence('verified', { ...step, checks: [{ passed: false }] })
  ).toBe('failed');
});

test('selecting specification paths resolves all linked plans once and rejects gaps', () => {
  const specs = plans.map((p) => p.spec);
  const target = 'product/games/chess/specs/board-premoves.feature';
  expect(
    select(specs, 'run', [target, './' + target, 'no-premove'], []).map(
      (s) => s.id
    )
  ).toEqual(['no-premove']);
  expect(() =>
    select(specs, 'run', ['product/app-shell/specs/data-copies.feature'], [])
  ).toThrow('backup inventory');
  expect(() =>
    select(specs, 'run', ['product/games/chess/specs/not-a-spec.feature'], [])
  ).toThrow('No mapped');
  for (const row of specifications) {
    if (!row.related?.length) continue;
    expect(
      select(specs, 'run', [row.source], []).map((s) => s.id),
      row.id
    ).toEqual(row.related);
  }
});

test('the remaining product files select their exact recording and checkpoint', () => {
  for (const [file, id, step] of [
    ['friends/first-play', 'first-play', 'introduction'],
    ['friends/report-player', 'report-player', 'blocked'],
    ['matchmaking/changing-ranges', 'change-range', 'held'],
    ['billing/unreachable-payment-provider', 'provider-outage', 'day-8'],
    ['play/shared-victories', 'shared-hearts', 'result'],
    ['play/tournament-history', 'tournament', 'replay'],
  ] as const) {
    const source = featurePath(file);
    expect(
      select(
        plans.map((p) => p.spec),
        'run',
        [source],
        []
      ).map((p) => p.id)
    ).toEqual([id]);
    expect(
      specifications.find((r) => r.source === source)?.focus
    ).toMatchObject({ scenario: id, step });
  }
});
