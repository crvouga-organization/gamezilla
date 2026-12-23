import { afterEach, describe, expect, test } from 'bun:test';
import {
  type Attributes,
  createNoopMeter,
  type Meter,
  metrics,
} from '@opentelemetry/api';
import { browserSyncCohort } from '@pkgs/observability-root-client-ts/experience-device';
import {
  beginSyncMeasurement,
  installSyncPerformance,
} from '@pkgs/observability-root-shared-ts/metric-contract';

afterEach(() => metrics.disable());

type Browser = Parameters<typeof browserSyncCohort>[0];

function browser(
  webdriver: boolean | undefined,
  visibilityState: DocumentVisibilityState = 'visible'
): Browser {
  return {
    navigator: webdriver === undefined ? {} : { webdriver },
    document: { visibilityState },
  };
}

function cohortsOfOneLoad(window: Browser): ReadonlySet<unknown> {
  metrics.disable();
  const cohorts: unknown[] = [];
  const meter: Meter = {
    ...createNoopMeter(),
    createCounter: (name: string) => ({
      add: (_value: number, attributes?: Attributes) => {
        if (name === 'sync.work.target')
          cohorts.push(attributes?.['app.sync.cohort']);
      },
    }),
  };
  metrics.setGlobalMeterProvider({ getMeter: () => meter });
  const stop = installSyncPerformance(() => 0, {
    cohort: () => browserSyncCohort(window),
  });
  beginSyncMeasurement('read')(true);
  stop();
  return new Set(cohorts);
}

// regression: automated-browsers-loads-counted-as-people
describe('whose load the device timed', () => {
  test('a browser driven by automation is synthetic, never a person waiting', () => {
    expect(cohortsOfOneLoad(browser(true))).toEqual(new Set(['synthetic']));
  });

  test("a person's load is judged as theirs only while the page is on screen", () => {
    expect(cohortsOfOneLoad(browser(false))).toEqual(new Set(['foreground']));
    expect(cohortsOfOneLoad(browser(undefined, 'hidden'))).toEqual(
      new Set(['background'])
    );
  });
});
