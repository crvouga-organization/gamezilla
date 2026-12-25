import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import { parseFeature } from '@platform/gherkin-shared/parse';
import {
  bindingIssues,
  checkObjectiveSpec,
} from '@platform/openslo-shared/check';
import { parseOpenSlo } from '@platform/openslo-shared/parse';
import {
  objectiveSpecStem,
  objectivesBinding,
} from '@platform/openslo-shared/registry';
import { slashPath } from '@platform/os-shared/slash-path';
import { monitoredGames } from '@product/app-shell-harness/matchmaking-health';
import {
  checkOfFeature,
  MATCHMAKING_CHECKS,
} from '@product/infra-observability-server/synthetic-checks';
import { REPO_ROOT, readPackageJson } from '../tests/health/health-fixtures';
import { runHostLimitTests } from '../tests/health/health-host-limits-suite';
import { runHealthRunTests } from '../tests/health/health-runs-suite';
import { runHealthSelectionTests } from '../tests/health/health-selection-suite';
import { laneRuns, runLanes } from './health';
import { HOST_LIMITS } from './health-hosts';
import { allSpecs, parseCli, scopedSpecs, selectSpecs } from './health-scope';
import type { StackManifest } from './manifest';
import { RELEASE_ENVIRONMENT, releaseSpecs } from './release-selection';

runHealthRunTests();
runHealthSelectionTests();
runHostLimitTests();

// regression: release-smoke-requires-production
test('the configured pre-deploy smoke selects features the isolated stack can run', () => {
  const manifest = readPackageJson(join(REPO_ROOT, 'apps/stack/package.json'));
  const cli = parseCli(
    present(
      manifest.scripts['test:release-journeys:critical'],
      'the release-journeys critical script'
    ).split(' ')
  );
  expect(cli.specPaths.length).toBeGreaterThan(0);
  expect(selectSpecs({ all: releaseSpecs(), cli }).ok).toBe(true);
  expect(
    selectSpecs({
      all: releaseSpecs(),
      cli: parseCli(['product/journeys/specs/critical-journeys.feature']),
    }).ok
  ).toBe(false);
});

// regression: deploy-missing-multiplayer-release-journeys
// regression: deploy-health-escaped-pull-request
test('the release bundle checks every health journey the localhost stack can run', () => {
  const paths = releaseSpecs().map((path) =>
    slashPath(relative(REPO_ROOT, path))
  );
  expect(paths).toContain(
    'product/app-shell/specs/reopen-sokoban-position.feature'
  );
  expect(paths).toContain(
    'product/journeys/specs/chess-puzzle-history.feature'
  );
  expect(paths).toContain('product/journeys/specs/connect-four-game.feature');
  expect(paths).toContain('product/journeys/specs/multiplayer-game.feature');
  expect(paths).toContain('product/journeys/specs/game-session.feature');
  expect(paths).toContain('product/journeys/specs/join-and-offline.feature');
  expect(paths).toContain(
    'product/games/connect-four/specs/connect-four-health.feature'
  );
  expect(paths).toContain('product/journeys/specs/battleship-game.feature');
  expect(paths).toContain(
    'product/games/battleship/specs/battleship-health.feature'
  );
});

test('a health spec stays out of the release bundle only for something the localhost stack lacks', () => {
  const left = allSpecs()
    .filter((path) => path.endsWith('.feature'))
    .filter((path) => !releaseSpecs().includes(path));
  expect(left.length).toBeGreaterThan(0);
  for (const path of left) {
    const uri = slashPath(relative(REPO_ROOT, path));
    const limit = HOST_LIMITS.find(
      (entry) => entry.feature === uri && entry.scenario === undefined
    );
    expect(
      limit,
      `${uri} is left out of the release bundle without a reason`
    ).toBeDefined();
    expect(RELEASE_ENVIRONMENT[limit?.needs ?? 'deployment']).toBe(false);
    expect(limit?.why.length).toBeGreaterThan(0);
  }
});

// regression: live-connect-four-journey-unbound
test('the live entry binds the literal Connect Four journey steps', () => {
  const result = spawnSync(
    process.execPath,
    [
      '-e',
      `
    await import('./tests/steps/live-index.ts');
    const { matchStep } = await import('@platform/gherkin-shared/registry');
    for (const text of [
      'Alice and Bob play Connect Four from fresh devices',
      'Alice and Bob see the same completed Connect Four game'
    ]) {
      if (matchStep(text).kind !== 'match') throw new Error('unbound: ' + text);
    }
  `,
    ],
    { cwd: resolve(import.meta.dir, '..'), encoding: 'utf8' }
  );
  expect(result.status, result.stdout + result.stderr).toBe(0);
});

const matchmakingPaths = monitoredGames.map(
  ({ rules }) => 'product/journeys/specs/matchmaking-' + rules.id + '.feature'
);

