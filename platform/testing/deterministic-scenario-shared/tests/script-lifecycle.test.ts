import { expect, test } from 'bun:test';
import {
  readReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import {
  exampleSetup,
  scriptLifecycle,
} from '@platform/deterministic-scenario-shared/script-lifecycle';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { mailboxDefinition, post } from './mailbox-fixture';

test('a failed Then retains the replay even if cleanup finds another broken rule', async () => {
  const definition = mailboxDefinition('leaves-the-light-on', () =>
    Promise.resolve()
  );
  const target = systemTarget({
    ...definition,
    invariants: definition.invariants.map((rule) => ({
      ...rule,
      trust: 'proven' as const,
    })),
  });
  const lifecycle = scriptLifecycle(async ({ testId }) => ({
    s: await target.open(exampleSetup(testId)),
  }));
  const world = await lifecycle.create({ testId: 'delivery' });
  await world.s.apply(post, 'ann', 1);
  await lifecycle.failed(world, new Error('Then the mailbox should be empty'));
  await lifecycle.dispose(world);
  const [document, detail] = lifecycle.calls(world);
  const { scenario, fingerprint } = readReplay(JSON.parse(document ?? 'null'));
  const replay = await replayScenario(target, scenario, null);
  expect(replay.failure?.invariant).toBe('mailbox.light-goes-out');
  expect(replay.failure?.fingerprint).toBe(fingerprint ?? undefined);
  expect(detail).toBe(replay.failure?.message);
  expect(scenario.steps).toEqual([{ action: 'post', args: ['ann', 1] }]);
});

test('world evidence belongs only to the failing example', async () => {
  const target = systemTarget(mailboxDefinition(null, () => Promise.resolve()));
  const lifecycle = scriptLifecycle(({ testId }) =>
    target.open(exampleSetup(testId))
  );
  await using first = await lifecycle.create({ testId: 'first' });
  await using second = await lifecycle.create({ testId: 'second' });
  await lifecycle.failed(first, new Error('Then delivery failed'));
  expect(lifecycle.calls(first)).toHaveLength(1);
  expect(lifecycle.calls(second)).toEqual([]);
});
