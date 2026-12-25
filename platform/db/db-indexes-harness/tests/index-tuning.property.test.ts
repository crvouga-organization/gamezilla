import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  selectSafetyFixture,
  INDEX_SAFETY_TARGET as target,
} from '@platform/db-indexes-harness/index-safety-system';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import {
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { assertProperty } from '@platform/property-shared/assert-property';
import { createRng } from '@platform/test-runtime-shared/rng';
import fc from 'fast-check';

test('the tuning model agrees after each command and replays identically', async () => {
  const names = target.actions.map(({ name }) => name);
  await assertProperty(
    'index tuning = model',
    fc.asyncProperty(
      fc.array(fc.nat(), { minLength: 10, maxLength: 40, size: 'max' }),
      async (draws) => {
        const result = await target.play(
          exampleSetup('index-tuning'),
          async (session) => {
            await session.perform({
              action: selectSafetyFixture.name,
              args: ['changing workload'],
            });
            for (const draw of draws) {
              const step = present(
                await session.propose(names, createRng(draw)),
                'an enabled tuning command'
              );
              await session.perform(step);
            }
          },
          null
        );
        expect(
          result.failure,
          JSON.stringify(
            scenarioReplay(result.scenario, result.failure?.fingerprint ?? null)
          )
        ).toBeNull();
        expect(result.checks['index-safety.tuning']).toBe(draws.length + 2);
        const again = await replayScenario(target, result.scenario, null);
        expect(executionDigest(again)).toBe(executionDigest(result));
      }
    ),
    { numRuns: 128 }
  );
}, 60_000);
