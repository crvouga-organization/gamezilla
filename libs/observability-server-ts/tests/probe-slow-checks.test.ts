import { describe, expect, test } from 'bun:test';
import { metricMeasures } from '@libs/observability-server-ts/slo-live';
import { fakeMetrics } from './fake-metrics';

const ENV = 'prd';
const MINUTE = 60_000;
const END = 1_800_000_000_000;
const SLI = 'outside-pings-answered-within-half-a-second';

function probe(job: string, seconds: readonly number[]) {
  return {
    name: 'probe_duration_seconds',
    labels: { job },
    environment: ENV,
    points: seconds.map((value, minute) => ({
      atMs: END - (seconds.length - minute) * MINUTE + 1000,
      value,
    })),
  };
}

async function events(input: {
  readonly shell: readonly number[];
  readonly api: readonly number[];
}) {
  const measure = metricMeasures({
    client: fakeMetrics(
      [],
      [probe('app-shell-prd', input.shell), probe('api-ready-prd', input.api)]
    ),
    environment: ENV,
    slis: [SLI],
  })[SLI];
  if (measure === undefined) throw new Error('no measure');
  const measured = await measure({
    startMs: END - 10 * MINUTE,
    endMs: END,
    nowMs: END,
  });
  if (measured.kind !== 'events') throw new Error('not events');
  return measured.events;
}

describe('probe duration events', () => {
  test('name the check that answered too slowly in a minute', async () => {
    const found = await events({
      shell: [0.1, 0.1, 0.9],
      api: [0.7, 0.1, 0.8],
    });
    expect(found.map((event) => event.good)).toEqual([false, true, false]);
    expect(found.map((event) => event.slow)).toEqual([
      ['api-ready-prd'],
      undefined,
      ['api-ready-prd', 'app-shell-prd'],
    ]);
  });

  test('carry no slow checks when every check was quick', async () => {
    const found = await events({ shell: [0.1, 0.2], api: [0.3, 0.4] });
    expect(found.every((event) => event.good && !('slow' in event))).toBe(true);
  });
});
