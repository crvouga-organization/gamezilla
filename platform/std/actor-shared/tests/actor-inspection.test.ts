import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { actorEntry, openActor } from '../src/actor';
import { inspectableHost } from '../src/actor-inspection';
import { localPorts } from '../src/actor-protocol';

test('inspection reports queue age and elapsed time without storing message contents', async () => {
  const { clock } = createHarnessClock();
  const string = (value: unknown): value is string => typeof value === 'string';
  const definition = {
    name: 'inspection',
    input: string,
    output: string,
    create: () => (value: string) => {
      clock.advance(4);
      return value;
    },
  };
  const { open, inspect } = inspectableHost(() => {
    const [caller, server] = localPorts();
    actorEntry(definition)(server, clock);
    return caller;
  }, clock);
  const ref = openActor(definition, { host: open });
  const first = ref.ask('private text');
  clock.advance(3);
  expect(inspect()[0]).toMatchObject({ depth: 1, oldestMs: 3 });
  expect(await first).toBe('private text');
  expect(inspect()[0]).toMatchObject({
    depth: 0,
    completed: 1,
    lastRoundTripMs: 7,
    lastExecutionMs: 4,
  });
  const outstanding = ref.ask('private text');
  ref.stop();
  await expect(outstanding).rejects.toThrow();
  expect(inspect()[0]).toMatchObject({ depth: 0, dropped: 1 });
  expect(JSON.stringify(inspect())).not.toContain('private text');
});

test('the delivery target includes synchronous subscribers and excludes worker wait and startup', () => {
  const { clock } = createHarnessClock();
  let send: (message: unknown) => void = () => {};
  const { open, inspect } = inspectableHost(
    () => ({
      listen: (receive) => {
        send = receive;
      },
      post() {},
      close() {},
    }),
    clock
  );
  const port = open('paced');
  let cost = 1;
  port?.listen(
    () => clock.advance(cost),
    () => {}
  );
  send({ kind: 'ready', id: 1 });
  expect(inspect()[0]?.withinDeliveryTarget).toBeNull();
  clock.advance(300);
  send({ kind: 'publication', id: 1 });
  cost = 0.5;
  for (let i = 1; i < 19; i++) send({ kind: 'result', id: i });
  expect(inspect()[0]?.withinDeliveryTarget).toBe(false);
  send({ kind: 'result', id: 19 });
  expect(inspect()[0]).toMatchObject({
    deliveries: 20,
    overBudget: 1,
    longestDeliveryMs: 1,
    withinDeliveryTarget: true,
  });
  port?.close();
});
