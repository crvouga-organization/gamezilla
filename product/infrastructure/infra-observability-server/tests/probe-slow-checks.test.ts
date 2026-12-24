import { describe, expect, test } from 'bun:test';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import { metricMeasures } from '@product/infra-observability-server/slo-live';
import { gauge, MINUTE } from './metric-fixtures';

const ENV = 'prd';
const RUN = 15 * MINUTE;
const END = 1_800_000_000_000;
const SLI = 'outside-pings-answered-within-half-a-second';

function probe(name: string, seconds: readonly number[]) {
  return gauge({
    name: 'synthetic.probe.duration',
    environment: ENV,
    attributes: { 'app.probe': name },
    points: seconds.map((value, run) => ({
      atMs: END - (seconds.length - run) * RUN + 1000,
      value,
    })),
  });
}

async function events(input: {
  readonly shell: readonly number[];
  readonly api: readonly number[];
}) {
  const measure = metricMeasures({
    source: staticMetricSource([
      ...probe('app-shell', input.shell),
      ...probe('api-ready', input.api),
      ...probe(
        'broker',
        input.api.map(() => 9)
      ),
    ]),
    environment: ENV,
    slis: [SLI],
  })[SLI];
  if (measure === undefined) throw new Error('no measure');
  const measured = await measure({
    startMs: END - 10 * RUN,
    endMs: END,
    nowMs: END,
  });
  if (measured.kind !== 'events') throw new Error('not events');
  return measured.events;
}

describe('probe duration events', () => {
  test('name the probe that answered too slowly in a run', async () => {
    const found = await events({
      shell: [0.1, 0.1, 0.9],
      api: [0.7, 0.1, 0.8],
    });
    expect(found.map((event) => event.good)).toEqual([false, true, false]);
    expect(found.map((event) => event.slow)).toEqual([
      ['api-ready'],
      undefined,
      ['api-ready', 'app-shell'],
    ]);
  });

  test('carry no slow probes when every probe was quick, and ignore the broker', async () => {
    const found = await events({ shell: [0.1, 0.2], api: [0.3, 0.4] });
    expect(found).toHaveLength(2);
    expect(found.every((event) => event.good && !('slow' in event))).toBe(true);
  });
});
