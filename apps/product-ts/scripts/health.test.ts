import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { parseFeature } from '@pkgs/gherkin-shared-ts/parse';
import {
  bindingIssues,
  checkObjectiveSpec,
} from '@pkgs/openslo-shared-ts/check';
import { parseOpenSlo } from '@pkgs/openslo-shared-ts/parse';
import {
  objectiveSpecStem,
  objectivesBinding,
} from '@pkgs/openslo-shared-ts/registry';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import { REPO_ROOT, readPackageJson } from '../tests/health/health-fixtures';
import { runHostLimitTests } from '../tests/health/health-host-limits-suite';
import { runHealthRunTests } from '../tests/health/health-runs-suite';
import { runHealthSelectionTests } from '../tests/health/health-selection-suite';
import { laneRuns, runLanes } from './health';
import { HOST_LIMITS } from './health-hosts';
import { allSpecs, parseCli, selectSpecs } from './health-scope';
import type { StackManifest } from './manifest';
import { RELEASE_ENVIRONMENT, releaseSpecs } from './release-selection';

runHealthRunTests();
runHealthSelectionTests();
runHostLimitTests();

// regression: release-smoke-requires-production
test('the configured pre-deploy smoke selects features the isolated stack can run', () => {
  const manifest = readPackageJson(
    join(REPO_ROOT, 'apps/product-ts/package.json')
  );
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
      cli: parseCli(['specs/journeys/critical-journeys.feature']),
    }).ok
  ).toBe(false);
});

