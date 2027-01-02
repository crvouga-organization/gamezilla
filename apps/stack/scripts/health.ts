#!/usr/bin/env bun
// @io-wall-ok process environment

import { spawn } from 'node:child_process';
import { relative } from 'node:path';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { contextSpecAt } from '@platform/conformance-shared/spec-paths';
import { slashPath } from '@platform/os-shared/slash-path';
import { exportSecretsMapLive } from '@product/infra-secrets-server/secrets-io';
import { isProductionEnv } from '@product/infra-shared/env-file';
import { LOCAL_SECRETS_ENV, secretsEnv } from '@product/infra-shared/envs';
import type { Environment, HealthLanes } from './health-hosts';
import { ENVIRONMENT_NEEDS, healthLanes, hostSkips } from './health-hosts';
import {
  FEATURE_DIRS,
  OBJECTIVE_DIRS,
  PACKAGE_DIR,
  REPO_ROOT,
} from './health-paths';
import { checkRecorder, keepObjectiveFailures } from './health-recording';
import type { Cli } from './health-scope';
import {
  liveDomains,
  parseCli,
  scopedSpecs,
  selectSpecs,
  targetEnv,
} from './health-scope';
import {
  freshDirs,
  resetLiveJourneyVideosDir,
  writeFeatureStubs,
  writeSloStubs,
} from './health-stubs';

const SCENARIO_TIMEOUT_MS = 15 * 60 * 1000;

function environmentOffers(): {
  readonly name: string;
  readonly offers: Environment;
} {
  const env = secretsEnv(
    process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV
  );
  return {
    name: env.env,
    offers: {
      production: isProductionEnv(env),
      observability:
        (process.env['OBSERVABILITY_ENABLED'] ?? '').trim() !== '0',
      deployment: true,
    },
  };
}

function writeStubs(
  cli: Cli,
  environment: { readonly name: string; readonly offers: Environment }
): { readonly lanes: HealthLanes; readonly features: HealthLanes } {
  const { offers } = environment;
  const selection = selectSpecs({ all: scopedSpecs(cli), cli });
  if (!selection.ok) {
    console.error(`health: ${selection.error} (${liveDomains().join(', ')})`);
    process.exit(1);
  }
  freshDirs(cli.objectives ? OBJECTIVE_DIRS : FEATURE_DIRS);
  if (cli.objectives) {
    return {
      lanes: {
        browser: writeSloStubs(
          selection.specs,
          OBJECTIVE_DIRS,
          environment.name
        ),
        browserFree: [],
      },
      features: { browser: [], browserFree: [] },
    };
  }
  const lanes = healthLanes(selection.specs);
  const stubbed = (specs: readonly string[]) =>
    specs
      .map((path) => slashPath(relative(REPO_ROOT, path)))
      .filter((uri) => !hostSkips(offers, uri).wholeFeature);
  return {
    lanes: {
      browser: writeFeatureStubs(offers, lanes.browser, FEATURE_DIRS),
      browserFree: writeFeatureStubs(offers, lanes.browserFree, FEATURE_DIRS),
    },
    features: {
      browser: stubbed(lanes.browser),
      browserFree: stubbed(lanes.browserFree),
    },
  };
}

function applyTarget(target: string | undefined): void {
  if (target === undefined) return;
  const env = targetEnv(target);
  if (env === null) {
    console.error(
      `health: --target ${target} is not a deployed environment (prd, production)`
    );
    process.exit(1);
  }
  process.env['SECRETS_ENV'] = env;
}

export function healthTestArguments(
  cli: Cli,
  stubs: readonly string[]
): readonly string[] {
  return [
    'test',
    '--timeout',
    String(SCENARIO_TIMEOUT_MS),
    '--max-concurrency',
    '1',
    ...cli.bunArgs,
    ...stubs,
  ];
}

export function healthTestEnvironment(input: {
  readonly environment: string;
  readonly tags: string;
  readonly vars: NodeJS.ProcessEnv;
  readonly secrets: ReadonlyMap<string, string>;
  readonly browser?: boolean;
}): NodeJS.ProcessEnv {
  return {
    ...input.vars,
    ...Object.fromEntries(input.secrets),
    SPEC_TAGS: input.tags,
    SPEC_WORLD: 'live',
    SECRETS_ENV: input.environment,
    ...(input.browser === false ? { LIVE_BROWSER: '0' } : {}),
  };
}

export function lanesStatus(statuses: readonly (number | null)[]): number {
  for (const status of statuses) if (status !== 0) return status ?? 1;
  return 0;
}

export type LaneRun = {
  readonly stubs: readonly string[];
  readonly features: readonly string[];
  readonly browser: boolean;
};

function isGameJourney(featureUri: string): boolean {
  return (
    contextSpecAt(featureUri)?.context === 'journeys' ||
    featureUri.endsWith('-health.feature')
  );
}

