import { expect, test } from 'bun:test';
import { staticMetricSource } from '@platform/observability-archive-shared/metric-archive';
import { assertProperty } from '@platform/property-shared/assert-property';
import { indicatorFor } from '@product/infra-observability-server/slo-indicators';
import { metricMeasures } from '@product/infra-observability-server/slo-live';
import fc from 'fast-check';
import { gauge } from './metric-fixtures';

const checks = indicatorFor('game-journeys-passing')?.scope[0]?.values;
if (checks === undefined) throw new Error('Game check inventory is missing');
const names = checks;
const atMs = 1_000_000;

test('a run is healthy only when every required game reports success', async () => {
  await assertProperty(
    'missing and failed game results never borrow successful sibling evidence',
    fc.asyncProperty(
      fc.array(fc.constantFrom('missing', 'pass', 'fail'), {
        minLength: names.length,
        maxLength: names.length,
      }),
      async (outcomes) => {
        const samples = names.flatMap((name, index) =>
          outcomes[index] === 'missing'
            ? []
            : gauge({
                name: 'synthetic.check.result',
                environment: 'prd',
                attributes: { 'app.synthetic.check': name },
                points: [{ atMs, value: outcomes[index] === 'pass' ? 1 : 0 }],
              })
        );
        const measure = metricMeasures({
          source: staticMetricSource(samples),
          environment: 'prd',
          slis: ['game-journeys-passing'],
        })['game-journeys-passing'];
        if (measure === undefined) throw new Error('Missing measurement');
        const result = await measure({
          nowMs: atMs,
          startMs: atMs - 60_000,
          endMs: atMs,
        });
        if (result.kind !== 'events')
          throw new Error('Expected scheduled observations');
        expect(
          result.events.length > 0 && result.events.every((event) => event.good)
        ).toBe(outcomes.every((outcome) => outcome === 'pass'));
      }
    )
  );
});