// regression: deploy-missing-multiplayer-release-journeys
// regression: deploy-health-escaped-pull-request
test('the release bundle checks every health journey the localhost stack can run', () => {
  const paths = releaseSpecs().map((path) =>
    slashPath(relative(REPO_ROOT, path))
  );
  expect(paths).toContain('specs/runtime/reopen-sokoban-position.feature');
  expect(paths).toContain('specs/journeys/chess-puzzle-history.feature');
  expect(paths).toContain('specs/journeys/connect-four-game.feature');
  expect(paths).toContain('specs/journeys/multiplayer-game.feature');
  expect(paths).toContain('specs/journeys/game-session.feature');
  expect(paths).toContain('specs/journeys/join-and-offline.feature');
  expect(paths).toContain('specs/connect-four/connect-four-health.feature');
  expect(paths).toContain('specs/journeys/battleship-game.feature');
  expect(paths).toContain('specs/battleship/battleship-health.feature');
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
    const { matchStep } = await import('@pkgs/gherkin-shared-ts/registry');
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
      'specs/journeys/battleship-game.feature',
      'specs/journeys/quoridor-game.feature',
      'specs/battleship/battleship-health.feature',
      'specs/quoridor/quoridor-health.feature',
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
  const { matchStep } = await import('@pkgs/gherkin-shared-ts/registry');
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
  expect(
    developer.indexOf("import '@pkgs/bun-test-solid-client-ts/preload'")
  ).toBeLessThan(developer.indexOf('import { openHarness }'));
  expect(local).toContain("import './live-index'");
  expect(live).toContain('useLiveWorld()');
  expect(live).not.toContain('@pkgs/bun-test-solid-client-ts/preload');
  expect(live).not.toContain('@libs/harness-ts/');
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
    const names = [
      'OBS_PROMETHEUS_URL',
      'OBS_PROMETHEUS_USER',
      'OBS_TEMPO_TOKEN',
    ] as const;
    const kept = names.map((name) => [name, process.env[name]] as const);
    for (const name of names) delete process.env[name];
    try {
      for (const stem of ['request-success', 'request-speed']) {
        const path = join(REPO_ROOT, `specs/runtime/${stem}.openslo.yaml`);
        const checked = await checkObjectiveSpec({
          text: readFileSync(path, 'utf8'),
          binding: objectivesBinding(stem),
        });
        expect(checked.issues).toEqual([]);
        expect(checked.results.length).toBeGreaterThan(0);
        for (const result of checked.results) {
          expect(result.evaluation.met).toBe(false);
          expect(result.evaluation.detail).toContain(
            'OBS_PROMETHEUS_URL, OBS_PROMETHEUS_USER, OBS_TEMPO_TOKEN are not set'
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
    '@libs/permissions-shared-ts/permission-policy'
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

test('reward readiness rejects shared hosts, incomplete players and unrelated sellers without requesting ads', async () => {
  const { checkRewardPlayer } = await import(
    '../tests/steps/check-reward-player'
  );
  const origins = {
    web: 'https://app.example.org',
    api: 'https://api.example.org',
    apex: 'https://example.org',
  };
  const url = 'https://rewards.example.org/';
  const calls: string[] = [];
  let markup = readFileSync(
    join(REPO_ROOT, 'apps/product-ts/reward-player/index.html'),
    'utf8'
  );
  const approved = 'applixir.com, fixture, DIRECT\nexample.org, 123, RESELLER';
  let sellers = approved;
  const http = {
    async fetch(input: RequestInfo | URL, init?: RequestInit) {
      const apex = String(input).startsWith(origins.apex + '/');
      expect(init?.redirect).toBe(apex ? 'manual' : 'error');
      calls.push(String(input));
      if (apex)
        return Response.redirect(
          String(input).replace(origins.apex, origins.web),
          301
        );
      const list = String(input).endsWith('ads.txt');
      return new Response(list ? sellers : markup, {
        headers: { 'content-type': list ? 'text/plain' : 'text/html' },
      });
    },
  };
  for (const invalid of [
    ...Object.values(origins),
    'http://rewards.example.org',
    url + '?key=invalid',
    url + '#test',
    'https://example:example@rewards.example.org/',
  ]) {
    await expect(
      checkRewardPlayer(http, origins, invalid, approved)
    ).rejects.toThrow();
  }
  expect(calls).toEqual([]);
  await checkRewardPlayer(http, origins, url, approved);
  expect(calls).toEqual([
    url,
    url + 'ads.txt',
    origins.apex + '/app-ads.txt',
    origins.web + '/app-ads.txt',
    origins.apex + '/ads.txt',
    origins.web + '/ads.txt',
  ]);
  sellers = 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0';
  await expect(
    checkRewardPlayer(http, origins, url, approved)
  ).rejects.toThrow();
  markup = '<html>Welcome</html>';
  await expect(
    checkRewardPlayer(http, origins, url, approved)
  ).rejects.toThrow();
});

test('the player release is bound to the rewards host and includes only public seller records', async () => {
  const { playerRelease } = await import('./prepare-reward-player');
  const env = {
    API_URL: 'https://api.example.org',
    REWARD_PLAYER_URL: 'https://rewards.example.org/',
    APPLIXIR_GAME_ID: 'game',
    APPLIXIR_API_KEY: 'fixture-key',
    APPLIXIR_CALLBACK_SECRET: 'fixture-private'.repeat(4),
    APPLIXIR_ADS_TXT:
      '# private comment\napplixir.com, 432, DIRECT\nexample.org, 12, RESELLER',
  };
  const build = playerRelease(env);
  expect(build.config.routes).toEqual([
    { pattern: 'rewards.example.org', custom_domain: true },
  ]);
  expect(build.sellers).toBe(
    'applixir.com, 432, DIRECT\nexample.org, 12, RESELLER\n'
  );
  expect(JSON.stringify(build)).not.toContain('fixture');
  for (const override of [
    { REWARD_PLAYER_URL: env.API_URL },
    { APPLIXIR_ADS_TXT: 'example.org, 12, RESELLER' },
    { APPLIXIR_ADS_TXT: 'applixir.com, <YOUR_SELLER_ID>, DIRECT' },
    { APPLIXIR_CALLBACK_SECRET: '' },
  ])
    expect(() => playerRelease({ ...env, ...override })).toThrow();
});