function browserRun(
  lanes: HealthLanes,
  features: HealthLanes,
  journeys: boolean
): readonly LaneRun[] {
  const picks = (_: string, index: number) =>
    isGameJourney(features.browser[index] ?? '') === journeys;
  const stubs = lanes.browser.filter(picks);
  if (stubs.length === 0) return [];
  return [{ stubs, features: features.browser.filter(picks), browser: true }];
}

export function laneRuns(
  lanes: HealthLanes,
  features: HealthLanes
): readonly LaneRun[] {
  return [
    ...browserRun(lanes, features, false),
    ...browserRun(lanes, features, true),
    ...lanes.browserFree.map((stub, index) => ({
      stubs: [stub],
      features: features.browserFree.slice(index, index + 1),
      browser: false,
    })),
  ];
}

const BROWSER_HEAD_START_MS = 90_000;

async function othersSettled(
  others: readonly Promise<unknown>[],
  capMs: number
): Promise<void> {
  let cap: ReturnType<typeof wallTimers.setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(others),
    new Promise<void>((done) => {
      cap = wallTimers.setTimeout(done, capMs);
    }),
  ]);
  wallTimers.clearTimeout(cap);
}

export function runLanes(input: {
  readonly runs: readonly LaneRun[];
  readonly run: (lane: LaneRun) => Promise<number | null>;
  readonly finished: (features: readonly string[]) => Promise<void>;
  readonly browserHeadStartMs?: number;
}): Promise<readonly (number | null)[]> {
  const start = async (lane: LaneRun): Promise<number | null> => {
    const status = await input.run(lane);
    if (status !== null) await input.finished(lane.features);
    return status;
  };
  const others = input.runs.map((lane) => (lane.browser ? null : start(lane)));
  const quiet = othersSettled(
    others.filter((other) => other !== null),
    input.browserHeadStartMs ?? BROWSER_HEAD_START_MS
  );
  let browserTurn: Promise<unknown> = quiet;
  return Promise.all(
    input.runs.map((lane, index) => {
      const other = others[index];
      if (other) return other;
      const turn = browserTurn.then(() => start(lane));
      browserTurn = turn;
      return turn;
    })
  );
}

function spawnLane(
  cli: Cli,
  environment: Omit<Parameters<typeof healthTestEnvironment>[0], 'browser'>
): (lane: LaneRun) => Promise<number | null> {
  return ({ stubs, browser }) =>
    new Promise<number | null>((done) => {
      const output: Buffer[] = [];
      const child = spawn('bun', healthTestArguments(cli, stubs), {
        cwd: PACKAGE_DIR,
        stdio: browser ? 'inherit' : ['ignore', 'pipe', 'pipe'],
        env: healthTestEnvironment({ ...environment, browser }),
      });
      child.stdout?.on('data', (chunk: Buffer) => output.push(chunk));
      child.stderr?.on('data', (chunk: Buffer) => output.push(chunk));
      if (!browser)
        process.stdout.write(`health: ${stubs.join(' ')} started\n`);
      child
        .on('error', () => done(1))
        .on('close', (code) => {
          process.stdout.write(Buffer.concat(output));
          done(code);
        });
    });
}

if (import.meta.main) {
  const feature = process.env['HEALTH_SPEC']?.trim();
  const cli = parseCli([
    ...process.argv.slice(2),
    ...(feature ? [feature] : []),
  ]);
  if ((cli.synthetic || cli.release) && cli.objectives) {
    console.error('health: --synthetic and --release do not run objectives');
    process.exit(1);
  }
  applyTarget(cli.target);
  const { name, offers } = environmentOffers();
  const tags = cli.tags ?? '';
  const missing = ENVIRONMENT_NEEDS.filter((need) => !offers[need]);
  const label = cli.release
    ? 'release health'
    : cli.synthetic
      ? 'synthetic'
      : 'health';
  process.stdout.write(
    `${label}${cli.objectives ? ' objectives' : ''}: ${name}${missing.length > 0 ? ` — without ${missing.join(', ')}` : ''}${tags.length > 0 ? ` — ${tags}` : ''}\n`
  );
  if (!cli.objectives && process.env['JOURNEY_RECORD_VIDEO'] === '1') {
    resetLiveJourneyVideosDir();
  }
  const { lanes, features } = writeStubs(cli, { name, offers });
  if (lanes.browser.length + lanes.browserFree.length === 0) {
    console.error('health: nothing to run');
    process.exit(1);
  }
  const secrets = await exportSecretsMapLive(name);
  const recorder = checkRecorder({ cli, environment: name, secrets });
  const statuses = await runLanes({
    runs: laneRuns(lanes, features),
    run: spawnLane(cli, {
      environment: name,
      tags,
      vars: process.env,
      secrets,
    }),
    finished: recorder.record,
  });
  const evidenceLanded = await recorder.confirm();
  if (cli.objectives) keepObjectiveFailures(name);
  process.exit(lanesStatus(statuses) || (evidenceLanded ? 0 : 1));
}
