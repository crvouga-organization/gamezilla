// @io-wall-ok clock timers network

import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type {
  Measure,
  ObjectivesBinding,
} from '@platform/openslo-shared/registry';
import { archiveMetricSource } from '@product/infra-observability-server/metric-archive-source';
import { alertingBinding } from '@product/infra-observability-server/slo-alerts';
import { metricMeasures } from '@product/infra-observability-server/slo-live';
import { LOCAL_SECRETS_ENV, secretsEnv } from '@product/infra-shared/envs';

const QUERY_DEADLINE_MS = 60_000;

function measuredEnvironment(): string {
  return secretsEnv(process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV)
    .env;
}

function liveMeasures(
  slis: readonly string[]
): Readonly<Record<string, Measure>> {
  let opened: Readonly<Record<string, Measure>> | undefined;
  const open = (): Readonly<Record<string, Measure>> => {
    const environment = measuredEnvironment();
    opened ??= metricMeasures({
      source: archiveMetricSource({
        env: process.env,
        http: {
          fetch: createDeadlineFetch({
            fetch: createGlobalHttpClient().fetch,
            timers: wallTimers,
            timeoutMs: QUERY_DEADLINE_MS,
          }),
        },
        environment,
        now: () => wallClock.now(),
        compact: false,
      }),
      environment,
      slis,
    });
    return opened;
  };
  return Object.fromEntries(
    slis.map((sli): [string, Measure] => [
      sli,
      async (context) => {
        const measure = open()[sli];
        if (measure === undefined) throw new Error(`no measure for ${sli}`);
        return measure(context);
      },
    ])
  );
}

export function liveMetricBinding(input: {
  readonly spec: string;
  readonly slis: readonly string[];
}): ObjectivesBinding {
  return {
    spec: input.spec,
    layer: 'release',
    measure: liveMeasures(input.slis),
    nowMs: () => wallClock.now(),
    alerting: alertingBinding({ environment: measuredEnvironment() }),
  };
}
