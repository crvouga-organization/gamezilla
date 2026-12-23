// @io-wall-ok filesystem process environment
import { mkdirSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { readEvidence } from '@pkgs/conformance-server-ts/evidence-store';
import type { EvidenceRecord } from '@pkgs/conformance-shared-ts/evidence';
import { createDeadlineFetch } from '@pkgs/http-client-shared-ts/deadline-fetch';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import type { HttpFetch } from '@pkgs/http-client-shared-ts/types';
import { createPrometheusClient } from '@pkgs/observability-root-shared-ts/prometheus';
import { readFailures } from '@pkgs/openslo-server-ts/failures';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import type { ConfirmOutcome } from './health-check-results';
import {
  confirmCheckResults,
  featureVerdicts,
  recordCheckResults,
} from './health-check-results';
import {
  ALERT_FAILURES_DIR,
  alertFailuresFile,
  FEATURE_DIRS,
  OBJECTIVE_DIRS,
  REPO_ROOT,
} from './health-paths';
import type { Cli } from './health-scope';

export function keepObjectiveFailures(environment: string): void {
  const failures = readFailures(OBJECTIVE_DIRS.reportDir);
  mkdirSync(ALERT_FAILURES_DIR, { recursive: true });
  writeFileSync(
    alertFailuresFile(environment),
    `${JSON.stringify(failures, null, 2)}\n`
  );
  if (failures.length > 0) {
    process.stdout.write(
      `health objectives: ${String(failures.length)} failed checks in ${environment} kept in ${slashPath(relative(REPO_ROOT, alertFailuresFile(environment)))}\n`
    );
  }
}

type RecorderSources = {
  readonly now: () => number;
  readonly evidence: () => readonly EvidenceRecord[];
  readonly fetch: HttpFetch;
};

type RecorderInput = {
  readonly cli: Cli;
  readonly environment: string;
  readonly secrets: ReadonlyMap<string, string>;
  readonly sources?: RecorderSources;
};

function liveSources(): RecorderSources {
  return {
    now: () => wallClock.now(),
    evidence: () => readEvidence(FEATURE_DIRS.reportDir).records,
    fetch: createDeadlineFetch({
      fetch: createGlobalHttpClient().fetch,
      timers: wallTimers,
      timeoutMs: 15_000,
    }),
  };
}

type Sent = {
  readonly version: string;
  readonly runAtMs: number;
  readonly names: string[];
  lost: boolean;
};

async function sendLaneResults(
  input: RecorderInput,
  sources: RecorderSources,
  sent: Sent,
  features: readonly string[]
): Promise<void> {
  const outcome = await recordCheckResults({
    verdicts: featureVerdicts({
      featureUris: features,
      records: sources.evidence(),
    }),
    environment: input.environment,
    version: sent.version,
    secrets: input.secrets,
    fetch: sources.fetch,
    nowMs: sent.runAtMs,
  });
  if (!outcome.recorded) {
    sent.lost = true;
    console.error(`health: check results not recorded: ${outcome.reason}`);
    return;
  }
  sent.names.push(...outcome.names);
  process.stdout.write(
    `health: recorded ${String(outcome.checks)} check results for the objectives\n`
  );
}

async function confirmSentResults(
  input: RecorderInput,
  sent: Sent
): Promise<boolean> {
  if (sent.names.length === 0) return false;
  if (input.cli.release) return !sent.lost;
  const confirmed = await confirmRecorded({
    names: sent.names,
    sinceMs: sent.runAtMs,
    environment: input.environment,
    version: sent.version,
    secrets: input.secrets,
  });
  if (!confirmed.confirmed) {
    console.error(`health: check results not stored: ${confirmed.reason}`);
    return false;
  }
  process.stdout.write('health: every recorded check result is queryable\n');
  return !sent.lost;
}

export function checkRecorder(input: RecorderInput): {
  readonly record: (features: readonly string[]) => Promise<void>;
  readonly confirm: () => Promise<boolean>;
} {
  const skipped = input.cli.objectives || input.cli.tags !== undefined;
  const sources = input.sources ?? liveSources();
  const rawVersion = process.env['GITHUB_SHA']?.trim();
  const sent: Sent = {
    version:
      rawVersion !== undefined && rawVersion.length > 0 ? rawVersion : 'local',
    runAtMs: sources.now(),
    names: [],
    lost: false,
  };
  return {
    record: async (features) => {
      if (!skipped) await sendLaneResults(input, sources, sent, features);
    },
    confirm: () =>
      new Promise((resolve) => {
        resolve(skipped || confirmSentResults(input, sent));
      }),
  };
}

function confirmRecorded(input: {
  readonly names: readonly string[];
  readonly sinceMs: number;
  readonly environment: string;
  readonly version: string;
  readonly secrets: ReadonlyMap<string, string>;
}): Promise<ConfirmOutcome> {
  return new Promise<ConfirmOutcome>((resolve) => {
    const read = (key: string) => input.secrets.get(key)?.trim() ?? '';
    const [url, user, token] = [
      read('OBS_PROMETHEUS_URL'),
      read('OBS_PROMETHEUS_USER'),
      read('OBS_TEMPO_TOKEN'),
    ];
    if (url === '' || user === '' || token === '') {
      resolve({
        confirmed: false,
        reason:
          "OBS_PROMETHEUS_URL, OBS_PROMETHEUS_USER and OBS_TEMPO_TOKEN must be set in the environment's secrets to read the results back",
      });
      return;
    }
    resolve(
      confirmCheckResults({
        checks: input.names,
        sinceMs: input.sinceMs,
        environment: input.environment,
        version: input.version,
        prometheus: createPrometheusClient({
          baseUrl: url,
          user,
          token,
          fetch: createDeadlineFetch({
            fetch: createGlobalHttpClient().fetch,
            timers: wallTimers,
            timeoutMs: 15_000,
          }),
        }),
        now: () => wallClock.now(),
        wait: (ms) =>
          new Promise<void>((resolve) => {
            wallTimers.setTimeout(resolve, ms);
          }),
      })
    );
  });
}
