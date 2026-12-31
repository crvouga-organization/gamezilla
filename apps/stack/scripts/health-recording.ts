// @io-wall-ok filesystem process environment
import { mkdirSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { readEvidence } from '@platform/conformance-server/evidence-store';
import type { EvidenceRecord } from '@platform/conformance-shared/evidence';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { createArchiveMetricSource } from '@platform/observability-archive-shared/metric-archive';
import { readFailures } from '@platform/openslo-server/failures';
import { slashPath } from '@platform/os-shared/slash-path';
import { requireTelemetryArchive } from '@product/infra-observability-server/metric-archive-source';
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
  readonly archive: (secrets: ReadonlyMap<string, string>) => ObjectStore;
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
    archive: (secrets) =>
      requireTelemetryArchive(
        { ...process.env, ...Object.fromEntries(secrets) },
        {
          fetch: createDeadlineFetch({
            fetch: createGlobalHttpClient().fetch,
            timers: wallTimers,
            timeoutMs: 15_000,
          }),
        }
      ),
  };
}

function openArchive(
  input: RecorderInput,
  sources: RecorderSources
): ObjectStore | string {
  try {
    return sources.archive(input.secrets);
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause);
  }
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
  const store = openArchive(input, sources);
  if (typeof store === 'string') {
    sent.lost = true;
    console.error(`health: check results not recorded: ${store}`);
    return;
  }
  const outcome = await recordCheckResults({
    verdicts: featureVerdicts({
      featureUris: features,
      records: sources.evidence(),
    }),
    environment: input.environment,
    version: sent.version,
    store,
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
  sources: RecorderSources,
  sent: Sent
): Promise<boolean> {
  if (sent.names.length === 0) return false;
  if (input.cli.release) return !sent.lost;
  const confirmed = await confirmRecorded(input, sources, sent);
  if (!confirmed.confirmed) {
    console.error(`health: check results not stored: ${confirmed.reason}`);
    return false;
  }
  process.stdout.write(
    'health: every recorded check result is in the telemetry archive\n'
  );
  return !sent.lost;
}

export function checkRecorder(input: RecorderInput): {
  readonly record: (features: readonly string[]) => Promise<void>;
  readonly confirm: () => Promise<boolean>;
} {
  const skipped = input.cli.objectives || input.cli.tags !== undefined;
  const sources = input.sources ?? liveSources();
  const sent: Sent = {
    version: process.env['GITHUB_SHA']?.trim() || 'local',
    runAtMs: sources.now(),
    names: [],
    lost: false,
  };
  return {
    record: async (features) => {
      if (!skipped) await sendLaneResults(input, sources, sent, features);
    },
    confirm: async () => skipped || confirmSentResults(input, sources, sent),
  };
}

async function confirmRecorded(
  input: RecorderInput,
  sources: RecorderSources,
  sent: Sent
): Promise<ConfirmOutcome> {
  const store = openArchive(input, sources);
  if (typeof store === 'string') return { confirmed: false, reason: store };
  return confirmCheckResults({
    checks: sent.names,
    sinceMs: sent.runAtMs,
    environment: input.environment,
    version: sent.version,
    source: createArchiveMetricSource({
      store,
      environment: input.environment,
      now: sources.now,
      compact: false,
    }),
    nowMs: sources.now(),
  });
}