test('every matchmaking game has its own five-second browser check in Health and Release', () => {
  expect(matchmakingPaths.length).toBeGreaterThan(0);
  expect(matchmakingPaths.map(checkOfFeature).sort()).toEqual(
    [...MATCHMAKING_CHECKS].sort()
  );
  for (const paths of [
    releaseSpecs(),
    allSpecs(),
    scopedSpecs(parseCli(['--synthetic'])),
    scopedSpecs(parseCli(['--release'])),
  ]) {
    const selected = paths
      .map((path) => slashPath(relative(REPO_ROOT, path)))
      .filter((path) => path.startsWith('product/journeys/specs/matchmaking-'));
    expect(selected.sort()).toEqual([...matchmakingPaths].sort());
  }
  for (const { rules } of monitoredGames) {
    const path = 'product/journeys/specs/matchmaking-' + rules.id + '.feature';
    const feature = parseFeature(
      readFileSync(join(REPO_ROOT, path), 'utf8'),
      path
    );
    expect(
      feature.scenarios.map((s) => s.steps.map((step) => step.text))
    ).toEqual([
      [
        'the last monitor searches for a ' + rules.id + ' match',
        'every monitor sees the same ongoing match with a distinct side within 5 seconds',
      ],
    ]);
  }
});

function assertJourneyBindings(entry: 'live' | 'release'): void {
  const dir = mkdtempSync(join(tmpdir(), 'release-step-registration-'));
  const manifest = join(dir, 'manifest.json');
  writeFileSync(
    manifest,
    JSON.stringify({
      webOrigin: 'https://web.example.invalid',
      apiOrigin: 'https://api.example.invalid',
      billingOrigin: 'https://billing.example.invalid',
      idpOrigins: {
        google: 'https://google.example.invalid',
        apple: 'https://apple.example.invalid',
      },
    } satisfies Pick<
      StackManifest,
      'webOrigin' | 'apiOrigin' | 'billingOrigin' | 'idpOrigins'
    >)
  );
  try {
    const steps = [
      ...matchmakingPaths,
      'product/journeys/specs/battleship-game.feature',
      'product/journeys/specs/quoridor-game.feature',
      'product/games/battleship/specs/battleship-health.feature',
      'product/games/quoridor/specs/quoridor-health.feature',
    ].flatMap((path) => {
      const feature = parseFeature(
        readFileSync(join(REPO_ROOT, path), 'utf8'),
        path
      );
      const texts = feature.scenarios.flatMap((scenario) =>
        scenario.steps.map((step) => step.text)
      );
      expect(texts.length, path).toBeGreaterThan(0);
      return texts;
    });
    const result = spawnSync(
      process.execPath,
      [
        '-e',
        `
  await import('./tests/steps/${entry}-index.ts');
  if (typeof document !== 'undefined') throw new Error('local DOM harness loaded');
  const { matchStep } = await import('@platform/gherkin-shared/registry');
  const missing = process.argv.slice(1).filter((text) => matchStep(text).kind !== 'match');
  if (missing.length > 0) throw new Error('unbound: ' + missing.join('\\n'));
`,
        ...steps,
      ],
      {
        cwd: resolve(import.meta.dir, '..'),
        encoding: 'utf8',
        env: { ...process.env, LOCALHOST_STACK_MANIFEST: manifest },
      }
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
}

// regression: quoridor-health-binding-spec-drift
// regression: live-quoridor-journey-unbound
test('the live entry binds the Battleship and Quoridor journey and health steps', () => {
  assertJourneyBindings('live');
});

// regression: release-step-manifest-missing-idp
test('the release entry binds the Battleship and Quoridor journey and health steps', () => {
  assertJourneyBindings('release');
});

// regression: health-ui-step-loader-order
test('live health avoids local UI steps while local specs preload the macro loader', () => {
  const local = readFileSync(
    join(import.meta.dir, '../tests/steps/index.ts'),
    'utf8'
  );
  const developer = readFileSync(
    join(import.meta.dir, '../tests/steps/developer-world.ts'),
    'utf8'
  );
  const live = readFileSync(
    join(import.meta.dir, '../tests/steps/live-index.ts'),
    'utf8'
  );
  const preloadIndex = developer.indexOf(
    "import '@platform/bun-test-solid-client/preload'"
  );
  expect(preloadIndex).toBeGreaterThan(-1);
  expect(preloadIndex).toBeLessThan(
    developer.indexOf('import { useHarnessWorld }')
  );
  expect(local).toContain("import './live-index'");
  expect(live).toContain('useLiveWorld()');
  expect(live).not.toContain('@platform/bun-test-solid-client/preload');
  expect(live).not.toContain('@product/test-world-harness/');
});

describe('the browser-free lane runs beside the journeys', () => {
  test('a browser-free scenario that reaches for a device fails by name', async () => {
    const { browserFreeJourney } = await import('../tests/steps/live-world');
    expect(() => browserFreeJourney().open).toThrow('BROWSER_FREE_FEATURES');
  });
});

async function recordsAFinishedLaneBesideAHungOne(): Promise<void> {
  const recorded: (readonly string[])[] = [];
  const first = Promise.withResolvers<void>();
  void runLanes({
    runs: laneRuns(
      { browser: ['journeys'], browserFree: ['killed', 'copies'] },
      { browser: ['J'], browserFree: ['stopped', 'data-copies'] }
    ),
    run: ({ stubs }) => {
      if (stubs[0] === 'journeys') return new Promise<number>(() => undefined);
      return Promise.resolve(stubs[0] === 'killed' ? null : 0);
    },
    finished: async (features) => {
      recorded.push(features);
      first.resolve();
    },
  });
  await first.promise;
  expect(recorded).toEqual([['data-copies']]);
}

describe('a health run the deadline cuts short', () => {
  // regression: health-deadline-discards-finished-check-results
  test(
    'has already recorded the checks that finished, and none that were stopped',
    recordsAFinishedLaneBesideAHungOne
  );
});

describe('the live objectives', () => {
  const objectives = () =>
    allSpecs().filter((path) => path.endsWith('.openslo.yaml'));

  test('each has a binding that measures exactly its indicators', async () => {
    await import('./../tests/openslo/index');
    expect(objectives().length).toBeGreaterThanOrEqual(3);
    for (const path of objectives()) {
      const parsed = parseOpenSlo(readFileSync(path, 'utf8'));
      if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
      expect(
        bindingIssues(parsed.doc, objectivesBinding(objectiveSpecStem(path)))
      ).toEqual([]);
    }
  });

  test('a deployment whose metrics cannot be read fails every objective by name, never passes', async () => {
    await import('./../tests/openslo/index');
    const names = ['S3_BUCKET', 'S3_ENDPOINT'] as const;
    const kept = names.map((name) => [name, process.env[name]] as const);
    for (const name of names) delete process.env[name];
    try {
      for (const stem of ['request-success', 'request-speed']) {
        const path = join(
          REPO_ROOT,
          `product/app-shell/specs/${stem}.openslo.yaml`
        );
        const checked = await checkObjectiveSpec({
          text: readFileSync(path, 'utf8'),
          binding: objectivesBinding(stem),
        });
        expect(checked.issues).toEqual([]);
        expect(checked.results.length).toBeGreaterThan(0);
        for (const result of checked.results) {
          expect(result.evaluation.met).toBe(false);
          expect(result.evaluation.detail).toContain(
            'are not set. The service level objectives read metrics from the telemetry archive'
          );
        }
      }
    } finally {
      for (const [name, value] of kept) {
        if (value !== undefined) process.env[name] = value;
      }
    }
  });
});
// regression: deploy-health-stale-foundation-secrets
// regression: health-stale-spec-bridge-paths
// regression: game-session-journey-parameter-registration
// regression: health-solid-preload-after-imports
// regression: health-browser-conditions-break-s3
// regression: health-environment-name-not-forwarded
// regression: health-solid-preload-order
// regression: health-journeys-share-monitor-account
// regression: health-reopen-screens-unexpanded-lingui-macro
// regression: health-serial-lanes-over-budget
// regression: release-runs-full-multiplayer-games

test('production policy checks reject malformed settings and same-version plan drift', async () => {
  const { checkPlanPolicy } = await import('../tests/steps/check-plan-policy');
  const { DEFAULT_PERMISSION_POLICY: policy } = await import(
    '@product/permissions-shared/permission-policy'
  );
  const now = Date.parse('2026-12-19T23:59:59Z');
  checkPlanPolicy(JSON.stringify(policy), now);
  expect(() => checkPlanPolicy({ version: policy.version }, now)).toThrow();
  expect(() =>
    checkPlanPolicy(
      {
        ...policy,
        roles: { ...policy.roles, 'plan:free': policy.roles['plan:paid'] },
      },
      now
    )
  ).toThrow();
  expect(() => checkPlanPolicy({ ...policy, restrictions: {} }, now)).toThrow();
});

test('reward readiness checks each Google seller without requesting ads', async () => {
  const { checkRewardPlayer } = await import(
    '../tests/steps/check-reward-player'
  );
  const origins = {
    web: 'https://app.example.org',
    api: 'https://api.example.org',
    apex: 'https://example.org',
  };
  const unit = 'ca-app-pub-1234567890123456/1234567890';
  const check = (client: string) =>
    checkRewardPlayer(
      {
        fetch: async () =>
          new Response(
            'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0',
            { headers: { 'content-type': 'text/plain' } }
          ),
      },
      origins,
      [client, unit, unit]
    );
  await check('ca-pub-1234567890123456');
  await expect(check('ca-pub-1234567890123457')).rejects.toThrow();
});
